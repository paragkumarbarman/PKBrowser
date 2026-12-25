const assert = require('assert');
const http = require('http');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { DownloadTask } = require('../src/downloader/MultiConnectionDownloader');

function sha256(bufOrPath) {
  const data = Buffer.isBuffer(bufOrPath) ? bufOrPath : fs.readFileSync(bufOrPath);
  return crypto.createHash('sha256').update(data).digest('hex');
}

function createTestServer(payload) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.url === '/redirect-file') {
        res.writeHead(302, { Location: '/named-file' });
        res.end();
        return;
      }

      if (req.url === '/named-file') {
        const range = req.headers.range;
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Disposition', 'attachment; filename="pk-bundle.zip"');
        if (req.method === 'HEAD') {
          res.writeHead(200, { 'Content-Length': payload.length });
          res.end();
          return;
        }
        if (range) {
          const match = range.match(/bytes=(\d+)-(\d*)/);
          const start = Number(match[1]);
          const end = match[2] ? Number(match[2]) : payload.length - 1;
          const slice = payload.subarray(start, end + 1);
          res.writeHead(206, {
            'Content-Range': `bytes ${start}-${end}/${payload.length}`,
            'Content-Length': slice.length,
          });
          res.end(slice);
          return;
        }
        res.writeHead(200, { 'Content-Length': payload.length });
        res.end(payload);
        return;
      }

      if (req.url === '/no-range') {
        if (req.method === 'HEAD') {
          res.writeHead(200, { 'Content-Length': payload.length });
          res.end();
          return;
        }
        res.writeHead(200, { 'Content-Length': payload.length });
        res.end(payload);
        return;
      }

      // Throttled range-capable endpoint: max ~512 KB/s per single connection
      if (req.url === '/throttled') {
        res.setHeader('Accept-Ranges', 'bytes');
        if (req.method === 'HEAD') {
          res.writeHead(200, { 'Content-Length': payload.length });
          res.end();
          return;
        }

        let start = 0;
        let end = payload.length - 1;
        let status = 200;

        if (req.headers.range) {
          const match = req.headers.range.match(/bytes=(\d+)-(\d*)/);
          start = Number(match[1]);
          end = match[2] ? Math.min(payload.length - 1, Number(match[2])) : payload.length - 1;
          status = 206;
        }

        const slice = payload.subarray(start, end + 1);
        const headers = {
          'Content-Length': slice.length,
        };
        if (status === 206) {
          headers['Content-Range'] = `bytes ${start}-${end}/${payload.length}`;
        }
        res.writeHead(status, headers);

        let offset = 0;
        const chunkSize = 16 * 1024; // 16 KB every 25ms => ~640 KB/s per connection
        let closed = false;
        res.on('close', () => {
          closed = true;
        });

        const pump = () => {
          if (closed) return;
          if (offset >= slice.length) {
            res.end();
            return;
          }
          const next = slice.subarray(offset, Math.min(slice.length, offset + chunkSize));
          offset += next.length;
          res.write(next);
          setTimeout(pump, 25);
        };
        pump();
        return;
      }

      res.writeHead(404);
      res.end();
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function waitForTask(task) {
  return new Promise((resolve, reject) => {
    task.on('completed', resolve);
    task.on('error', (snap) => reject(new Error(snap.error || 'Download failed')));
  });
}

async function runTests() {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'pkbrowser-test-'));
  // 2.5 MB random payload
  const payload = crypto.randomBytes(2.5 * 1024 * 1024);
  const expectedHash = sha256(payload);

  const { server, baseUrl } = await createTestServer(payload);
  console.log(`Test server running at ${baseUrl}`);

  try {
    // Test 1: 1-connection baseline vs 6-connection turbo speed
    const task1 = new DownloadTask({
      url: `${baseUrl}/throttled`,
      saveDir: tmpDir,
      filename: 'baseline-1x.bin',
      connections: 1,
      allowPrivateNetworks: true,
    });
    const t1Start = Date.now();
    task1.start();
    const snap1 = await waitForTask(task1);
    const t1Ms = Date.now() - t1Start;
    assert.strictEqual(sha256(snap1.filepath), expectedHash, '1x download SHA-256 mismatch');
    assert.strictEqual(snap1.segmentCount, 1);

    const task6 = new DownloadTask({
      url: `${baseUrl}/throttled`,
      saveDir: tmpDir,
      filename: 'turbo-6x.bin',
      connections: 6,
      allowPrivateNetworks: true,
    });
    const t6Start = Date.now();
    task6.start();
    const snap6 = await waitForTask(task6);
    const t6Ms = Date.now() - t6Start;
    assert.strictEqual(sha256(snap6.filepath), expectedHash, '6x download SHA-256 mismatch');
    assert.strictEqual(snap6.segmentCount, 6);
    assert.strictEqual(snap6.supportsRanges, true);

    const speedup = t1Ms / Math.max(1, t6Ms);
    console.log(`PASS Test 1: 1x=${t1Ms}ms, 6x=${t6Ms}ms (Speedup: ${speedup.toFixed(2)}x)`);
    assert.ok(speedup >= 3.0, `Expected >= 3.0x speedup with 6 connections, got ${speedup.toFixed(2)}x`);

    // Test 2: Pause and Resume with 6 connections
    const taskPause = new DownloadTask({
      url: `${baseUrl}/throttled`,
      saveDir: tmpDir,
      filename: 'pause-resume.bin',
      connections: 6,
      allowPrivateNetworks: true,
    });
    const gotPartial = new Promise((resolve) => {
      taskPause.on('progress', (snap) => {
        if (snap.status === 'downloading' && snap.downloadedBytes > 64 * 1024) {
          resolve();
        }
      });
    });
    taskPause.start();
    await gotPartial;
    await taskPause.pause();
    const pausedSnap = taskPause.getSnapshot();
    assert.strictEqual(pausedSnap.status, 'paused', 'Expected task to be paused');
    assert.ok(pausedSnap.downloadedBytes > 0, 'Expected partial progress before pause');
    assert.ok(fs.existsSync(`${pausedSnap.filepath}.pkmeta.json`), 'Expected .pkmeta.json on pause');

    taskPause.resume();
    const resumedSnap = await waitForTask(taskPause);
    assert.strictEqual(sha256(resumedSnap.filepath), expectedHash, 'Pause/resume SHA-256 mismatch');
    console.log('PASS Test 2: Pause & Resume preserved byte integrity across 6 segments');

    // Test 3: Server without Range support fallback
    const taskNoRange = new DownloadTask({
      url: `${baseUrl}/no-range`,
      saveDir: tmpDir,
      filename: 'no-range.bin',
      connections: 6,
      allowPrivateNetworks: true,
    });
    taskNoRange.start();
    const snapNoRange = await waitForTask(taskNoRange);
    assert.strictEqual(snapNoRange.supportsRanges, false);
    assert.strictEqual(snapNoRange.segmentCount, 1);
    assert.strictEqual(sha256(snapNoRange.filepath), expectedHash, 'No-range fallback SHA-256 mismatch');
    console.log('PASS Test 3: Non-Range server fallback integrity verified');

    // Test 4: Redirect + Content-Disposition filename extraction
    const taskRedirect = new DownloadTask({
      url: `${baseUrl}/redirect-file`,
      saveDir: tmpDir,
      connections: 6,
      allowPrivateNetworks: true,
    });
    taskRedirect.start();
    const snapRedirect = await waitForTask(taskRedirect);
    assert.strictEqual(snapRedirect.filename, 'pk-bundle.zip');
    assert.strictEqual(sha256(snapRedirect.filepath), expectedHash, 'Redirect download SHA-256 mismatch');
    console.log('PASS Test 4: 302 redirect + Content-Disposition filename verified');

    console.log('\nALL TESTS PASSED!');
  } finally {
    server.close();
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
