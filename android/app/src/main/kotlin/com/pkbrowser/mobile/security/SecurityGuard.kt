package com.pkbrowser.mobile.security

import java.io.File
import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress
import java.net.URL

object SecurityGuard {
    private val BLOCKED_HOSTS = setOf(
        "169.254.169.254",
        "metadata.google.internal",
        "metadata.goog",
        "metadata.azure.internal",
        "100.100.100.200"
    )

    private val TRACKER_DOMAINS = setOf(
        "doubleclick.net",
        "googlesyndication.com",
        "googleadservices.com",
        "google-analytics.com",
        "googletagmanager.com",
        "adservice.google.com",
        "ads.yahoo.com",
        "adnxs.com",
        "criteo.com",
        "taboola.com",
        "outbrain.com",
        "scorecardresearch.com",
        "quantserve.com",
        "coinhive.com",
        "coin-hive.com",
        "mixpanel.com",
        "hotjar.com",
        "connect.facebook.net"
    )

    private val BIDI_REGEX = Regex("[\\u200E\\u200F\\u202A-\\u202E\\u2066-\\u2069]")

    fun validateHttpUrl(rawUrl: String): URL {
        val trimmed = rawUrl.trim()
        require(trimmed.isNotEmpty() && trimmed.length <= 4096) { "Invalid URL length" }
        require(!trimmed.any { it.code < 32 || it.code == 127 }) { "Unsafe control characters in URL" }

        val url = URL(trimmed)
        val proto = url.protocol.lowercase()
        require(proto == "http" || proto == "https") { "Blocked protocol: $proto" }
        require(url.userInfo.isNullOrEmpty()) { "Embedded credentials in URL are blocked" }

        val host = url.host.lowercase().trim('[', ']')
        require(host.isNotEmpty() && !BLOCKED_HOSTS.contains(host)) { "Blocked host: $host" }
        return url
    }

    fun isAllowedWebNavigation(rawUrl: String): Boolean {
        return try {
            val u = URL(rawUrl.trim())
            val p = u.protocol.lowercase()
            if (p != "http" && p != "https") return false
            if (!u.userInfo.isNullOrEmpty()) return false
            val host = u.host.lowercase().trim('[', ']')
            host.isNotEmpty() && !BLOCKED_HOSTS.contains(host)
        } catch (_: Exception) {
            false
        }
    }

    fun isBlockedTrackerOrSubresourceSSRF(rawUrl: String, pageOriginHost: String?): Boolean {
        return try {
            val u = URL(rawUrl)
            val host = u.host.lowercase().trim('[', ']')
            if (BLOCKED_HOSTS.contains(host)) return true

            // Block public pages from probing local LAN/loopback subresources (Browser LAN SSRF)
            if (!pageOriginHost.isNullOrBlank() && pageOriginHost != "localhost" && !pageOriginHost.startsWith("127.")) {
                if (host == "localhost" || host.startsWith("127.") || host.startsWith("192.168.") ||
                    host.startsWith("10.") || host == "::1" || host == "0.0.0.0"
                ) {
                    return true
                }
            }

            TRACKER_DOMAINS.any { tracker -> host == tracker || host.endsWith(".$tracker") }
        } catch (_: Exception) {
            false
        }
    }

    fun sanitizeHeaderValue(value: String?): String {
        if (value.isNullOrBlank()) return ""
        return value.replace("\r", "").replace("\n", "").replace("\u0000", "").trim().take(4096)
    }

    fun isPrivateOrReservedAddress(addr: InetAddress): Boolean {
        if (addr.isAnyLocalAddress || addr.isLoopbackAddress || addr.isLinkLocalAddress ||
            addr.isSiteLocalAddress || addr.isMulticastAddress
        ) {
            return true
        }
        val hostAddr = addr.hostAddress?.lowercase() ?: return true
        if (hostAddr == "169.254.169.254" || hostAddr == "100.100.100.200") return true

        if (addr is Inet4Address) {
            val b = addr.address
            val b0 = b[0].toInt() and 0xFF
            val b1 = b[1].toInt() and 0xFF
            if (b0 == 0 || b0 == 0x0A || b0 == 127) return true
            if (b0 == 100 && b1 in 64..127) return true
            if (b0 == 169 && b1 == 254) return true
            if (b0 == 172 && b1 in 16..31) return true
            if (b0 == 192 && b1 == 168) return true
            if (b0 >= 224) return true
        } else if (addr is Inet6Address) {
            val b0 = addr.address[0].toInt() and 0xFF
            if ((b0 and 0xFE) == 0xFC) return true
        }
        return false
    }

    fun verifyHostNotSSRF(host: String, allowPrivate: Boolean = false) {
        val clean = host.lowercase().trim('[', ']')
        require(!BLOCKED_HOSTS.contains(clean)) { "SSRF Guard: Blocked metadata host $clean" }
        val addrs = InetAddress.getAllByName(clean)
        require(addrs.isNotEmpty()) { "DNS resolution failed for $clean" }
        for (addr in addrs) {
            val hostIp = addr.hostAddress ?: ""
            require(hostIp != "169.254.169.254" && hostIp != "100.100.100.200") {
                "SSRF Guard: Blocked metadata IP $hostIp"
            }
            if (!allowPrivate && isPrivateOrReservedAddress(addr)) {
                throw SecurityException("SSRF Guard: Blocked private/local IP $hostIp")
            }
        }
    }

    fun sanitizeFilename(rawName: String?): String {
        if (rawName.isNullOrBlank()) return "download.bin"
        val stripped = rawName.replace('\\', '/').replace(BIDI_REGEX, "")
        val base = stripped.substringAfterLast('/')
            .replace(Regex("[<>:\"/\\\\|?*\\x00-\\x1F\\x7F]"), "_")
            .trim()
            .trimEnd('.', ' ')
            .trimStart('.')
        return if (base.isBlank() || base == "." || base == "..") "download.bin" else base.take(160)
    }

    fun assertFileInsideDir(baseDir: File, target: File): File {
        val canonicalBase = baseDir.canonicalFile
        val canonicalTarget = target.canonicalFile
        val basePath = canonicalBase.path.trimEnd(File.separatorChar) + File.separatorChar
        if (!canonicalTarget.path.startsWith(basePath) && canonicalTarget != canonicalBase) {
            throw SecurityException("Path traversal blocked outside download folder")
        }
        return canonicalTarget
    }

    fun compareSemver(a: String, b: String): Int {
        val pa = a.trim().removePrefix("v").removePrefix("V").substringBefore('-').split('.').map { it.toIntOrNull() ?: 0 }
        val pb = b.trim().removePrefix("v").removePrefix("V").substringBefore('-').split('.').map { it.toIntOrNull() ?: 0 }
        for (i in 0..2) {
            val va = pa.getOrElse(i) { 0 }
            val vb = pb.getOrElse(i) { 0 }
            if (va != vb) return va.compareTo(vb)
        }
        return 0
    }
}
