const assert = require('assert');
const path = require('path');
const os = require('os');
const fs = require('fs');
const fsp = require('fs/promises');
const {
  validateHttpUrl,
  isAllowedTabNavigation,
  resolveAndPinHost,
  isPrivateOrReservedIp,
  sanitizeHeaders,
  sanitizeFilename,
  assertPathInsideDir,
  isDangerousExecutable,
} = require('../src/security/SecurityGuard');

async function runSecurityTests() {
  // 1. Protocol & URL credential spoofing checks
  assert.throws(() => validateHttpUrl('file:///C:/Windows/System32/drivers/etc/hosts'));
  assert.throws(() => validateHttpUrl('javascript:alert(1)'));
  assert.throws(() => validateHttpUrl('https://google.com@evil.example/payload.exe'));
  assert.throws(() => validateHttpUrl('http://169.254.169.254/latest/meta-data/'));
  assert.throws(() => validateHttpUrl('http://metadata.google.internal/computeMetadata/v1/'));
  assert.doesNotThrow(() => validateHttpUrl('https://releases.ubuntu.com/24.04/ubuntu.iso'));
  console.log('PASS Sec-1: URL scheme, credential spoofing, and metadata URLs blocked');

  // 2. Tab navigation allowlist
  const newTab = 'file:///E:/Projects_Antigravity/PKBrowser/src/renderer/newtab.html';
  assert.strictEqual(isAllowedTabNavigation('https://www.google.com', newTab), true);
  assert.strictEqual(isAllowedTabNavigation('http://localhost:3000', newTab), true);
  assert.strictEqual(isAllowedTabNavigation(newTab, newTab), true);
  assert.strictEqual(isAllowedTabNavigation('file:///C:/Windows/win.ini', newTab), false);
  assert.strictEqual(isAllowedTabNavigation('javascript:alert(1)', newTab), false);
  assert.strictEqual(isAllowedTabNavigation('ms-msdt:/id', newTab), false);
  console.log('PASS Sec-2: Tab navigation protocol allowlist enforced');

  // 3. SSRF & Private/IPv6-mapped IP blocking
  for (const ip of [
    '127.0.0.1',
    '10.0.0.1',
    '172.16.5.4',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    'fe80::1',
    'fc00::1',
  ]) {
    assert.strictEqual(isPrivateOrReservedIp(ip), true, `Expected ${ip} to be private/reserved`);
  }
  assert.strictEqual(isPrivateOrReservedIp('8.8.8.8'), false);
  assert.strictEqual(isPrivateOrReservedIp('1.1.1.1'), false);

  await assert.rejects(() => resolveAndPinHost('127.0.0.1', { allowPrivateNetworks: false }));
  await assert.rejects(() => resolveAndPinHost('169.254.169.254', { allowPrivateNetworks: true }));
  console.log('PASS Sec-3: SSRF private IPv4/IPv6-mapped and metadata IPs blocked');

  // 4. CRLF Header Injection & Smuggling Headers
  const cleanHeaders = sanitizeHeaders({
    'X-Custom': 'abc\r\nInjected: evil',
    Host: 'evil.com',
    'Transfer-Encoding': 'chunked',
    Referer: 'https://example.com/\nX-Bad: 1',
  });
  assert.strictEqual(cleanHeaders.Host, undefined);
  assert.strictEqual(cleanHeaders['Transfer-Encoding'], undefined);
  assert.strictEqual(cleanHeaders['X-Custom'], 'abcInjected: evil');
  assert.strictEqual(cleanHeaders.Referer, 'https://example.com/X-Bad: 1');
  console.log('PASS Sec-4: CRLF injection & smuggling headers stripped');

  // 5. Filename hardening (traversal, RLO spoofing, Windows reserved device names, trailing dots)
  assert.strictEqual(sanitizeFilename('../../etc/passwd'), 'passwd');
  assert.strictEqual(sanitizeFilename('..\\..\\Windows\\win.ini'), 'win.ini');
  assert.strictEqual(sanitizeFilename('CON.txt'), '_CON.txt');
  assert.strictEqual(sanitizeFilename('nul'), '_nul');
  assert.strictEqual(sanitizeFilename('com1.exe'), '_com1.exe');
  assert.strictEqual(sanitizeFilename('invoice\u202Ecod.exe'), 'invoicecod.exe');
  assert.strictEqual(sanitizeFilename('setup.exe...  '), 'setup.exe');
  console.log('PASS Sec-5: Path traversal, RLO, trailing dots & Windows device names hardened');

  // 6. Path Containment & Executable Detection
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'pksec-test-'));
  try {
    const inside = path.join(tmpDir, 'safe.zip');
    assert.strictEqual(assertPathInsideDir(tmpDir, inside), path.resolve(inside));
    assert.throws(() => assertPathInsideDir(tmpDir, path.join(tmpDir, '..', 'escape.zip')));
    assert.throws(() => assertPathInsideDir(tmpDir, tmpDir));
    assert.strictEqual(isDangerousExecutable('installer.exe'), true);
    assert.strictEqual(isDangerousExecutable('script.ps1'), true);
    assert.strictEqual(isDangerousExecutable('ubuntu.iso'), false);
    console.log('PASS Sec-6: Directory containment & executable warning checks passed');
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }

  console.log('\nALL SECURITY TESTS PASSED!');
}

runSecurityTests().catch((err) => {
  console.error('SECURITY TEST FAILED:', err);
  process.exit(1);
});
