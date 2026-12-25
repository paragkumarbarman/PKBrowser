package com.pkbrowser.mobile

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.SslErrorHandler
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.itemsIndexed
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Checkbox
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.FileProvider
import com.pkbrowser.mobile.downloader.DownloadSnapshot
import com.pkbrowser.mobile.downloader.DownloadStatus
import com.pkbrowser.mobile.downloader.MultiConnectionDownloader
import com.pkbrowser.mobile.security.SecurityGuard
import com.pkbrowser.mobile.theme.PKThemePalette
import com.pkbrowser.mobile.theme.ThemeEngine
import com.pkbrowser.mobile.updater.UpdateCheckResult
import com.pkbrowser.mobile.updater.UpdateChecker
import kotlinx.coroutines.launch
import java.io.ByteArrayInputStream
import java.io.File
import java.net.URL
import java.net.URLEncoder
import java.util.UUID

data class BrowserTab(
    val id: String = UUID.randomUUID().toString(),
    val title: String = "Google",
    val url: String = "https://www.google.com",
    val isIncognito: Boolean = false,
    val webView: WebView? = null
)

data class BookmarkEntry(val title: String, val url: String)

enum class DrawerSection { NONE, TABS, DOWNLOADS, BOOKMARKS, THEME, UPDATES }

class MainActivity : ComponentActivity() {
    private lateinit var downloader: MultiConnectionDownloader

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        val dlDir = File(filesDir, "pkdownloads")
        downloader = MultiConnectionDownloader(dlDir)

        setContent {
            PKBrowserMobileApp(downloader)
        }
    }
}

private fun normalizeInputUrl(raw: String, engine: String): String {
    val trimmed = raw.trim()
    if (trimmed.isEmpty()) return "https://www.google.com"
    if (trimmed.startsWith("http://", true) || trimmed.startsWith("https://", true)) return trimmed
    if (Regex("^(file|javascript|data|vbscript|intent|content|tel):", RegexOption.IGNORE_CASE).containsMatchIn(trimmed)) {
        return "https://www.google.com"
    }
    if (!trimmed.contains(' ') && Regex("^[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}(:\\d+)?(/.*)?$").matches(trimmed)) {
        return "https://$trimmed"
    }
    val encoded = URLEncoder.encode(trimmed, "UTF-8")
    return when (engine) {
        "DuckDuckGo" -> "https://duckduckgo.com/?q=$encoded"
        "Bing" -> "https://www.bing.com/search?q=$encoded"
        else -> "https://www.google.com/search?q=$encoded"
    }
}

@Composable
fun Button3D(
    text: String,
    primary: Color,
    secondary: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val haptic = LocalHapticFeedback.current
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .shadow(6.dp, RoundedCornerShape(12.dp), ambientColor = primary, spotColor = secondary)
            .clip(RoundedCornerShape(12.dp))
            .background(Brush.linearGradient(listOf(primary, secondary)))
            .border(1.dp, Color.White.copy(alpha = 0.35f), RoundedCornerShape(12.dp))
            .clickable {
                haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                onClick()
            }
            .padding(horizontal = 11.dp, vertical = 8.dp)
    ) {
        Text(text = text, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold, maxLines = 1)
    }
}

@Composable
fun SkeletonLoaderBox(surface: Color, accent: Color) {
    val transition = rememberInfiniteTransition(label = "skel")
    val alpha by transition.animateFloat(
        initialValue = 0.3f,
        targetValue = 0.85f,
        animationSpec = infiniteRepeatable(tween(750, easing = LinearEasing), RepeatMode.Reverse),
        label = "alpha"
    )
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(surface.copy(alpha = 0.92f))
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        repeat(5) { idx ->
            Box(
                modifier = Modifier
                    .fillMaxWidth(if (idx == 0) 0.65f else 1f)
                    .height(if (idx == 1) 96.dp else 32.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(accent.copy(alpha = alpha * 0.25f))
            )
        }
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun PKBrowserMobileApp(downloader: MultiConnectionDownloader) {
    val context = LocalContext.current
    val view = LocalView.current
    val scope = rememberCoroutineScope()

    // Tapjacking protection (2026 security standard)
    DisposableEffect(view) {
        view.filterTouchesWhenObscured = true
        onDispose {}
    }

    var theme by remember { mutableStateOf(ThemeEngine.PRESETS.first()) }
    var wallpaperBitmap by remember { mutableStateOf<Bitmap?>(null) }
    var extractedSwatches by remember { mutableStateOf<List<Color>>(emptyList()) }
    var applyImagePalette by rememberSaveable { mutableStateOf(true) }

    var searchEngine by rememberSaveable { mutableStateOf("Google") }
    var bottomBarEnabled by rememberSaveable { mutableStateOf(true) } // Thumb-zone UX!
    var shieldEnabled by rememberSaveable { mutableStateOf(true) } // Ad/Tracker & LAN SSRF Shield
    var desktopSite by rememberSaveable { mutableStateOf(false) }

    val tabs = remember { mutableStateListOf(BrowserTab(title = "Google", url = "https://www.google.com")) }
    var activeTabIndex by rememberSaveable { mutableIntStateOf(0) }
    var urlText by rememberSaveable { mutableStateOf(tabs[0].url) }
    var isPageLoading by remember { mutableStateOf(true) }
    var pageProgress by remember { mutableIntStateOf(0) }
    var blockedCount by remember { mutableIntStateOf(0) }

    var showFindBar by rememberSaveable { mutableStateOf(false) }
    var findQuery by rememberSaveable { mutableStateOf("") }

    val bookmarks = remember {
        mutableStateListOf(
            BookmarkEntry("Google", "https://www.google.com"),
            BookmarkEntry("YouTube", "https://www.youtube.com"),
            BookmarkEntry("GitHub", "https://github.com"),
            BookmarkEntry("Hetzner Test", "https://speed.hetzner.de/")
        )
    }
    val history = remember { mutableStateListOf<BookmarkEntry>() }

    var activeSection by remember { mutableStateOf(DrawerSection.NONE) }
    var directUrlInput by rememberSaveable { mutableStateOf("") }
    var urlError by remember { mutableStateOf<String?>(null) }
    var updateResult by remember { mutableStateOf<UpdateCheckResult?>(null) }
    var isCheckingUpdate by remember { mutableStateOf(false) }

    val downloads by downloader.downloads.collectAsState()
    val defaultConns by downloader.defaultConnections.collectAsState()
    val activeTab = tabs.getOrNull(activeTabIndex)
    val isIncognito = activeTab?.isIncognito == true

    // FLAG_SECURE when Incognito tab is visible (prevents screenshots / Recents screen capture)
    LaunchedEffect(isIncognito) {
        val act = context as? Activity ?: return@LaunchedEffect
        if (isIncognito) {
            act.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        } else {
            act.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
    }

    // Zero-permission Photo Picker (recommended by android-permissions-security)
    val photoPickerLauncher = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri: Uri? ->
        if (uri != null) {
            val bmp = ThemeEngine.decodeSampledBitmap(context, uri)
            if (bmp != null) {
                wallpaperBitmap = bmp
                val (palette, swatches) = ThemeEngine.extractPaletteFromBitmap(bmp)
                extractedSwatches = swatches
                if (applyImagePalette) {
                    theme = palette
                }
            }
        }
    }

    BackHandler(enabled = activeSection != DrawerSection.NONE || showFindBar || (activeTab?.webView?.canGoBack() == true)) {
        when {
            activeSection != DrawerSection.NONE -> activeSection = DrawerSection.NONE
            showFindBar -> {
                showFindBar = false
                activeTab?.webView?.clearMatches()
            }
            else -> activeTab?.webView?.goBack()
        }
    }

    val effectivePrimary = if (isIncognito) Color(0xFF7C3AED) else theme.primary
    val effectiveSecondary = if (isIncognito) Color(0xFF4C1D95) else theme.secondary
    val effectiveAccent = if (isIncognito) Color(0xFFC4B5FD) else theme.accent
    val effectiveDeep = if (isIncognito) Color(0xFF090614) else theme.deep
    val effectiveSurface = if (isIncognito) Color(0xFF17102E) else theme.surface

    val omniboxBar: @Composable () -> Unit = {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(effectiveSurface.copy(alpha = 0.94f))
                .padding(horizontal = 8.dp, vertical = 6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            if (showFindBar) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = findQuery,
                        onValueChange = { q ->
                            findQuery = q
                            activeTab?.webView?.findAllAsync(q)
                        },
                        singleLine = true,
                        placeholder = { Text("Find on page...", fontSize = 12.sp, color = Color(0xFF94A3B8)) },
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedTextColor = Color.White,
                            unfocusedTextColor = Color.White,
                            focusedBorderColor = effectiveAccent,
                            unfocusedBorderColor = Color.White.copy(alpha = 0.2f)
                        ),
                        modifier = Modifier.weight(1f)
                    )
                    Button3D("▲", effectiveSurface, effectivePrimary, { activeTab?.webView?.findNext(false) })
                    Button3D("▼", effectiveSurface, effectivePrimary, { activeTab?.webView?.findNext(true) })
                    Button3D("✕", Color(0xFF7F1D1D), Color(0xFFB91C1C), {
                        showFindBar = false
                        activeTab?.webView?.clearMatches()
                    })
                }
            }

            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Button3D(
                    text = if (isIncognito) "🕵" else searchEngine.take(1),
                    primary = effectiveSurface,
                    secondary = effectivePrimary,
                    onClick = {
                        searchEngine = when (searchEngine) {
                            "Google" -> "DuckDuckGo"
                            "DuckDuckGo" -> "Bing"
                            else -> "Google"
                        }
                    }
                )

                OutlinedTextField(
                    value = urlText,
                    onValueChange = { urlText = it },
                    singleLine = true,
                    placeholder = { Text("Search $searchEngine or enter URL", fontSize = 12.sp, color = Color(0xFF94A3B8)) },
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Go),
                    keyboardActions = KeyboardActions(
                        onGo = {
                            val target = normalizeInputUrl(urlText, searchEngine)
                            urlText = target
                            activeTab?.webView?.loadUrl(target)
                            activeSection = DrawerSection.NONE
                        }
                    ),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedTextColor = Color.White,
                        unfocusedTextColor = Color.White,
                        focusedBorderColor = effectiveAccent,
                        unfocusedBorderColor = Color.White.copy(alpha = 0.18f),
                        focusedContainerColor = effectiveDeep.copy(alpha = 0.85f),
                        unfocusedContainerColor = effectiveDeep.copy(alpha = 0.85f)
                    ),
                    shape = RoundedCornerShape(18.dp),
                    modifier = Modifier.weight(1f)
                )

                Button3D("⚡${defaultConns}x", effectivePrimary, effectiveSecondary, {
                    activeSection = if (activeSection == DrawerSection.DOWNLOADS) DrawerSection.NONE else DrawerSection.DOWNLOADS
                })

                Button3D("${tabs.size}", effectiveSurface, effectiveSecondary, {
                    activeSection = if (activeSection == DrawerSection.TABS) DrawerSection.NONE else DrawerSection.TABS
                })
            }

            // Thumb-zone quick action strip
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Button3D("◀", effectiveSurface, effectiveDeep, { activeTab?.webView?.goBack() })
                Button3D("▶", effectiveSurface, effectiveDeep, { activeTab?.webView?.goForward() })
                Button3D("↻", effectiveSurface, effectiveDeep, { activeTab?.webView?.reload() })
                Button3D("★", effectiveSurface, effectivePrimary, {
                    val cur = activeTab?.url ?: ""
                    if (cur.startsWith("http") && bookmarks.none { it.url == cur }) {
                        bookmarks.add(0, BookmarkEntry(activeTab?.title ?: cur, cur))
                    }
                    activeSection = if (activeSection == DrawerSection.BOOKMARKS) DrawerSection.NONE else DrawerSection.BOOKMARKS
                })
                Button3D(if (shieldEnabled) "🛡 $blockedCount" else "🛡 Off", effectiveSurface, Color(0xFF059669), {
                    shieldEnabled = !shieldEnabled
                })
                Button3D("🎨 Theme", Color(0xFFEC4899), Color(0xFFF59E0B), {
                    activeSection = if (activeSection == DrawerSection.THEME) DrawerSection.NONE else DrawerSection.THEME
                })
                Button3D("🔍 Find", effectiveSurface, effectivePrimary, { showFindBar = !showFindBar })
                Button3D(if (desktopSite) "🖥 Desktop" else "📱 Mobile", effectiveSurface, effectiveSecondary, {
                    desktopSite = !desktopSite
                    activeTab?.webView?.let { wv ->
                        wv.settings.userAgentString = if (desktopSite) {
                            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36"
                        } else null
                        wv.reload()
                    }
                })
                Button3D(if (bottomBarEnabled) "⬆ Top Bar" else "⬇ Bottom Bar", effectiveSurface, effectivePrimary, {
                    bottomBarEnabled = !bottomBarEnabled
                })
                Button3D("Update", Color(0xFF10B981), Color(0xFF059669), {
                    activeSection = if (activeSection == DrawerSection.UPDATES) DrawerSection.NONE else DrawerSection.UPDATES
                })
            }
        }
    }

    Surface(modifier = Modifier.fillMaxSize(), color = effectiveDeep) {
        Box(modifier = Modifier.fillMaxSize()) {
            wallpaperBitmap?.let { bmp ->
                Image(
                    bitmap = bmp.asImageBitmap(),
                    contentDescription = "Wallpaper",
                    contentScale = ContentScale.Crop,
                    alpha = 0.24f,
                    modifier = Modifier.fillMaxSize()
                )
            }

            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .statusBarsPadding()
                    .navigationBarsPadding()
            ) {
                // Compact 3D Status Header
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(Brush.horizontalGradient(listOf(effectiveDeep, effectiveSurface)))
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = if (isIncognito) "🕵 PKBrowser Private" else "⚡ PKBrowser v2.1",
                        color = effectiveAccent,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.ExtraBold
                    )
                    Text(
                        text = activeTab?.title?.take(28) ?: "Browser",
                        color = Color(0xFFCBD5E1),
                        fontSize = 11.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                if (!bottomBarEnabled) {
                    omniboxBar()
                }

                if (isPageLoading && activeSection == DrawerSection.NONE) {
                    LinearProgressIndicator(
                        progress = { (pageProgress.coerceIn(5, 100)) / 100f },
                        color = effectiveAccent,
                        trackColor = effectiveDeep,
                        modifier = Modifier.fillMaxWidth().height(3.dp)
                    )
                }

                // Main Viewport
                Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                    activeTab?.let { tab ->
                        AndroidView(
                            factory = { ctx ->
                                WebView(ctx).apply {
                                    settings.javaScriptEnabled = true
                                    settings.domStorageEnabled = !tab.isIncognito
                                    settings.cacheMode = if (tab.isIncognito) WebSettings.LOAD_NO_CACHE else WebSettings.LOAD_DEFAULT
                                    settings.allowFileAccess = false
                                    settings.allowContentAccess = false
                                    @Suppress("DEPRECATION")
                                    settings.allowFileAccessFromFileURLs = false
                                    @Suppress("DEPRECATION")
                                    settings.allowUniversalAccessFromFileURLs = false
                                    settings.setGeolocationEnabled(false)
                                    @Suppress("DEPRECATION")
                                    settings.saveFormData = false
                                    settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                                        settings.safeBrowsingEnabled = true
                                    }

                                    webViewClient = object : WebViewClient() {
                                        override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                                            val next = request?.url?.toString() ?: return true
                                            return !SecurityGuard.isAllowedWebNavigation(next)
                                        }

                                        override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                                            if (!shieldEnabled) return null
                                            val reqUrl = request?.url?.toString() ?: return null
                                            val originHost = runCatching { URL(tab.url).host.lowercase() }.getOrNull()
                                            if (SecurityGuard.isBlockedTrackerOrSubresourceSSRF(reqUrl, originHost)) {
                                                blockedCount++
                                                return WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
                                            }
                                            return null
                                        }

                                        override fun onReceivedSslError(view: WebView?, handler: SslErrorHandler?, error: SslError?) {
                                            // Strictly cancel on invalid SSL certificates (MITM protection)
                                            handler?.cancel()
                                        }

                                        override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                                            isPageLoading = true
                                            if (!url.isNullOrBlank()) {
                                                urlText = url
                                                val idx = tabs.indexOfFirst { it.id == tab.id }
                                                if (idx >= 0) tabs[idx] = tabs[idx].copy(url = url)
                                            }
                                        }

                                        override fun onPageFinished(view: WebView?, url: String?) {
                                            isPageLoading = false
                                            val title = view?.title ?: "Page"
                                            val idx = tabs.indexOfFirst { it.id == tab.id }
                                            if (idx >= 0) tabs[idx] = tabs[idx].copy(title = title)
                                            if (!tab.isIncognito && !url.isNullOrBlank() && url.startsWith("http")) {
                                                history.add(0, BookmarkEntry(title, url))
                                                if (history.size > 100) history.removeAt(history.lastIndex)
                                            }
                                        }
                                    }

                                    webChromeClient = object : WebChromeClient() {
                                        override fun onProgressChanged(view: WebView?, newProgress: Int) {
                                            pageProgress = newProgress
                                        }
                                    }

                                    setDownloadListener { dlUrl, _, contentDisposition, _, _ ->
                                        if (SecurityGuard.isAllowedWebNavigation(dlUrl)) {
                                            val fname = Regex("filename=\"?([^\";]+)\"?").find(contentDisposition ?: "")?.groupValues?.getOrNull(1)
                                            try {
                                                downloader.startDownload(dlUrl, fname, defaultConns)
                                                activeSection = DrawerSection.DOWNLOADS
                                            } catch (e: Exception) {
                                                urlError = e.message
                                            }
                                        }
                                    }

                                    loadUrl(tab.url)
                                    val idx = tabs.indexOfFirst { it.id == tab.id }
                                    if (idx >= 0) tabs[idx] = tabs[idx].copy(webView = this)
                                }
                            },
                            modifier = Modifier.fillMaxSize()
                        )
                    }

                    if (isPageLoading && activeSection == DrawerSection.NONE) {
                        SkeletonLoaderBox(effectiveSurface, effectiveAccent)
                    }

                    when (activeSection) {
                        DrawerSection.TABS -> TabsGridPanel(
                            theme = theme,
                            tabs = tabs,
                            activeIndex = activeTabIndex,
                            onSelectTab = { idx ->
                                activeTabIndex = idx
                                urlText = tabs[idx].url
                                activeSection = DrawerSection.NONE
                            },
                            onCloseTab = { idx ->
                                if (tabs.size > 1) {
                                    tabs[idx].webView?.destroy()
                                    tabs.removeAt(idx)
                                    activeTabIndex = activeTabIndex.coerceAtMost(tabs.lastIndex)
                                    urlText = tabs[activeTabIndex].url
                                }
                            },
                            onNewTab = { incognito ->
                                tabs.add(BrowserTab(title = if (incognito) "Private" else "Google", isIncognito = incognito))
                                activeTabIndex = tabs.lastIndex
                                urlText = tabs[activeTabIndex].url
                                activeSection = DrawerSection.NONE
                            },
                            onClearData = {
                                CookieManager.getInstance().removeAllCookies(null)
                                WebStorage.getInstance().deleteAllData()
                                history.clear()
                                blockedCount = 0
                            }
                        )

                        DrawerSection.BOOKMARKS -> BookmarksHistoryPanel(
                            theme = theme,
                            bookmarks = bookmarks,
                            history = history,
                            onOpenUrl = { u ->
                                urlText = u
                                activeTab?.webView?.loadUrl(u)
                                activeSection = DrawerSection.NONE
                            },
                            onRemoveBookmark = { idx -> bookmarks.removeAt(idx) }
                        )

                        DrawerSection.DOWNLOADS -> DownloadsPanel(
                            theme = theme,
                            downloads = downloads,
                            defaultConns = defaultConns,
                            directUrlInput = directUrlInput,
                            urlError = urlError,
                            onUrlChange = { directUrlInput = it },
                            onPasteClick = {
                                val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                                val clip = cm.primaryClip?.getItemAt(0)?.text?.toString()?.trim() ?: ""
                                if (clip.isNotEmpty()) {
                                    directUrlInput = clip
                                    urlError = null
                                } else {
                                    urlError = "Clipboard is empty"
                                }
                            },
                            onStartDownload = {
                                urlError = null
                                try {
                                    downloader.startDownload(directUrlInput.trim(), null, defaultConns)
                                    directUrlInput = ""
                                } catch (e: Exception) {
                                    urlError = e.message ?: "Invalid URL"
                                }
                            },
                            onSetConnections = { downloader.setDefaultConnections(it) },
                            onPause = { downloader.pauseDownload(it) },
                            onResume = { downloader.resumeDownload(it) },
                            onCancel = { downloader.cancelDownload(it) },
                            onOpenFile = { dl ->
                                val f = File(dl.filepath)
                                if (f.exists()) {
                                    val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", f)
                                    val intent = Intent(Intent.ACTION_VIEW).apply {
                                        setDataAndType(uri, "*/*")
                                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                                    }
                                    runCatching { context.startActivity(intent) }
                                }
                            }
                        )

                        DrawerSection.THEME -> ThemePanel(
                            theme = theme,
                            applyImagePalette = applyImagePalette,
                            swatches = extractedSwatches,
                            onSelectPreset = { theme = it },
                            onPickGallery = {
                                photoPickerLauncher.launch(
                                    PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                                )
                            },
                            onClearWallpaper = {
                                wallpaperBitmap = null
                                extractedSwatches = emptyList()
                            },
                            onToggleAutoPalette = { applyImagePalette = it },
                            onSelectSwatch = { col -> theme = theme.copy(primary = col, accent = col) }
                        )

                        DrawerSection.UPDATES -> UpdatesPanel(
                            theme = theme,
                            isChecking = isCheckingUpdate,
                            result = updateResult,
                            onCheck = {
                                scope.launch {
                                    isCheckingUpdate = true
                                    updateResult = UpdateChecker.check(force = true)
                                    isCheckingUpdate = false
                                }
                            },
                            onDownloadAsset = { assetUrl ->
                                runCatching {
                                    downloader.startDownload(assetUrl, null, defaultConns)
                                    activeSection = DrawerSection.DOWNLOADS
                                }
                            }
                        )

                        DrawerSection.NONE -> Unit
                    }
                }

                if (bottomBarEnabled) {
                    omniboxBar()
                }
            }
        }
    }
}

@Composable
fun TabsGridPanel(
    theme: PKThemePalette,
    tabs: List<BrowserTab>,
    activeIndex: Int,
    onSelectTab: (Int) -> Unit,
    onCloseTab: (Int) -> Unit,
    onNewTab: (Boolean) -> Unit,
    onClearData: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(theme.deep.copy(alpha = 0.96f))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button3D("+ New Tab", theme.primary, theme.secondary, { onNewTab(false) }, Modifier.weight(1f))
            Button3D("+ Private", Color(0xFF7C3AED), Color(0xFF4C1D95), { onNewTab(true) }, Modifier.weight(1f))
            Button3D("Wipe Data", Color(0xFF7F1D1D), Color(0xFFB91C1C), onClearData)
        }
        LazyVerticalGrid(
            columns = GridCells.Adaptive(145.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
            modifier = Modifier.weight(1f)
        ) {
            itemsIndexed(tabs) { idx, tab ->
                val isAct = idx == activeIndex
                Column(
                    modifier = Modifier
                        .clip(RoundedCornerShape(14.dp))
                        .background(if (tab.isIncognito) Color(0xFF1E113A) else theme.surface)
                        .border(2.dp, if (isAct) theme.accent else Color.White.copy(alpha = 0.14f), RoundedCornerShape(14.dp))
                        .clickable { onSelectTab(idx) }
                        .padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(if (tab.isIncognito) "🕵 Private" else "Tab ${idx + 1}", color = theme.accent, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                        Text("✕", color = Color(0xFFFCA5A5), fontSize = 13.sp, modifier = Modifier.clickable { onCloseTab(idx) })
                    }
                    Text(tab.title, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(tab.url, color = Color(0xFF94A3B8), fontSize = 10.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}

@Composable
fun BookmarksHistoryPanel(
    theme: PKThemePalette,
    bookmarks: List<BookmarkEntry>,
    history: List<BookmarkEntry>,
    onOpenUrl: (String) -> Unit,
    onRemoveBookmark: (Int) -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(theme.deep.copy(alpha = 0.96f))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Text("★ Bookmarks & History", color = theme.accent, fontSize = 16.sp, fontWeight = FontWeight.ExtraBold)
        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.weight(1f)) {
            items(bookmarks.size) { idx ->
                val bm = bookmarks[idx]
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(theme.surface)
                        .clickable { onOpenUrl(bm.url) }
                        .padding(10.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(bm.title, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.sp, maxLines = 1)
                        Text(bm.url, color = Color(0xFF94A3B8), fontSize = 11.sp, maxLines = 1)
                    }
                    Text("✕", color = Color(0xFFFCA5A5), modifier = Modifier.clickable { onRemoveBookmark(idx) }.padding(6.dp))
                }
            }
            if (history.isNotEmpty()) {
                item {
                    Text("Recent History", color = theme.accent, fontSize = 13.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 6.dp))
                }
                items(history) { item ->
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(theme.surface.copy(alpha = 0.7f))
                            .clickable { onOpenUrl(item.url) }
                            .padding(10.dp)
                    ) {
                        Text(item.title, color = Color.White, fontSize = 12.sp, maxLines = 1)
                        Text(item.url, color = Color(0xFF94A3B8), fontSize = 10.sp, maxLines = 1)
                    }
                }
            }
        }
    }
}

@Composable
fun DownloadsPanel(
    theme: PKThemePalette,
    downloads: List<DownloadSnapshot>,
    defaultConns: Int,
    directUrlInput: String,
    urlError: String?,
    onUrlChange: (String) -> Unit,
    onPasteClick: () -> Unit,
    onStartDownload: () -> Unit,
    onSetConnections: (Int) -> Unit,
    onPause: (String) -> Unit,
    onResume: (String) -> Unit,
    onCancel: (String) -> Unit,
    onOpenFile: (DownloadSnapshot) -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(theme.deep.copy(alpha = 0.96f))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Text("⚡ PK Turbo 6x Downloads", color = theme.accent, fontSize = 16.sp, fontWeight = FontWeight.ExtraBold)

        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            OutlinedTextField(
                value = directUrlInput,
                onValueChange = onUrlChange,
                singleLine = true,
                placeholder = { Text("Paste direct file URL...", fontSize = 12.sp, color = Color(0xFF94A3B8)) },
                colors = OutlinedTextFieldDefaults.colors(
                    focusedTextColor = Color.White,
                    unfocusedTextColor = Color.White,
                    focusedBorderColor = theme.accent,
                    unfocusedBorderColor = Color.White.copy(alpha = 0.2f)
                ),
                modifier = Modifier.weight(1f)
            )
            Button3D("Paste", theme.surface, theme.primary, onPasteClick)
            Button3D("6x Go", theme.primary, theme.secondary, onStartDownload)
        }

        if (urlError != null) {
            Text(urlError, color = Color(0xFFFCA5A5), fontSize = 12.sp)
        }

        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf(1, 4, 6, 8, 12).forEach { n ->
                Button3D(
                    text = "${n}x",
                    primary = if (defaultConns == n) theme.primary else theme.surface,
                    secondary = if (defaultConns == n) theme.secondary else theme.deep,
                    onClick = { onSetConnections(n) }
                )
            }
        }

        LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.weight(1f)) {
            items(downloads, key = { it.id }) { dl ->
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(theme.surface)
                        .border(1.dp, theme.accent.copy(alpha = 0.35f), RoundedCornerShape(14.dp))
                        .padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(dl.filename, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        Text("${dl.connections}x • ${dl.status.name}", color = theme.accent, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    }
                    LinearProgressIndicator(
                        progress = { dl.progress },
                        color = theme.accent,
                        trackColor = theme.deep,
                        modifier = Modifier.fillMaxWidth().height(7.dp).clip(RoundedCornerShape(999.dp))
                    )
                    Text(
                        text = "${dl.downloadedBytes / 1024} KB / ${if (dl.totalBytes > 0) "${dl.totalBytes / 1024} KB" else "?"} • ${dl.speedBps / 1024} KB/s",
                        color = Color(0xFF94A3B8),
                        fontSize = 11.sp
                    )
                    if (dl.segments.size > 1 && dl.status != DownloadStatus.COMPLETED) {
                        Row(horizontalArrangement = Arrangement.spacedBy(4.dp), modifier = Modifier.fillMaxWidth()) {
                            dl.segments.forEach { seg ->
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("C${seg.index + 1}", color = Color(0xFF94A3B8), fontSize = 9.sp)
                                    LinearProgressIndicator(
                                        progress = { seg.progress },
                                        color = if (seg.done) Color(0xFF10B981) else theme.accent,
                                        trackColor = theme.deep,
                                        modifier = Modifier.fillMaxWidth().height(4.dp)
                                    )
                                }
                            }
                        }
                    }
                    if (dl.error != null) {
                        Text(dl.error, color = Color(0xFFFCA5A5), fontSize = 11.sp)
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (dl.status == DownloadStatus.DOWNLOADING || dl.status == DownloadStatus.PROBING) {
                            Button3D("Pause", theme.deep, theme.surface, { onPause(dl.id) })
                        } else if (dl.status == DownloadStatus.PAUSED || dl.status == DownloadStatus.ERROR) {
                            Button3D("Resume", theme.primary, theme.secondary, { onResume(dl.id) })
                        } else if (dl.status == DownloadStatus.COMPLETED) {
                            Button3D("Open", theme.primary, theme.secondary, { onOpenFile(dl) })
                        }
                        Button3D("Remove", Color(0xFF7F1D1D), Color(0xFFB91C1C), { onCancel(dl.id) })
                    }
                }
            }
        }
    }
}

@Composable
fun ThemePanel(
    theme: PKThemePalette,
    applyImagePalette: Boolean,
    swatches: List<Color>,
    onSelectPreset: (PKThemePalette) -> Unit,
    onPickGallery: () -> Unit,
    onClearWallpaper: () -> Unit,
    onToggleAutoPalette: (Boolean) -> Unit,
    onSelectSwatch: (Color) -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(theme.deep.copy(alpha = 0.96f))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text("🎨 3D Theme & Gallery Studio", color = theme.accent, fontSize = 16.sp, fontWeight = FontWeight.ExtraBold)

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
            ThemeEngine.PRESETS.forEach { preset ->
                Button3D(preset.name, preset.primary, preset.secondary, { onSelectPreset(preset) })
            }
        }

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button3D("Upload from Gallery", theme.primary, theme.secondary, onPickGallery, Modifier.weight(1f))
            Button3D("Clear", theme.surface, theme.deep, onClearWallpaper)
        }

        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = applyImagePalette, onCheckedChange = onToggleAutoPalette)
            Text("Apply extracted gallery image color pattern", color = Color.White, fontSize = 12.sp)
        }

        if (swatches.isNotEmpty()) {
            Text("Extracted Image Colors (Tap to apply):", color = Color(0xFF94A3B8), fontSize = 12.sp)
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                swatches.forEach { col ->
                    Box(
                        modifier = Modifier
                            .size(34.dp)
                            .clip(CircleShape)
                            .background(col)
                            .border(2.dp, Color.White, CircleShape)
                            .clickable { onSelectSwatch(col) }
                    )
                }
            }
        }
    }
}

@Composable
fun UpdatesPanel(
    theme: PKThemePalette,
    isChecking: Boolean,
    result: UpdateCheckResult?,
    onCheck: () -> Unit,
    onDownloadAsset: (String) -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(theme.deep.copy(alpha = 0.96f))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text("↻ PKBrowser Update Checker", color = theme.accent, fontSize = 16.sp, fontWeight = FontWeight.ExtraBold)
        Text("Current Version: v${UpdateChecker.CURRENT_VERSION}", color = Color.White, fontSize = 13.sp)
        Button3D("Check GitHub Releases Now", theme.primary, theme.secondary, onCheck)

        if (isChecking) {
            Box(modifier = Modifier.height(140.dp)) {
                SkeletonLoaderBox(theme.surface, theme.accent)
            }
        } else if (result != null) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(theme.surface)
                    .padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (!result.ok) {
                    Text("Check failed: ${result.error}", color = Color(0xFFFCA5A5), fontSize = 12.sp)
                } else {
                    Text(
                        text = if (result.hasUpdate) "Update Available: v${result.latestVersion}" else "Up to date (v${result.currentVersion})",
                        color = theme.accent,
                        fontWeight = FontWeight.Bold,
                        fontSize = 14.sp
                    )
                    if (result.notes.isNotBlank()) {
                        Text(result.notes, color = Color(0xFFCBD5E1), fontSize = 12.sp)
                    }
                    result.assets.filter { it.name.endsWith(".apk", true) }.forEach { asset ->
                        Button3D("⚡ 6x Download ${asset.name}", theme.primary, theme.secondary, { onDownloadAsset(asset.url) })
                    }
                }
            }
        }
    }
}
