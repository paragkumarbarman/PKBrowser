const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pkbrowser', {
  // Custom 3D Window Controls
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('window:maximize-toggle'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  isWindowMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  getAppVersion: () => ipcRenderer.invoke('app:get-version'),

  // Tab management
  createTab: (url) => ipcRenderer.invoke('tabs:create', url),
  closeTab: (id) => ipcRenderer.invoke('tabs:close', id),
  switchTab: (id) => ipcRenderer.invoke('tabs:switch', id),
  navigate: (url) => ipcRenderer.invoke('tabs:navigate', url),
  goBack: () => ipcRenderer.invoke('tabs:back'),
  goForward: () => ipcRenderer.invoke('tabs:forward'),
  reloadOrStop: () => ipcRenderer.invoke('tabs:reload-or-stop'),
  goHome: () => ipcRenderer.invoke('tabs:home'),
  getTabsState: () => ipcRenderer.invoke('tabs:get-state'),
  openDevTools: () => ipcRenderer.invoke('tabs:devtools'),
  findInPage: (query, options) => ipcRenderer.invoke('tabs:find', { query, options }),
  stopFindInPage: () => ipcRenderer.invoke('tabs:stop-find'),

  // Search engine preference
  getSearchEngine: () => ipcRenderer.invoke('settings:get-search-engine'),
  setSearchEngine: (engine) => ipcRenderer.invoke('settings:set-search-engine', engine),

  // Layout sync (so WebContentsView leaves room for side drawer / chrome)
  setLayout: (layout) => ipcRenderer.invoke('layout:update', layout),

  // Bookmarks
  getBookmarks: () => ipcRenderer.invoke('bookmarks:get'),
  toggleBookmark: (item) => ipcRenderer.invoke('bookmarks:toggle', item),

  // Turbo Download Manager (uses opaque download IDs, never raw OS paths from renderer)
  getDownloadsState: () => ipcRenderer.invoke('downloads:get-state'),
  startDownloadUrl: (url, connections) => ipcRenderer.invoke('downloads:add', { url, connections }),
  pauseDownload: (id) => ipcRenderer.invoke('downloads:pause', id),
  resumeDownload: (id) => ipcRenderer.invoke('downloads:resume', id),
  cancelDownload: (id) => ipcRenderer.invoke('downloads:cancel', id),
  clearCompletedDownloads: () => ipcRenderer.invoke('downloads:clear-completed'),
  setConnectionsCount: (count) => ipcRenderer.invoke('downloads:set-connections', count),
  chooseDownloadFolder: () => ipcRenderer.invoke('downloads:choose-folder'),
  openDownloadedFile: (id) => ipcRenderer.invoke('downloads:open-file', id),
  showDownloadedInFolder: (id) => ipcRenderer.invoke('downloads:show-in-folder', id),
  readClipboardUrl: () => ipcRenderer.invoke('clipboard:read-url'),

  // Chrome Extensions Manager
  listExtensions: () => ipcRenderer.invoke('extensions:list'),
  installExtensionFolder: () => ipcRenderer.invoke('extensions:install-folder'),
  installExtensionArchive: () => ipcRenderer.invoke('extensions:install-archive'),
  toggleExtension: (id) => ipcRenderer.invoke('extensions:toggle', id),
  removeExtension: (id) => ipcRenderer.invoke('extensions:remove', id),

  // Theme, Gallery Wallpaper & Extracted Color Palette
  getThemeState: () => ipcRenderer.invoke('theme:get'),
  saveThemeState: (theme) => ipcRenderer.invoke('theme:save', theme),
  pickGalleryWallpaper: () => ipcRenderer.invoke('theme:pick-wallpaper'),
  clearGalleryWallpaper: () => ipcRenderer.invoke('theme:clear-wallpaper'),

  // In-App GitHub Updater & Performance Telemetry
  checkForUpdates: (force) => ipcRenderer.invoke('updater:check', Boolean(force)),
  getPerfMetrics: () => ipcRenderer.invoke('perf:get-metrics'),

  // Events from main process
  onTabsUpdated: (cb) => {
    const handler = (_e, state) => cb(state);
    ipcRenderer.on('tabs:updated', handler);
    return () => ipcRenderer.removeListener('tabs:updated', handler);
  },
  onDownloadsUpdated: (cb) => {
    const handler = (_e, state) => cb(state);
    ipcRenderer.on('downloads:updated', handler);
    return () => ipcRenderer.removeListener('downloads:updated', handler);
  },
  onDownloadStartedToast: (cb) => {
    const handler = (_e, info) => cb(info);
    ipcRenderer.on('downloads:started-toast', handler);
    return () => ipcRenderer.removeListener('downloads:started-toast', handler);
  },
  onWindowStateChanged: (cb) => {
    const handler = (_e, state) => cb(state);
    ipcRenderer.on('window:state', handler);
    return () => ipcRenderer.removeListener('window:state', handler);
  },
  onShortcut: (cb) => {
    const handler = (_e, action) => cb(action);
    ipcRenderer.on('ui:shortcut', handler);
    return () => ipcRenderer.removeListener('ui:shortcut', handler);
  },
});
