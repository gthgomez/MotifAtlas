// Build from a reviewed dist folder, the installed signed runtime and lockfile.
import { readdir, readFile, writeFile, mkdir, stat, copyFile, lstat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, join, relative, dirname, basename } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';
const here = dirname(fileURLToPath(import.meta.url)),
  root = resolve(here, '../..');
const sha = (data) => createHash('sha256').update(data).digest('hex');
const json = (data) => JSON.stringify(data, null, 2) + '\n';
if (!process.argv[2])
  throw new Error('Pass a new Windows output folder, then optionally a verified license cache.');
const dest = resolve(process.argv[2]),
  archive = dest + '.zip';
const cache = process.argv[3] ? resolve(process.argv[3]) : undefined;
if (existsSync(dest) || existsSync(archive))
  throw new Error('Choose an unused output name. Existing builds stay intact.');
if (process.platform !== 'win32' || process.arch !== 'x64' || process.version !== 'v24.22.0')
  throw new Error('Packaging is pinned to official Node.js 24.22.0 for Windows x64.');
const nodeDigest = 'ba93f9a70bd86fce3ebbb39ec758501458453467aa92a34a0a3602d1e3fc2b9c';
if (sha(await readFile(process.execPath)) !== nodeDigest)
  throw new Error('Unexpected Node binary. Review the signed runtime before changing the pin.');
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const lock = JSON.parse(await readFile(join(root, 'package-lock.json'), 'utf8'));
if (pkg.version !== lock.packages[''].version)
  throw new Error('Refresh the package lock to match the product version.');
const files = {},
  receipts = [];
async function add(path, body) {
  if (!/^[a-zA-Z0-9 _+@.\/-]+$/.test(path) || path.startsWith('/') || path.includes('..') || files[path])
    throw new Error('Bad package path ' + path);
  const buf = typeof body === 'string' ? Buffer.from(body) : body;
  files[path] = buf;
  receipts.push({ path, bytes: buf.length, sha256: sha(buf) });
}
async function license(name, url, digest) {
  let data;
  if (cache) data = await readFile(join(cache, name));
  else {
    const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error('License request failed for ' + name);
    data = Buffer.from(await response.arrayBuffer());
  }
  if (sha(data) !== digest) throw new Error('Unexpected terms for ' + name + '. Check the upstream license.');
  await add('notices/' + name, data);
}
await license(
  'Node-LICENSE.txt',
  'https://raw.githubusercontent.com/nodejs/node/v24.22.0/LICENSE',
  '5888dbb9a1d2b18f2c3e6c5f6af1b39de658372b402a0577b002777f14c62ace'
);
await license(
  'audiojs-LICENSE.txt',
  'https://raw.githubusercontent.com/audiojs/resample/master/LICENSE',
  '8fa9a071713f6dd69c723230836ebd9fb883d8f0f5e9cc17784198046d445d8d'
);
const components = [];
const audiojs = [
  '@audio/biquad',
  '@audio/loudness-lufs',
  '@audio/loudness-truepeak',
  '@audio/resample-sinc',
  '@audio/weighting-k',
];
for (const [path, entry] of Object.entries(lock.packages)) {
  if (!path || entry.dev) continue;
  const dir = join(root, path);
  const { name, version } = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'));
  if (entry.version !== version || !entry.integrity) throw new Error('Package mismatch for ' + name);
  const licenses = (await readdir(dir)).filter((f) => /^(?:licen[cs]e|notice)\b/i.test(f));
  const attribution = [];
  for (const file of licenses) {
    const target = 'notices/' + name.replaceAll('/', '-') + '-' + file;
    attribution.push(target);
    await add(target, await readFile(join(dir, file)));
  }
  if (audiojs.includes(name)) attribution.push('notices/audiojs-LICENSE.txt');
  if (!attribution.length || !entry.license) throw new Error('Check redistribution and notices for ' + name);
  components.push({ name, version, license: entry.license, attribution, integrity: entry.integrity });
}
await add(
  'notices/components.json',
  json({
    product: pkg.name,
    version: pkg.version,
    node: process.version,
    lockSha256: sha(await readFile(join(root, 'package-lock.json'))),
    components,
  })
);
await add('runtime/node.exe', await readFile(process.execPath));
const launcher = await readFile(join(here, 'Motif Atlas.cmd'), 'utf8');
await add('Motif Atlas.cmd', launcher.replace(/\r?\n/g, '\r\n'));
for (const file of ['launch.mjs', 'READ ME.txt', 'mark.ico']) await add(file, await readFile(join(here, file)));
await add('LICENSE.txt', await readFile(join(root, 'LICENSE')));
await add('Studio guide.txt', await readFile(join(root, 'docs/studio-guide.md')));
const dist = join(root, 'dist');
for (const file of (await readdir(dist, { recursive: true })).sort()) {
  const path = join(dist, file);
  if ((await lstat(path)).isSymbolicLink()) throw new Error('Unexpected link in dist.');
  if ((await stat(path)).isFile()) {
    if (!/^(index\.html|assets\/[a-zA-Z0-9_.-]+\.(?:css|js|woff2|svg|wasm))$/.test(file.replaceAll('\\', '/')))
      throw new Error('Unexpected build artifact ' + file);
    await add('studio/' + file.replaceAll('\\', '/'), await readFile(path));
  }
}
if (!files['studio/index.html']) throw new Error('Build the studio first.');
files['manifest.json'] = Buffer.from(
  json({ version: 1, app: 'motif-atlas', product: pkg.version, files: receipts })
);
await mkdir(dest, { recursive: false });
for (const [name, body] of Object.entries(files)) {
  const target = join(dest, name);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, body, { flag: 'wx' });
}
execFileSync(join(dest, 'runtime/node.exe'), [join(dest, 'launch.mjs'), '--check'], {
  cwd: dest,
  stdio: 'inherit',
  windowsHide: true,
});
const zip = zipSync(files, { level: 5 });
await writeFile(archive, zip, { flag: 'wx' });
console.log(
  json({
    archive: basename(archive),
    product: pkg.version,
    files: receipts.length + 1,
    components: components.length,
    bytes: zip.length,
    sha256: sha(zip),
  })
);
