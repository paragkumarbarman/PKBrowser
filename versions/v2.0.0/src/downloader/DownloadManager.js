const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { EventEmitter } = require('events');
const { DownloadTask, DEFAULT_CONNECTIONS } = require('./MultiConnectionDownloader');
const { validateHttpUrl, assertPathInsideDir, sanitizeFilename } = require('../security/SecurityGuard');

class DownloadManager extends EventEmitter {
  constructor({ downloadDir, dataDir, allowPrivateNetworks = false }) {
    super();
    this.downloadDir = downloadDir;
    this.dataDir = dataDir;
    this.allowPrivateNetworks = Boolean(allowPrivateNetworks);
    this.historyFile = path.join(dataDir, 'pkbrowser-downloads.json');
    this.defaultConnections = DEFAULT_CONNECTIONS;
    this.tasks = new Map();
    this.history = [];
    this._saveTimer = null;
  }

  async init() {
    await fsp.mkdir(this.downloadDir, { recursive: true });
    await fsp.mkdir(this.dataDir, { recursive: true });

    try {
      if (fs.existsSync(this.historyFile)) {
        const raw = await fsp.readFile(this.historyFile, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.history)) {
          this.history = parsed.history.map((item) => {
            if (item.status === 'downloading' || item.status === 'probing') {
              return { ...item, status: 'paused', speedBps: 0, etaSeconds: null };
            }
            return item;
          });
        }
        if (typeof parsed.defaultConnections === 'number') {
          this.defaultConnections = Math.max(1, Math.min(16, parsed.defaultConnections));
        }
        if (typeof parsed.downloadDir === 'string' && parsed.downloadDir.trim()) {
          this.downloadDir = path.resolve(parsed.downloadDir);
        }
      }
    } catch {
      this.history = [];
    }
  }

  setDefaultConnections(n) {
    const val = Math.max(1, Math.min(16, Number(n) || DEFAULT_CONNECTIONS));
    this.defaultConnections = val;
    this._scheduleSave();
    this.emitUpdate();
    return val;
  }

  setDownloadDir(dirPath) {
    if (dirPath && typeof dirPath === 'string') {
      this.downloadDir = path.resolve(dirPath);
      this._scheduleSave();
      this.emitUpdate();
    }
    return this.downloadDir;
  }

  getDownloadRecord(id) {
    if (!id || typeof id !== 'string') return null;
    const live = this.tasks.get(id);
    if (live) return live.getSnapshot();
    return this.history.find((h) => h.id === id) || null;
  }

  async addDownload({ url, filename, headers = {}, connections }) {
    const validated = validateHttpUrl(url);
    const task = new DownloadTask({
      url: validated.toString(),
      filename,
      headers,
      saveDir: this.downloadDir,
      connections: connections || this.defaultConnections,
      allowPrivateNetworks: this.allowPrivateNetworks,
    });

    this._attachTaskListeners(task);
    this._upsertHistory(task.getSnapshot());
    this.emitUpdate();

    task.start();
    return task.getSnapshot();
  }

  _attachTaskListeners(task) {
    this.tasks.set(task.id, task);

    task.on('progress', (snapshot) => {
      this._upsertHistory(snapshot);
      this.emit('task-update', snapshot);
      this.emitUpdate();
    });
    task.on('completed', (snapshot) => {
      this._upsertHistory(snapshot);
      this._scheduleSave(true);
      this.emit('task-completed', snapshot);
      this.emitUpdate();
    });
    task.on('error', (snapshot) => {
      this._upsertHistory(snapshot);
      this._scheduleSave(true);
      this.emit('task-error', snapshot);
      this.emitUpdate();
    });
    task.on('cancelled', (snapshot) => {
      this._removeHistory(snapshot.id);
      this.tasks.delete(snapshot.id);
      this._scheduleSave(true);
      this.emitUpdate();
    });
  }

  async pauseDownload(id) {
    const task = this.tasks.get(id);
    if (!task) return null;
    await task.pause();
    const snap = task.getSnapshot();
    this._upsertHistory(snap);
    this._scheduleSave(true);
    this.emitUpdate();
    return snap;
  }

  async resumeDownload(id) {
    let task = this.tasks.get(id);
    if (!task) {
      const hist = this.history.find((h) => h.id === id);
      if (!hist || !hist.filepath) return null;
      const safeDir = path.dirname(hist.filepath);
      const safeFile = assertPathInsideDir(safeDir, hist.filepath);
      const metaPath = assertPathInsideDir(safeDir, `${safeFile}.pkmeta.json`);
      if (!fs.existsSync(metaPath)) return null;

      const meta = JSON.parse(await fsp.readFile(metaPath, 'utf8'));
      validateHttpUrl(meta.url);
      const cleanName = sanitizeFilename(meta.filename || path.basename(safeFile));
      const verifiedFilepath = assertPathInsideDir(safeDir, path.join(safeDir, cleanName));
      const downloadedBytes = (meta.segments || []).reduce((acc, s) => acc + Math.max(0, Number(s.downloaded) || 0), 0);

      task = new DownloadTask({
        id: meta.id,
        url: meta.url,
        finalUrl: meta.finalUrl || meta.url,
        saveDir: safeDir,
        filename: cleanName,
        filepath: verifiedFilepath,
        tempPath: assertPathInsideDir(safeDir, `${verifiedFilepath}.pkdownload`),
        metaPath,
        totalBytes: meta.totalBytes,
        downloadedBytes,
        supportsRanges: Boolean(meta.supportsRanges),
        connections: meta.requestedConnections || this.defaultConnections,
        allowPrivateNetworks: this.allowPrivateNetworks,
        segments: (meta.segments || []).map((s) => ({
          index: Number(s.index) || 0,
          start: Number(s.start) || 0,
          end: s.end === null ? null : Number(s.end),
          downloaded: Math.max(0, Number(s.downloaded) || 0),
          status: s.status === 'done' ? 'done' : 'paused',
          speedBps: 0,
          retries: 0,
        })),
        status: 'paused',
      });
      this._attachTaskListeners(task);
    }

    task.resume();
    return task.getSnapshot();
  }

  async cancelDownload(id) {
    const task = this.tasks.get(id);
    if (task) {
      await task.cancel();
      return true;
    }
    this._removeHistory(id);
    this._scheduleSave(true);
    this.emitUpdate();
    return true;
  }

  async clearCompleted() {
    for (const [id, task] of this.tasks.entries()) {
      if (task.status === 'completed' || task.status === 'error' || task.status === 'cancelled') {
        this.tasks.delete(id);
      }
    }
    this.history = this.history.filter(
      (item) => item.status === 'downloading' || item.status === 'paused' || item.status === 'probing'
    );
    await this._saveNow();
    this.emitUpdate();
  }

  _upsertHistory(snapshot) {
    const idx = this.history.findIndex((h) => h.id === snapshot.id);
    if (idx >= 0) {
      this.history[idx] = snapshot;
    } else {
      this.history.unshift(snapshot);
    }
  }

  _removeHistory(id) {
    this.history = this.history.filter((h) => h.id !== id);
  }

  getState() {
    let totalSpeedBps = 0;
    let activeCount = 0;

    const items = this.history.map((h) => {
      const live = this.tasks.get(h.id);
      const snap = live ? live.getSnapshot() : h;
      if (snap.status === 'downloading' || snap.status === 'probing') {
        activeCount++;
        totalSpeedBps += snap.speedBps || 0;
      }
      return snap;
    });

    return {
      downloads: items,
      activeCount,
      totalSpeedBps,
      defaultConnections: this.defaultConnections,
      downloadDir: this.downloadDir,
    };
  }

  emitUpdate() {
    this.emit('state-changed', this.getState());
  }

  _scheduleSave(immediate = false) {
    if (immediate) {
      if (this._saveTimer) clearTimeout(this._saveTimer);
      this._saveNow().catch(() => {});
      return;
    }
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      this._saveNow().catch(() => {});
    }, 1000);
  }

  async _saveNow() {
    const payload = {
      defaultConnections: this.defaultConnections,
      downloadDir: this.downloadDir,
      history: this.history.slice(0, 100),
    };
    await fsp.writeFile(this.historyFile, JSON.stringify(payload, null, 2), 'utf8');
  }
}

module.exports = { DownloadManager };
