// Offline rendering needs a real Web Audio implementation. Drive Edge or
// Chromium in a dedicated profile. Never overwrite a previous listening set.
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { createHash } from 'node:crypto';
import { access, mkdir, writeFile, readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { unzipSync } from 'fflate';
const options = [
  'Glasswater.atlas.json',
  'Adaptive.zip',
  'Effects.zip',
  'ManaNet.zip',
  'Reliquary.zip',
  'Music.zip',
  'Study.json',
];
const names = process.argv.length > 3 ? process.argv.slice(3) : options;
if (!process.argv[2] || !names.every((n) => options.includes(n)))
  throw new Error('Pass a destination and optionally any of ' + options.join(', '));
const root = resolve(process.argv[2]);
await mkdir(root, { recursive: true });
for (const name of names)
  if (existsSync(join(root, name)) || existsSync(join(root, name.replace(/\.zip$/, ''))))
    throw new Error('Existing output ' + name);
const host = '127.0.0.1',
  port = 5186;
const server = await createServer({
  server: { host, port, strictPort: true, hmr: false, watch: null },
  logLevel: 'error',
});
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
try {
  await server.listen();
  browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined),
    headless: true,
    args: ['--disable-gpu'],
  });
  // An independent context per pack releases PCM and blob storage promptly.
  for (const name of names) {
    const ctx = await browser.newContext({ acceptDownloads: true });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (e) => {
      if (e.text().startsWith('PROGRESS')) console.log(e.text());
    });
    await page.route('**/*', (route) =>
      route
        .request()
        .url()
        .startsWith('http://' + host + ':' + port + '/')
        ? route.continue()
        : route.abort()
    );
    await page.goto('http://' + host + ':' + port + '/');
    await page.getByRole('button', { name: 'Music', exact: true }).waitFor({ timeout: 60000 });
    const event = page.waitForEvent('download', { timeout: 600000 });
    const [download, result] = await Promise.all([
      event,
      page.evaluate(async (name) => {
        const path = '/scripts/showcase-browser.ts';
        return (await import(path)).collect(name);
      }, name),
    ]);
    if (name !== download.suggestedFilename()) throw new Error('Unexpected download name.');
    const dest = join(root, name);
    await download.saveAs(dest);
    await ctx.close();
    if (errors.length) throw new Error(errors.join(' '));
    const data = await readFile(dest);
    if (data.byteLength !== result.bytes) throw new Error('Incomplete download.');
    let count = 1;
    if (name.endsWith('.zip')) {
      const files = unzipSync(data);
      const receipt = name === 'Adaptive.zip' ? 'atlas-pack.json' : 'atlas-library.json';
      const table = JSON.parse(Buffer.from(files[receipt]!).toString('utf8')).files;
      const dir = join(root, name.slice(0, -4));
      if (table.length + 1 !== Object.keys(files).length) throw new Error('Unlisted files in pack');
      for (const { path, bytes, sha256 } of table) {
        if (files[path]?.length !== bytes || sha(files[path]!) !== sha256)
          throw new Error('Checksum mismatch in ' + path);
      }
      for (const [file, body] of Object.entries(files)) {
        if (!/^[a-zA-Z0-9_.\/-]+$/.test(file) || file.startsWith('/') || file.includes('..'))
          throw new Error('Unsafe file path.');
        const path = join(dir, file);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, body, { flag: 'wx' });
      }
      count = table.length + 1;
    }
    const evidence = { ...result, count, sha256: sha(data), verified: true };
    await writeFile(dest + '.receipt.json', JSON.stringify(evidence, null, 2) + '\n', { flag: 'wx' });
    console.log(JSON.stringify(evidence));
  }
} finally {
  await browser?.close();
  await server.close();
}
