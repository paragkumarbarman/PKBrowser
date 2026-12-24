package com.pkbrowser.mobile

import android.annotation.SuppressLint
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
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
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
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
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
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
import java.io.File
import java.net.URLEncoder
import java.util.UUID

data class BrowserTab(
    val id: String = UUID.randomUUID().toString(),
    val title: String = "New Tab",
    val url: String = "https://www.google.com",
    val webView: WebView? = null
)

enum class DrawerSection { NONE, DOWNLOADS, THEME, UPDATES }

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
    if (Regex("^(file|javascript|data|vbscript|intent|content):", RegexOption.IGNORE_CASE).containsMatchIn(trimmed)) {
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
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .shadow(6.dp, RoundedCornerShape(12.dp), ambientColor = primary, spotColor = secondary)
            .clip(RoundedCornerShape(12.dp))
            .background(Brush.linearGradient(listOf(primary, secondary)))
            .border(1.dp, Color.White.copy(alpha = 0.35f), RoundedCornerShape(12.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 8.dp)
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
    val scope = rememberCoroutineScope()

    var theme by remember { mutableStateOf(ThemeEngine.PRESETS.first()) }
    var wallpaperBitmap by remember { mutableStateOf<Bitmap?>(null) }
    var extractedSwatches by remember { mutableStateOf<List<Color>>(emptyList()) }
    var applyImagePalette by remember { mutableStateOf(true) }

    var searchEngine by remember { mutableStateOf("Google") }
    val tabs = remember { mutableStateListOf(BrowserTab(title = "Google", url = "https://www.google.com")) }
    var activeTabIndex by remember { mutableIntStateOf(0) }
    var urlText by remember { mutableStateOf(tabs[0].url) }
    var isPageLoading by remember { mutableStateOf(true) }
    var pageProgress by remember { mutableIntStateOf(0) }

    var activeSection by remember { mutableStateOf(DrawerSection.NONE) }
    var directUrlInput by remember { mutableStateOf("") }
    var urlError by remember { mutableStateOf<String?>(null) }
    var updateResult by remember { mutableStateOf<UpdateCheckResult?>(null) }
    var isCheckingUpdate by remember { mutableStateOf(false) }

    val downloads by downloader.downloads.collectAsState()
    val defaultConns by downloader.defaultConnections.collectAsState()
    val activeTab = tabs.getOrNull(activeTabIndex)

    val galleryLauncher = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri: Uri? ->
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

    BackHandler(enabled = activeSection != DrawerSection.NONE || (activeTab?.webView?.canGoBack() == true)) {
        if (activeSection != DrawerSection.NONE) {
            activeSection = DrawerSection.NONE
        } else {
            activeTab?.webView?.goBack()
        }
    }

    Surface(modifier = Modifier.fillMaxSize(), color = theme.deep) {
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
            ) {
                // 3D Colorful Top Header & Tab Bar
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(Brush.horizontalGradient(listOf(theme.deep, theme.surface)))
                        .padding(horizontal = 8.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Button3D(
                        text = "⚡ PKBrowser",
                        primary = theme.primary,
                        secondary = theme.secondary,
                        onClick = { activeSection = DrawerSection.NONE }
                    )

                    Row(
                        modifier = Modifier
                            .weight(1f)
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        tabs.forEachIndexed { idx, tab ->
                            val isActive = idx == activeTabIndex
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(if (isActive) theme.primary.copy(alpha = 0.35f) else theme.surface)
                                    .border(
                                        1.dp,
                                        if (isActive) theme.accent else Color.White.copy(alpha = 0.12f),
                                        RoundedCornerShape(10.dp)
                                    )
                                    .clickable {
                                        activeTabIndex = idx
                                        urlText = tab.url
                                    }
                                    .padding(horizontal = 10.dp, vertical = 6.dp)
                            ) {
                                Text(
                                    text = tab.title.take(14),
                                    color = Color.White,
                                    fontSize = 11.sp,
                                    fontWeight = if (isActive) FontWeight.Bold else FontWeight.Normal,
                                    maxLines = 1
                                )
                            }
                        }
                    }

                    Button3D(
                        text = "+",
                        primary = theme.secondary,
                        secondary = theme.primary,
                        onClick = {
                            tabs.add(BrowserTab(title = "Google", url = "https://www.google.com"))
                            activeTabIndex = tabs.lastIndex
                            urlText = tabs[activeTabIndex].url
                        }
                    )
                }

                // 3D Omnibox & Action Bar
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(theme.surface.copy(alpha = 0.9f))
                        .padding(horizontal = 8.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Button3D(
                        text = searchEngine.take(1),
                        primary = theme.surface,
                        secondary = theme.primary,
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
                            focusedBorderColor = theme.accent,
                            unfocusedBorderColor = Color.White.copy(alpha = 0.18f),
                            focusedContainerColor = theme.deep.copy(alpha = 0.85f),
                            unfocusedContainerColor = theme.deep.copy(alpha = 0.85f)
                        ),
                        shape = RoundedCornerShape(18.dp),
                        modifier = Modifier.weight(1f)
                    )

                    Button3D(
                        text = "⚡${defaultConns}x",
                        primary = theme.primary,
                        secondary = theme.secondary,
                        onClick = {
                            activeSection = if (activeSection == DrawerSection.DOWNLOADS) DrawerSection.NONE else DrawerSection.DOWNLOADS
                        }
                    )

                    Button3D(
                        text = "🎨",
                        primary = Color(0xFFEC4899),
                        secondary = Color(0xFFF59E0B),
                        onClick = {
                            activeSection = if (activeSection == DrawerSection.THEME) DrawerSection.NONE else DrawerSection.THEME
                        }
                    )

                    Button3D(
                        text = "↻",
                        primary = Color(0xFF10B981),
                        secondary = Color(0xFF059669),
                        onClick = {
                            activeSection = if (activeSection == DrawerSection.UPDATES) DrawerSection.NONE else DrawerSection.UPDATES
                        }
                    )
                }

                if (isPageLoading && activeSection == DrawerSection.NONE) {
                    LinearProgressIndicator(
                        progress = { (pageProgress.coerceIn(5, 100)) / 100f },
                        color = theme.accent,
                        trackColor = theme.deep,
                        modifier = Modifier.fillMaxWidth().height(3.dp)
                    )
                }

                // Main Content Area
                Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                    activeTab?.let { tab ->
                        AndroidView(
                            factory = { ctx ->
                                WebView(ctx).apply {
                                    settings.javaScriptEnabled = true
                                    settings.domStorageEnabled = true
                                    settings.cacheMode = WebSettings.LOAD_DEFAULT
                                    settings.allowFileAccess = false
                                    settings.allowContentAccess = false
                                    @Suppress("DEPRECATION")
                                    settings.allowFileAccessFromFileURLs = false
                                    @Suppress("DEPRECATION")
                                    settings.allowUniversalAccessFromFileURLs = false
                                    settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                                        settings.safeBrowsingEnabled = true
                                    }

                                    webViewClient = object : WebViewClient() {
                                        override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                                            val next = request?.url?.toString() ?: return true
                                            return !SecurityGuard.isAllowedWebNavigation(next)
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
                            update = { wv ->
                                if (wv.url != tab.url && !isPageLoading) {
                                    // Keep active tab synced
                                }
                            },
                            modifier = Modifier.fillMaxSize()
                        )
                    }

                    if (isPageLoading && activeSection == DrawerSection.NONE) {
                        SkeletonLoaderBox(theme.surface, theme.accent)
                    }

                    // Overlay Drawer Panels
                    when (activeSection) {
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
                            onPickGallery = { galleryLauncher.launch("image/*") },
                            onClearWallpaper = {
                                wallpaperBitmap = null
                                extractedSwatches = emptyList()
                            },
                            onToggleAutoPalette = { applyImagePalette = it },
                            onSelectSwatch = { col ->
                                theme = theme.copy(primary = col, accent = col)
                            }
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
