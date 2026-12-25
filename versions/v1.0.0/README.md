<div align="center">
  <img src="./docs/assets/pkbrowser-hero.jpg" alt="PKBrowser Hero Banner" width="100%" />
  <br /><br />
  <img src="./docs/assets/pkbrowser-icon.png" alt="PKBrowser 3D Emblem" width="96" height="96" />
  <h1>⚡ PKBrowser</h1>
  <p><strong>Fast, Privacy-First 3D Web Browser with Multi-Connection Download Acceleration</strong></p>
  <p><em>Browse and search normally on Windows &amp; Android — automatically accelerate file downloads across parallel streams.</em></p>

  <p>
    <a href="https://github.com/paragkumarbarman/PKBrowser/releases/latest">
      <img src="https://img.shields.io/badge/Release-v2.1.0-06b6d4?style=for-the-badge&logo=github&logoColor=white" alt="Release v2.1.0" />
    </a>
    <img src="https://img.shields.io/badge/Windows-Desktop%20App-3b82f6?style=for-the-badge&logo=windows&logoColor=white" alt="Windows Desktop" />
    <img src="https://img.shields.io/badge/Android-Mobile%20APK-10b981?style=for-the-badge&logo=android&logoColor=white" alt="Android Mobile" />
    <img src="https://img.shields.io/badge/Turbo%20Engine-Multi--Stream-8b5cf6?style=for-the-badge&logo=lightning&logoColor=white" alt="Multi-Stream Turbo" />
    <img src="https://img.shields.io/badge/Privacy-Protected-ef4444?style=for-the-badge&logo=shield&logoColor=white" alt="Privacy Protected" />
    <a href="#-license">
      <img src="https://img.shields.io/badge/License-MIT-f59e0b?style=for-the-badge" alt="License MIT" />
    </a>
  </p>

  <p>
    <a href="#-downloads"><strong>Downloads</strong></a> &bull;
    <a href="#-features"><strong>Features</strong></a> &bull;
    <a href="#-how-turbo-downloads-work"><strong>How It Works</strong></a> &bull;
    <a href="#-privacy--safety"><strong>Privacy &amp; Safety</strong></a> &bull;
    <a href="#-keyboard-shortcuts"><strong>Shortcuts</strong></a> &bull;
    <a href="#-getting-started"><strong>Getting Started</strong></a>
  </p>
</div>

---

## 📦 Downloads

| Platform | Package | Target | Notes |
| :--- | :--- | :--- | :--- |
| **Windows Installer** | `PKBrowser-Setup-2.1.0.exe` | Windows 10 / 11 (64-bit) | Guided setup wizard with Desktop &amp; Start Menu shortcuts |
| **Windows Portable** | `PKBrowser-Portable-2.1.0.exe` | Windows 10 / 11 (64-bit) | Single executable, no installation required |
| **Android Mobile** | `PKBrowser-v2.1.0.apk` | Android 8.0+ | Mobile browser with thumb-zone controls &amp; Turbo downloader |

> Download the latest installers from [**GitHub Releases**](https://github.com/paragkumarbarman/PKBrowser/releases/latest) or check inside the app using the **Updates** panel.

---

## ✨ Features

| Category | Windows Desktop | Android Mobile |
| :--- | :--- | :--- |
| **Accelerated Downloads** | Multi-connection segmented downloads (`1x`–`16x` selectable), live per-stream progress bars, Pause / Resume | Multi-threaded segmented downloads (`1x`–`12x`), live per-stream progress bars, Pause / Resume |
| **Everyday Browsing** | Multi-tab browsing, Google / DuckDuckGo / Bing search switcher, Bookmarks Bar, Find in Page (`Ctrl+F`), Zoom | One-handed **Bottom / Top Bar** toggle, Visual Tab Grid, Bookmarks &amp; History, **Private Mode**, Desktop Site toggle |
| **Direct Link Paste** | Auto-captures webpage downloads + **Paste** button (`Ctrl+J`) | Auto-captures webpage downloads + **Paste** clipboard button |
| **3D Look &amp; Gallery Themes** | Custom 3D colorful window controls, built-in presets, **Gallery wallpaper upload with automatic color-palette extraction** | 3D gradient UI controls, built-in presets, **Gallery photo picker with automatic color-palette extraction** |
| **Add-ons &amp; Protection** | Support for standard unpacked &amp; packaged browser extensions | Built-in tracker &amp; unwanted-request shield |
| **Smooth Performance** | Skeleton loading states, smooth progress updates, smart caching, fast search | Skeleton loading states, fluid scrolling, lightweight media &amp; theme rendering |
| **Built-in Updater** | Checks for new releases and downloads installers inside the app | Checks for new releases and downloads APK updates inside the app |

---

## ⚡ How Turbo Downloads Work

```mermaid
flowchart LR
    A[Click Download Link or Paste URL] --> B[Safety & Link Verification]
    B --> C[Check Server Range Support]
    C -->|Supported| D[Split File into Parallel Streams]
    C -->|Not Supported| E[Standard Single-Stream Fallback]
    D --> F[Download Segments Simultaneously]
    F --> G[Assemble & Verify Final File]
```

---

## 🛡 Privacy & Safety

PKBrowser is designed around strict isolation and safe defaults without collecting or transmitting personal browsing telemetry:

- **Strict Origin & Navigation Safety**: Blocks unsafe script/local-file navigation schemes and isolates webpage tabs from desktop privileges.
- **Encrypted Connections**: Enforces modern TLS and rejects invalid or untrusted certificates.
- **Download & File Protection**: Sanitizes downloaded filenames against path traversal or OS-reserved naming hazards, and warns before launching executable files.
- **Private Browsing on Mobile**: Private tabs isolate session storage and prevent screen-capture previews.
- **Safe Media & Add-on Handling**: Validates gallery wallpapers and extension archives before applying or loading them.

---

## ⌨ Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+T` / `Ctrl+W` | New Tab / Close Tab |
| `Ctrl+L` | Focus Address &amp; Search Bar |
| `Ctrl+J` | Toggle Turbo Download Panel |
| `Ctrl+F` | Find in Page |
| `Ctrl++` / `Ctrl+-` / `Ctrl+0` | Zoom In / Out / Reset |
| `F12` | Toggle Developer Tools |

---

## 🚀 Getting Started

```bash
# Run locally from source
npm install
npm test
npm start
```

For packaging, see the scripts defined in `package.json` and the `android/` project directory.

---

## 📄 License

MIT License
