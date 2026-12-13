// Portable local studio. Only verified static files are ever served.
// No private project, export, filename or user-supplied text goes through HTTP.
import { createServer, request } from 'node:http';
import { readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const root = fileURLToPath(new URL('.', import.meta.url));
const port = 46127;
const host = '127.0.0.1';
const origin = 'http://' + host + ':' + port;
const bytes = readFileSync(join(root, 'manifest.json'));
const sha = (data) => createHash('sha256').update(data).digest('hex');
const manifest = JSON.parse(bytes);
const release = sha(bytes);
const types = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  woff2: 'font/woff2',
  svg: 'image/svg+xml',
  wasm: 'application/wasm',
  json: 'application/json',
};
const files = new Map();

function verify() {
  if (manifest.app !== 'motif-atlas' || manifest.version !== 1 || !Array.isArray(manifest.files))
    throw new Error('Invalid install manifest.');
  for (const item of manifest.files) {
    if (!/^[a-zA-Z0-9 _+@.\/-]+$/.test(item.path) || item.path.startsWith('/') || item.path.includes('..'))
      throw new Error('Unsupported package path.');
    const path = join(root, item.path);
    if (!statSync(path).isFile()) throw new Error('Missing package file.');
    const body = readFileSync(path);
    if (item.sha256 !== sha(body) || body.length !== item.bytes)
      throw new Error('File integrity failed for ' + item.path);
    if (item.path.startsWith('studio/')) {
      const type = types[item.path.split('.').pop()];
      if (!type) throw new Error('Unknown application file type.');
      files.set(item.path.slice(6), { type, body });
    }
  }
  if (!files.has('/index.html')) throw new Error('Missing studio index.');
}
const policy = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data: blob:",
  "connect-src 'self' data:",
  "media-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');
function serve() {
  let last = Date.now();
  const server = createServer((req, res) => {
    res.setHeader('Content-Security-Policy', policy);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    const end = (code, text = '') => {
      res.writeHead(code);
      res.end(text);
    };
    if (
      req.headers.host !== host + ':' + port ||
      (req.headers.origin && req.headers.origin !== origin) ||
      (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site']))
    )
      return end(403);
    if (
      req.url === '/__stop' &&
      req.method === 'POST' &&
      req.headers['x-atlas-build'] === release &&
      !req.headers.origin
    ) {
      end(200, 'stopped');
      server.close();
      server.closeAllConnections();
      return;
    }
    if (!['GET', 'HEAD'].includes(req.method)) return end(405);
    if (req.url === '/__health') {
      res.setHeader('Content-Type', 'text/plain');
      return end(200, 'motif-atlas ' + release);
    }
    const data = files.get(req.url === '/' ? '/index.html' : req.url);
    if (!data) return end(404);
    last = Date.now();
    res.setHeader('Content-Type', data.type);
    res.setHeader('Content-Length', data.body.length);
    end(200, req.method === 'HEAD' ? '' : data.body);
  });
  server.headersTimeout = 5000;
  server.requestTimeout = 10000;
  server.keepAliveTimeout = 2000;
  const timer = setInterval(() => {
    if (Date.now() - last > 20 * 60000) {
      server.close();
      server.closeAllConnections();
    }
  }, 30000);
  timer.unref();
  server.on('error', (err) => {
    console.error('Loopback server failed:', err.code);
    process.exitCode = 1;
  });
  server.listen(port, host);
}
function probe(stop = false) {
  return new Promise((done) => {
    const req = request(
      {
        host,
        port,
        path: stop ? '/__stop' : '/__health',
        method: stop ? 'POST' : 'GET',
        headers: stop ? { 'X-Atlas-Build': release } : {},
        // Socket inactivity alone cannot bound a streaming response from
        // an unrelated local service occupying this port.
        timeout: 800,
        signal: AbortSignal.timeout(2400),
        agent: false,
      },
      (res) => {
        let result = '';
        let size = 0;
        res.on('data', (chunk) => {
          size += chunk.length;
          if (size > 256) {
            done('occupied');
            res.destroy();
            return;
          }
          result += chunk.toString();
        });
        res.on('end', () => done(res.statusCode === 200 ? result : 'occupied'));
        res.on('error', () => done('occupied'));
      }
    );
    req.on('timeout', () => req.destroy());
    req.on('error', (err) => done(err.code === 'ECONNREFUSED' ? 'offline' : 'occupied'));
    req.end();
  });
}
async function launch(flag) {
  verify();
  if (flag === '--serve') {
    serve();
    return;
  }
  if (flag === '--check') {
    console.log('Verified', manifest.files.length, 'files for Motif Atlas', manifest.product, release);
    return;
  }
  const expected = 'motif-atlas ' + release;
  let state = await probe();
  if (state === 'offline' && flag !== '--stop') {
    const child = spawn(process.execPath, [join(root, 'launch.mjs'), '--serve'], {
      cwd: root,
      windowsHide: true,
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
    for (let n = 0; n < 75 && state === 'offline'; n++) {
      await delay(170);
      state = await probe();
    }
  }
  if (state === 'offline' && flag === '--stop') {
    console.log('Already stopped.');
    return;
  }
  if (state !== expected)
    throw new Error(
      'Port ' + port + ' is unavailable or belongs to a different build. Close that copy before relaunching.'
    );
  if (flag === '--stop') {
    if ((await probe(true)) !== 'stopped') throw new Error('Could not stop this build.');
    console.log('Stopped Motif Atlas.');
    return;
  }
  console.log('Motif Atlas ' + manifest.product + ' running at ' + origin);
  if (flag !== '--no-open') {
    const explorer = join(process.env.SystemRoot ?? 'C:/Windows', 'explorer.exe');
    const opened = spawn(explorer, [origin + '/'], { windowsHide: true, detached: true, stdio: 'ignore' });
    opened.on('error', () => console.error('Open ' + origin + ' in your browser.'));
    opened.unref();
  }
}
try {
  await launch(process.argv[2]);
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
