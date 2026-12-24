# PKBrowser ⚡ v2.0.0

**PKBrowser** is a security-hardened, 3D-styled desktop & Android web browser featuring a built-in **6x Multi-Connection Segmented Download Accelerator** (IDM-style), Chrome extension support, gallery-driven theme & color-palette extraction, and an in-app GitHub update checker.

## Highlights (v2.0.0)
- **Windows Next-Next Installer & Portable EXE**: Built via `electron-builder` (`PKBrowser-Setup-2.0.0.exe`, `PKBrowser-Portable-2.0.0.exe`). Requires Windows 10 / 11+ (x64) for Electron 41 Chromium security runtime.
- **Native Android APK**: Built with Jetpack Compose + Material 3 + hardened `WebView` + 6-thread segmented downloader (`PKBrowser-v2.0.0.apk`, Android 8.0 / API 26+).
- **3D Colorful Realistic UI & Custom Window Controls**: Frameless custom 3D glossy orb Minimize / Maximize / Close controls, raised neon tabs, and tactile buttons.
- **Gallery Wallpaper + Auto Color Pattern**: Upload any PNG/JPG/WebP/AVIF from your gallery (magic-byte verified) to automatically extract its dominant color palette and apply it across the browser UI.
- **Chrome Extensions Support**: Load unpacked Chrome extensions or `.zip`/`.crx` packages with Zip-Slip and Zip-Bomb protection.
- **Normal Browsing & Search + 6x Turbo Downloads**: Google / DuckDuckGo / Bing selector, `Ctrl+F` debounced Find-in-Page, bookmarks, **Paste** link button (`Ctrl+J`), and live `C1..C6` segment progress bars.
- **Performance & Security Hardening**: Skeleton loading screens, diffed DOM rendering, paginated downloads, TTL memory caching, request deduplication, 10s API timeouts, Brotli/Gzip decompression, SSRF/DNS-rebinding pinning, CRLF header sanitization, Windows reserved device name protection, and strict CSP.
- **In-App Update Checker**: Checks GitHub Releases API (`paragkumarbarman/PKBrowser`) and downloads updates via 6x Turbo.

## Quick Start

```bash
npm install
npm start
npm test
npm run build:win
```

### Android APK Build
```bash
cd android
./gradlew testDebugUnitTest assembleDebug
```
