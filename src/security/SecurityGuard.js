const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const net = require('net');
const dns = require('dns');

const MAX_URL_LENGTH = 4096;
const MAX_FILENAME_LENGTH = 180;

// Windows MS-DOS reserved device names (case-insensitive, with or without extensions)
const WINDOWS_RESERVED_NAMES = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

// Unicode Bidi / Right-to-Left Override chars used in filename spoofing attacks
const BIDI_CONTROL_REGEX = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

// Valid HTTP header token characters (RFC 9110)
const HEADER_NAME_REGEX = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

// Hop-by-hop or smuggling-sensitive headers callers may never override
const FORBIDDEN_EXTRA_HEADERS = new Set([
  'host',
  'content-length',
  'transfer-encoding',
  'connection',
  'keep-alive',
  'proxy-connection',
  'te',
  'trailer',
  'upgrade',
]);

// Cloud metadata endpoints are ALWAYS blocked (even in local testing modes)
const ALWAYS_BLOCKED_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata.goog',
  'metadata.azure.internal',
  '100.100.100.200',
  'fd00:ec2::254',
]);

const DANGEROUS_EXECUTABLE_EXTS = new Set([
  '.exe', '.msi', '.msp', '.bat', '.cmd', '.ps1', '.psm1', '.vbs', '.vbe',
  '.js', '.jse', '.wsf', '.wsh', '.scr', '.hta', '.jar', '.com', '.pif',
  '.cpl', '.reg', '.lnk', '.dll', '.sys', '.drv', '.vb', '.inf',
]);

function hasControlChars(str) {
  return /[\x00-\x1f\x7f]/.test(str);
}

function ipv4ToInt(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    return null;
  }
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function inCidr4(ipInt, baseStr, prefixLen) {
  const baseInt = ipv4ToInt(baseStr);
  if (baseInt === null || ipInt === null) return false;
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

function isMetadataIp(ip) {
  const normalized = (ip || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (normalized === '169.254.169.254' || normalized === '100.100.100.200' || normalized === 'fd00:ec2::254') {
    return true;
  }
  if (normalized.startsWith('::ffff:')) {
    const mapped = normalized.slice(7);
    if (mapped === '169.254.169.254' || mapped === 'a9fe:a9fe') return true;
  }
  return false;
}

function isPrivateOrReservedIp(rawIp) {
  if (!rawIp || typeof rawIp !== 'string') return true;
  let ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) ip = ip.slice(0, zoneIdx);

  const version = net.isIP(ip);
  if (version === 4) {
    const n = ipv4ToInt(ip);
    if (n === null) return true;
    return (
      inCidr4(n, '0.0.0.0', 8) ||
      inCidr4(n, '10.0.0.0', 8) ||
      inCidr4(n, '100.64.0.0', 10) ||
      inCidr4(n, '127.0.0.0', 8) ||
      inCidr4(n, '169.254.0.0', 16) ||
      inCidr4(n, '172.16.0.0', 12) ||
      inCidr4(n, '192.0.0.0', 24) ||
      inCidr4(n, '192.0.2.0', 24) ||
      inCidr4(n, '192.168.0.0', 16) ||
      inCidr4(n, '198.18.0.0', 15) ||
      inCidr4(n, '198.51.100.0', 24) ||
      inCidr4(n, '203.0.113.0', 24) ||
      inCidr4(n, '224.0.0.0', 4) ||
      inCidr4(n, '240.0.0.0', 4)
    );
  }

  if (version === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('::ffff:')) {
      const rest = ip.slice(7);
      if (net.isIPv4(rest)) {
        return isPrivateOrReservedIp(rest);
      }
      // Hex IPv4-mapped IPv6 like ::ffff:7f00:1
      const hexParts = rest.split(':');
      if (hexParts.length === 2) {
        const hi = parseInt(hexParts[0], 16);
        const lo = parseInt(hexParts[1], 16);
        if (Number.isFinite(hi) && Number.isFinite(lo)) {
          const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
          return isPrivateOrReservedIp(v4);
        }
      }
    }
    // Unique local (fc00::/7), link-local (fe80::/10), multicast (ff00::/8)
    const firstHextet = parseInt(ip.split(':')[0] || '0', 16);
    if ((firstHextet & 0xfe00) === 0xfc00) return true;
    if ((firstHextet & 0xffc0) === 0xfe80) return true;
    if ((firstHextet & 0xff00) === 0xff00) return true;
    return false;
  }

  return true;
}

/**
 * Validates an HTTP/HTTPS URL for the multi-connection downloader.
 * Rejects non-HTTP(S) schemes, embedded credentials (URL spoofing), and control chars.
 */
function validateHttpUrl(rawUrl) {
  if (typeof rawUrl !== 'string') {
    throw new Error('URL must be a string');
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH || hasControlChars(trimmed)) {
    throw new Error('Invalid or unsafe URL format');
  }

  let urlObj;
  try {
    urlObj = new URL(trimmed);
  } catch {
    throw new Error('Malformed URL');
  }

  if (urlObj.protocol !== 'http:' && urlObj.protocol !== 'https:') {
    throw new Error(`Blocked protocol "${urlObj.protocol}" — only http/https allowed`);
  }

  if (urlObj.username || urlObj.password) {
    throw new Error('URLs with embedded credentials are blocked for security');
  }

  const hostLower = urlObj.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostLower || ALWAYS_BLOCKED_HOSTS.has(hostLower)) {
    throw new Error(`Access to metadata/blocked host "${hostLower}" is forbidden`);
  }

  return urlObj;
}

/**
 * Validates navigation URLs for browser tabs.
 * Blocks file://, javascript:, data:, vbscript:, ms-msdt:, etc.
 */
function isAllowedTabNavigation(rawUrl, allowedNewTabUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl || rawUrl.length > 32768) {
    return false;
  }
  if (rawUrl === 'about:blank' || (allowedNewTabUrl && rawUrl === allowedNewTabUrl)) {
    return true;
  }
  try {
    const u = new URL(rawUrl);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Resolves DNS once, enforces SSRF / private-network blocking, and returns
 * a pinned `lookup` function so Node http/https cannot suffer DNS Rebinding.
 */
async function resolveAndPinHost(hostname, { allowPrivateNetworks = false } = {}) {
  const cleanHost = (hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!cleanHost || ALWAYS_BLOCKED_HOSTS.has(cleanHost)) {
    throw new Error(`SSRF Guard: Blocked host "${cleanHost}"`);
  }

  if (net.isIP(cleanHost)) {
    if (isMetadataIp(cleanHost)) {
      throw new Error(`SSRF Guard: Blocked metadata IP ${cleanHost}`);
    }
    if (!allowPrivateNetworks && isPrivateOrReservedIp(cleanHost)) {
      throw new Error(`SSRF Guard: Blocked private/loopback IP ${cleanHost}`);
    }
    const family = net.isIP(cleanHost);
    return {
      address: cleanHost,
      family,
      isPrivate: isPrivateOrReservedIp(cleanHost),
      lookup: (_host, opts, cb) => {
        if (typeof opts === 'function') return opts(null, cleanHost, family);
        if (opts && opts.all) return cb(null, [{ address: cleanHost, family }]);
        return cb(null, cleanHost, family);
      },
    };
  }

  let records;
  try {
    records = await dns.promises.lookup(cleanHost, { all: true, verbatim: true });
  } catch (err) {
    throw new Error(`DNS resolution failed for ${cleanHost}: ${err.message}`);
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new Error(`No DNS records found for ${cleanHost}`);
  }

  for (const rec of records) {
    if (isMetadataIp(rec.address)) {
      throw new Error(`SSRF Guard: Domain ${cleanHost} resolved to blocked metadata IP ${rec.address}`);
    }
    if (!allowPrivateNetworks && isPrivateOrReservedIp(rec.address)) {
      throw new Error(`SSRF Guard: Domain ${cleanHost} resolved to private/loopback IP ${rec.address}`);
    }
  }

  const pinned = records[0];
  const anyPrivate = records.some((r) => isPrivateOrReservedIp(r.address));
  return {
    address: pinned.address,
    family: pinned.family,
    isPrivate: anyPrivate,
    lookup: (_host, opts, cb) => {
      if (typeof opts === 'function') return opts(null, pinned.address, pinned.family);
      if (opts && opts.all) return cb(null, [{ address: pinned.address, family: pinned.family }]);
      return cb(null, pinned.address, pinned.family);
    },
  };
}

/**
 * Strips CRLF, null bytes, and smuggling-prone headers to prevent HTTP header injection.
 */
function sanitizeHeaders(extraHeaders = {}) {
  const safe = {};
  if (!extraHeaders || typeof extraHeaders !== 'object') return safe;

  for (const [rawKey, rawVal] of Object.entries(extraHeaders)) {
    if (typeof rawKey !== 'string' || rawVal === undefined || rawVal === null) continue;
    const key = rawKey.trim();
    const lower = key.toLowerCase();
    if (!key || !HEADER_NAME_REGEX.test(key) || FORBIDDEN_EXTRA_HEADERS.has(lower)) {
      continue;
    }
    const valStr = String(rawVal).replace(/[\r\n\0]/g, '').trim();
    if (valStr.length > 8192) continue;
    safe[key] = valStr;
  }
  return safe;
}

/**
 * Hardens filenames against Path Traversal, Unicode RLO spoofing,
 * Windows reserved MS-DOS device names (CVE-2025-27210), ADS streams, and MAX_PATH overflow.
 */
function sanitizeFilename(name) {
  if (!name || typeof name !== 'string') return 'download';

  // Normalize Windows & POSIX slashes before basename, strip Bidi RLO chars
  const normalized = name.replace(/\\/g, '/').replace(BIDI_CONTROL_REGEX, '');
  let base = path.posix.basename(normalized).trim();

  // Strip illegal filesystem chars, control chars, trailing dots/spaces
  base = base
    .replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, '_')
    .replace(/[. ]+$/g, '')
    .replace(/^\.+/, '');

  if (!base || base === '.' || base === '..') {
    return 'download';
  }

  const ext = path.extname(base);
  let stem = path.basename(base, ext).replace(/[. ]+$/g, '');
  if (!stem) stem = 'download';

  // Guard Windows reserved device names (CON, PRN, AUX, NUL, COM1..9, LPT1..9)
  if (WINDOWS_RESERVED_NAMES.test(stem)) {
    stem = `_${stem}`;
  }

  const safeExt = ext.slice(0, 24);
  const maxStemLen = Math.max(16, MAX_FILENAME_LENGTH - safeExt.length);
  if (stem.length > maxStemLen) {
    stem = stem.slice(0, maxStemLen);
  }

  return `${stem}${safeExt}`;
}

/**
 * Ensures resolved target path never escapes baseDir (prevents Zip-Slip / traversal / symlink escape).
 */
function assertPathInsideDir(baseDir, targetPath) {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  const rel = path.relative(resolvedBase, resolvedTarget);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('Security Violation: Path traversal outside download directory blocked');
  }

  if (fs.existsSync(resolvedBase)) {
    const realBase = fs.realpathSync(resolvedBase);
    const targetParent = path.dirname(resolvedTarget);
    if (fs.existsSync(targetParent)) {
      const realParent = fs.realpathSync(targetParent);
      const realTarget = path.join(realParent, path.basename(resolvedTarget));
      const realRel = path.relative(realBase, realTarget);
      if (!realRel || realRel.startsWith('..') || path.isAbsolute(realRel)) {
        throw new Error('Security Violation: Symlink/junction escape outside download directory blocked');
      }
    }
  }
  return resolvedTarget;
}

function isDangerousExecutable(filepath) {
  if (!filepath || typeof filepath !== 'string') return false;
  const ext = path.extname(filepath).toLowerCase();
  return DANGEROUS_EXECUTABLE_EXTS.has(ext);
}

/**
 * Verifies magic bytes of uploaded gallery wallpapers (PNG, JPEG, WebP, AVIF only).
 * Blocks disguised executables, HTML/SVG XSS payloads, and polyglot files.
 */
function verifyImageMagicBytes(buf, extHint = '') {
  if (!Buffer.isBuffer(buf) || buf.length < 12) {
    throw new Error('Invalid or empty image file');
  }
  // Max 15 MB wallpaper limit to prevent OOM DoS
  if (buf.length > 15 * 1024 * 1024) {
    throw new Error('Image exceeds 15 MB safety limit');
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: '.png' };
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg' };
  }

  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: '.webp' };
  }

  // AVIF: ....ftypavif or ....ftypavis
  if (
    buf.subarray(4, 8).toString('ascii') === 'ftyp' &&
    (buf.subarray(8, 12).toString('ascii') === 'avif' || buf.subarray(8, 12).toString('ascii') === 'avis')
  ) {
    return { mime: 'image/avif', ext: '.avif' };
  }

  throw new Error(`Unsupported or disguised image format (${extHint || 'unknown'}). Allowed: PNG, JPG, WebP, AVIF`);
}

/**
 * Validates archive entry paths against Zip-Slip traversal and absolute escapes.
 */
function assertSafeArchiveEntry(targetDir, entryName) {
  if (!entryName || typeof entryName !== 'string' || entryName.includes('\0')) {
    throw new Error('Security Violation: Invalid archive entry name');
  }
  const normalized = entryName.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.startsWith('..') || normalized.includes('/../') || /^[a-zA-Z]:/.test(normalized)) {
    throw new Error(`Security Violation: Zip-Slip path traversal blocked (${entryName})`);
  }
  const resolved = path.resolve(targetDir, normalized);
  return assertPathInsideDir(targetDir, resolved);
}

class SecurityAuditLog {
  constructor(logPath) {
    this.logPath = logPath;
  }

  async record(eventType, detail = {}) {
    if (!this.logPath) return;
    const entry = {
      ts: new Date().toISOString(),
      event: eventType,
      ...detail,
    };
    try {
      await fsp.mkdir(path.dirname(this.logPath), { recursive: true });
      await fsp.appendFile(this.logPath, `${JSON.stringify(entry)}\n`, 'utf8');
    } catch {
      // non-fatal
    }
  }
}

module.exports = {
  MAX_URL_LENGTH,
  validateHttpUrl,
  isAllowedTabNavigation,
  resolveAndPinHost,
  isPrivateOrReservedIp,
  sanitizeHeaders,
  sanitizeFilename,
  assertPathInsideDir,
  assertSafeArchiveEntry,
  verifyImageMagicBytes,
  isDangerousExecutable,
  SecurityAuditLog,
};
