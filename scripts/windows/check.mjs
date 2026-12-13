// Probe only our local static server. No access to the user's browser profile.
import { request } from 'node:http';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
const dir = process.argv[2];
if (!dir) throw new Error('Pass the installed program folder.');
const manifest = readFileSync(join(dir, 'manifest.json'));
const digest = (data) => createHash('sha256').update(data).digest('hex');
function query(path, method = 'GET', headers = {}) {
  const health = path === '/__health';
  return new Promise((resolve, reject) => {
    const r = request(
      {
        host: '127.0.0.1',
        port: 46127,
        path,
        method,
        headers,
        timeout: 4000,
        signal: AbortSignal.timeout(health ? 2400 : 8000),
        agent: false,
      },
      (res) => {
        const chunks = [];
        let size = 0;
        res.on('error', reject);
        res.on('data', (c) => {
          size += c.length;
          if (size > (health ? 256 : 8 * 1024 * 1024)) {
            reject(new Error('Unexpected response size'));
            res.destroy();
            return;
          }
          chunks.push(c);
        });
        res.on('end', () => resolve({ code: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      }
    );
    r.on('error', reject);
    r.on('timeout', () => r.destroy());
    r.end();
  });
}
const health = await query('/__health');
assert.equal(health.code, 200);
assert.equal(health.body.toString(), 'motif-atlas ' + digest(manifest));
const index = await query('/');
assert.equal(index.code, 200);
assert.match(index.headers['content-security-policy'], /frame-ancestors 'none'/);
assert.match(index.headers['content-security-policy'], /connect-src 'self' data:;/); // Bundled libvorbis WASM only.
assert.equal(index.headers['cross-origin-resource-policy'], 'same-origin');
assert.equal(index.headers['x-content-type-options'], 'nosniff');
let served = 0;
for (const file of JSON.parse(manifest).files) {
  if (!file.path.startsWith('studio/')) continue;
  const response = await query(file.path.slice(6));
  assert.equal(response.code, 200);
  assert.equal(digest(response.body), file.sha256);
  served++;
}
for (const path of [
  '/launch.mjs',
  '/manifest.json',
  '/runtime/node.exe',
  '/../launch.mjs',
  '/%2e%2e/launch.mjs',
  '//index.html',
]) {
  assert.equal((await query(path)).code, 404);
}
assert.equal((await query('/', 'GET', { Host: 'invalid.example' })).code, 403);
assert.equal((await query('/', 'GET', { Origin: 'https://example.com' })).code, 403);
assert.equal((await query('/', 'GET', { 'Sec-Fetch-Site': 'cross-site' })).code, 403);
assert.equal((await query('/', 'POST')).code, 405);
assert.equal((await query('/__stop', 'POST')).code, 405);
assert.equal((await query('/', 'HEAD')).body.length, 0);
console.log(JSON.stringify({ ok: true, served, build: digest(manifest), rejected: 11 }));
