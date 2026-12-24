package com.pkbrowser.mobile.updater

import com.pkbrowser.mobile.security.SecurityGuard
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

data class UpdateAsset(val name: String, val url: String, val size: Long)

data class UpdateCheckResult(
    val ok: Boolean,
    val currentVersion: String,
    val latestVersion: String = currentVersion,
    val hasUpdate: Boolean = false,
    val notes: String = "",
    val htmlUrl: String = "https://github.com/paragkumarbarman/PKBrowser/releases",
    val assets: List<UpdateAsset> = emptyList(),
    val error: String? = null
)

object UpdateChecker {
    const val CURRENT_VERSION = "2.0.0"
    private const val API_URL = "https://api.github.com/repos/paragkumarbarman/PKBrowser/releases/latest"
    private const val CACHE_TTL_MS = 5 * 60 * 1000L

    private val mutex = Mutex()
    private var cached: UpdateCheckResult? = null
    private var cachedAt: Long = 0L

    suspend fun check(force: Boolean = false): UpdateCheckResult = mutex.withLock {
        val now = System.currentTimeMillis()
        val cur = cached
        if (!force && cur != null && (now - cachedAt) < CACHE_TTL_MS) {
            return@withLock cur
        }

        return@withLock withContext(Dispatchers.IO) {
            try {
                val conn = (URL(API_URL).openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 10000
                    readTimeout = 10000
                    setRequestProperty("User-Agent", "PKBrowser-Android/$CURRENT_VERSION")
                    setRequestProperty("Accept", "application/vnd.github+json")
                }
                val code = conn.responseCode
                if (code >= 400) {
                    conn.disconnect()
                    return@withContext UpdateCheckResult(false, CURRENT_VERSION, error = "HTTP $code")
                }
                val body = conn.inputStream.bufferedReader().use { it.readText() }
                conn.disconnect()

                val json = JSONObject(body)
                val tag = json.optString("tag_name", CURRENT_VERSION)
                val latestClean = tag.removePrefix("v").removePrefix("V")
                val hasUpdate = SecurityGuard.compareSemver(latestClean, CURRENT_VERSION) > 0
                val notes = json.optString("body", "").take(600)
                val htmlUrl = json.optString("html_url", "https://github.com/paragkumarbarman/PKBrowser/releases")
                val arr = json.optJSONArray("assets")
                val assets = mutableListOf<UpdateAsset>()
                if (arr != null) {
                    for (i in 0 until arr.length()) {
                        val obj = arr.getJSONObject(i)
                        assets.add(
                            UpdateAsset(
                                name = obj.optString("name", "asset"),
                                url = obj.optString("browser_download_url", ""),
                                size = obj.optLong("size", 0L)
                            )
                        )
                    }
                }
                val res = UpdateCheckResult(
                    ok = true,
                    currentVersion = CURRENT_VERSION,
                    latestVersion = latestClean,
                    hasUpdate = hasUpdate,
                    notes = notes,
                    htmlUrl = htmlUrl,
                    assets = assets
                )
                cached = res
                cachedAt = System.currentTimeMillis()
                res
            } catch (e: Exception) {
                UpdateCheckResult(false, CURRENT_VERSION, error = e.message ?: "Network error")
            }
        }
    }
}
