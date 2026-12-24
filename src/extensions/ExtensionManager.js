const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { assertPathInsideDir, assertSafeArchiveEntry, sanitizeFilename } = require('../security/SecurityGuard');

const MAX_ARCHIVE_BYTES = 40 * 1024 * 1024; // 40 MB compressed cap
const MAX_UNCOMPRESSED_BYTES = 80 * 1024 * 1024; // 80 MB Zip-Bomb cap
const MAX_ARCHIVE_ENTRIES = 800;

/**
 * Unpacks CRX2 / CRX3 header if present, returning the inner ZIP buffer.
 */
function stripCrxHeaderIfNeeded(buf) {
  if (buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'Cr24') {
    if (buf.length < 16) throw new Error('Corrupt CRX header');
    const version = buf.readUInt32LE(4);
    if (version === 2) {
      const pubKeyLen = buf.readUInt32LE(8);
      const sigLen = buf.readUInt32LE(12);
      const offset = 16 + pubKeyLen + sigLen;
      if (offset >= buf.length) throw new Error('Invalid CRX2 offsets');
      return buf.subarray(offset);
    }
    if (version === 3) {
      const headerSize = buf.readUInt32LE(8);
      const offset = 12 + headerSize;
      if (offset >= buf.length) throw new Error('Invalid CRX3 offsets');
      return buf.subarray(offset);
    }
    throw new Error(`Unsupported CRX version ${version}`);
  }
  return buf;
}

/**
 * Pure Node.js safe ZIP extractor (supports Stored=0 & Deflate=8)
 * with strict Zip-Slip traversal and Zip-Bomb size/count guards.
 */
async function extractZipSafely(zipBuffer, destDir) {
  const buf = stripCrxHeaderIfNeeded(zipBuffer);
  if (buf.length > MAX_ARCHIVE_BYTES) {
    throw new Error('Extension archive exceeds 40 MB limit');
  }

  // Locate End of Central Directory (EOCD: 0x06054b50)
  let eocdOffset = -1;
  const minOff = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOff; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid extension archive (ZIP EOCD not found)');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  if (totalEntries > MAX_ARCHIVE_ENTRIES) {
    throw new Error(`Too many files in extension archive (> ${MAX_ARCHIVE_ENTRIES})`);
  }

  await fsp.mkdir(destDir, { recursive: true });
  let cursor = cdOffset;
  let totalUncompressed = 0;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Corrupt ZIP central directory');
    }
    const method = buf.readUInt16LE(cursor + 10);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);

    const entryName = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    if (entryName.endsWith('/')) {
      const dirPath = assertSafeArchiveEntry(destDir, entryName);
      await fsp.mkdir(dirPath, { recursive: true });
      continue;
    }

    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) {
      throw new Error('Security Violation: Extension uncompressed size exceeds 80 MB Zip-Bomb cap');
    }

    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error('Corrupt ZIP local header');
    }
    const lNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const lExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buf.length) {
      throw new Error('Truncated ZIP entry data');
    }

    const compressedData = buf.subarray(dataStart, dataEnd);
    let content;
    if (method === 0) {
      content = compressedData;
    } else if (method === 8) {
      content = zlib.inflateRawSync(compressedData, { maxOutputLength: MAX_UNCOMPRESSED_BYTES });
    } else {
      throw new Error(`Unsupported ZIP compression method ${method}`);
    }

    const targetPath = assertSafeArchiveEntry(destDir, entryName);
    await fsp.mkdir(path.dirname(targetPath), { recursive: true });
    await fsp.writeFile(targetPath, content);
  }
}

class ExtensionManager {
  constructor({ session, dataDir, securityLog }) {
    this.session = session;
    this.dataDir = dataDir;
    this.securityLog = securityLog;
    this.extensionsDir = path.join(dataDir, 'pkbrowser-extensions');
    this.storeFile = path.join(dataDir, 'pkbrowser-extensions.json');
    this.records = [];
    this.loadedIds = new Map(); // localId -> electronExtensionId
  }

  async init() {
    await fsp.mkdir(this.extensionsDir, { recursive: true });
    try {
      if (fs.existsSync(this.storeFile)) {
        const raw = JSON.parse(await fsp.readFile(this.storeFile, 'utf8'));
        if (Array.isArray(raw)) {
          this.records = raw;
        }
      }
    } catch {
      this.records = [];
    }

    for (const rec of this.records) {
      if (rec.enabled && rec.path && fs.existsSync(rec.path)) {
        try {
          await this._loadIntoSession(rec);
        } catch (err) {
          rec.error = err.message;
          rec.enabled = false;
        }
      }
    }
    await this._save();
  }

  _getSessionExtensionsApi() {
    if (this.session.extensions && typeof this.session.extensions.loadExtension === 'function') {
      return {
        load: (p) => this.session.extensions.loadExtension(p, { allowFileAccess: false }),
        remove: (id) => this.session.extensions.removeExtension(id),
      };
    }
    return {
      load: (p) => this.session.loadExtension(p, { allowFileAccess: false }),
      remove: (id) => this.session.removeExtension(id),
    };
  }

  async _readManifest(extDir) {
    const manifestPath = assertPathInsideDir(extDir, path.join(extDir, 'manifest.json'));
    if (!fs.existsSync(manifestPath)) {
      throw new Error('Selected folder/package does not contain manifest.json');
    }
    const manifest = JSON.parse(await fsp.readFile(manifestPath, 'utf8'));
    if (!manifest || typeof manifest.name !== 'string' || !manifest.manifest_version) {
      throw new Error('Invalid Chrome extension manifest.json');
    }
    return manifest;
  }

  async _loadIntoSession(rec) {
    const api = this._getSessionExtensionsApi();
    const ext = await api.load(rec.path);
    this.loadedIds.set(rec.id, ext.id);
    rec.electronId = ext.id;
    rec.error = null;
  }

  async _unloadFromSession(rec) {
    const api = this._getSessionExtensionsApi();
    const eid = this.loadedIds.get(rec.id) || rec.electronId;
    if (eid) {
      try {
        await api.remove(eid);
      } catch {
        // ignore if already unloaded
      }
      this.loadedIds.delete(rec.id);
    }
  }

  async installFromFolder(folderPath) {
    const resolved = path.resolve(folderPath);
    const manifest = await this._readManifest(resolved);

    const existing = this.records.find((r) => r.path === resolved);
    if (existing) {
      existing.enabled = true;
      await this._loadIntoSession(existing);
      await this._save();
      return this.list();
    }

    const rec = {
      id: crypto.randomUUID(),
      name: manifest.name.slice(0, 80),
      version: String(manifest.version || '1.0').slice(0, 24),
      description: String(manifest.description || '').slice(0, 200),
      manifestVersion: manifest.manifest_version,
      permissions: Array.isArray(manifest.permissions) ? manifest.permissions.slice(0, 20) : [],
      path: resolved,
      managed: false,
      enabled: true,
      installedAt: Date.now(),
      error: null,
    };

    await this._loadIntoSession(rec);
    this.records.unshift(rec);
    await this._save();
    this.securityLog?.record('extension_installed_folder', { name: rec.name, mv: rec.manifestVersion });
    return this.list();
  }

  async installFromArchive(archivePath) {
    const resolved = path.resolve(archivePath);
    const stat = await fsp.stat(resolved);
    if (stat.size > MAX_ARCHIVE_BYTES) {
      throw new Error('Extension archive exceeds 40 MB limit');
    }
    const buf = await fsp.readFile(resolved);
    const id = crypto.randomUUID();
    const slug = sanitizeFilename(path.basename(resolved, path.extname(resolved))).slice(0, 32);
    const targetDir = assertPathInsideDir(this.extensionsDir, path.join(this.extensionsDir, `${slug}-${id.slice(0, 8)}`));

    try {
      await extractZipSafely(buf, targetDir);

      // Handle archives that wrap files inside a single top-level directory
      let extRoot = targetDir;
      if (!fs.existsSync(path.join(extRoot, 'manifest.json'))) {
        const entries = await fsp.readdir(targetDir, { withFileTypes: true });
        if (entries.length === 1 && entries[0].isDirectory()) {
          const nested = path.join(targetDir, entries[0].name);
          if (fs.existsSync(path.join(nested, 'manifest.json'))) {
            extRoot = nested;
          }
        }
      }

      const manifest = await this._readManifest(extRoot);
      const rec = {
        id,
        name: manifest.name.slice(0, 80),
        version: String(manifest.version || '1.0').slice(0, 24),
        description: String(manifest.description || '').slice(0, 200),
        manifestVersion: manifest.manifest_version,
        permissions: Array.isArray(manifest.permissions) ? manifest.permissions.slice(0, 20) : [],
        path: extRoot,
        managedDir: targetDir,
        managed: true,
        enabled: true,
        installedAt: Date.now(),
        error: null,
      };

      await this._loadIntoSession(rec);
      this.records.unshift(rec);
      await this._save();
      this.securityLog?.record('extension_installed_archive', { name: rec.name, mv: rec.manifestVersion });
      return this.list();
    } catch (err) {
      await fsp.rm(targetDir, { recursive: true, force: true }).catch(() => {});
      throw err;
    }
  }

  async toggle(id) {
    const rec = this.records.find((r) => r.id === id);
    if (!rec) return this.list();
    if (rec.enabled) {
      await this._unloadFromSession(rec);
      rec.enabled = false;
    } else {
      await this._loadIntoSession(rec);
      rec.enabled = true;
    }
    await this._save();
    return this.list();
  }

  async remove(id) {
    const idx = this.records.findIndex((r) => r.id === id);
    if (idx === -1) return this.list();
    const rec = this.records[idx];
    await this._unloadFromSession(rec);
    this.records.splice(idx, 1);
    if (rec.managed && rec.managedDir) {
      const safeManaged = assertPathInsideDir(this.extensionsDir, rec.managedDir);
      await fsp.rm(safeManaged, { recursive: true, force: true }).catch(() => {});
    }
    await this._save();
    return this.list();
  }

  list() {
    return this.records.map((r) => ({
      id: r.id,
      name: r.name,
      version: r.version,
      description: r.description,
      manifestVersion: r.manifestVersion,
      permissions: r.permissions,
      enabled: r.enabled,
      managed: r.managed,
      error: r.error || null,
    }));
  }

  async _save() {
    await fsp.writeFile(this.storeFile, JSON.stringify(this.records, null, 2), 'utf8').catch(() => {});
  }
}

module.exports = {
  ExtensionManager,
  extractZipSafely,
  stripCrxHeaderIfNeeded,
};
