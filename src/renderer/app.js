const tabsContainer = document.getElementById('tabs-container');
const btnNewTab = document.getElementById('btn-new-tab');
const btnBack = document.getElementById('btn-back');
const btnForward = document.getElementById('btn-forward');
const btnReload = document.getElementById('btn-reload');
const btnHome = document.getElementById('btn-home');
const omniboxForm = document.getElementById('omnibox-form');
const urlInput = document.getElementById('url-input');
const selectSearchEngine = document.getElementById('select-search-engine');
const securityIcon = document.getElementById('security-icon');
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
const turboBtnLabel = document.getElementById('turbo-btn-label');
const turboBadge = document.getElementById('turbo-badge');
const downloadsDrawer = document.getElementById('downloads-drawer');
const btnCloseDrawer = document.getElementById('btn-close-drawer');
const directDownloadForm = document.getElementById('direct-download-form');
const directUrlInput = document.getElementById('direct-url-input');
const btnPasteUrl = document.getElementById('btn-paste-url');
const directUrlError = document.getElementById('direct-url-error');
const selectConnections = document.getElementById('select-connections');
const btnClearDone = document.getElementById('btn-clear-done');
const saveFolderText = document.getElementById('save-folder-text');
const btnChooseFolder = document.getElementById('btn-choose-folder');
const downloadsList = document.getElementById('downloads-list');

let currentTabsState = { activeTabId: null, tabs: [] };
let currentBookmarks = [];
let currentDownloadsState = {
  downloads: [],
  activeCount: 0,
  totalSpeedBps: 0,
  defaultConnections: 6,
  downloadDir: '',
};
let isBookmarksVisible = true;
let isFindVisible = false;
let isDrawerOpen = false;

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

function syncLayout() {
  const topInset = 88 + (isFindVisible ? 36 : 0) + (isBookmarksVisible ? 30 : 0);
  const rightInset = isDrawerOpen ? 430 : 0;
  downloadsDrawer.style.top = `${topInset}px`;
  window.pkbrowser.setLayout({ topInset, rightInset });
}

function setDrawerOpen(open) {
  isDrawerOpen = Boolean(open);
  downloadsDrawer.classList.toggle('hidden', !isDrawerOpen);
  syncLayout();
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

function renderTabs(state) {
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

    const isHttps = activeTab.url.startsWith('https://');
    securityIcon.textContent = isHttps ? '🔒' : '🌐';
    securityIcon.classList.toggle('secure', isHttps);
    updateBookmarkStar(activeTab.url);
  }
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

  downloadsList.textContent = '';
  if (!state.downloads || state.downloads.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-downloads';

    const icon = document.createElement('div');
    icon.className = 'big-bolt';
    icon.textContent = '⚡';
    empty.appendChild(icon);

    const p1 = document.createElement('p');
    p1.textContent = 'No downloads yet. Click any download link on a website or paste a file URL above.';
    empty.appendChild(p1);

    const p2 = document.createElement('p');
    p2.style.marginTop = '8px';
    p2.style.fontSize = '11.5px';
    p2.textContent = `PKBrowser automatically splits supported files across ${state.defaultConnections} parallel connections.`;
    empty.appendChild(p2);

    downloadsList.appendChild(empty);
    return;
  }

  for (const dl of state.downloads) {
    const card = document.createElement('div');
    card.className = 'dl-card';

    const top = document.createElement('div');
    top.className = 'dl-top';

    const name = document.createElement('div');
    name.className = 'dl-name';
    name.textContent = dl.filename || 'download';
    name.title = dl.url;
    top.appendChild(name);

    const tag = document.createElement('span');
    if (dl.status === 'completed') {
      tag.className = 'dl-tag done';
      tag.textContent = dl.segmentCount > 1 ? `Done (${dl.segmentCount}x)` : 'Completed';
    } else if (dl.status === 'error') {
      tag.className = 'dl-tag err';
      tag.textContent = 'Error';
    } else if (dl.supportsRanges && dl.segmentCount > 1) {
      tag.className = 'dl-tag turbo';
      tag.textContent = `${dl.segmentCount}x Parallel`;
    } else if (dl.status === 'probing') {
      tag.className = 'dl-tag turbo';
      tag.textContent = 'Probing...';
    } else {
      tag.className = 'dl-tag single';
      tag.textContent = '1x Stream';
    }
    top.appendChild(tag);

    if (dl.isExecutable) {
      const warnTag = document.createElement('span');
      warnTag.className = 'dl-tag warn';
      warnTag.textContent = 'EXE';
      warnTag.title = 'Executable file — verify source before running';
      top.appendChild(warnTag);
    }

    card.appendChild(top);

    const stats = document.createElement('div');
    stats.className = 'dl-stats';

    const sizeSpan = document.createElement('span');
    const pct = dl.totalBytes ? `${Math.round((dl.progress || 0) * 100)}%` : '--';
    sizeSpan.textContent = `${formatBytes(dl.downloadedBytes)} / ${formatBytes(dl.totalBytes)} (${pct})`;
    stats.appendChild(sizeSpan);

    const speedSpan = document.createElement('span');
    speedSpan.className = 'dl-speed';
    if (dl.status === 'downloading') {
      speedSpan.textContent = `${formatSpeed(dl.speedBps)} • ETA ${formatEta(dl.etaSeconds)}`;
    } else if (dl.status === 'paused') {
      speedSpan.textContent = 'Paused';
    } else if (dl.status === 'completed') {
      speedSpan.textContent = 'Saved';
    } else {
      speedSpan.textContent = dl.status;
    }
    stats.appendChild(speedSpan);
    card.appendChild(stats);

    const track = document.createElement('div');
    track.className = 'dl-progress-track';
    const fill = document.createElement('div');
    fill.className = 'dl-progress-fill';
    fill.style.width = `${Math.round((dl.progress || 0) * 100)}%`;
    track.appendChild(fill);
    card.appendChild(track);

    if (Array.isArray(dl.segments) && dl.segments.length > 1 && dl.status !== 'completed') {
      const grid = document.createElement('div');
      grid.className = 'segments-grid';

      for (const seg of dl.segments) {
        const lane = document.createElement('div');
        lane.className = 'seg-lane';

        const head = document.createElement('div');
        head.className = 'seg-head';

        const label = document.createElement('span');
        label.textContent = `C${seg.index + 1}`;
        head.appendChild(label);

        const segPct = seg.size ? Math.min(100, Math.round((seg.downloaded / seg.size) * 100)) : 0;
        const val = document.createElement('span');
        val.textContent = seg.status === 'done' ? '100%' : `${segPct}%`;
        head.appendChild(val);

        const bg = document.createElement('div');
        bg.className = 'seg-bar-bg';
        const segFill = document.createElement('div');
        segFill.className = `seg-bar-fill${seg.status === 'done' ? ' done' : ''}`;
        segFill.style.width = `${segPct}%`;
        bg.appendChild(segFill);

        lane.appendChild(head);
        lane.appendChild(bg);
        grid.appendChild(lane);
      }
      card.appendChild(grid);
    }

    if (dl.error) {
      const errEl = document.createElement('div');
      errEl.className = 'dl-error-msg';
      errEl.textContent = dl.error;
      card.appendChild(errEl);
    }

    const actions = document.createElement('div');
    actions.className = 'dl-actions';

    if (dl.status === 'downloading' || dl.status === 'probing') {
      const btnPause = document.createElement('button');
      btnPause.className = 'ghost-btn';
      btnPause.textContent = 'Pause';
      btnPause.addEventListener('click', () => window.pkbrowser.pauseDownload(dl.id));
      actions.appendChild(btnPause);
    } else if (dl.status === 'paused' || dl.status === 'error') {
      const btnResume = document.createElement('button');
      btnResume.className = 'ghost-btn';
      btnResume.textContent = dl.status === 'error' ? 'Retry' : 'Resume';
      btnResume.addEventListener('click', () => window.pkbrowser.resumeDownload(dl.id));
      actions.appendChild(btnResume);
    } else if (dl.status === 'completed') {
      const btnOpen = document.createElement('button');
      btnOpen.className = 'ghost-btn';
      btnOpen.textContent = 'Open File';
      btnOpen.addEventListener('click', () => window.pkbrowser.openDownloadedFile(dl.id));
      actions.appendChild(btnOpen);

      const btnFolder = document.createElement('button');
      btnFolder.className = 'ghost-btn';
      btnFolder.textContent = 'Show in Folder';
      btnFolder.addEventListener('click', () => window.pkbrowser.showDownloadedInFolder(dl.id));
      actions.appendChild(btnFolder);
    }

    const btnCancel = document.createElement('button');
    btnCancel.className = 'ghost-btn';
    btnCancel.textContent = dl.status === 'completed' ? 'Remove' : 'Cancel';
    btnCancel.addEventListener('click', () => window.pkbrowser.cancelDownload(dl.id));
    actions.appendChild(btnCancel);

    card.appendChild(actions);
    downloadsList.appendChild(card);
  }
}

// Event listeners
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

findInput.addEventListener('input', () => {
  window.pkbrowser.findInPage(findInput.value, { forward: true, findNext: false });
});
findInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    window.pkbrowser.findInPage(findInput.value, { forward: !e.shiftKey, findNext: true });
  } else if (e.key === 'Escape') {
    setFindVisible(false);
  }
});
btnFindNext.addEventListener('click', () => {
  window.pkbrowser.findInPage(findInput.value, { forward: true, findNext: true });
});
btnFindPrev.addEventListener('click', () => {
  window.pkbrowser.findInPage(findInput.value, { forward: false, findNext: true });
});
btnFindClose.addEventListener('click', () => setFindVisible(false));

omniboxForm.addEventListener('submit', (e) => {
  e.preventDefault();
  window.pkbrowser.navigate(urlInput.value);
  urlInput.blur();
});

urlInput.addEventListener('focus', () => {
  urlInput.select();
});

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

btnDownloads.addEventListener('click', () => setDrawerOpen(!isDrawerOpen));
btnCloseDrawer.addEventListener('click', () => setDrawerOpen(false));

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

// IPC Subscriptions
window.pkbrowser.onTabsUpdated(renderTabs);
window.pkbrowser.onDownloadsUpdated(renderDownloads);
window.pkbrowser.onDownloadStartedToast(() => {
  setDrawerOpen(true);
});

window.pkbrowser.onShortcut((action) => {
  if (action === 'focus-url') {
    urlInput.focus();
    urlInput.select();
  } else if (action === 'toggle-downloads') {
    setDrawerOpen(!isDrawerOpen);
  } else if (action === 'toggle-find') {
    setFindVisible(!isFindVisible);
  }
});

// Initial bootstrap
(async () => {
  const [tabsState, bms, dlState, engine] = await Promise.all([
    window.pkbrowser.getTabsState(),
    window.pkbrowser.getBookmarks(),
    window.pkbrowser.getDownloadsState(),
    window.pkbrowser.getSearchEngine(),
  ]);
  if (engine) selectSearchEngine.value = engine;
  renderBookmarks(bms);
  renderTabs(tabsState);
  renderDownloads(dlState);
  syncLayout();
})();
