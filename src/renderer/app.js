// Elements
const tabsContainer = document.getElementById('tabs-container');
const btnNewTab = document.getElementById('btn-new-tab');
const btnWinMin = document.getElementById('btn-win-min');
const btnWinMax = document.getElementById('btn-win-max');
const btnWinClose = document.getElementById('btn-win-close');
const appVersionPill = document.getElementById('app-version-pill');
const chromeWallpaperLayer = document.getElementById('chrome-wallpaper-layer');

const btnBack = document.getElementById('btn-back');
const btnForward = document.getElementById('btn-forward');
const btnReload = document.getElementById('btn-reload');
const btnHome = document.getElementById('btn-home');
const omniboxForm = document.getElementById('omnibox-form');
const urlInput = document.getElementById('url-input');
const selectSearchEngine = document.getElementById('select-search-engine');
const securityIcon = document.getElementById('security-icon');
const tabLoadBadge = document.getElementById('tab-load-badge');
const btnBookmark = document.getElementById('btn-bookmark');
const btnFind = document.getElementById('btn-find');
const btnBookmarksToggle = document.getElementById('btn-bookmarks-toggle');
const btnDevtools = document.getElementById('btn-devtools');
const bookmarksBar = document.getElementById('bookmarks-bar');

const findBar = document.getElementById('find-bar');
const findInput = document.getElementById('find-input');
const btnFindPrev = document.getElementById('btn-find-prev');
const btnFindNext = document.getElementById('btn-find-next');
const btnFindClose = document.getElementById('btn-find-close');

const btnDownloads = document.getElementById('btn-downloads');
const btnExtensions = document.getElementById('btn-extensions');
const btnTheme = document.getElementById('btn-theme');
const btnUpdates = document.getElementById('btn-updates');
const turboBtnLabel = document.getElementById('turbo-btn-label');
const turboBadge = document.getElementById('turbo-badge');

const studioDrawer = document.getElementById('studio-drawer');
const btnCloseDrawer = document.getElementById('btn-close-drawer');
const drawerTabButtons = Array.from(document.querySelectorAll('.drawer-tab'));
const drawerPanels = {
  downloads: document.getElementById('panel-downloads'),
  extensions: document.getElementById('panel-extensions'),
  theme: document.getElementById('panel-theme'),
  updates: document.getElementById('panel-updates'),
};

// Downloads Panel
const directDownloadForm = document.getElementById('direct-download-form');
const directUrlInput = document.getElementById('direct-url-input');
const btnPasteUrl = document.getElementById('btn-paste-url');
const directUrlError = document.getElementById('direct-url-error');
const selectConnections = document.getElementById('select-connections');
const btnClearDone = document.getElementById('btn-clear-done');
const saveFolderText = document.getElementById('save-folder-text');
const btnChooseFolder = document.getElementById('btn-choose-folder');
const downloadsSkeleton = document.getElementById('downloads-skeleton');
const downloadsList = document.getElementById('downloads-list');
const downloadsPagination = document.getElementById('downloads-pagination');
const btnDlMore = document.getElementById('btn-dl-more');

// Extensions Panel
const btnExtFolder = document.getElementById('btn-ext-folder');
const btnExtArchive = document.getElementById('btn-ext-archive');
const extError = document.getElementById('ext-error');
const extensionsSkeleton = document.getElementById('extensions-skeleton');
const extensionsList = document.getElementById('extensions-list');

// Theme Panel
const themePresetsGrid = document.getElementById('theme-presets-grid');
const btnPickWallpaper = document.getElementById('btn-pick-wallpaper');
const btnClearWallpaper = document.getElementById('btn-clear-wallpaper');
const chkApplyPalette = document.getElementById('chk-apply-palette');
const wallpaperPreviewWrap = document.getElementById('wallpaper-preview-wrap');
const wallpaperPreviewImg = document.getElementById('wallpaper-preview-img');
const extractedSwatches = document.getElementById('extracted-swatches');
const colorPrimary = document.getElementById('color-primary');
const colorSecondary = document.getElementById('color-secondary');
const colorAccent = document.getElementById('color-accent');
const colorSurface = document.getElementById('color-surface');
const rangeDepth3d = document.getElementById('range-depth3d');
const depthVal = document.getElementById('depth-val');

// Updates & Speed Panel
const currentVerBadge = document.getElementById('current-ver-badge');
const btnCheckUpdates = document.getElementById('btn-check-updates');
const updaterSkeleton = document.getElementById('updater-skeleton');
const updaterResult = document.getElementById('updater-result');
const metricRss = document.getElementById('metric-rss');
const metricLoad = document.getElementById('metric-load');
const metricRender = document.getElementById('metric-render');
const metricExt = document.getElementById('metric-ext');
const btnRefreshPerf = document.getElementById('btn-refresh-perf');

const THEME_PRESETS = [
  {
    id: 'cyber-neon',
    name: 'Cyber Neon',
    palette: { primary: '#06b6d4', secondary: '#3b82f6', accent: '#22d3ee', surface: '#11192c', deep: '#080d1a' },
  },
  {
    id: 'sunset-aurora',
    name: 'Sunset Aurora',
    palette: { primary: '#ec4899', secondary: '#f59e0b', accent: '#fb7185', surface: '#221329', deep: '#120919' },
  },
  {
    id: 'emerald-matrix',
    name: 'Emerald 3D',
    palette: { primary: '#10b981', secondary: '#06b6d4', accent: '#34d399', surface: '#0e2221', deep: '#061213' },
  },
  {
    id: 'royal-amethyst',
    name: 'Royal Prism',
    palette: { primary: '#8b5cf6', secondary: '#ec4899', accent: '#c084fc', surface: '#1a1433', deep: '#0d091f' },
  },
  {
    id: 'solar-gold',
    name: 'Solar Gold',
    palette: { primary: '#f59e0b', secondary: '#ef4444', accent: '#fbbf24', surface: '#241a10', deep: '#140d07' },
  },
];

let currentTabsState = { activeTabId: null, tabs: [] };
let currentBookmarks = [];
let currentDownloadsState = {
  downloads: [],
  activeCount: 0,
  totalSpeedBps: 0,
  defaultConnections: 6,
  downloadDir: '',
};
let currentTheme = {
  preset: 'cyber-neon',
  applyImagePalette: true,
  depth3d: 100,
  wallpaperDataUrl: '',
  palette: { ...THEME_PRESETS[0].palette },
};
let isBookmarksVisible = true;
let isFindVisible = false;
let isDrawerOpen = false;
let activePanel = 'downloads';
let dlPageLimit = 15;
let lastUiRenderMs = 0;

// In-memory DOM node map for diffed zero-recreate download updates (stops needless re-renders!)
const dlCardNodes = new Map();

function formatBytes(bytes) {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '?';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[idx]}`;
}

function formatSpeed(bps) {
  if (!bps || bps <= 0) return '0 KB/s';
  return `${formatBytes(bps)}/s`;
}

function formatEta(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '--';
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m < 60) return `${m}m ${s}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

function debounce(fn, delayMs) {
  let timer = null;
  return (...args) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delayMs);
  };
}

function syncLayout() {
  const topInset = 92 + (isFindVisible ? 36 : 0) + (isBookmarksVisible ? 30 : 0);
  const rightInset = isDrawerOpen ? 440 : 0;
  studioDrawer.style.top = `${topInset}px`;
  window.pkbrowser.setLayout({ topInset, rightInset });
}

function openStudioPanel(panelName) {
  if (isDrawerOpen && activePanel === panelName) {
    isDrawerOpen = false;
    studioDrawer.classList.add('hidden');
    syncLayout();
    return;
  }
  activePanel = panelName;
  isDrawerOpen = true;
  studioDrawer.classList.remove('hidden');

  for (const btn of drawerTabButtons) {
    btn.classList.toggle('active', btn.dataset.panel === panelName);
  }
  for (const [key, sec] of Object.entries(drawerPanels)) {
    sec.classList.toggle('hidden', key !== panelName);
  }
  syncLayout();

  if (panelName === 'extensions') loadExtensionsUI();
  if (panelName === 'updates') refreshPerfMetrics();
}

function setFindVisible(visible) {
  isFindVisible = Boolean(visible);
  findBar.classList.toggle('hidden', !isFindVisible);
  syncLayout();
  if (isFindVisible) {
    findInput.focus();
    findInput.select();
  } else {
    window.pkbrowser.stopFindInPage();
  }
}

// Theme & Gallery Color Palette Extraction
function rgbToHex(r, g, b) {
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('')
  );
}

function darkenHex(hex, factor) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) * factor;
  const g = ((n >> 8) & 255) * factor;
  const b = (n & 255) * factor;
  return rgbToHex(r, g, b);
}

function lightenHex(hex, mix = 0.3) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) + (255 - ((n >> 16) & 255)) * mix;
  const g = ((n >> 8) & 255) + (255 - ((n >> 8) & 255)) * mix;
  const b = (n & 255) + (255 - (n & 255)) * mix;
  return rgbToHex(r, g, b);
}

function extractPaletteFromDataUrl(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const size = 48;
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, size, size);
      const { data } = ctx.getImageData(0, 0, size, size);

      const buckets = new Map();
      for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3];
        if (a < 128) continue;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const qr = (r >> 5) << 5;
        const qg = (g >> 5) << 5;
        const qb = (b >> 5) << 5;
        const key = `${qr},${qg},${qb}`;
        const cur = buckets.get(key) || { count: 0, r: 0, g: 0, b: 0 };
        cur.count++;
        cur.r += r;
        cur.g += g;
        cur.b += b;
        buckets.set(key, cur);
      }

      const ranked = [...buckets.values()]
        .map((c) => {
          const avgR = c.r / c.count;
          const avgG = c.g / c.count;
          const avgB = c.b / c.count;
          const max = Math.max(avgR, avgG, avgB);
          const min = Math.min(avgR, avgG, avgB);
          const sat = max === 0 ? 0 : (max - min) / max;
          const score = c.count * (0.4 + sat * 2.2);
          return { hex: rgbToHex(avgR, avgG, avgB), score, sat };
        })
        .sort((a, b) => b.score - a.score);

      const swatches = ranked.slice(0, 5).map((x) => x.hex);
      const primary = swatches[0] || '#06b6d4';
      const secondary = swatches[1] || darkenHex(primary, 0.72);
      const accent = lightenHex(primary, 0.32);
      const surface = darkenHex(swatches[2] || primary, 0.24);
      const deep = darkenHex(surface, 0.55);

      resolve({
        swatches,
        palette: { primary, secondary, accent, surface, deep },
      });
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function applyThemeToDOM(theme) {
  currentTheme = theme;
  const p = theme.palette || THEME_PRESETS[0].palette;
  const root = document.documentElement;
  root.style.setProperty('--primary', p.primary);
  root.style.setProperty('--secondary', p.secondary);
  root.style.setProperty('--accent', p.accent);
  root.style.setProperty('--bg-surface', p.surface);
  root.style.setProperty('--bg-deep', p.deep);
  root.style.setProperty('--bg-elevated', lightenHex(p.surface, 0.08));
  root.style.setProperty('--accent-glow', `${p.accent}59`);
  root.style.setProperty('--depth-scale', String((theme.depth3d || 100) / 100));

  colorPrimary.value = p.primary;
  colorSecondary.value = p.secondary;
  colorAccent.value = p.accent;
  colorSurface.value = p.surface;
  rangeDepth3d.value = String(theme.depth3d || 100);
  depthVal.textContent = `${theme.depth3d || 100}%`;
  chkApplyPalette.checked = theme.applyImagePalette !== false;

  if (theme.wallpaperDataUrl) {
    chromeWallpaperLayer.style.backgroundImage = `url("${theme.wallpaperDataUrl}")`;
    wallpaperPreviewImg.src = theme.wallpaperDataUrl;
    wallpaperPreviewWrap.classList.remove('hidden');
  } else {
    chromeWallpaperLayer.style.backgroundImage = '';
    wallpaperPreviewWrap.classList.add('hidden');
  }
}

function renderThemePresets() {
  themePresetsGrid.textContent = '';
  for (const preset of THEME_PRESETS) {
    const btn = document.createElement('button');
    btn.className = 'btn-3d preset-btn';
    const dot = document.createElement('span');
    dot.className = 'preset-swatch';
    dot.style.background = `linear-gradient(135deg, ${preset.palette.primary}, ${preset.palette.secondary})`;
    const label = document.createElement('span');
    label.textContent = preset.name;
    btn.appendChild(dot);
    btn.appendChild(label);
    btn.addEventListener('click', async () => {
      const next = {
        ...currentTheme,
        preset: preset.id,
        palette: { ...preset.palette },
      };
      applyThemeToDOM(next); // Optimistic UI before disk write!
      await window.pkbrowser.saveThemeState(next);
    });
    themePresetsGrid.appendChild(btn);
  }
}

// Tabs rendering
function renderTabs(state) {
  const t0 = performance.now();
  currentTabsState = state;
  tabsContainer.textContent = '';

  const activeTab = state.tabs.find((t) => t.id === state.activeTabId);

  for (const tab of state.tabs) {
    const el = document.createElement('div');
    el.className = `tab-item${tab.id === state.activeTabId ? ' active' : ''}`;
    el.title = tab.title || 'New Tab';
    el.addEventListener('click', () => window.pkbrowser.switchTab(tab.id));

    if (tab.loading) {
      const sp = document.createElement('span');
      sp.className = 'tab-spinner';
      el.appendChild(sp);
    } else if (tab.favicon) {
      const img = document.createElement('img');
      img.className = 'tab-favicon';
      img.src = tab.favicon;
      img.alt = '';
      img.loading = 'lazy';
      img.addEventListener('error', () => {
        img.style.display = 'none';
      });
      el.appendChild(img);
    }

    const titleSpan = document.createElement('span');
    titleSpan.className = 'tab-title';
    titleSpan.textContent = tab.title || 'New Tab';
    el.appendChild(titleSpan);

    const closeBtn = document.createElement('button');
    closeBtn.className = 'tab-close';
    closeBtn.textContent = '×';
    closeBtn.title = 'Close Tab';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      window.pkbrowser.closeTab(tab.id);
    });
    el.appendChild(closeBtn);

    tabsContainer.appendChild(el);
  }

  if (activeTab) {
    btnBack.disabled = !activeTab.canGoBack;
    btnForward.disabled = !activeTab.canGoForward;
    btnReload.textContent = activeTab.loading ? '✕' : '↻';
    btnReload.title = activeTab.loading ? 'Stop Loading' : 'Reload (Ctrl+R)';

    if (document.activeElement !== urlInput) {
      urlInput.value = activeTab.url || '';
    }

    if (activeTab.loadTimeMs) {
      tabLoadBadge.textContent = `${activeTab.loadTimeMs}ms`;
      tabLoadBadge.classList.remove('hidden');
    } else {
      tabLoadBadge.classList.add('hidden');
    }

    const isHttps = activeTab.url.startsWith('https://');
    securityIcon.textContent = isHttps ? '🔒' : '🌐';
    securityIcon.classList.toggle('secure', isHttps);
    updateBookmarkStar(activeTab.url);
  }
  lastUiRenderMs = Math.round((performance.now() - t0) * 10) / 10;
}

function updateBookmarkStar(activeUrl) {
  const isSaved = Boolean(activeUrl && currentBookmarks.some((b) => b.url === activeUrl));
  btnBookmark.textContent = isSaved ? '★' : '☆';
  btnBookmark.classList.toggle('bookmarked', isSaved);
}

function renderBookmarks(list) {
  currentBookmarks = Array.isArray(list) ? list : [];
  bookmarksBar.textContent = '';

  for (const bm of currentBookmarks) {
    const chip = document.createElement('button');
    chip.className = 'bookmark-chip';
    chip.textContent = bm.title;
    chip.title = bm.url;
    chip.addEventListener('click', () => window.pkbrowser.navigate(bm.url));
    bookmarksBar.appendChild(chip);
  }

  const activeTab = currentTabsState.tabs.find((t) => t.id === currentTabsState.activeTabId);
  updateBookmarkStar(activeTab ? activeTab.url : '');
}

// Diffed Download Card Renderer (prevents needless full-list re-renders & flicker)
function createDownloadCard(dl) {
  const card = document.createElement('div');
  card.className = 'dl-card';

  const top = document.createElement('div');
  top.className = 'dl-top';
  const name = document.createElement('div');
  name.className = 'dl-name';
  top.appendChild(name);

  const tag = document.createElement('span');
  tag.className = 'dl-tag';
  top.appendChild(tag);

  const warnTag = document.createElement('span');
  warnTag.className = 'dl-tag warn hidden';
  warnTag.textContent = 'EXE';
  top.appendChild(warnTag);
  card.appendChild(top);

  const stats = document.createElement('div');
  stats.className = 'dl-stats';
  const sizeSpan = document.createElement('span');
  const speedSpan = document.createElement('span');
  speedSpan.className = 'dl-speed';
  stats.appendChild(sizeSpan);
  stats.appendChild(speedSpan);
  card.appendChild(stats);

  const track = document.createElement('div');
  track.className = 'dl-progress-track';
  const fill = document.createElement('div');
  fill.className = 'dl-progress-fill';
  track.appendChild(fill);
  card.appendChild(track);

  const segGrid = document.createElement('div');
  segGrid.className = 'segments-grid hidden';
  card.appendChild(segGrid);

  const errEl = document.createElement('div');
  errEl.className = 'dl-error-msg hidden';
  card.appendChild(errEl);

  const actions = document.createElement('div');
  actions.className = 'dl-actions';
  card.appendChild(actions);

  const refs = { card, name, tag, warnTag, sizeSpan, speedSpan, fill, segGrid, errEl, actions, lastStatus: '' };
  dlCardNodes.set(dl.id, refs);
  return refs;
}

function updateDownloadCard(refs, dl) {
  refs.name.textContent = dl.filename || 'download';
  refs.name.title = dl.url;
  refs.warnTag.classList.toggle('hidden', !dl.isExecutable);

  if (dl.status === 'completed') {
    refs.tag.className = 'dl-tag done';
    refs.tag.textContent = dl.segmentCount > 1 ? `Done (${dl.segmentCount}x)` : 'Completed';
  } else if (dl.status === 'error') {
    refs.tag.className = 'dl-tag err';
    refs.tag.textContent = 'Error';
  } else if (dl.supportsRanges && dl.segmentCount > 1) {
    refs.tag.className = 'dl-tag turbo';
    refs.tag.textContent = `${dl.segmentCount}x Parallel`;
  } else if (dl.status === 'probing') {
    refs.tag.className = 'dl-tag turbo';
    refs.tag.textContent = 'Probing...';
  } else {
    refs.tag.className = 'dl-tag single';
    refs.tag.textContent = '1x Stream';
  }

  const pct = dl.totalBytes ? `${Math.round((dl.progress || 0) * 100)}%` : '--';
  refs.sizeSpan.textContent = `${formatBytes(dl.downloadedBytes)} / ${formatBytes(dl.totalBytes)} (${pct})`;
  if (dl.status === 'downloading') {
    refs.speedSpan.textContent = `${formatSpeed(dl.speedBps)} • ETA ${formatEta(dl.etaSeconds)}`;
  } else if (dl.status === 'paused') {
    refs.speedSpan.textContent = 'Paused';
  } else if (dl.status === 'completed') {
    refs.speedSpan.textContent = 'Saved';
  } else {
    refs.speedSpan.textContent = dl.status;
  }

  refs.fill.style.width = `${Math.round((dl.progress || 0) * 100)}%`;

  if (Array.isArray(dl.segments) && dl.segments.length > 1 && dl.status !== 'completed') {
    refs.segGrid.classList.remove('hidden');
    if (refs.segGrid.children.length !== dl.segments.length) {
      refs.segGrid.textContent = '';
      for (const seg of dl.segments) {
        const lane = document.createElement('div');
        lane.className = 'seg-lane';
        const head = document.createElement('div');
        head.className = 'seg-head';
        const label = document.createElement('span');
        label.textContent = `C${seg.index + 1}`;
        const val = document.createElement('span');
        head.appendChild(label);
        head.appendChild(val);
        const bg = document.createElement('div');
        bg.className = 'seg-bar-bg';
        const segFill = document.createElement('div');
        segFill.className = 'seg-bar-fill';
        bg.appendChild(segFill);
        lane.appendChild(head);
        lane.appendChild(bg);
        refs.segGrid.appendChild(lane);
      }
    }
    dl.segments.forEach((seg, idx) => {
      const lane = refs.segGrid.children[idx];
      const val = lane.querySelector('.seg-head span:last-child');
      const segFill = lane.querySelector('.seg-bar-fill');
      const segPct = seg.size ? Math.min(100, Math.round((seg.downloaded / seg.size) * 100)) : 0;
      val.textContent = seg.status === 'done' ? '100%' : `${segPct}%`;
      segFill.classList.toggle('done', seg.status === 'done');
      segFill.style.width = `${segPct}%`;
    });
  } else {
    refs.segGrid.classList.add('hidden');
  }

  if (dl.error) {
    refs.errEl.textContent = dl.error;
    refs.errEl.classList.remove('hidden');
  } else {
    refs.errEl.classList.add('hidden');
  }

  if (refs.lastStatus !== dl.status) {
    refs.lastStatus = dl.status;
    refs.actions.textContent = '';

    if (dl.status === 'downloading' || dl.status === 'probing') {
      const btnPause = document.createElement('button');
      btnPause.className = 'btn-3d ghost-3d';
      btnPause.textContent = 'Pause';
      btnPause.addEventListener('click', () => window.pkbrowser.pauseDownload(dl.id));
      refs.actions.appendChild(btnPause);
    } else if (dl.status === 'paused' || dl.status === 'error') {
      const btnResume = document.createElement('button');
      btnResume.className = 'btn-3d ghost-3d';
      btnResume.textContent = dl.status === 'error' ? 'Retry' : 'Resume';
      btnResume.addEventListener('click', () => window.pkbrowser.resumeDownload(dl.id));
      refs.actions.appendChild(btnResume);
    } else if (dl.status === 'completed') {
      const btnOpen = document.createElement('button');
      btnOpen.className = 'btn-3d ghost-3d';
      btnOpen.textContent = 'Open File';
      btnOpen.addEventListener('click', () => window.pkbrowser.openDownloadedFile(dl.id));
      refs.actions.appendChild(btnOpen);

      const btnFolder = document.createElement('button');
      btnFolder.className = 'btn-3d ghost-3d';
      btnFolder.textContent = 'Show in Folder';
      btnFolder.addEventListener('click', () => window.pkbrowser.showDownloadedInFolder(dl.id));
      refs.actions.appendChild(btnFolder);
    }

    const btnCancel = document.createElement('button');
    btnCancel.className = 'btn-3d ghost-3d';
    btnCancel.textContent = dl.status === 'completed' ? 'Remove' : 'Cancel';
    btnCancel.addEventListener('click', () => window.pkbrowser.cancelDownload(dl.id));
    refs.actions.appendChild(btnCancel);
  }
}

function renderDownloads(state) {
  currentDownloadsState = state;
  selectConnections.value = String(state.defaultConnections || 6);
  saveFolderText.textContent = state.downloadDir || '';
  saveFolderText.title = state.downloadDir || '';

  if (state.activeCount > 0) {
    btnDownloads.classList.add('active-downloading');
    turboBadge.classList.remove('hidden');
    turboBadge.textContent = String(state.activeCount);
    turboBtnLabel.textContent = `${formatSpeed(state.totalSpeedBps)} • ${state.defaultConnections}x`;
  } else {
    btnDownloads.classList.remove('active-downloading');
    turboBadge.classList.add('hidden');
    turboBtnLabel.textContent = `Turbo ${state.defaultConnections}x`;
  }

  const all = state.downloads || [];
  const hasProbing = all.some((d) => d.status === 'probing');
  downloadsSkeleton.classList.toggle('hidden', !hasProbing);

  if (all.length === 0) {
    dlCardNodes.clear();
    downloadsList.textContent = '';
    downloadsPagination.classList.add('hidden');

    const empty = document.createElement('div');
    empty.className = 'empty-downloads';
    const icon = document.createElement('div');
    icon.className = 'big-bolt';
    icon.textContent = '⚡';
    empty.appendChild(icon);
    const p1 = document.createElement('p');
    p1.textContent = 'Click any download link on a website or click Paste above to download at 6x parallel speed.';
    empty.appendChild(p1);
    downloadsList.appendChild(empty);
    return;
  }

  const visibleSlice = all.slice(0, dlPageLimit);
  const visibleIds = new Set(visibleSlice.map((d) => d.id));
  for (const [id, refs] of dlCardNodes.entries()) {
    if (!visibleIds.has(id)) {
      refs.card.remove();
      dlCardNodes.delete(id);
    }
  }

  const emptyEl = downloadsList.querySelector('.empty-downloads');
  if (emptyEl) emptyEl.remove();

  visibleSlice.forEach((dl, idx) => {
    let refs = dlCardNodes.get(dl.id);
    if (!refs) {
      refs = createDownloadCard(dl);
    }
    updateDownloadCard(refs, dl);
    if (downloadsList.children[idx] !== refs.card) {
      downloadsList.insertBefore(refs.card, downloadsList.children[idx] || null);
    }
  });

  downloadsPagination.classList.toggle('hidden', all.length <= dlPageLimit);
}

// Extensions UI
async function loadExtensionsUI() {
  extensionsSkeleton.classList.remove('hidden');
  try {
    const list = await window.pkbrowser.listExtensions();
    renderExtensions(list);
  } finally {
    extensionsSkeleton.classList.add('hidden');
  }
}

function renderExtensions(list) {
  extensionsList.textContent = '';
  if (!Array.isArray(list) || list.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-downloads';
    empty.textContent = 'No extensions installed yet. Add an unpacked Chrome extension folder or .zip / .crx file above.';
    extensionsList.appendChild(empty);
    return;
  }

  for (const ext of list) {
    const card = document.createElement('div');
    card.className = 'studio-card';

    const top = document.createElement('div');
    top.className = 'card-head-row';
    const title = document.createElement('strong');
    title.textContent = `${ext.name} (v${ext.version})`;
    const badge = document.createElement('span');
    badge.className = `dl-tag ${ext.enabled ? 'done' : 'single'}`;
    badge.textContent = ext.enabled ? `Active MV${ext.manifestVersion}` : 'Disabled';
    top.appendChild(title);
    top.appendChild(badge);
    card.appendChild(top);

    if (ext.description) {
      const desc = document.createElement('p');
      desc.className = 'panel-hint';
      desc.textContent = ext.description;
      card.appendChild(desc);
    }

    if (ext.error) {
      const errEl = document.createElement('div');
      errEl.className = 'inline-error';
      errEl.textContent = ext.error;
      card.appendChild(errEl);
    }

    const actions = document.createElement('div');
    actions.className = 'dl-actions';
    const btnToggle = document.createElement('button');
    btnToggle.className = 'btn-3d ghost-3d';
    btnToggle.textContent = ext.enabled ? 'Disable' : 'Enable';
    btnToggle.addEventListener('click', async () => {
      const updated = await window.pkbrowser.toggleExtension(ext.id);
      renderExtensions(updated);
    });
    const btnRem = document.createElement('button');
    btnRem.className = 'btn-3d ghost-3d';
    btnRem.textContent = 'Remove';
    btnRem.addEventListener('click', async () => {
      const updated = await window.pkbrowser.removeExtension(ext.id);
      renderExtensions(updated);
    });
    actions.appendChild(btnToggle);
    actions.appendChild(btnRem);
    card.appendChild(actions);

    extensionsList.appendChild(card);
  }
}

async function refreshPerfMetrics() {
  const m = await window.pkbrowser.getPerfMetrics();
  metricRss.textContent = `${m.rssMb} MB`;
  metricLoad.textContent = m.activeTabLoadMs ? `${m.activeTabLoadMs} ms` : '-- ms';
  metricRender.textContent = `${lastUiRenderMs} ms`;
  metricExt.textContent = String(m.extensionsEnabled || 0);
}

// Event Listeners
btnWinMin.addEventListener('click', () => window.pkbrowser.minimizeWindow());
btnWinMax.addEventListener('click', () => window.pkbrowser.toggleMaximizeWindow());
btnWinClose.addEventListener('click', () => window.pkbrowser.closeWindow());

btnNewTab.addEventListener('click', () => window.pkbrowser.createTab());
btnBack.addEventListener('click', () => window.pkbrowser.goBack());
btnForward.addEventListener('click', () => window.pkbrowser.goForward());
btnReload.addEventListener('click', () => window.pkbrowser.reloadOrStop());
btnHome.addEventListener('click', () => window.pkbrowser.goHome());
btnDevtools.addEventListener('click', () => window.pkbrowser.openDevTools());
btnFind.addEventListener('click', () => setFindVisible(!isFindVisible));

selectSearchEngine.addEventListener('change', async () => {
  await window.pkbrowser.setSearchEngine(selectSearchEngine.value);
});

const debouncedFind = debounce((val) => {
  window.pkbrowser.findInPage(val, { forward: true, findNext: false });
}, 280);

findInput.addEventListener('input', () => debouncedFind(findInput.value));
findInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    window.pkbrowser.findInPage(findInput.value, { forward: !e.shiftKey, findNext: true });
  } else if (e.key === 'Escape') {
    setFindVisible(false);
  }
});
btnFindNext.addEventListener('click', () => window.pkbrowser.findInPage(findInput.value, { forward: true, findNext: true }));
btnFindPrev.addEventListener('click', () => window.pkbrowser.findInPage(findInput.value, { forward: false, findNext: true }));
btnFindClose.addEventListener('click', () => setFindVisible(false));

omniboxForm.addEventListener('submit', (e) => {
  e.preventDefault();
  window.pkbrowser.navigate(urlInput.value);
  urlInput.blur();
});

urlInput.addEventListener('focus', () => urlInput.select());

btnBookmark.addEventListener('click', async () => {
  const activeTab = currentTabsState.tabs.find((t) => t.id === currentTabsState.activeTabId);
  if (!activeTab || !activeTab.url) return;
  const updated = await window.pkbrowser.toggleBookmark({
    title: activeTab.title || activeTab.url,
    url: activeTab.url,
  });
  renderBookmarks(updated);
});

btnBookmarksToggle.addEventListener('click', () => {
  isBookmarksVisible = !isBookmarksVisible;
  bookmarksBar.classList.toggle('hidden', !isBookmarksVisible);
  syncLayout();
});

// Studio Drawer triggers
btnDownloads.addEventListener('click', () => openStudioPanel('downloads'));
btnExtensions.addEventListener('click', () => openStudioPanel('extensions'));
btnTheme.addEventListener('click', () => openStudioPanel('theme'));
btnUpdates.addEventListener('click', () => openStudioPanel('updates'));
btnCloseDrawer.addEventListener('click', () => {
  isDrawerOpen = false;
  studioDrawer.classList.add('hidden');
  syncLayout();
});
for (const btn of drawerTabButtons) {
  btn.addEventListener('click', () => {
    isDrawerOpen = false;
    openStudioPanel(btn.dataset.panel);
  });
}

// Downloads Actions
btnPasteUrl.addEventListener('click', async () => {
  directUrlError.classList.add('hidden');
  const clip = await window.pkbrowser.readClipboardUrl();
  if (clip) {
    directUrlInput.value = clip;
    directUrlInput.focus();
  } else {
    directUrlError.textContent = 'Clipboard is empty.';
    directUrlError.classList.remove('hidden');
  }
});

directDownloadForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  directUrlError.classList.add('hidden');
  const url = directUrlInput.value.trim();
  if (!url) return;
  try {
    await window.pkbrowser.startDownloadUrl(url, Number(selectConnections.value));
    directUrlInput.value = '';
  } catch (err) {
    directUrlError.textContent = err?.message || 'Failed to start download';
    directUrlError.classList.remove('hidden');
  }
});

selectConnections.addEventListener('change', async () => {
  await window.pkbrowser.setConnectionsCount(Number(selectConnections.value));
});
btnClearDone.addEventListener('click', () => window.pkbrowser.clearCompletedDownloads());
btnChooseFolder.addEventListener('click', () => window.pkbrowser.chooseDownloadFolder());
btnDlMore.addEventListener('click', () => {
  dlPageLimit += 15;
  renderDownloads(currentDownloadsState);
});

// Extensions Actions
btnExtFolder.addEventListener('click', async () => {
  extError.classList.add('hidden');
  try {
    const list = await window.pkbrowser.installExtensionFolder();
    renderExtensions(list);
  } catch (err) {
    extError.textContent = err?.message || 'Failed to install extension folder';
    extError.classList.remove('hidden');
  }
});

btnExtArchive.addEventListener('click', async () => {
  extError.classList.add('hidden');
  try {
    const list = await window.pkbrowser.installExtensionArchive();
    renderExtensions(list);
  } catch (err) {
    extError.textContent = err?.message || 'Failed to install extension archive';
    extError.classList.remove('hidden');
  }
});

// Theme & Gallery Actions
btnPickWallpaper.addEventListener('click', async () => {
  const picked = await window.pkbrowser.pickGalleryWallpaper();
  if (!picked || !picked.dataUrl) return;

  const next = { ...currentTheme, wallpaperDataUrl: picked.dataUrl };
  const extracted = await extractPaletteFromDataUrl(picked.dataUrl);
  if (extracted) {
    extractedSwatches.textContent = '';
    for (const hex of extracted.swatches) {
      const sw = document.createElement('button');
      sw.className = 'swatch-chip';
      sw.style.background = hex;
      sw.title = `Use ${hex} as Primary`;
      sw.addEventListener('click', async () => {
        const updated = {
          ...currentTheme,
          palette: { ...currentTheme.palette, primary: hex, accent: lightenHex(hex, 0.3) },
        };
        applyThemeToDOM(updated);
        await window.pkbrowser.saveThemeState(updated);
      });
      extractedSwatches.appendChild(sw);
    }
    if (chkApplyPalette.checked) {
      next.preset = 'gallery-custom';
      next.palette = extracted.palette;
    }
  }
  applyThemeToDOM(next);
  await window.pkbrowser.saveThemeState(next);
});

btnClearWallpaper.addEventListener('click', async () => {
  extractedSwatches.textContent = '';
  const updated = await window.pkbrowser.clearGalleryWallpaper();
  applyThemeToDOM(updated);
});

const saveCustomColors = debounce(async () => {
  const next = {
    ...currentTheme,
    preset: 'custom',
    applyImagePalette: chkApplyPalette.checked,
    depth3d: Number(rangeDepth3d.value),
    palette: {
      primary: colorPrimary.value,
      secondary: colorSecondary.value,
      accent: colorAccent.value,
      surface: colorSurface.value,
      deep: darkenHex(colorSurface.value, 0.55),
    },
  };
  applyThemeToDOM(next);
  await window.pkbrowser.saveThemeState(next);
}, 120);

[colorPrimary, colorSecondary, colorAccent, colorSurface, chkApplyPalette, rangeDepth3d].forEach((el) => {
  el.addEventListener('input', () => {
    depthVal.textContent = `${rangeDepth3d.value}%`;
    saveCustomColors();
  });
});

// Updater Actions
btnCheckUpdates.addEventListener('click', async () => {
  updaterSkeleton.classList.remove('hidden');
  updaterResult.classList.add('hidden');
  try {
    const info = await window.pkbrowser.checkForUpdates(true);
    updaterResult.textContent = '';
    updaterResult.classList.remove('hidden');

    if (!info.ok) {
      const p = document.createElement('p');
      p.textContent = `Check failed: ${info.error}`;
      updaterResult.appendChild(p);
      return;
    }

    const head = document.createElement('strong');
    head.textContent = info.hasUpdate
      ? `New Update Available: v${info.latestVersion} (Current: v${info.currentVersion})`
      : `You are on the latest version (v${info.currentVersion})`;
    updaterResult.appendChild(head);

    if (info.notes) {
      const notes = document.createElement('p');
      notes.className = 'panel-hint';
      notes.textContent = info.notes;
      updaterResult.appendChild(notes);
    }

    if (Array.isArray(info.assets) && info.assets.length > 0) {
      for (const asset of info.assets) {
        const btn = document.createElement('button');
        btn.className = 'btn-3d primary-3d';
        btn.textContent = `⚡ 6x Download ${asset.name}`;
        btn.addEventListener('click', async () => {
          await window.pkbrowser.startDownloadUrl(asset.url, Number(selectConnections.value));
          isDrawerOpen = false;
          openStudioPanel('downloads');
        });
        updaterResult.appendChild(btn);
      }
    }

    const openPage = document.createElement('button');
    openPage.className = 'btn-3d ghost-3d';
    openPage.textContent = 'View Release on GitHub';
    openPage.addEventListener('click', () => window.pkbrowser.createTab(info.htmlUrl));
    updaterResult.appendChild(openPage);
  } finally {
    updaterSkeleton.classList.add('hidden');
  }
});

btnRefreshPerf.addEventListener('click', refreshPerfMetrics);

// IPC Subscriptions
window.pkbrowser.onTabsUpdated(renderTabs);
window.pkbrowser.onDownloadsUpdated(renderDownloads);
window.pkbrowser.onDownloadStartedToast(() => {
  isDrawerOpen = false;
  openStudioPanel('downloads');
});
window.pkbrowser.onWindowStateChanged(({ maximized }) => {
  btnWinMax.title = maximized ? 'Restore' : 'Maximize';
});
window.pkbrowser.onShortcut((action) => {
  if (action === 'focus-url') {
    urlInput.focus();
    urlInput.select();
  } else if (action === 'toggle-downloads') {
    openStudioPanel('downloads');
  } else if (action === 'toggle-find') {
    setFindVisible(!isFindVisible);
  }
});

// Bootstrap
(async () => {
  renderThemePresets();
  const [tabsState, bms, dlState, engine, theme, version] = await Promise.all([
    window.pkbrowser.getTabsState(),
    window.pkbrowser.getBookmarks(),
    window.pkbrowser.getDownloadsState(),
    window.pkbrowser.getSearchEngine(),
    window.pkbrowser.getThemeState(),
    window.pkbrowser.getAppVersion(),
  ]);
  if (version) {
    appVersionPill.textContent = `v${version}`;
    currentVerBadge.textContent = `v${version}`;
  }
  if (engine) selectSearchEngine.value = engine;
  if (theme) applyThemeToDOM(theme);
  renderBookmarks(bms);
  renderTabs(tabsState);
  renderDownloads(dlState);
  syncLayout();
})();
