const https = require('https');
const zlib = require('zlib');

/**
 * In-memory TTL hot-data cache (prevents redundant disk/network reads).
 */
class MemoryCache {
  constructor(defaultTtlMs = 60000, maxEntries = 200) {
    this.defaultTtlMs = defaultTtlMs;
    this.maxEntries = maxEntries;
    this.store = new Map();
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    // Refresh LRU order
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key, value, ttlMs = this.defaultTtlMs) {
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) this.store.delete(oldestKey);
    }
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
    });
  }

  invalidate(key) {
    this.store.delete(key);
  }
}

/**
 * Deduplicates identical in-flight async calls so slow network/API checks never pile up.
 */
class DedupeInFlight {
  constructor() {
    this.pending = new Map();
  }

  run(key, fn) {
    if (this.pending.has(key)) {
      return this.pending.get(key);
    }
    const promise = Promise.resolve()
      .then(fn)
      .finally(() => {
        this.pending.delete(key);
      });
    this.pending.set(key, promise);
    return promise;
  }
}

/**
 * Bounded async queue for heavy background tasks (extension unpacking, image validation).
 */
class BoundedTaskQueue {
  constructor(concurrency = 2) {
    this.concurrency = Math.max(1, concurrency);
    this.running = 0;
    this.queue = [];
  }

  enqueue(fn) {
    return new Promise((resolve, reject) => {
      this.queue.push({ fn, resolve, reject });
      this._drain();
    });
  }

  _drain() {
    while (this.running < this.concurrency && this.queue.length > 0) {
      const job = this.queue.shift();
      this.running++;
      Promise.resolve()
        .then(job.fn)
        .then(job.resolve, job.reject)
        .finally(() => {
          this.running--;
          this._drain();
        });
    }
  }
}

/**
 * Fetches HTTPS JSON with strict timeout, TLS 1.2+, and Brotli/Gzip/Deflate decompression.
 */
function fetchHttpsJson(url, { timeoutMs = 10000, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: 'GET',
        minVersion: 'TLSv1.2',
        headers: {
          'User-Agent': 'PKBrowser-Updater/2.0',
          Accept: 'application/vnd.github+json',
          'Accept-Encoding': 'br, gzip, deflate',
          ...headers,
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        let totalLen = 0;
        const maxLen = 2 * 1024 * 1024; // 2 MB cap

        res.on('data', (chunk) => {
          totalLen += chunk.length;
          if (totalLen > maxLen) {
            res.destroy(new Error('Response exceeded 2 MB safety limit'));
            return;
          }
          chunks.push(chunk);
        });

        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          const enc = (res.headers['content-encoding'] || '').toLowerCase();

          const finish = (err, decoded) => {
            if (err) {
              reject(err);
              return;
            }
            const text = decoded.toString('utf8');
            if ((res.statusCode || 0) >= 400) {
              reject(new Error(`HTTP ${res.statusCode}`));
              return;
            }
            try {
              resolve(JSON.parse(text));
            } catch {
              reject(new Error('Invalid JSON response'));
            }
          };

          if (enc === 'br') {
            zlib.brotliDecompress(buf, finish);
          } else if (enc === 'gzip') {
            zlib.gunzip(buf, finish);
          } else if (enc === 'deflate') {
            zlib.inflate(buf, finish);
          } else {
            finish(null, buf);
          }
        });

        res.on('error', reject);
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`API request timed out after ${timeoutMs}ms`));
    });
    req.on('error', reject);
    req.end();
  });
}

function compareSemver(a, b) {
  const parse = (v) =>
    String(v || '0.0.0')
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

module.exports = {
  MemoryCache,
  DedupeInFlight,
  BoundedTaskQueue,
  fetchHttpsJson,
  compareSemver,
};
