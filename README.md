<div align="center">
  <img src="./docs/assets/pkbrowser-hero.jpg" alt="PKBrowser Hero Banner" width="100%" />
  <br /><br />
  <img src="./docs/assets/pkbrowser-icon.png" alt="PKBrowser 3D Emblem" width="96" height="96" />
  <h1>⚡ PKBrowser</h1>
  <p><strong>Security-Hardened 3D Web Browser + 6x Multi-Connection Segmented Download Accelerator</strong></p>
  <p><em>Browse &amp; search normally on Windows &amp; Android — automatically accelerate every download across 6 parallel streams.</em></p>

  <p>
    <a href="https://github.com/paragkumarbarman/PKBrowser/releases/latest">
      <img src="https://img.shields.io/badge/Release-v2.1.0-06b6d4?style=for-the-badge&logo=github&logoColor=white" alt="Release v2.1.0" />
    </a>
    <img src="https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-3b82f6?style=for-the-badge&logo=windows&logoColor=white" alt="Windows 10/11" />
    <img src="https://img.shields.io/badge/Android-8.0%2B%20APK-10b981?style=for-the-badge&logo=android&logoColor=white" alt="Android 8.0+" />
    <img src="https://img.shields.io/badge/Download%20Engine-6x%20Turbo%20Range-8b5cf6?style=for-the-badge&logo=lightning&logoColor=white" alt="6x Turbo" />
    <img src="https://img.shields.io/badge/Security-Hardened%202026-ef4444?style=for-the-badge&logo=shield&logoColor=white" alt="Security Hardened" />
    <a href="#license">
      <img src="https://img.shields.io/badge/License-MIT-f59e0b?style=for-the-badge" alt="License MIT" />
    </a>
  </p>

  <p>
    <a href="#-downloads"><strong>Download EXE / APK</strong></a> &bull;
    <a href="#-architecture"><strong>Architecture</strong></a> &bull;
    <a href="#-features"><strong>Features</strong></a> &bull;
    <a href="#-security-hardening-20002026"><strong>Security Matrix</strong></a> &bull;
    <a href="#-build-from-source"><strong>Build Locally</strong></a>
  </p>
</div>

---

## 📦 Downloads

| Platform | Package | Target | Notes |
| :--- | :--- | :--- | :--- |
| **Windows Installer** | `PKBrowser-Setup-2.1.0.exe` | Windows 10 / 11 (x64) | Guided Next → Next NSIS Installer + Desktop Shortcut |
| **Windows Portable** | `PKBrowser-Portable-2.1.0.exe` | Windows 10 / 11 (x64) | Zero-install single executable |
| **Android Mobile** | `PKBrowser-v2.1.0.apk` | Android 8.0+ (API 26+) | Native Jetpack Compose + WebView + 6x Downloader |

> Grab binaries from [**GitHub Releases**](https://github.com/paragkumarbarman/PKBrowser/releases/latest) or check inside the app via **Updates**!

---

## ✨ Features

| Category | Desktop (Electron 41) | Android Mobile (Compose + WebView) |
| :--- | :--- | :--- |
| **6x Multi-Connection Engine** | `HEAD` + `Range: bytes=0-0` probe, **1x–16x** parallel streams, `C1..C6` segment bars, Pause/Resume (`.pkmeta.json`) | Multi-threaded `RandomAccessFile` **1x–12x** segmented engine, live `C1..C6` progress bars, Pause/Resume |
| **Browsing & Search** | Multi-tab `WebContentsView`, Google / DuckDuckGo / Bing selector, Bookmarks Bar, `Ctrl+F` Find-in-Page, Zoom | Thumb-zone **Bottom/Top Bar**, Visual Tab Grid, Bookmarks & History, **Private Incognito** (`FLAG_SECURE`), Desktop Site toggle |
| **Paste-Link Download** | Auto-intercepts webpage downloads + **Paste** button (`Ctrl+J`) | Auto-intercepts downloads + **Paste** clipboard button in Turbo sheet |
| **3D UI & Gallery Palette** | Custom 3D glossy orb window buttons, 5 presets, **Gallery image upload + Canvas color palette extraction** | 3D gradient raised buttons, 5 presets, **Zero-permission Photo Picker + Bitmap color palette extraction** |
| **Extensions & Shield** | Unpacked Chrome Extensions + `.zip`/`.crx` packages (Zip-Slip & Zip-Bomb guarded) | Built-in **Ad/Tracker & LAN SSRF Shield** (`shouldInterceptRequest`) |
| **Speed & Performance** | Skeleton loaders, diffed DOM rendering, paginated list, `MemoryCache`, request dedupe, 10s timeouts, `br`/`gzip`, telemetry | Skeleton loading shimmer, hardware-accelerated Compose, `LazyColumn`/`LazyVerticalGrid`, 5-min cached updater |
| **In-App Updater** | Checks GitHub Releases API & downloads new `.exe` at 6x | Checks GitHub Releases API & downloads new `.apk` at 6x |

---

## 🏗 Architecture

```mermaid
flowchart LR
    A[User Clicks Download or Pastes URL] --> B[SecurityGuard: URL, SSRF, DNS Pinning]
    B --> C[Probe HEAD + Range: bytes=0-0]
    C -->|Accept-Ranges: bytes| D[Split into 6 Byte Segments C1..C6]
    C -->|No Range Support| E[Automatic 1x Stream Fallback]
    D --> F[6 Parallel Keep-Alive Connections]
    F --> G[Positional Offset Disk Writes .pkdownload]
    G --> H[Atomic Rename + Executable Warning]
```

---

## 🛡 Security Hardening (2000–2026)

| Threat Vector | Defense Implemented in PKBrowser |
| :--- | :--- |
| **SSRF & DNS Rebinding** | DNS resolution pinned once (`resolveAndPinHost` / `InetAddress.getAllByName`); blocks `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.169.254`, IPv6-mapped (`::ffff:127.0.0.1`), and cross-zone public→private redirects. |
| **Electron IPC & Sandbox Escapes** | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webviewTag: false`, `navigateOnDragDrop: false`, strict CSP (no `'unsafe-inline'` scripts), and `senderFrame` origin check on every IPC handler. |
| **Android WebView & Tapjacking** | `allowFileAccess=false`, `allowContentAccess=false`, zero `@JavascriptInterface`, `onReceivedSslError` cancels invalid certs, `filterTouchesWhenObscured=true` (anti-Tapjacking), and `FLAG_SECURE` on Incognito tabs. |
| **CRLF / Header Smuggling** | Strips `\r`, `\n`, `\0` and forbids overriding `Host`, `Transfer-Encoding`, `Content-Length`; enforces `TLSv1.2+`. |
| **Path Traversal & Windows Device Bugs** | Blocks `../`, Unicode RLO (`\u202E`), trailing dots, and prefixes Windows reserved names (`CON`, `PRN`, `AUX`, `NUL`, `COM1..9`, `LPT1..9` — CVE-2025-27210); verifies `realpathSync` / `canonicalFile` containment. |
| **Extension & Gallery Upload Attacks** | ZIP/CRX extractor blocks Zip-Slip (`../`) & Zip-Bombs (`> 80 MB` / `> 800` files); gallery wallpaper uploader verifies PNG/JPG/WebP/AVIF magic bytes. |

---

## ⌨ Desktop Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+T` / `Ctrl+W` | New Tab / Close Tab |
| `Ctrl+L` | Focus Omnibox Search / URL |
| `Ctrl+J` | Toggle Turbo 6x Download Drawer |
| `Ctrl+F` | Find in Page (Debounced) |
| `Ctrl++` / `Ctrl+-` / `Ctrl+0` | Zoom In / Out / Reset |
| `F12` | Toggle Developer Tools |

---

## 🛠 Build From Source

```bash
# Desktop (Electron 41 + NSIS Installer)
npm install
npm test
npm start
npm run build:win
```

```bash
# Android APK (Kotlin + Jetpack Compose)
cd android
./gradlew testDebugUnitTest assembleDebug
```

---

## 📄 License

MIT License — Built by **PARAG KUMAR BARMAN**.
