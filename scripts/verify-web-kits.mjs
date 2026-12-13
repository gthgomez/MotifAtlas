// Browser acceptance tests against the materialized exports. This server
// is only for the duration of the test and exposes a fixed list of files.
import { chromium, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join, extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { strict as assert } from 'node:assert';
import { events } from '../integrations/reliquary/effects.js';

const [collection, output, room, only] = process.argv.slice(2);
assert(
  collection && output,
  'Pass the exported collection, a fresh evidence folder and optionally a listening directory.'
);
const dest = resolve(output);
await mkdir(dest);
const evidence = {};
const byName = {
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json',
  '.js': 'text/javascript',
  '.wav': 'audio/wav',
  '.css': 'text/css',
};
const host = '127.0.0.1';
const button = (page, name) => page.getByRole('button', { name, exact: true });
const record = async (name, value) => {
  evidence[name] = value;
  await writeFile(join(dest, name + '.json'), JSON.stringify(value, null, 2), { flag: 'wx' });
};
const preview = {
  Adaptive: new Set([
    '/browser/index.html',
    '/browser/atlas.js',
    '/browser/game.css',
    '/atlas-runtime.json',
    '/bed.wav',
    '/drive.wav',
    '/theme.wav',
    '/event.wav',
  ]),
  Reliquary: new Set([
    '/index.html',
    '/effects.js',
    '/soundboard.js',
    '/atlas-effects.json',
    ...events.map((name) => '/audio/' + name + '.wav'),
  ]),
};
async function runBundle(browser, name, test) {
  let damage = '';
  const server = createServer(async (req, res) => {
    try {
      const file = req.url;
      if (req.method !== 'GET' || !preview[name].has(file)) {
        res.writeHead(404).end();
        return;
      }
      const data = await readFile(join(collection, name, file.slice(1)));
      if (file === damage) data[111] ^= 1;
      res.writeHead(200, {
        'Content-Type': byName[extname(file)],
        'Cache-Control': 'no-store',
        'Content-Length': data.length,
      });
      res.end(data);
    } catch {
      res.writeHead(500).end();
    }
  });
  await new Promise((ok, fail) => server.once('error', fail).listen(0, host, ok));
  const origin = 'http://' + host + ':' + server.address().port;
  for (const path of [
    'atlas-pack.json',
    'atlas-library.json',
    'score.motif.json',
    'event.recipe.json',
    'audio/reference.wav',
  ])
    assert.equal((await fetch(origin + '/' + path)).status, 404);
  const page = await browser.newPage({ viewport: { width: 1120, height: 812 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/*', (route) =>
    route
      .request()
      .url()
      .startsWith(origin + '/')
      ? route.continue()
      : route.abort()
  );
  try {
    await page.goto(origin + (name === 'Adaptive' ? '/browser' : '') + '/index.html');
    await test(page, (path) => {
      damage = path;
    });
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
    await new Promise((ok) => server.close(ok));
  }
}

async function effects(page, corrupt) {
  await button(page, 'Enable sound').click();
  await expect(page.getByText('15 events ready')).toBeVisible({ timeout: 15000 });
  const meter = page.locator('meter');
  const names = await page.locator('[data-event]').evaluateAll((els) => els.map((e) => e.dataset.event));
  assert.equal(new Set(names).size, 15);
  const metrics = [];
  const voices = async () => Number(await meter.getAttribute('data-voices'));
  for (const key of names) {
    await page.locator('[data-event="' + key + '"]').click();
    await expect.poll(async () => Number(await meter.getAttribute('data-peak'))).toBeGreaterThan(0.0002);
    await expect.poll(voices).toBe(0);
    metrics.push({ key, peak: Number(await meter.getAttribute('data-peak')) });
    // Require an empty analysis window between events.
    await expect.poll(async () => Number(await meter.evaluate((m) => m.value))).toBeLessThan(0.00005);
  }
  const cap = await page.evaluate(() => {
    const effect = document.querySelector('[data-event="level"]');
    for (let n = 0; n < 5; n++) effect.click();
    return document.querySelector('output').value;
  });
  assert.equal(cap, 'Four voices in use');
  await expect.poll(voices).toBe(4);
  await page.screenshot({ path: join(dest, 'reliquary.png') });
  await button(page, 'Stop').click();
  await expect.poll(voices).toBe(0);
  corrupt('/audio/hit.wav');
  await page.reload();
  await button(page, 'Enable sound').click();
  await expect(page.getByText('Checksum mismatch for hit')).toBeVisible();
  assert.equal(await page.locator('[data-event]:disabled').count(), 15);
  await record('effects', { metrics, cap, invalid: 'hit.wav payload rejected' });
}

async function game(page, corrupt) {
  const panel = page.locator('.atlas-game');
  const take = () => panel.evaluate((el) => ({ ...el.dataset }));
  await button(page, 'Start game').click();
  await expect(panel).toHaveAttribute('data-phase', 'running', { timeout: 15000 });
  await expect.poll(async () => Number((await take()).signal)).toBeGreaterThan(0.0001);
  await page.keyboard.down('ArrowRight');
  try {
    await expect.poll(async () => Number((await take()).pickups)).toBeGreaterThan(0);
  } finally {
    await page.keyboard.up('ArrowRight');
  }
  await expect.poll(async () => Number((await take()).pickupSignal)).toBeGreaterThan(0.001);
  const states = [await take()];
  for (const [name, gain] of [
    ['Danger', 0.62],
    ['Combat', 1],
    ['Night', 0],
    ['Explore', 0.12],
  ]) {
    await button(page, name).click();
    await expect(panel).toHaveAttribute('data-state', name.toLowerCase());
    await expect.poll(async () => Number((await take()).drive)).toBeCloseTo(gain, 2);
    await expect.poll(async () => Number((await take()).signal)).toBeGreaterThan(0.0001);
    states.push(await take());
    if (name === 'Combat') await page.screenshot({ path: join(dest, 'browser-game.png'), fullPage: true });
  }
  assert(Number(states.at(-1).transitions) >= 4);
  await expect
    .poll(async () => Number((await take()).wraps), { timeout: 68000, intervals: [500, 1000] })
    .toBeGreaterThan(0);
  await expect.poll(async () => Number((await take()).signal)).toBeGreaterThan(0.0001);
  states.push(await take());
  await button(page, 'Stop').click();
  await expect(panel).toHaveAttribute('data-phase', 'stopped');
  corrupt('/bed.wav');
  await page.reload();
  await button(page, 'Start game').click();
  await expect(panel).toHaveAttribute('data-phase', 'error');
  const error = (await take()).error;
  assert.match(error, /SHA-256 mismatch for bed.wav/);
  await record('game', { states, error });
}

async function listening(browser) {
  const page = await browser.newPage({ viewport: { width: 1130, height: 1012 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  try {
    await page.goto(pathToFileURL(resolve(room, 'Listen.html')).href);
    const a = page.locator('audio');
    await expect(a).toHaveCount(2);
    await a.first().evaluate((el) => el.play());
    await expect.poll(() => a.first().evaluate((el) => el.currentTime)).toBeGreaterThan(0.11);
    await a.nth(1).evaluate((el) => el.play());
    assert(await a.first().evaluate((el) => el.paused));
    await page.screenshot({ path: join(dest, 'listening-room.png'), fullPage: true });
    const counted = [];
    for (const [index, expected] of [
      [0, 5],
      [1, 13],
      [2, 26],
    ]) {
      await page.locator('#mode').selectOption({ index });
      const total = await page.evaluate(async () => {
        let n = 0;
        for (;;) {
          const clips = Array.from(document.querySelectorAll('audio'));
          await Promise.all(
            clips.map(
              (el) =>
                new Promise((ok, fail) => {
                  if (el.readyState >= 1) {
                    ok();
                    return;
                  }
                  if (el.error) {
                    fail(Error('Missing media'));
                    return;
                  }
                  const timer = setTimeout(() => fail(Error('Timeout opening ' + el.src)), 5000);
                  el.onloadedmetadata = () => {
                    clearTimeout(timer);
                    ok();
                  };
                })
            )
          );
          if (clips.some((el) => !(el.duration > 0))) throw Error('Missing duration');
          n++;
          const b = document.querySelector('#next');
          if (b.disabled) break;
          if (n >= 30) throw Error('No end of list');
          b.click();
        }
        return n;
      });
      assert.equal(total, expected);
      counted.push(total);
    }
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#save').click()]);
    const ratings = JSON.parse(await readFile(await download.path(), 'utf8'));
    assert.equal(ratings.format, 'motif-atlas-listener');
    assert.equal(ratings.revealed, false);
    assert.deepEqual(
      ratings.sets.map((set) => set.length),
      counted
    );
    assert.equal(
      ratings.sets
        .flat()
        .flatMap((x) => x.tracks)
        .filter((t) => Object.keys(t.rating).length).length,
      0
    );
    await download.delete();
    page.once('dialog', (d) => d.accept());
    await page.locator('#reveal').click();
    await expect(page.locator('#reveal')).toBeDisabled();
    assert.deepEqual(errors, []);
    await record('room', { trials: counted, playedTwo: true, syntheticRatingsRetained: false });
  } finally {
    await page.close();
  }
}

const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined),
  args: ['--renderer-process-limit=2', '--disable-background-networking'],
});
try {
  if (!only || only === 'effects') await runBundle(browser, 'Reliquary', effects);
  if (room && (!only || only === 'listening')) await listening(browser);
  if (!only || only === 'game') await runBundle(browser, 'Adaptive', game);
  assert(Object.keys(evidence).length > 0);
  console.log('Verified', Object.keys(evidence).join(', '));
} finally {
  await browser.close();
}
