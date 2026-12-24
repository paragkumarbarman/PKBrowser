# PKBrowser ⚡

**PKBrowser** is a security-hardened Chromium desktop web browser (built on Electron 41 + Node.js) featuring a built-in **6x Multi-Connection Segmented Download Accelerator** (IDM-style).

Browse and search the web normally with tabs, bookmarks, find-in-page (`Ctrl+F`), and selectable search engines (Google, DuckDuckGo, Bing) — while any file download (clicked on a webpage or pasted directly into the Turbo Drawer) is automatically split across **6 parallel HTTP/HTTPS byte-range connections** (`1x`–`16x` configurable).

## Key Features
- **Normal Web Browsing & Search**: Multi-tab `WebContentsView` architecture, omnibox search/URL navigation, Google/DuckDuckGo/Bing selector, bookmarks bar, `Ctrl+F` find-in-page, zoom (`Ctrl+`/`-`/`0`), and right-click context menu.
- **6x Multi-Connection Turbo Engine**: Probes `HEAD` + `Range: bytes=0-0`, splits files across 6 simultaneous connections, writes chunks directly to byte offsets, shows live `C1..C6` segment progress bars, and supports **Pause / Resume** (`.pkmeta.json`) plus automatic `1x` fallback for non-Range servers.
- **Paste-Link Turbo Download**: Open **Turbo 6x** (`Ctrl+J`), click **Paste** (or paste any direct `http://`/`https://` file URL), and start a multi-connection download immediately.
- **Security Hardening**:
  - Electron 41.7.1 with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `navigateOnDragDrop: false`, and WebRTC local IP leak protection.
  - Strict IPC origin verification (`senderFrame` lock) and opaque download IDs for file actions + warning prompt before opening executables.
  - Tab navigation allowlist blocking `file://`, `javascript:`, `data:`, and `ms-msdt:` schemes; permission lockdown for USB/HID/Serial/Bluetooth/clipboard-read.
  - Downloader SSRF & DNS-Rebinding guard (DNS pinning, private/loopback/IPv6-mapped & cloud metadata blocking, cross-zone redirect block), CRLF header sanitization, TLS >= 1.2, path-traversal/symlink containment, Unicode RLO stripping, and Windows reserved device name protection (`CON`, `PRN`, `AUX`, `NUL`, `COM1..9`, `LPT1..9`).

## Quick Start

```bash
npm install
npm start
```

Or double-click `Launch-PKBrowser.bat` on Windows.

## Tests

```bash
npm test
```

Runs `test/security.test.js` (SSRF, CRLF, traversal, Windows reserved names, navigation allowlist) and `test/downloader.test.js` (1x vs 6x speedup benchmark, pause/resume integrity, non-Range fallback, 302 redirect + `Content-Disposition` filename).
