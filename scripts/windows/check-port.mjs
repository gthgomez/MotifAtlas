// Synthetic conflicting listener on the studio's own loopback port.
// Run with all studio builds stopped. Binding first keeps unrelated programs out of this test.
import { strict as assert } from 'node:assert';
import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';
import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join, resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const run = promisify(execFile);
const dir = process.argv[2];
if (!dir) throw new Error('Pass the installed program folder.');
const root = resolve(dir);
const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
const launcher = await readFile(join(root, 'launch.mjs'));
assert.equal(
  createHash('sha256').update(launcher).digest('hex'),
  manifest.files.find((row) => row.path === 'launch.mjs')?.sha256
);
const verify = fileURLToPath(new URL('check.mjs', import.meta.url));
let response = 'slow';
const received = [];
const server = createServer((req, res) => {
  received.push(req.method + ' ' + req.url);
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  if (response === 'oversize') res.write('x'.repeat(900));
  const tick = setInterval(() => res.write('.'), 160);
  res.on('close', () => clearInterval(tick));
  res.write('.');
});
server.listen({ host: '127.0.0.1', port: 46127, exclusive: true });
await once(server, 'listening');
try {
  for (const mode of ['slow', 'oversize']) {
    response = mode;
    for (const args of [
      ['launch.mjs', '--no-open'],
      ['launch.mjs', '--stop'],
      [verify, root],
    ]) {
      const before = performance.now();
      const count = received.length;
      const result = await run(process.execPath, args, {
        cwd: root,
        timeout: 8000,
        windowsHide: true,
        maxBuffer: 4096,
      }).then(
        () => null,
        (err) => err
      );
      const ms = Math.round(performance.now() - before);
      const step = args[0] === 'launch.mjs' ? args[1] : 'verify';
      console.log(JSON.stringify({ step, response, ms, exit: result?.code, killed: result?.killed }));
      assert.ok(result && !result.killed && result.code === 1 && ms < 7500);
      if (step !== 'verify') assert.match(result.stderr, /unavailable or belongs to a different build/);
      assert.deepEqual(received.slice(count), ['GET /__health']);
    }
  }
} finally {
  server.close();
  server.closeAllConnections();
}
