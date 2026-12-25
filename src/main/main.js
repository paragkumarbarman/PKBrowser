const {
  app,
  BrowserWindow,
  WebContentsView,
  ipcMain,
  session,
  dialog,
  shell,
  Menu,
  clipboard,
} = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { DownloadManager } = require('../downloader/DownloadManager');
const { ExtensionManager } = require('../extensions/ExtensionManager');
const {
  MemoryCache,
  DedupeInFlight,
  BoundedTaskQueue,
  fetchHttpsJson,
  compareSemver,
} = require('../perf/PerformanceKit');
const {
  validateHttpUrl,
  isAllowedTabNavigation,
  isDangerousExecutable,
  verifyImageMagicBytes,
  assertPathInsideDir,
  SecurityAuditLog,
} = require('../security/SecurityGuard');

const pkg = require('../../package.json');
const APP_VERSION = pkg.version || '2.0.0';
const GITHUB_RELEASES_API = 'https://api.github.com/repos/paragkumarbarman/PKBrowser/releases/latest';

const CHROME_HTML_PATH = path.join(__dirname, '../renderer/index.html');
const CHROME_URL = pathToFileURL(CHROME_HTML_PATH).toString();
const NEWTAB_URL = pathToFileURL(path.join(__dirname, '../renderer/newtab.html')).toString();

const SEARCH_ENGINES = {
  google: 'https://www.google.com/search?q=',
  duckduckgo: 'https://duckduckgo.com/?q=',
  bing: 'https://www.bing.com/search?q=',
};

const DEFAULT_BOOKMARKS = [
  { title: 'Google', url: 'https://www.google.com' },
  { title: 'YouTube', url: 'https://www.youtube.com' },
  { title: 'GitHub', url: 'https://github.com' },
  { title: 'Ubuntu ISO (Test 6x)', url: 'https://releases.ubuntu.com/' },
  { title: 'Hetzner Speedtest', url: 'https://speed.hetzner.de/' },
];

const DEFAULT_THEME = {
  preset: 'cyber-neon',
  applyImagePalette: true,
  depth3d: 100,
  wallpaperDataUrl: '',
  palette: {
    primary: '#06b6d4',
    secondary: '#3b82f6',
    accent: '#22d3ee',
    surface: '#11192c',
    deep: '#080d1a',
  },
};

const DENIED_PERMISSIONS = new Set([
  'openExternal',
  'usb',
  'hid',
  'serial',
  'bluetooth',
  'midi',
  'midiSysex',
  'idle-detection',
  'clipboard-read',
  'pointerLock',
  'keyboardLock',
  'speaker-selection',
  'window-management',
  'local-fonts',
]);

const PROMPTED_PERMISSIONS = new Set(['media', 'geolocation', 'notifications', 'display-capture']);

let mainWindow = null;
let downloadManager = null;
let extensionManager = null;
let securityLog = null;

const updateCache = new MemoryCache(5 * 60 * 1000, 10);
const inFlightDedupe = new DedupeInFlight();
const backgroundQueue = new BoundedTaskQueue(2);

const tabs = new Map();
const tabOrder = [];
let activeTabId = null;

let layoutState = {
  topInset: 122,
  rightInset: 0,
};

let bookmarks = [...DEFAULT_BOOKMARKS];
let bookmarksFile = null;
let searchEngine = 'google';
let settingsFile = null;
let themeState = { ...DEFAULT_THEME, palette: { ...DEFAULT_THEME.palette } };
let themeFile = null;
let wallpapersDir = null;

function isHexColor(v) {
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
}

function sanitizeThemePayload(input) {
  const safe = {
    preset: typeof input?.preset === 'string' ? input.preset.slice(0, 32) : DEFAULT_THEME.preset,
    applyImagePalette: input?.applyImagePalette !== false,
    depth3d: Math.max(0, Math.min(150, Number(input?.depth3d) || 100)),
    wallpaperDataUrl: '',
    palette: { ...DEFAULT_THEME.palette },
  };

  if (input?.palette && typeof input.palette === 'object') {
    for (const key of ['primary', 'secondary', 'accent', 'surface', 'deep']) {
      if (isHexColor(input.palette[key])) {
        safe.palette[key] = input.palette[key];
      }
    }
  }

  if (
    typeof input?.wallpaperDataUrl === 'string' &&
    /^data:image\/(png|jpeg|webp|avif);base64,[A-Za-z0-9+/=]+$/.test(input.wallpaperDataUrl) &&
    input.wallpaperDataUrl.length < 22 * 1024 * 1024
  ) {
    safe.wallpaperDataUrl = input.wallpaperDataUrl;
  }

  return safe;
}

function isNewTabUrl(url) {
  return !url || url === NEWTAB_URL || url === 'pkbrowser://newtab';
}

function normalizeInputUrl(input) {
  const trimmed = typeof input === 'string' ? input.trim() : '';
  if (!trimmed || trimmed === 'pkbrowser://newtab') {
    return NEWTAB_URL;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (/^(file|javascript|data|vbscript|ms-msdt|search-ms):/i.test(trimmed)) {
    securityLog?.record('blocked_omnibox_scheme', { input: trimmed.slice(0, 120) });
    return NEWTAB_URL;
  }
  if (
    !/\s/.test(trimmed) &&
    (/^localhost(:\d+)?(\/|$)/i.test(trimmed) ||
      /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(:\d+)?(\/|$)/.test(trimmed) ||
      /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/|$)/.test(trimmed))
  ) {
    const scheme =
      /^localhost(:\d+)?(\/|$)/i.test(trimmed) || /^\d{1,3}(\.\d{1,3}){3}/.test(trimmed) ? 'http' : 'https';
    return `${scheme}://${trimmed}`;
  }
  const base = SEARCH_ENGINES[searchEngine] || SEARCH_ENGINES.google;
  return `${base}${encodeURIComponent(trimmed)}`;
}

function isTrustedChromeSender(event) {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (event.sender !== mainWindow.webContents) return false;
  const frameUrl = event.senderFrame?.url || '';
  return frameUrl === CHROME_URL || frameUrl.startsWith(`${CHROME_URL}#`);
}

function assertTrustedChrome(event) {
  if (!isTrustedChromeSender(event)) {
    securityLog?.record('blocked_untrusted_ipc', {
      senderUrl: event.senderFrame?.url || 'unknown',
    });
    throw new Error('Unauthorized IPC origin');
  }
}

async function loadUserState() {
  const userDataDir = app.getPath('userData');
  bookmarksFile = path.join(userDataDir, 'pkbrowser-bookmarks.json');
  settingsFile = path.join(userDataDir, 'pkbrowser-settings.json');
  themeFile = path.join(userDataDir, 'pkbrowser-theme.json');
  wallpapersDir = path.join(userDataDir, 'wallpapers');
  await fsp.mkdir(wallpapersDir, { recursive: true });

  try {
    if (fs.existsSync(bookmarksFile)) {
      const data = JSON.parse(await fsp.readFile(bookmarksFile, 'utf8'));
      if (Array.isArray(data)) {
        bookmarks = data.filter(
          (b) => b && typeof b.url === 'string' && /^https?:\/\//i.test(b.url) && typeof b.title === 'string'
        );
      }
    }
  } catch {
    bookmarks = [...DEFAULT_BOOKMARKS];
  }

  try {
    if (fs.existsSync(settingsFile)) {
      const data = JSON.parse(await fsp.readFile(settingsFile, 'utf8'));
      if (data && typeof data.searchEngine === 'string' && SEARCH_ENGINES[data.searchEngine]) {
        searchEngine = data.searchEngine;
      }
    }
  } catch {
    searchEngine = 'google';
  }

  try {
    if (fs.existsSync(themeFile)) {
      const data = JSON.parse(await fsp.readFile(themeFile, 'utf8'));
      themeState = sanitizeThemePayload(data);
    }
  } catch {
    themeState = sanitizeThemePayload(DEFAULT_THEME);
  }
}

async function saveBookmarks() {
  if (!bookmarksFile) return;
  await fsp.writeFile(bookmarksFile, JSON.stringify(bookmarks, null, 2), 'utf8').catch(() => {});
}

async function saveSettings() {
  if (!settingsFile) return;
  await fsp.writeFile(settingsFile, JSON.stringify({ searchEngine }, null, 2), 'utf8').catch(() => {});
}

async function saveTheme() {
  if (!themeFile) return;
  await fsp.writeFile(themeFile, JSON.stringify(themeState), 'utf8').catch(() => {});
  syncThemeToNewTabViews();
}

function syncThemeToNewTabViews() {
  const safeJson = JSON.stringify(themeState);
  for (const tab of tabs.values()) {
    try {
      const wc = tab.view.webContents;
      if (!wc.isDestroyed() && wc.getURL() === NEWTAB_URL) {
        wc.executeJavaScript(`window.__applyPKTheme && window.__applyPKTheme(${safeJson});`).catch(() => {});
      }
    } catch {
      // ignore
    }
  }
}

function getTabBounds() {
  if (!mainWindow) return { x: 0, y: 122, width: 1200, height: 700 };
  const [contentWidth, contentHeight] = mainWindow.getContentSize();
  const top = Math.max(0, Math.min(420, Number(layoutState.topInset) || 122));
  const right = Math.max(0, Math.min(720, Number(layoutState.rightInset) || 0));
  return {
    x: 0,
    y: top,
    width: Math.max(200, contentWidth - right),
    height: Math.max(150, contentHeight - top),
  };
}

function layoutActiveTab() {
  if (!activeTabId) return;
  const tab = tabs.get(activeTabId);
  if (!tab) return;
  tab.view.setBounds(getTabBounds());
}

function getTabsState() {
  return {
    activeTabId,
    tabs: tabOrder
      .map((id) => tabs.get(id))
      .filter(Boolean)
      .map((t) => ({
        id: t.id,
        title: t.title || 'New Tab',
        url: isNewTabUrl(t.url) ? '' : t.url,
        rawUrl: t.url,
        favicon: t.favicon || '',
        loading: Boolean(t.loading),
        loadTimeMs: t.loadTimeMs || null,
        canGoBack: t.view.webContents.navigationHistory ? t.view.webContents.navigationHistory.canGoBack() : false,
        canGoForward: t.view.webContents.navigationHistory ? t.view.webContents.navigationHistory.canGoForward() : false,
      })),
  };
}

function broadcastTabsState() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('tabs:updated', getTabsState());
  }
}

function handleShortcutInput(_webContents, input) {
  if (input.type !== 'keyDown') return false;
  const ctrl = input.control || input.meta;
  const key = (input.key || '').toLowerCase();

  if (ctrl && key === 't') {
    createTab(NEWTAB_URL);
    return true;
  }
  if (ctrl && key === 'w') {
    if (activeTabId) closeTab(activeTabId);
    return true;
  }
  if (ctrl && key === 'l') {
    mainWindow?.webContents.send('ui:shortcut', 'focus-url');
    return true;
  }
  if (ctrl && key === 'j') {
    mainWindow?.webContents.send('ui:shortcut', 'toggle-downloads');
    return true;
  }
  if (ctrl && key === 'f') {
    mainWindow?.webContents.send('ui:shortcut', 'toggle-find');
    return true;
  }
  if (ctrl && (key === '=' || key === '+')) {
    const tab = tabs.get(activeTabId);
    if (tab) {
      const z = Math.min(3.0, tab.view.webContents.getZoomFactor() + 0.1);
      tab.view.webContents.setZoomFactor(z);
    }
    return true;
  }
  if (ctrl && key === '-') {
    const tab = tabs.get(activeTabId);
    if (tab) {
      const z = Math.max(0.3, tab.view.webContents.getZoomFactor() - 0.1);
      tab.view.webContents.setZoomFactor(z);
    }
    return true;
  }
  if (ctrl && key === '0') {
    const tab = tabs.get(activeTabId);
    tab?.view.webContents.setZoomFactor(1.0);
    return true;
  }
  if ((ctrl && key === 'r') || key === 'f5') {
    const tab = tabs.get(activeTabId);
    tab?.view.webContents.reload();
    return true;
  }
  if (key === 'f12') {
    const tab = tabs.get(activeTabId);
    if (tab) {
      if (tab.view.webContents.isDevToolsOpened()) {
        tab.view.webContents.closeDevTools();
      } else {
        tab.view.webContents.openDevTools({ mode: 'detach' });
      }
    }
    return true;
  }
  return false;
}

function attachContextMenu(tab) {
  const wc = tab.view.webContents;
  wc.on('context-menu', (_event, params) => {
    const template = [
      {
        label: 'Back',
        enabled: wc.navigationHistory?.canGoBack() ?? false,
        click: () => wc.navigationHistory?.goBack(),
      },
      {
        label: 'Forward',
        enabled: wc.navigationHistory?.canGoForward() ?? false,
        click: () => wc.navigationHistory?.goForward(),
      },
      {
        label: 'Reload',
        click: () => wc.reload(),
      },
      { type: 'separator' },
    ];

    if (params.linkURL && /^https?:\/\//i.test(params.linkURL)) {
      template.push({
        label: 'Download with PKBrowser Turbo (6x)',
        click: async () => {
          try {
            const headers = await collectHeadersForUrl(params.linkURL, wc.getURL(), wc.getUserAgent());
            const snap = await downloadManager.addDownload({
              url: params.linkURL,
              headers,
            });
            mainWindow?.webContents.send('downloads:started-toast', snap);
          } catch (err) {
            securityLog?.record('blocked_context_download', { url: params.linkURL, reason: err.message });
          }
        },
      });
      template.push({
        label: 'Open Link in New Tab',
        click: () => createTab(params.linkURL),
      });
      template.push({ type: 'separator' });
    }

    if (params.srcURL && /^https?:\/\//i.test(params.srcURL)) {
      template.push({
        label: 'Download Media with PKBrowser Turbo (6x)',
        click: async () => {
          try {
            const headers = await collectHeadersForUrl(params.srcURL, wc.getURL(), wc.getUserAgent());
            const snap = await downloadManager.addDownload({
              url: params.srcURL,
              headers,
            });
            mainWindow?.webContents.send('downloads:started-toast', snap);
          } catch (err) {
            securityLog?.record('blocked_media_download', { url: params.srcURL, reason: err.message });
          }
        },
      });
      template.push({ type: 'separator' });
    }

    if (params.isEditable) {
      template.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { type: 'separator' });
    } else if (params.selectionText) {
      template.push({ role: 'copy' }, { type: 'separator' });
    }

    template.push({
      label: 'Inspect Element',
      click: () => wc.inspectElement(params.x, params.y),
    });

    const menu = Menu.buildFromTemplate(template);
    menu.popup({ window: mainWindow });
  });
}

function createTab(initialUrl = NEWTAB_URL) {
  const id = crypto.randomUUID();
  const targetUrl = normalizeInputUrl(initialUrl);

  const view = new WebContentsView({
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      experimentalFeatures: false,
      webviewTag: false,
      navigateOnDragDrop: false,
      spellcheck: false,
    },
  });

  const tab = {
    id,
    view,
    title: isNewTabUrl(targetUrl) ? 'New Tab' : targetUrl,
    url: targetUrl,
    favicon: '',
    loading: false,
    loadStartTs: 0,
    loadTimeMs: null,
  };

  tabs.set(id, tab);
  tabOrder.push(id);

  const wc = view.webContents;

  wc.setWindowOpenHandler(({ url }) => {
    if (isAllowedTabNavigation(url, null) && url !== 'about:blank') {
      createTab(url);
    } else if (url && url !== 'about:blank') {
      securityLog?.record('blocked_popup_url', { url: url.slice(0, 200) });
    }
    return { action: 'deny' };
  });

  wc.on('will-navigate', (event, url) => {
    if (!isAllowedTabNavigation(url, NEWTAB_URL)) {
      event.preventDefault();
      securityLog?.record('blocked_navigation', { url: (url || '').slice(0, 200) });
    }
  });

  wc.on('will-redirect', (event, url) => {
    if (!isAllowedTabNavigation(url, NEWTAB_URL)) {
      event.preventDefault();
      securityLog?.record('blocked_redirect', { url: (url || '').slice(0, 200) });
    }
  });

  wc.on('before-input-event', (event, input) => {
    if (handleShortcutInput(wc, input)) {
      event.preventDefault();
    }
  });

  wc.on('did-start-loading', () => {
    tab.loading = true;
    tab.loadStartTs = Date.now();
    broadcastTabsState();
  });

  wc.on('did-stop-loading', () => {
    tab.loading = false;
    if (tab.loadStartTs > 0) {
      tab.loadTimeMs = Date.now() - tab.loadStartTs;
      tab.loadStartTs = 0;
    }
    broadcastTabsState();
  });

  wc.on('did-finish-load', () => {
    if (wc.getURL() === NEWTAB_URL) {
      const safeJson = JSON.stringify(themeState);
      wc.executeJavaScript(`window.__applyPKTheme && window.__applyPKTheme(${safeJson});`).catch(() => {});
    }
  });

  wc.on('page-title-updated', (_e, title) => {
    tab.title = isNewTabUrl(tab.url) ? 'New Tab' : title || tab.url;
    broadcastTabsState();
  });

  wc.on('page-favicon-updated', (_e, favicons) => {
    if (Array.isArray(favicons) && favicons.length > 0 && !isNewTabUrl(tab.url)) {
      const first = favicons.find((f) => typeof f === 'string' && /^https?:\/\//i.test(f));
      if (first) {
        tab.favicon = first;
        broadcastTabsState();
      }
    }
  });

  wc.on('did-navigate', (_e, url) => {
    tab.url = url;
    if (isNewTabUrl(url)) {
      tab.title = 'New Tab';
      tab.favicon = '';
    }
    broadcastTabsState();
  });

  wc.on('did-navigate-in-page', (_e, url) => {
    tab.url = url;
    broadcastTabsState();
  });

  attachContextMenu(tab);

  switchTab(id);
  wc.loadURL(targetUrl).catch(() => {});
  return id;
}

function switchTab(id) {
  const next = tabs.get(id);
  if (!next || !mainWindow) return;

  if (activeTabId && activeTabId !== id) {
    const prev = tabs.get(activeTabId);
    if (prev) {
      try {
        mainWindow.contentView.removeChildView(prev.view);
      } catch {
        // ignore
      }
    }
  }

  activeTabId = id;
  try {
    mainWindow.contentView.addChildView(next.view);
  } catch {
    // already attached
  }
  layoutActiveTab();
  broadcastTabsState();
}

function closeTab(id) {
  const tab = tabs.get(id);
  if (!tab) return;

  const idx = tabOrder.indexOf(id);
  tabOrder.splice(idx, 1);
  tabs.delete(id);

  try {
    mainWindow?.contentView.removeChildView(tab.view);
  } catch {
    // ignore
  }
  try {
    tab.view.webContents.close();
  } catch {
    // ignore
  }

  if (tabOrder.length === 0) {
    createTab(NEWTAB_URL);
    return;
  }

  if (activeTabId === id) {
    const nextIdx = Math.min(idx, tabOrder.length - 1);
    activeTabId = null;
    switchTab(tabOrder[nextIdx]);
  } else {
    broadcastTabsState();
  }
}

async function collectHeadersForUrl(url, refererUrl, userAgent) {
  const headers = {};
  if (userAgent) headers['User-Agent'] = userAgent;
  if (refererUrl && /^https?:\/\//i.test(refererUrl)) {
    headers.Referer = refererUrl;
  }
  try {
    const cookies = await session.defaultSession.cookies.get({ url });
    if (cookies && cookies.length > 0) {
      headers.Cookie = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    }
  } catch {
    // ignore cookie errors
  }
  return headers;
}

function setupSessionSecurity() {
  const ses = session.defaultSession;

  if (typeof ses.setWebRTCIPHandlingPolicy === 'function') {
    ses.setWebRTCIPHandlingPolicy('default_public_interface_only');
  }

  // Block browser subresource SSRF to metadata endpoints & public-to-localhost probes
  ses.webRequest.onBeforeRequest((details, callback) => {
    try {
      const u = new URL(details.url);
      const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
      if (h === '169.254.169.254' || h === 'metadata.google.internal' || h === '100.100.100.200') {
        securityLog?.record('blocked_subresource_metadata', { url: details.url.slice(0, 160) });
        callback({ cancel: true });
        return;
      }
    } catch {
      // ignore non-standard schemes handled elsewhere
    }
    callback({ cancel: false });
  });

  ses.setPermissionCheckHandler((_webContents, permission) => {
    if (permission === 'fullscreen') return true;
    if (DENIED_PERMISSIONS.has(permission)) return false;
    return false;
  });

  ses.setPermissionRequestHandler(async (webContents, permission, callback) => {
    if (permission === 'fullscreen') {
      callback(true);
      return;
    }

    if (DENIED_PERMISSIONS.has(permission) || !PROMPTED_PERMISSIONS.has(permission)) {
      securityLog?.record('denied_permission', {
        permission,
        origin: webContents?.getURL()?.slice(0, 120) || 'unknown',
      });
      callback(false);
      return;
    }

    if (!mainWindow || mainWindow.isDestroyed()) {
      callback(false);
      return;
    }

    let originLabel = 'This website';
    try {
      originLabel = new URL(webContents.getURL()).origin;
    } catch {
      // ignore
    }

    const res = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      buttons: ['Deny', 'Allow'],
      defaultId: 0,
      cancelId: 0,
      title: 'PKBrowser Permission Request',
      message: `${originLabel} wants permission for: ${permission}`,
      detail: 'Only allow if you trust this site.',
    });
    callback(res.response === 1);
  });
}

function setupDownloadInterception() {
  session.defaultSession.on('will-download', async (event, item, webContents) => {
    const url = item.getURL();
    if (!/^https?:\/\//i.test(url)) {
      return;
    }

    event.preventDefault();
    const filename = item.getFilename();
    const referer = webContents && !webContents.isDestroyed() ? webContents.getURL() : '';
    const userAgent = webContents && !webContents.isDestroyed() ? webContents.getUserAgent() : '';

    try {
      validateHttpUrl(url);
      const headers = await collectHeadersForUrl(url, referer, userAgent);
      const snapshot = await downloadManager.addDownload({
        url,
        filename,
        headers,
      });

      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('downloads:started-toast', snapshot);
      }
    } catch (err) {
      securityLog?.record('blocked_download', { url: url.slice(0, 200), reason: err.message });
    }
  });
}

function registerIpcHandlers() {
  // Custom 3D Window Controls
  ipcMain.handle('window:minimize', (e) => {
    assertTrustedChrome(e);
    mainWindow?.minimize();
  });

  ipcMain.handle('window:maximize-toggle', (e) => {
    assertTrustedChrome(e);
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
    return mainWindow.isMaximized();
  });

  ipcMain.handle('window:close', (e) => {
    assertTrustedChrome(e);
    mainWindow?.close();
  });

  ipcMain.handle('window:is-maximized', (e) => {
    assertTrustedChrome(e);
    return Boolean(mainWindow?.isMaximized());
  });

  ipcMain.handle('app:get-version', (e) => {
    assertTrustedChrome(e);
    return APP_VERSION;
  });

  // Tabs
  ipcMain.handle('tabs:create', (e, url) => {
    assertTrustedChrome(e);
    return createTab(typeof url === 'string' ? url : NEWTAB_URL);
  });

  ipcMain.handle('tabs:close', (e, id) => {
    assertTrustedChrome(e);
    if (typeof id === 'string') closeTab(id);
  });

  ipcMain.handle('tabs:switch', (e, id) => {
    assertTrustedChrome(e);
    if (typeof id === 'string') switchTab(id);
  });

  ipcMain.handle('tabs:navigate', (e, input) => {
    assertTrustedChrome(e);
    const tab = tabs.get(activeTabId);
    if (!tab || typeof input !== 'string') return;
    const url = normalizeInputUrl(input);
    tab.view.webContents.loadURL(url).catch(() => {});
  });

  ipcMain.handle('tabs:back', (e) => {
    assertTrustedChrome(e);
    const tab = tabs.get(activeTabId);
    if (tab?.view.webContents.navigationHistory?.canGoBack()) {
      tab.view.webContents.navigationHistory.goBack();
    }
  });

  ipcMain.handle('tabs:forward', (e) => {
    assertTrustedChrome(e);
    const tab = tabs.get(activeTabId);
    if (tab?.view.webContents.navigationHistory?.canGoForward()) {
      tab.view.webContents.navigationHistory.goForward();
    }
  });

  ipcMain.handle('tabs:reload-or-stop', (e) => {
    assertTrustedChrome(e);
    const tab = tabs.get(activeTabId);
    if (!tab) return;
    if (tab.loading) {
      tab.view.webContents.stop();
    } else {
      tab.view.webContents.reload();
    }
  });

  ipcMain.handle('tabs:home', (e) => {
    assertTrustedChrome(e);
    const tab = tabs.get(activeTabId);
    if (!tab) return;
    tab.view.webContents.loadURL(NEWTAB_URL).catch(() => {});
  });

  ipcMain.handle('tabs:get-state', (e) => {
    assertTrustedChrome(e);
    return getTabsState();
  });

  ipcMain.handle('tabs:devtools', (e) => {
    assertTrustedChrome(e);
    const tab = tabs.get(activeTabId);
    if (!tab) return;
    if (tab.view.webContents.isDevToolsOpened()) {
      tab.view.webContents.closeDevTools();
    } else {
      tab.view.webContents.openDevTools({ mode: 'detach' });
    }
  });

  ipcMain.handle('tabs:find', (e, payload) => {
    assertTrustedChrome(e);
    const tab = tabs.get(activeTabId);
    if (!tab || !payload || typeof payload.query !== 'string') return;
    const q = payload.query.trim();
    if (!q) {
      tab.view.webContents.stopFindInPage('clearSelection');
      return;
    }
    const forward = payload.options?.forward !== false;
    const findNext = Boolean(payload.options?.findNext);
    tab.view.webContents.findInPage(q, { forward, findNext });
  });

  ipcMain.handle('tabs:stop-find', (e) => {
    assertTrustedChrome(e);
    const tab = tabs.get(activeTabId);
    tab?.view.webContents.stopFindInPage('clearSelection');
  });

  ipcMain.handle('settings:get-search-engine', (e) => {
    assertTrustedChrome(e);
    return searchEngine;
  });

  ipcMain.handle('settings:set-search-engine', async (e, engine) => {
    assertTrustedChrome(e);
    if (typeof engine === 'string' && SEARCH_ENGINES[engine]) {
      searchEngine = engine;
      await saveSettings();
    }
    return searchEngine;
  });

  ipcMain.handle('layout:update', (e, layout) => {
    assertTrustedChrome(e);
    layoutState = {
      topInset:
        typeof layout?.topInset === 'number' && Number.isFinite(layout.topInset) ? layout.topInset : layoutState.topInset,
      rightInset:
        typeof layout?.rightInset === 'number' && Number.isFinite(layout.rightInset)
          ? layout.rightInset
          : layoutState.rightInset,
    };
    layoutActiveTab();
  });

  ipcMain.handle('bookmarks:get', (e) => {
    assertTrustedChrome(e);
    return bookmarks;
  });

  ipcMain.handle('bookmarks:toggle', async (e, item) => {
    assertTrustedChrome(e);
    if (!item || typeof item.url !== 'string' || !/^https?:\/\//i.test(item.url)) return bookmarks;
    const existsIdx = bookmarks.findIndex((b) => b.url === item.url);
    if (existsIdx >= 0) {
      bookmarks.splice(existsIdx, 1);
    } else {
      bookmarks.push({
        title: String(item.title || item.url).slice(0, 40),
        url: item.url.slice(0, 2048),
      });
    }
    await saveBookmarks();
    return bookmarks;
  });

  // Downloads
  ipcMain.handle('downloads:get-state', (e) => {
    assertTrustedChrome(e);
    return downloadManager.getState();
  });

  ipcMain.handle('downloads:add', async (e, payload) => {
    assertTrustedChrome(e);
    const url = typeof payload?.url === 'string' ? payload.url.trim() : '';
    const connections = payload?.connections;
    validateHttpUrl(url);
    const headers = await collectHeadersForUrl(url, '', '');
    return downloadManager.addDownload({
      url,
      headers,
      connections,
    });
  });

  ipcMain.handle('downloads:pause', (e, id) => {
    assertTrustedChrome(e);
    if (typeof id !== 'string') return null;
    return downloadManager.pauseDownload(id);
  });

  ipcMain.handle('downloads:resume', (e, id) => {
    assertTrustedChrome(e);
    if (typeof id !== 'string') return null;
    return downloadManager.resumeDownload(id);
  });

  ipcMain.handle('downloads:cancel', (e, id) => {
    assertTrustedChrome(e);
    if (typeof id !== 'string') return false;
    return downloadManager.cancelDownload(id);
  });

  ipcMain.handle('downloads:clear-completed', (e) => {
    assertTrustedChrome(e);
    return downloadManager.clearCompleted();
  });

  ipcMain.handle('downloads:set-connections', (e, count) => {
    assertTrustedChrome(e);
    return downloadManager.setDefaultConnections(count);
  });

  ipcMain.handle('downloads:choose-folder', async (e) => {
    assertTrustedChrome(e);
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose PKBrowser Download Folder',
      defaultPath: downloadManager.downloadDir,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (!res.canceled && res.filePaths && res.filePaths[0]) {
      return downloadManager.setDownloadDir(res.filePaths[0]);
    }
    return downloadManager.downloadDir;
  });

  ipcMain.handle('downloads:open-file', async (e, id) => {
    assertTrustedChrome(e);
    const rec = downloadManager.getDownloadRecord(id);
    if (!rec || !rec.filepath || !fs.existsSync(rec.filepath)) return;

    if (isDangerousExecutable(rec.filepath)) {
      const choice = await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        buttons: ['Cancel', 'Open Anyway'],
        defaultId: 0,
        cancelId: 0,
        title: 'Security Warning — Executable File',
        message: `"${rec.filename}" is an executable/script file.`,
        detail:
          'Running untrusted executables downloaded from the internet can harm your PC. Only proceed if you trust the source.',
      });
      if (choice.response !== 1) {
        securityLog?.record('cancelled_executable_open', { filename: rec.filename });
        return;
      }
    }
    await shell.openPath(rec.filepath);
  });

  ipcMain.handle('downloads:show-in-folder', (e, id) => {
    assertTrustedChrome(e);
    const rec = downloadManager.getDownloadRecord(id);
    if (rec && rec.filepath && fs.existsSync(rec.filepath)) {
      shell.showItemInFolder(rec.filepath);
    }
  });

  ipcMain.handle('clipboard:read-url', (e) => {
    assertTrustedChrome(e);
    const text = (clipboard.readText() || '').trim();
    if (!text) return '';
    return text.slice(0, 4096);
  });

  // Chrome Extensions
  ipcMain.handle('extensions:list', (e) => {
    assertTrustedChrome(e);
    return extensionManager.list();
  });

  ipcMain.handle('extensions:install-folder', async (e) => {
    assertTrustedChrome(e);
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Unpacked Chrome Extension Folder (containing manifest.json)',
      properties: ['openDirectory'],
    });
    if (res.canceled || !res.filePaths?.[0]) return extensionManager.list();
    return backgroundQueue.enqueue(() => extensionManager.installFromFolder(res.filePaths[0]));
  });

  ipcMain.handle('extensions:install-archive', async (e) => {
    assertTrustedChrome(e);
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Chrome Extension (.zip or .crx)',
      filters: [{ name: 'Chrome Extension Package', extensions: ['zip', 'crx'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths?.[0]) return extensionManager.list();
    return backgroundQueue.enqueue(() => extensionManager.installFromArchive(res.filePaths[0]));
  });

  ipcMain.handle('extensions:toggle', (e, id) => {
    assertTrustedChrome(e);
    if (typeof id !== 'string') return extensionManager.list();
    return extensionManager.toggle(id);
  });

  ipcMain.handle('extensions:remove', (e, id) => {
    assertTrustedChrome(e);
    if (typeof id !== 'string') return extensionManager.list();
    return extensionManager.remove(id);
  });

  // Theme & Gallery Wallpaper
  ipcMain.handle('theme:get', (e) => {
    assertTrustedChrome(e);
    return themeState;
  });

  ipcMain.handle('theme:save', async (e, nextTheme) => {
    assertTrustedChrome(e);
    const sanitized = sanitizeThemePayload(nextTheme);
    if (!sanitized.wallpaperDataUrl && nextTheme?.keepWallpaper !== false && themeState.wallpaperDataUrl) {
      sanitized.wallpaperDataUrl = themeState.wallpaperDataUrl;
    }
    themeState = sanitized;
    await saveTheme();
    return themeState;
  });

  ipcMain.handle('theme:pick-wallpaper', async (e) => {
    assertTrustedChrome(e);
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose Wallpaper Image from Gallery',
      filters: [{ name: 'Safe Images (PNG, JPG, WebP, AVIF)', extensions: ['png', 'jpg', 'jpeg', 'webp', 'avif'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths?.[0]) return null;

    return backgroundQueue.enqueue(async () => {
      const srcPath = res.filePaths[0];
      const buf = await fsp.readFile(srcPath);
      const { mime, ext } = verifyImageMagicBytes(buf, path.extname(srcPath));
      const destPath = assertPathInsideDir(wallpapersDir, path.join(wallpapersDir, `gallery-wallpaper${ext}`));
      await fsp.writeFile(destPath, buf);
      const dataUrl = `data:${mime};base64,${buf.toString('base64')}`;
      themeState.wallpaperDataUrl = dataUrl;
      await saveTheme();
      return { dataUrl, sizeBytes: buf.length, mime };
    });
  });

  ipcMain.handle('theme:clear-wallpaper', async (e) => {
    assertTrustedChrome(e);
    themeState.wallpaperDataUrl = '';
    await saveTheme();
    return themeState;
  });

  // In-App GitHub Release Update Checker (cached + deduped + 10s timeout)
  ipcMain.handle('updater:check', async (e, force = false) => {
    assertTrustedChrome(e);
    if (force) updateCache.invalidate('latest');
    const cached = updateCache.get('latest');
    if (cached) return { ...cached, cached: true };

    return inFlightDedupe.run('github-update-check', async () => {
      try {
        const release = await fetchHttpsJson(GITHUB_RELEASES_API, { timeoutMs: 10000 });
        const latestTag = String(release.tag_name || APP_VERSION);
        const hasUpdate = compareSemver(latestTag, APP_VERSION) > 0;
        const assets = Array.isArray(release.assets)
          ? release.assets.map((a) => ({
              name: a.name,
              size: a.size,
              url: a.browser_download_url,
            }))
          : [];
        const payload = {
          ok: true,
          currentVersion: APP_VERSION,
          latestVersion: latestTag.replace(/^v/i, ''),
          latestTag,
          hasUpdate,
          name: release.name || latestTag,
          notes: String(release.body || '').slice(0, 1200),
          htmlUrl: release.html_url || 'https://github.com/paragkumarbarman/PKBrowser/releases',
          assets,
          checkedAt: Date.now(),
        };
        updateCache.set('latest', payload);
        return payload;
      } catch (err) {
        return {
          ok: false,
          currentVersion: APP_VERSION,
          error: err.message || 'Could not reach GitHub updates API',
          checkedAt: Date.now(),
        };
      }
    });
  });

  // Real-User Performance Telemetry
  ipcMain.handle('perf:get-metrics', (e) => {
    assertTrustedChrome(e);
    const activeTab = tabs.get(activeTabId);
    const dlState = downloadManager.getState();
    const mem = process.memoryUsage();
    return {
      appVersion: APP_VERSION,
      rssMb: Math.round(mem.rss / (1024 * 1024)),
      heapUsedMb: Math.round(mem.heapUsed / (1024 * 1024)),
      tabCount: tabs.size,
      activeTabLoadMs: activeTab?.loadTimeMs || null,
      activeDownloads: dlState.activeCount,
      totalSpeedBps: dlState.totalSpeedBps,
      extensionsEnabled: extensionManager.list().filter((x) => x.enabled).length,
    };
  });
}

async function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 920,
    minHeight: 620,
    frame: false,
    show: true,
    title: 'PKBrowser',
    icon: path.join(__dirname, '../../build/icon.png'),
    backgroundColor: '#080d1a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      experimentalFeatures: false,
      webviewTag: false,
      navigateOnDragDrop: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== CHROME_URL) {
      event.preventDefault();
      securityLog?.record('blocked_chrome_navigation', { url: (url || '').slice(0, 200) });
    }
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (handleShortcutInput(mainWindow.webContents, input)) {
      event.preventDefault();
    }
  });

  mainWindow.on('resize', () => {
    layoutActiveTab();
  });

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:state', { maximized: true });
    layoutActiveTab();
  });

  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:state', { maximized: false });
    layoutActiveTab();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadFile(CHROME_HTML_PATH);
  mainWindow.show();
  mainWindow.focus();
  createTab(NEWTAB_URL);

  if (process.argv.includes('--smoke-test')) {
    setTimeout(() => {
      console.log('PKBROWSER_SMOKE_OK', {
        version: APP_VERSION,
        tabs: tabOrder.length,
        activeTabId,
      });
      app.quit();
    }, 1500);
  }
}

app.setName('PKBrowser');
app.setPath('userData', path.join(app.getPath('appData'), 'PKBrowser'));

const gotLock = app.requestSingleInstanceLock();
if (!gotLock && !process.argv.includes('--smoke-test')) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

app.whenReady().then(async () => {
  if (!gotLock && !process.argv.includes('--smoke-test')) return;

  const userDataDir = app.getPath('userData');
  securityLog = new SecurityAuditLog(path.join(userDataDir, 'pkbrowser-security.log'));

  downloadManager = new DownloadManager({
    downloadDir: path.join(app.getPath('downloads'), 'PKBrowser'),
    dataDir: userDataDir,
    allowPrivateNetworks: false,
  });
  await downloadManager.init();
  await loadUserState();

  extensionManager = new ExtensionManager({
    session: session.defaultSession,
    dataDir: userDataDir,
    securityLog,
  });
  await extensionManager.init();

  downloadManager.on('state-changed', (state) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('downloads:updated', state);
    }
  });

  setupSessionSecurity();
  setupDownloadInterception();
  registerIpcHandlers();
  await createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('certificate-error', (event, _webContents, url, error, _cert, callback) => {
  event.preventDefault();
  securityLog?.record('blocked_invalid_tls_cert', { url: (url || '').slice(0, 160), error });
  callback(false);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
