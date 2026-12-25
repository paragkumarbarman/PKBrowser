package com.pkbrowser.mobile.downloader

import com.pkbrowser.mobile.security.SecurityGuard
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

data class SegmentSnapshot(
    val index: Int,
    val start: Long,
    val end: Long,
    val downloaded: Long,
    val done: Boolean
) {
    val size: Long get() = if (end >= start) (end - start + 1) else 0L
    val progress: Float get() = if (size > 0) (downloaded.toFloat() / size.toFloat()).coerceIn(0f, 1f) else 0f
}

enum class DownloadStatus { PROBING, DOWNLOADING, PAUSED, COMPLETED, ERROR }

data class DownloadSnapshot(
    val id: String,
    val url: String,
    val filename: String,
    val filepath: String,
    val connections: Int,
    val supportsRanges: Boolean,
    val totalBytes: Long,
    val downloadedBytes: Long,
    val speedBps: Long,
    val status: DownloadStatus,
    val error: String? = null,
    val segments: List<SegmentSnapshot> = emptyList()
) {
    val progress: Float
        get() = when {
            status == DownloadStatus.COMPLETED -> 1f
            totalBytes > 0 -> (downloadedBytes.toFloat() / totalBytes.toFloat()).coerceIn(0f, 1f)
            else -> 0f
        }
}

class MultiConnectionDownloader(private val downloadDir: File) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val pool = Executors.newCachedThreadPool()

    private val _downloads = MutableStateFlow<List<DownloadSnapshot>>(emptyList())
    val downloads: StateFlow<List<DownloadSnapshot>> = _downloads.asStateFlow()

    private val _defaultConnections = MutableStateFlow(6)
    val defaultConnections: StateFlow<Int> = _defaultConnections.asStateFlow()

    private val activeControllers = mutableMapOf<String, TaskController>()

    init {
        downloadDir.mkdirs()
    }

    fun setDefaultConnections(n: Int) {
        _defaultConnections.value = n.coerceIn(1, 12)
    }

    fun startDownload(rawUrl: String, suggestedFilename: String? = null, connections: Int = _defaultConnections.value): String {
        SecurityGuard.validateHttpUrl(rawUrl)
        val id = UUID.randomUUID().toString()
        val initialName = SecurityGuard.sanitizeFilename(suggestedFilename ?: filenameFromUrl(rawUrl))
        val controller = TaskController(id, rawUrl, initialName, connections.coerceIn(1, 12))
        synchronized(activeControllers) {
            activeControllers[id] = controller
        }
        upsert(controller.snapshot())
        controller.start()
        return id
    }

    fun pauseDownload(id: String) {
        synchronized(activeControllers) { activeControllers[id] }?.pause()
    }

    fun resumeDownload(id: String) {
        synchronized(activeControllers) { activeControllers[id] }?.resume()
    }

    fun cancelDownload(id: String) {
        val ctrl = synchronized(activeControllers) { activeControllers.remove(id) }
        ctrl?.cancel()
        _downloads.value = _downloads.value.filterNot { it.id == id }
    }

    private fun upsert(snap: DownloadSnapshot) {
        val cur = _downloads.value.toMutableList()
        val idx = cur.indexOfFirst { it.id == snap.id }
        if (idx >= 0) cur[idx] = snap else cur.add(0, snap)
        _downloads.value = cur
    }

    private fun filenameFromUrl(raw: String): String {
        return try {
            val path = URL(raw).path
            val last = path.substringAfterLast('/')
            if (last.isNotBlank()) SecurityGuard.sanitizeFilename(last) else "download.bin"
        } catch (_: Exception) {
            "download.bin"
        }
    }

    private inner class TaskController(
        val id: String,
        val originalUrl: String,
        var filename: String,
        val requestedConnections: Int
    ) {
        private val pausedFlag = AtomicBoolean(false)
        private val cancelledFlag = AtomicBoolean(false)
        private val downloadedTotal = AtomicLong(0L)
        private var totalBytes = -1L
        private var supportsRanges = false
        private var finalUrl = originalUrl
        private var status = DownloadStatus.PROBING
        private var errorMsg: String? = null
        private var speedBps = 0L
        private var targetFile: File = uniqueFile(filename)
        private var tempFile: File = File(targetFile.parentFile, "${targetFile.name}.pkpart")

        private val segments = mutableListOf<SegmentState>()
        private var job: Job? = null
        private val activeFutures = mutableListOf<Future<*>>()

        fun snapshot(): DownloadSnapshot {
            return DownloadSnapshot(
                id = id,
                url = originalUrl,
                filename = targetFile.name,
                filepath = targetFile.absolutePath,
                connections = requestedConnections,
                supportsRanges = supportsRanges,
                totalBytes = totalBytes,
                downloadedBytes = downloadedTotal.get(),
                speedBps = if (status == DownloadStatus.DOWNLOADING) speedBps else 0L,
                status = status,
                error = errorMsg,
                segments = segments.map {
                    SegmentSnapshot(it.index, it.start, it.end, it.downloaded.get(), it.done.get())
                }
            )
        }

        fun start() {
            pausedFlag.set(false)
            cancelledFlag.set(false)
            errorMsg = null
            job = scope.launch {
                try {
                    if (segments.isEmpty()) {
                        status = DownloadStatus.PROBING
                        upsert(snapshot())
                        probe()
                        buildSegments()
                    }
                    runSegments()
                } catch (e: Exception) {
                    if (!pausedFlag.get() && !cancelledFlag.get()) {
                        status = DownloadStatus.ERROR
                        errorMsg = e.message ?: "Download failed"
                        speedBps = 0L
                        upsert(snapshot())
                    }
                }
            }
        }

        fun pause() {
            if (status != DownloadStatus.DOWNLOADING && status != DownloadStatus.PROBING) return
            pausedFlag.set(true)
            synchronized(activeFutures) {
                activeFutures.forEach { it.cancel(true) }
                activeFutures.clear()
            }
            job?.cancel()
            status = DownloadStatus.PAUSED
            speedBps = 0L
            upsert(snapshot())
        }

        fun resume() {
            if (status != DownloadStatus.PAUSED && status != DownloadStatus.ERROR) return
            if (!supportsRanges) {
                downloadedTotal.set(0L)
                segments.forEach { it.downloaded.set(0L); it.done.set(false) }
                if (tempFile.exists()) tempFile.delete()
            }
            start()
        }

        fun cancel() {
            cancelledFlag.set(true)
            pausedFlag.set(true)
            synchronized(activeFutures) {
                activeFutures.forEach { it.cancel(true) }
                activeFutures.clear()
            }
            job?.cancel()
            if (tempFile.exists()) tempFile.delete()
        }

        private fun probe() {
            val probeResult = followRedirectsAndInspect(originalUrl, "HEAD", emptyMap())
                ?: followRedirectsAndInspect(originalUrl, "GET", mapOf("Range" to "bytes=0-0"))
                ?: throw IllegalStateException("Server probe failed")

            finalUrl = probeResult.finalUrl
            if (probeResult.filename != null) {
                filename = SecurityGuard.sanitizeFilename(probeResult.filename)
                targetFile = uniqueFile(filename)
                tempFile = File(targetFile.parentFile, "${targetFile.name}.pkpart")
            }

            // Confirm byte-range with Range: bytes=0-0 if HEAD didn't give both length and ranges
            val finalProbe = if (!probeResult.acceptRanges || probeResult.totalBytes <= 0) {
                followRedirectsAndInspect(finalUrl, "GET", mapOf("Range" to "bytes=0-0")) ?: probeResult
            } else {
                probeResult
            }

            finalUrl = finalProbe.finalUrl
            totalBytes = finalProbe.totalBytes
            supportsRanges = finalProbe.acceptRanges && totalBytes >= 256 * 1024
        }

        private fun buildSegments() {
            segments.clear()
            if (!supportsRanges || totalBytes <= 0) {
                segments.add(SegmentState(0, 0L, if (totalBytes > 0) totalBytes - 1 else -1L))
                return
            }
            val maxBySize = (totalBytes / (256 * 1024L)).toInt().coerceAtLeast(1)
            val count = minOf(requestedConnections, maxBySize)
            val chunk = totalBytes / count
            val rem = totalBytes % count
            var cursor = 0L
            for (i in 0 until count) {
                val sz = chunk + if (i < rem) 1L else 0L
                val start = cursor
                val end = cursor + sz - 1L
                segments.add(SegmentState(i, start, end))
                cursor = end + 1L
            }
        }

        private suspend fun runSegments() = withContext(Dispatchers.IO) {
            status = DownloadStatus.DOWNLOADING
            upsert(snapshot())

            val raf = RandomAccessFile(tempFile, "rw")
            if (totalBytes > 0) {
                raf.setLength(totalBytes)
            }
            raf.close()

            val speedJob = scope.launch {
                var lastBytes = downloadedTotal.get()
                var lastTs = System.currentTimeMillis()
                while (isActive && status == DownloadStatus.DOWNLOADING) {
                    delay(350)
                    val now = System.currentTimeMillis()
                    val cur = downloadedTotal.get()
                    val dt = ((now - lastTs).coerceAtLeast(50)).toDouble() / 1000.0
                    speedBps = ((cur - lastBytes).coerceAtLeast(0L) / dt).toLong()
                    lastBytes = cur
                    lastTs = now
                    upsert(snapshot())
                }
            }

            try {
                val pending = segments.filter { !it.done.get() }
                val futures = pending.map { seg ->
                    pool.submit { downloadOneSegment(seg) }
                }
                synchronized(activeFutures) {
                    activeFutures.clear()
                    activeFutures.addAll(futures)
                }
                for (f in futures) {
                    f.get()
                }
            } finally {
                speedJob.cancel()
            }

            if (!pausedFlag.get() && !cancelledFlag.get()) {
                if (tempFile.exists()) {
                    SecurityGuard.assertFileInsideDir(downloadDir, targetFile)
                    if (targetFile.exists()) targetFile.delete()
                    tempFile.renameTo(targetFile)
                }
                if (totalBytes <= 0) totalBytes = downloadedTotal.get()
                status = DownloadStatus.COMPLETED
                speedBps = 0L
                upsert(snapshot())
            }
        }

        private fun downloadOneSegment(seg: SegmentState) {
            var retries = 0
            while (!pausedFlag.get() && !cancelledFlag.get()) {
                try {
                    val startPos = seg.start + seg.downloaded.get()
                    if (seg.end >= 0 && startPos > seg.end) {
                        seg.done.set(true)
                        return
                    }
                    val urlObj = SecurityGuard.validateHttpUrl(finalUrl)
                    SecurityGuard.verifyHostNotSSRF(urlObj.host)

                    val conn = (urlObj.openConnection() as HttpURLConnection).apply {
                        requestMethod = "GET"
                        connectTimeout = 15000
                        readTimeout = 20000
                        instanceFollowRedirects = false
                        setRequestProperty("User-Agent", "PKBrowser-Android/2.1")
                        if (supportsRanges && seg.end >= 0) {
                            setRequestProperty("Range", SecurityGuard.sanitizeHeaderValue("bytes=$startPos-${seg.end}"))
                        }
                    }

                    val code = conn.responseCode
                    if (code in listOf(301, 302, 303, 307, 308)) {
                        val loc = conn.getHeaderField("Location")
                        conn.disconnect()
                        if (!loc.isNullOrBlank()) {
                            finalUrl = URL(urlObj, loc).toString()
                            continue
                        }
                    }
                    if (code >= 400) {
                        conn.disconnect()
                        throw IllegalStateException("HTTP $code")
                    }

                    RandomAccessFile(tempFile, "rw").use { raf ->
                        raf.seek(startPos)
                        conn.inputStream.use { input ->
                            val buf = ByteArray(32 * 1024)
                            while (!pausedFlag.get() && !cancelledFlag.get()) {
                                val read = input.read(buf)
                                if (read <= 0) break
                                val allowed = if (seg.end >= 0) {
                                    minOf(read.toLong(), seg.end - (seg.start + seg.downloaded.get()) + 1L).toInt()
                                } else read
                                if (allowed <= 0) break
                                raf.write(buf, 0, allowed)
                                seg.downloaded.addAndGet(allowed.toLong())
                                downloadedTotal.addAndGet(allowed.toLong())
                            }
                        }
                    }
                    conn.disconnect()
                    if (!pausedFlag.get() && !cancelledFlag.get()) {
                        seg.done.set(true)
                    }
                    return
                } catch (e: Exception) {
                    if (pausedFlag.get() || cancelledFlag.get()) return
                    retries++
                    if (retries > 4 || !supportsRanges) throw e
                    Thread.sleep(700L * retries)
                }
            }
        }

        private fun uniqueFile(desired: String): File {
            val clean = SecurityGuard.sanitizeFilename(desired)
            val dot = clean.lastIndexOf('.')
            val stem = if (dot > 0) clean.substring(0, dot) else clean
            val ext = if (dot > 0) clean.substring(dot) else ""
            var candidate = SecurityGuard.assertFileInsideDir(downloadDir, File(downloadDir, clean))
            var idx = 1
            while (candidate.exists() || File(downloadDir, "${candidate.name}.pkpart").exists()) {
                candidate = SecurityGuard.assertFileInsideDir(downloadDir, File(downloadDir, "$stem ($idx)$ext"))
                idx++
            }
            return candidate
        }
    }

    private data class ProbeResult(
        val finalUrl: String,
        val totalBytes: Long,
        val acceptRanges: Boolean,
        val filename: String?
    )

    private fun followRedirectsAndInspect(rawUrl: String, method: String, headers: Map<String, String>): ProbeResult? {
        return try {
            var current = rawUrl
            for (hop in 0..8) {
                val u = SecurityGuard.validateHttpUrl(current)
                SecurityGuard.verifyHostNotSSRF(u.host)
                val conn = (u.openConnection() as HttpURLConnection).apply {
                    requestMethod = method
                    connectTimeout = 10000
                    readTimeout = 10000
                    instanceFollowRedirects = false
                    setRequestProperty("User-Agent", "PKBrowser-Android/2.1")
                    headers.forEach { (k, v) ->
                        val cleanK = SecurityGuard.sanitizeHeaderValue(k)
                        val cleanV = SecurityGuard.sanitizeHeaderValue(v)
                        if (cleanK.isNotEmpty() && cleanV.isNotEmpty()) setRequestProperty(cleanK, cleanV)
                    }
                }
                val code = conn.responseCode
                if (code in listOf(301, 302, 303, 307, 308)) {
                    val loc = conn.getHeaderField("Location")
                    conn.disconnect()
                    if (loc.isNullOrBlank()) return null
                    current = URL(u, loc).toString()
                    continue
                }
                val disp = conn.getHeaderField("Content-Disposition")
                val filename = parseContentDisposition(disp)
                val contentRange = conn.getHeaderField("Content-Range")
                val acceptRangesHeader = conn.getHeaderField("Accept-Ranges")
                val contentLen = conn.getHeaderFieldLong("Content-Length", -1L)
                conn.disconnect()

                val rangeTotal = parseRangeTotal(contentRange)
                val total = rangeTotal ?: contentLen
                val supports = code == 206 || (acceptRangesHeader?.contains("bytes", ignoreCase = true) == true)
                return ProbeResult(current, total, supports, filename)
            }
            null
        } catch (_: Exception) {
            null
        }
    }

    private fun parseContentDisposition(header: String?): String? {
        if (header.isNullOrBlank()) return null
        val match = Regex("filename\\*?=(?:UTF-8''|\"?)([^\";\\r\\n]+)", RegexOption.IGNORE_CASE).find(header)
        return match?.groupValues?.getOrNull(1)?.trim('"')
    }

    private fun parseRangeTotal(header: String?): Long? {
        if (header.isNullOrBlank()) return null
        val m = Regex("bytes\\s+\\d+-\\d+/(\\d+)", RegexOption.IGNORE_CASE).find(header)
        return m?.groupValues?.getOrNull(1)?.toLongOrNull()
    }

    private class SegmentState(val index: Int, val start: Long, val end: Long) {
        val downloaded = AtomicLong(0L)
        val done = AtomicBoolean(false)
    }
}
