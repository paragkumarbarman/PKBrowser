const http = require('http');
const https = require('https');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { EventEmitter } = require('events');
const crypto = require('crypto');
const {
  validateHttpUrl,
  resolveAndPinHost,
  sanitizeHeaders,
  sanitizeFilename,
  assertPathInsideDir,
  isDangerousExecutable,
} = require('../security/SecurityGuard');

const MIN_CHUNK_SIZE = 256 * 1024; // 256 KB minimum per segment
const MAX_CONNECTIONS = 16;
const DEFAULT_CONNECTIONS = 6;
const MAX_REDIRECTS = 10;
const MAX_SEGMENT_RETRIES = 5;
const REQUEST_TIMEOUT_MS = 30000;
const MAX_HEADER_BYTES = 64 * 1024;

const httpAgent = new http.Agent({ keepAlive: true, maxSockets: 64 });
const httpsAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 64,
  minVersion: 'TLSv1.2',
});

function getTransport(urlObj) {
  return urlObj.protocol === 'https:'
    ? { client: https, agent: httpsAgent }
    : { client: http, agent: httpAgent };
}

function parseContentDispositionFilename(headerValue) {
  if (!headerValue || typeof headerValue !== 'string') return null;

  // RFC 5987: filename*=UTF-8''example.zip
  const utf8Match = headerValue.match(/filename\*\s*=\s*(?:UTF-8|utf-8)''([^;\r\n]+)/i);
  if (utf8Match && utf8Match[1]) {
    try {
      return sanitizeFilename(decodeURIComponent(utf8Match[1].trim().replace(/^["']|["']$/g, '')));
    } catch {
      // fall through
    }
  }

  // Standard: filename="example.zip" or filename=example.zip
  const stdMatch = headerValue.match(/filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;\r\n]+)/i);
  const raw = stdMatch && (stdMatch[1] || stdMatch[2]);
  if (raw) {
    return sanitizeFilename(raw.trim().replace(/^["']|["']$/g, ''));
  }
  return null;
}

function filenameFromUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const base = path.posix.basename(u.pathname);
    if (base && base !== '/') {
      return sanitizeFilename(decodeURIComponent(base));
    }
  } catch {
    // ignore
  }
  return 'download.bin';
}

function parseContentRangeTotal(contentRange) {
  if (!contentRange || typeof contentRange !== 'string') return null;
  const match = contentRange.match(/bytes\s+\d+-\d+\/(\d+|\*)/i);
  if (match && match[1] && match[1] !== '*') {
    const total = Number(match[1]);
    return Number.isFinite(total) && total > 0 ? total : null;
  }
  return null;
}

async function singleHttpRequest(rawUrl, method, extraHeaders = {}, options = {}) {
  const urlObj = validateHttpUrl(rawUrl);
  const pin = await resolveAndPinHost(urlObj.hostname, {
    allowPrivateNetworks: Boolean(options.allowPrivateNetworks),
  });

  if (options.originWasPublic && pin.isPrivate) {
    throw new Error('SSRF Guard: Blocked cross-zone redirect from public host to private network');
  }

  const safeExtra = sanitizeHeaders(extraHeaders);
  const { client, agent } = getTransport(urlObj);

  return new Promise((resolve, reject) => {
    const req = client.request(
      urlObj,
      {
        method,
        agent,
        lookup: pin.lookup,
        maxHeaderSize: MAX_HEADER_BYTES,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) PKBrowser/1.0.0 Chrome/145.0.0.0 Safari/537.36',
          Accept: '*/*',
          ...safeExtra,
        },
        timeout: REQUEST_TIMEOUT_MS,
      },
      (res) => {
        resolve({ req, res, urlObj, pin });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Request timeout (${method} ${urlObj.hostname})`));
    });
    req.on('error', reject);
    req.end();
  });
}

async function followRedirectsAndProbe(rawUrl, method, extraHeaders = {}, options = {}, maxRedirects = MAX_REDIRECTS) {
  let currentUrl = validateHttpUrl(rawUrl).toString();
  let originWasPublic = null;
  let lastPin = null;

  for (let i = 0; i <= maxRedirects; i++) {
    const { req, res, pin } = await singleHttpRequest(currentUrl, method, extraHeaders, {
      ...options,
      originWasPublic: originWasPublic === true,
    });
    if (originWasPublic === null) {
      originWasPublic = !pin.isPrivate;
    }
    lastPin = pin;

    const status = res.statusCode || 0;

    if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
      res.resume();
      req.destroy();
      const nextRaw = new URL(res.headers.location, currentUrl).toString();
      currentUrl = validateHttpUrl(nextRaw).toString();
      continue;
    }

    const headers = res.headers;
    res.destroy();
    req.destroy();
    return { finalUrl: currentUrl, statusCode: status, headers, pin: lastPin };
  }
  throw new Error(`Too many redirects (> ${maxRedirects})`);
}

/**
 * Probes a URL to resolve redirects, filename, total byte size, and HTTP Range support.
 */
async function probeUrl(rawUrl, headers = {}, options = {}) {
  validateHttpUrl(rawUrl);

  let headResult = null;
  try {
    headResult = await followRedirectsAndProbe(rawUrl, 'HEAD', headers, options);
  } catch (err) {
    if (/SSRF Guard|Blocked|forbidden/i.test(err.message)) {
      throw err;
    }
    headResult = null;
  }

  let finalUrl = headResult ? headResult.finalUrl : rawUrl;
  let totalBytes = null;
  let acceptRanges = false;
  let filename = null;
  let mimeType = null;
  let pinnedHost = headResult ? headResult.pin : null;

  if (headResult && headResult.statusCode >= 200 && headResult.statusCode < 400) {
    const h = headResult.headers;
    if (h['content-length']) {
      const len = Number(h['content-length']);
      if (Number.isFinite(len) && len >= 0) totalBytes = len;
    }
    if (typeof h['accept-ranges'] === 'string' && h['accept-ranges'].toLowerCase().includes('bytes')) {
      acceptRanges = true;
    }
    filename = parseContentDispositionFilename(h['content-disposition']);
    mimeType = h['content-type'] || null;
  }

  if (!headResult || headResult.statusCode >= 400 || !acceptRanges || totalBytes === null) {
    try {
      const rangeHeaders = { ...headers, Range: 'bytes=0-0' };
      const getResult = await followRedirectsAndProbe(finalUrl, 'GET', rangeHeaders, options);
      finalUrl = getResult.finalUrl;
      pinnedHost = getResult.pin || pinnedHost;
      const h = getResult.headers;

      if (!filename) {
        filename = parseContentDispositionFilename(h['content-disposition']);
      }
      if (!mimeType && h['content-type']) {
        mimeType = h['content-type'];
      }

      if (getResult.statusCode === 206) {
        acceptRanges = true;
        const rangeTotal = parseContentRangeTotal(h['content-range']);
        if (rangeTotal !== null) {
          totalBytes = rangeTotal;
        }
      } else if (getResult.statusCode >= 200 && getResult.statusCode < 300) {
        if (totalBytes === null && h['content-length']) {
          const len = Number(h['content-length']);
          if (Number.isFinite(len) && len >= 0) totalBytes = len;
        }
        acceptRanges = false;
      } else if (getResult.statusCode === 416) {
        acceptRanges = false;
        totalBytes = 0;
      } else if (getResult.statusCode >= 400) {
        throw new Error(`HTTP ${getResult.statusCode} while probing download`);
      }
    } catch (err) {
      if (/SSRF Guard|Blocked|forbidden/i.test(err.message) || !headResult || headResult.statusCode >= 400) {
        throw err;
      }
    }
  }

  return {
    finalUrl,
    totalBytes,
    acceptRanges: Boolean(acceptRanges && totalBytes && totalBytes >= MIN_CHUNK_SIZE),
    filename: filename || filenameFromUrl(finalUrl),
    mimeType,
    pinnedHost,
  };
}

async function ensureUniqueFilePath(targetDir, desiredName) {
  await fsp.mkdir(targetDir, { recursive: true });
  const safeName = sanitizeFilename(desiredName);
  const ext = path.extname(safeName);
  const stem = path.basename(safeName, ext);

  let candidate = assertPathInsideDir(targetDir, path.join(targetDir, safeName));
  let counter = 1;
  while (
    fs.existsSync(candidate) ||
    fs.existsSync(candidate + '.pkdownload')
  ) {
    const nextName = sanitizeFilename(`${stem} (${counter})${ext}`);
    candidate = assertPathInsideDir(targetDir, path.join(targetDir, nextName));
    counter++;
  }
  return candidate;
}

class DownloadTask extends EventEmitter {
  constructor(options) {
    super();
    this.id = options.id || crypto.randomUUID();
    this.url = options.url;
    this.finalUrl = options.finalUrl || options.url;
    this.saveDir = options.saveDir;
    this.allowPrivateNetworks = Boolean(options.allowPrivateNetworks);
    this.filename = options.filename ? sanitizeFilename(options.filename) : filenameFromUrl(options.url);
    this.filepath = options.filepath || null;
    this.tempPath = options.tempPath || null;
    this.metaPath = options.metaPath || null;
    this.headers = sanitizeHeaders(options.headers || {});
    this.requestedConnections = Math.max(
      1,
      Math.min(MAX_CONNECTIONS, Number(options.connections) || DEFAULT_CONNECTIONS)
    );
    this.activeConnectionsCount = 0;
    this.totalBytes = options.totalBytes ?? null;
    this.downloadedBytes = options.downloadedBytes || 0;
    this.supportsRanges = Boolean(options.supportsRanges);
    this.mimeType = options.mimeType || null;
    this.status = options.status || 'queued';
    this.error = options.error || null;
    this.segments = options.segments || [];
    this.speedBps = 0;
    this.etaSeconds = null;
    this.createdAt = options.createdAt || Date.now();
    this.startedAt = options.startedAt || null;
    this.completedAt = options.completedAt || null;
    this.isExecutable = isDangerousExecutable(this.filename);

    this._fileHandle = null;
    this._activeRequests = new Map();
    this._activeWrites = new Set();
    this._aborted = false;
    this._paused = false;
    this._speedTimer = null;
    this._lastSampleTime = Date.now();
    this._lastTotalBytes = 0;
    this._lastSegmentBytes = new Map();
    this._fallbackToSingleInProgress = false;
    this._originWasPublic = null;
  }

  getSnapshot() {
    const progress =
      this.totalBytes && this.totalBytes > 0
        ? Math.min(1, this.downloadedBytes / this.totalBytes)
        : this.status === 'completed'
          ? 1
          : 0;

    return {
      id: this.id,
      url: this.url,
      finalUrl: this.finalUrl,
      filename: this.filename,
      filepath: this.filepath,
      isExecutable: isDangerousExecutable(this.filename),
      requestedConnections: this.requestedConnections,
      activeConnectionsCount: this.segments.filter((s) => s.status === 'downloading').length,
      segmentCount: this.segments.length,
      supportsRanges: this.supportsRanges,
      totalBytes: this.totalBytes,
      downloadedBytes: this.downloadedBytes,
      progress,
      speedBps: this.status === 'downloading' ? Math.round(this.speedBps) : 0,
      etaSeconds: this.status === 'downloading' ? this.etaSeconds : null,
      status: this.status,
      error: this.error,
      createdAt: this.createdAt,
      startedAt: this.startedAt,
      completedAt: this.completedAt,
      segments: this.segments.map((s) => ({
        index: s.index,
        start: s.start,
        end: s.end,
        size: s.end !== null ? s.end - s.start + 1 : null,
        downloaded: s.downloaded,
        speedBps: s.status === 'downloading' ? Math.round(s.speedBps || 0) : 0,
        status: s.status,
        retries: s.retries || 0,
      })),
    };
  }

  _emitProgress(force = false) {
    const now = Date.now();
    if (!force && this._lastEmit && now - this._lastEmit < 160) {
      return;
    }
    this._lastEmit = now;
    this.emit('progress', this.getSnapshot());
  }

  _startSpeedMonitor() {
    this._stopSpeedMonitor();
    this._lastSampleTime = Date.now();
    this._lastTotalBytes = this.downloadedBytes;
    for (const seg of this.segments) {
      this._lastSegmentBytes.set(seg.index, seg.downloaded);
    }

    this._speedTimer = setInterval(() => {
      if (this.status !== 'downloading') return;
      const now = Date.now();
      const dt = Math.max(0.05, (now - this._lastSampleTime) / 1000);

      const deltaTotal = Math.max(0, this.downloadedBytes - this._lastTotalBytes);
      const instantSpeed = deltaTotal / dt;
      this.speedBps = this.speedBps === 0 ? instantSpeed : this.speedBps * 0.45 + instantSpeed * 0.55;
      this._lastTotalBytes = this.downloadedBytes;

      for (const seg of this.segments) {
        const prev = this._lastSegmentBytes.get(seg.index) ?? seg.downloaded;
        const segDelta = Math.max(0, seg.downloaded - prev);
        const segInstant = segDelta / dt;
        seg.speedBps = seg.speedBps === 0 ? segInstant : seg.speedBps * 0.45 + segInstant * 0.55;
        this._lastSegmentBytes.set(seg.index, seg.downloaded);
      }

      if (this.totalBytes && this.speedBps > 10) {
        const remaining = Math.max(0, this.totalBytes - this.downloadedBytes);
        this.etaSeconds = Math.ceil(remaining / this.speedBps);
      } else {
        this.etaSeconds = null;
      }

      this._lastSampleTime = now;
      this._saveMeta().catch(() => {});
      this._emitProgress(true);
    }, 300);
  }

  _stopSpeedMonitor() {
    if (this._speedTimer) {
      clearInterval(this._speedTimer);
      this._speedTimer = null;
    }
  }

  async _saveMeta() {
    if (!this.metaPath || this.status === 'completed' || this.status === 'cancelled') return;
    const data = {
      id: this.id,
      url: this.url,
      finalUrl: this.finalUrl,
      filename: this.filename,
      filepath: this.filepath,
      totalBytes: this.totalBytes,
      supportsRanges: this.supportsRanges,
      requestedConnections: this.requestedConnections,
      segments: this.segments.map((s) => ({
        index: s.index,
        start: s.start,
        end: s.end,
        downloaded: s.downloaded,
        status: s.status === 'downloading' ? 'paused' : s.status,
      })),
    };
    try {
      await fsp.writeFile(this.metaPath, JSON.stringify(data), 'utf8');
    } catch {
      // ignore transient meta write errors
    }
  }

  _buildSegments() {
    if (!this.supportsRanges || !this.totalBytes || this.totalBytes < MIN_CHUNK_SIZE) {
      this.segments = [
        {
          index: 0,
          start: 0,
          end: this.totalBytes ? this.totalBytes - 1 : null,
          downloaded: 0,
          speedBps: 0,
          status: 'pending',
          retries: 0,
        },
      ];
      return;
    }

    const maxPossible = Math.max(1, Math.floor(this.totalBytes / MIN_CHUNK_SIZE));
    const count = Math.min(this.requestedConnections, maxPossible);
    const baseSize = Math.floor(this.totalBytes / count);
    const remainder = this.totalBytes % count;

    const segs = [];
    let cursor = 0;
    for (let i = 0; i < count; i++) {
      const size = baseSize + (i < remainder ? 1 : 0);
      const start = cursor;
      const end = cursor + size - 1;
      segs.push({
        index: i,
        start,
        end,
        downloaded: 0,
        speedBps: 0,
        status: 'pending',
        retries: 0,
      });
      cursor = end + 1;
    }
    this.segments = segs;
  }

  async start() {
    if (this.status === 'downloading' || this.status === 'completed') return;
    this._aborted = false;
    this._paused = false;
    this.error = null;

    try {
      validateHttpUrl(this.url);

      if (!this.filepath) {
        this.status = 'probing';
        this._emitProgress(true);

        const probe = await probeUrl(this.url, this.headers, {
          allowPrivateNetworks: this.allowPrivateNetworks,
        });
        if (this._aborted || this._paused) return;

        this.finalUrl = probe.finalUrl;
        this.totalBytes = probe.totalBytes;
        this.supportsRanges = probe.acceptRanges;
        this.mimeType = probe.mimeType;
        if (probe.pinnedHost) {
          this._originWasPublic = !probe.pinnedHost.isPrivate;
        }

        if (!this.filename || this.filename === 'download' || this.filename === 'download.bin') {
          this.filename = sanitizeFilename(probe.filename);
        } else if (probe.filename && !path.extname(this.filename) && path.extname(probe.filename)) {
          this.filename = sanitizeFilename(probe.filename);
        } else {
          this.filename = sanitizeFilename(this.filename);
        }

        this.isExecutable = isDangerousExecutable(this.filename);
        this.filepath = await ensureUniqueFilePath(this.saveDir, this.filename);
        this.filename = path.basename(this.filepath);
        this.tempPath = assertPathInsideDir(this.saveDir, `${this.filepath}.pkdownload`);
        this.metaPath = assertPathInsideDir(this.saveDir, `${this.filepath}.pkmeta.json`);
        this._buildSegments();
      } else {
        assertPathInsideDir(this.saveDir, this.filepath);
      }

      if (!this.startedAt) this.startedAt = Date.now();
      const fileExists = fs.existsSync(this.tempPath);
      this._fileHandle = await fsp.open(this.tempPath, fileExists ? 'r+' : 'w+');

      if (this.totalBytes === 0) {
        await this._finalize();
        return;
      }

      this.status = 'downloading';
      await this._saveMeta();
      this._startSpeedMonitor();
      this._emitProgress(true);

      const pendingSegments = this.segments.filter((s) => s.status !== 'done');
      await Promise.all(pendingSegments.map((seg) => this._runSegmentWithRetry(seg)));

      if (this._aborted || this._paused || this._fallbackToSingleInProgress) {
        return;
      }

      const allDone = this.segments.every((s) => s.status === 'done');
      if (allDone) {
        await this._finalize();
      }
    } catch (err) {
      if (this._aborted || this._paused) return;
      this.status = 'error';
      this.error = err.message || String(err);
      this._stopSpeedMonitor();
      await this._closeFileHandle();
      await this._saveMeta();
      this._emitProgress(true);
      this.emit('error', this.getSnapshot());
    }
  }

  async _runSegmentWithRetry(seg) {
    while (!this._aborted && !this._paused && !this._fallbackToSingleInProgress) {
      try {
        await this._downloadSegment(seg);
        return;
      } catch (err) {
        if (this._aborted || this._paused || this._fallbackToSingleInProgress) return;
        if (err && err.code === 'PK_NO_RANGE_FALLBACK') {
          return;
        }
        if (err && /SSRF Guard|Blocked|forbidden/i.test(err.message)) {
          seg.status = 'error';
          seg.speedBps = 0;
          throw err;
        }
        seg.retries = (seg.retries || 0) + 1;
        if (seg.retries > MAX_SEGMENT_RETRIES || !this.supportsRanges) {
          seg.status = 'error';
          seg.speedBps = 0;
          throw err;
        }
        seg.status = 'retrying';
        this._emitProgress(true);
        const backoff = Math.min(8000, 500 * Math.pow(2, seg.retries - 1));
        await new Promise((r) => setTimeout(r, backoff));
      }
    }
  }

  _downloadSegment(seg) {
    return new Promise((resolve, reject) => {
      if (this._aborted || this._paused) {
        resolve();
        return;
      }

      if (seg.end !== null && seg.start + seg.downloaded > seg.end) {
        seg.status = 'done';
        seg.speedBps = 0;
        resolve();
        return;
      }

      seg.status = 'downloading';
      const rangeStart = seg.start + seg.downloaded;
      const reqHeaders = {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) PKBrowser/1.0.0 Chrome/145.0.0.0 Safari/537.36',
        Accept: '*/*',
        ...this.headers,
      };

      if (this.supportsRanges && seg.end !== null) {
        reqHeaders.Range = `bytes=${rangeStart}-${seg.end}`;
      }

      const execute = async (targetUrl, redirectCount = 0) => {
        let urlObj;
        let pin;
        try {
          urlObj = validateHttpUrl(targetUrl);
          pin = await resolveAndPinHost(urlObj.hostname, {
            allowPrivateNetworks: this.allowPrivateNetworks,
          });
          if (this._originWasPublic === true && pin.isPrivate) {
            throw new Error('SSRF Guard: Blocked cross-zone redirect to private network');
          }
          if (this._originWasPublic === null) {
            this._originWasPublic = !pin.isPrivate;
          }
        } catch (err) {
          reject(err);
          return;
        }

        const { client, agent } = getTransport(urlObj);
        const req = client.request(
          urlObj,
          {
            method: 'GET',
            agent,
            lookup: pin.lookup,
            maxHeaderSize: MAX_HEADER_BYTES,
            headers: reqHeaders,
            timeout: REQUEST_TIMEOUT_MS,
          },
          (res) => {
            const status = res.statusCode || 0;

            if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
              res.resume();
              if (redirectCount >= MAX_REDIRECTS) {
                reject(new Error('Too many redirects during download'));
                return;
              }
              let nextUrl;
              try {
                nextUrl = validateHttpUrl(new URL(res.headers.location, targetUrl).toString()).toString();
              } catch (uErr) {
                reject(uErr);
                return;
              }
              execute(nextUrl, redirectCount + 1);
              return;
            }

            if (status >= 400) {
              res.resume();
              reject(new Error(`Server responded with HTTP ${status}`));
              return;
            }

            if (this.supportsRanges && this.segments.length > 1 && status === 200) {
              if (seg.index === 0) {
                this._fallbackToSingleConnection(res, req, seg).then(resolve).catch(reject);
              } else {
                res.destroy();
                req.destroy();
                const err = new Error('Server ignored Range header');
                err.code = 'PK_NO_RANGE_FALLBACK';
                reject(err);
              }
              return;
            }

            let writeChain = Promise.resolve();
            let settled = false;

            const finishWithError = (err) => {
              if (settled) return;
              settled = true;
              this._activeRequests.delete(seg.index);
              res.destroy();
              req.destroy();
              reject(err);
            };

            res.on('data', (chunk) => {
              if (this._aborted || this._paused) {
                res.destroy();
                req.destroy();
                return;
              }

              let slice = chunk;
              if (seg.end !== null) {
                const maxAllowed = seg.end - (seg.start + seg.downloaded) + 1;
                if (maxAllowed <= 0) {
                  res.destroy();
                  req.destroy();
                  return;
                }
                if (slice.length > maxAllowed) {
                  slice = slice.subarray(0, maxAllowed);
                }
              }

              const writePos = seg.start + seg.downloaded;
              seg.downloaded += slice.length;
              this.downloadedBytes += slice.length;

              res.pause();
              const writePromise = writeChain.then(async () => {
                if (this._fileHandle && !this._aborted) {
                  await this._fileHandle.write(slice, 0, slice.length, writePos);
                }
              });

              this._activeWrites.add(writePromise);
              writeChain = writePromise
                .then(() => {
                  this._activeWrites.delete(writePromise);
                  if (!this._aborted && !this._paused) {
                    res.resume();
                  }
                })
                .catch((writeErr) => {
                  this._activeWrites.delete(writePromise);
                  finishWithError(writeErr);
                });

              this._emitProgress(false);
            });

            res.on('end', async () => {
              if (settled) return;
              try {
                await writeChain;
              } catch (wErr) {
                finishWithError(wErr);
                return;
              }

              this._activeRequests.delete(seg.index);
              if (this._aborted || this._paused) {
                settled = true;
                resolve();
                return;
              }

              if (seg.end !== null && seg.start + seg.downloaded <= seg.end) {
                settled = true;
                reject(new Error(`Segment ${seg.index} ended prematurely`));
                return;
              }

              seg.status = 'done';
              seg.speedBps = 0;
              settled = true;
              this._emitProgress(true);
              resolve();
            });

            res.on('error', (err) => {
              if (this._aborted || this._paused) {
                settled = true;
                resolve();
                return;
              }
              finishWithError(err);
            });
          }
        );

        this._activeRequests.set(seg.index, req);

        req.on('timeout', () => {
          req.destroy(new Error(`Segment ${seg.index} socket timeout`));
        });

        req.on('error', (err) => {
          this._activeRequests.delete(seg.index);
          if (this._aborted || this._paused) {
            resolve();
            return;
          }
          reject(err);
        });

        req.end();
      };

      execute(this.finalUrl);
    });
  }

  async _fallbackToSingleConnection(res, req, seg0) {
    this._fallbackToSingleInProgress = true;
    for (const [idx, otherReq] of this._activeRequests.entries()) {
      if (idx !== 0) {
        otherReq.destroy();
        this._activeRequests.delete(idx);
      }
    }

    const totalLen = res.headers['content-length'] ? Number(res.headers['content-length']) : this.totalBytes;
    this.supportsRanges = false;
    this.totalBytes = Number.isFinite(totalLen) ? totalLen : null;
    this.downloadedBytes = 0;
    seg0.start = 0;
    seg0.end = this.totalBytes ? this.totalBytes - 1 : null;
    seg0.downloaded = 0;
    seg0.status = 'downloading';
    this.segments = [seg0];

    await Promise.allSettled([...this._activeWrites]);
    if (this._fileHandle) {
      await this._fileHandle.truncate(0);
    }

    this._fallbackToSingleInProgress = false;
    this._emitProgress(true);

    return new Promise((resolve, reject) => {
      let writeChain = Promise.resolve();
      res.on('data', (chunk) => {
        if (this._aborted || this._paused) {
          res.destroy();
          req.destroy();
          return;
        }
        const writePos = seg0.downloaded;
        seg0.downloaded += chunk.length;
        this.downloadedBytes += chunk.length;

        res.pause();
        const wp = writeChain.then(async () => {
          if (this._fileHandle && !this._aborted) {
            await this._fileHandle.write(chunk, 0, chunk.length, writePos);
          }
        });
        this._activeWrites.add(wp);
        writeChain = wp
          .then(() => {
            this._activeWrites.delete(wp);
            if (!this._aborted && !this._paused) res.resume();
          })
          .catch((err) => {
            this._activeWrites.delete(wp);
            reject(err);
          });
        this._emitProgress(false);
      });

      res.on('end', async () => {
        await writeChain;
        this._activeRequests.delete(0);
        if (!this._aborted && !this._paused) {
          seg0.status = 'done';
          seg0.speedBps = 0;
        }
        resolve();
      });

      res.on('error', reject);
    });
  }

  async _closeFileHandle() {
    await Promise.allSettled([...this._activeWrites]);
    if (this._fileHandle) {
      try {
        await this._fileHandle.close();
      } catch {
        // ignore
      }
      this._fileHandle = null;
    }
  }

  async _finalize() {
    if (this.status === 'completed') return;
    this._stopSpeedMonitor();
    await this._closeFileHandle();

    if (this.tempPath && this.filepath && fs.existsSync(this.tempPath)) {
      assertPathInsideDir(this.saveDir, this.filepath);
      await fsp.rename(this.tempPath, this.filepath);
    }
    if (this.metaPath && fs.existsSync(this.metaPath)) {
      await fsp.unlink(this.metaPath).catch(() => {});
    }

    if (this.totalBytes === null) {
      this.totalBytes = this.downloadedBytes;
    }

    this.status = 'completed';
    this.speedBps = 0;
    this.etaSeconds = 0;
    this.completedAt = Date.now();
    this._emitProgress(true);
    this.emit('completed', this.getSnapshot());
  }

  async pause() {
    if (this.status !== 'downloading' && this.status !== 'probing') return;
    this._paused = true;
    this._stopSpeedMonitor();

    for (const req of this._activeRequests.values()) {
      req.destroy();
    }
    this._activeRequests.clear();

    for (const seg of this.segments) {
      if (seg.status === 'downloading' || seg.status === 'retrying') {
        seg.status = 'paused';
        seg.speedBps = 0;
      }
    }

    await this._closeFileHandle();
    this.status = 'paused';
    this.speedBps = 0;
    this.etaSeconds = null;
    await this._saveMeta();
    this._emitProgress(true);
  }

  async resume() {
    if (this.status !== 'paused' && this.status !== 'error') return;
    if (!this.supportsRanges) {
      this.downloadedBytes = 0;
      for (const s of this.segments) {
        s.downloaded = 0;
        s.status = 'pending';
        s.retries = 0;
      }
      if (this.tempPath && fs.existsSync(this.tempPath)) {
        await fsp.truncate(this.tempPath, 0).catch(() => {});
      }
    } else {
      for (const s of this.segments) {
        if (s.status !== 'done') {
          s.status = 'pending';
          s.retries = 0;
        }
      }
    }
    return this.start();
  }

  async cancel() {
    this._aborted = true;
    this._stopSpeedMonitor();

    for (const req of this._activeRequests.values()) {
      req.destroy();
    }
    this._activeRequests.clear();

    await this._closeFileHandle();

    if (this.tempPath && fs.existsSync(this.tempPath)) {
      await fsp.unlink(this.tempPath).catch(() => {});
    }
    if (this.metaPath && fs.existsSync(this.metaPath)) {
      await fsp.unlink(this.metaPath).catch(() => {});
    }

    this.status = 'cancelled';
    this.speedBps = 0;
    this.etaSeconds = null;
    this._emitProgress(true);
    this.emit('cancelled', this.getSnapshot());
  }
}

module.exports = {
  DownloadTask,
  probeUrl,
  ensureUniqueFilePath,
  sanitizeFilename,
  DEFAULT_CONNECTIONS,
  MAX_CONNECTIONS,
};
