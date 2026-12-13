// Run twice around a real server shutdown / relaunch, with a dedicated test
// profile. No dev server, source imports, default browser profile or autoplay flags.
import { chromium } from '@playwright/test';
import { strict as assert } from 'node:assert';
import { createHash, randomUUID } from 'node:crypto';
import { access, readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';

const [mode, installDir, runDir] = process.argv.slice(2);
if (!['first', 'reopen'].includes(mode) || !installDir || !runDir)
  throw new Error('Pass first or reopen, installed program folder and a unique evidence directory.');
const dir = resolve(runDir);
const root = resolve(installDir);
const profile = join(dir, 'isolated-profile');
const receipt = join(dir, mode + '.json');
const digest = (data) => createHash('sha256').update(data).digest('hex');
const build = digest(await readFile(join(root, 'manifest.json')));
const url = 'http://127.0.0.1:46127';
const res = await fetch(url + '/__health', { redirect: 'error', signal: AbortSignal.timeout(3000) });
assert.equal(await res.text(), 'motif-atlas ' + build);
let previous;
if (mode === 'first') await mkdir(dir);
else {
  previous = JSON.parse(await readFile(join(dir, 'first.json'), 'utf8'));
  assert.equal(previous.build, build);
  assert.equal(previous.profile, profile);
  await access(profile);
}
if (existsSync(receipt)) throw new Error('Use a fresh evidence folder for each test.');
const game = previous?.game ?? 'Orchard · ' + randomUUID().slice(0, 8);
const report = {
  mode,
  game,
  profile,
  build,
  root,
  timesMs: {},
  resources: [],
  checks: {},
  utc: new Date().toISOString(),
};
const begin = performance.now();
const context = await chromium.launchPersistentContext(profile, {
  channel: 'msedge',
  headless: true,
  acceptDownloads: true,
  viewport: { width: 1366, height: 850 },
  reducedMotion: 'reduce',
});
try {
  const errors = [];
  const page = context.pages()[0] ?? (await context.newPage());
  page.setDefaultTimeout(60000);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push('HTTP ' + r.status());
  });
  page.on('request', (r) => {
    if (![url + '/', 'blob:', 'data:'].some((prefix) => r.url().startsWith(prefix)))
      errors.push('Outbound request');
  });
  await page.addInitScript(() => {
    const probes = [];
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (to, ...args) {
      if (to instanceof AudioDestinationNode && this.context instanceof AudioContext) {
        const meter = this.context.createAnalyser();
        meter.fftSize = 4096;
        Reflect.apply(connect, this, [meter]);
        probes.push(meter);
      }
      return Reflect.apply(connect, this, [to, ...args]);
    };
    window.liveMeter = () =>
      probes.reduce((max, meter) => {
        if (meter.context.state !== 'running') return max;
        const buffer = new Float32Array(meter.fftSize);
        meter.getFloatTimeDomainData(buffer);
        return Math.max(max, Math.sqrt(buffer.reduce((sum, x) => sum + x * x, 0) / buffer.length));
      }, 0);
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  const sample = async (label) => {
    const { metrics } = await cdp.send('Performance.getMetrics');
    const wanted = ['JSHeapUsedSize', 'JSHeapTotalSize', 'TaskDuration', 'Nodes', 'LayoutCount'];
    report.resources.push({
      label,
      ...Object.fromEntries(metrics.filter((m) => wanted.includes(m.name)).map((m) => [m.name, m.value])),
    });
  };
  const time = (label, from) => {
    report.timesMs[label] = Math.round(performance.now() - from);
  };
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' });
  const click = (name) => button(name).click();
  async function signal(key) {
    let peakRms = 0;
    const since = performance.now();
    for (let j = 0; j < 70; j++) {
      peakRms = Math.max(peakRms, await page.evaluate(() => window.liveMeter()));
      if (peakRms > 0.005) break;
      await delay(45);
    }
    assert.ok(peakRms > 0.005, 'Expected signal from ' + key);
    report.checks[key + 'Rms'] = peakRms;
    time(key + 'Signal', since);
  }
  async function download(label, key) {
    const start = performance.now();
    const event = page.waitForEvent('download');
    await click(label);
    const transfer = await event;
    const bytes = await readFile(await transfer.path());
    assert.ok(bytes.length > 60);
    report.checks[key] = { bytes: bytes.length, sha256: digest(bytes) };
    const suffix = { score: '.score.json', wav: '.wav', midi: '.mid', backup: '.atlas.json' }[key];
    await writeFile(join(dir, mode + suffix), bytes, { flag: 'wx' });
    time(key, start);
    return bytes;
  }
  await page.goto(url + '/');
  await button('Music').waitFor();
  time('browserAndStudio', begin);
  report.browser = await page.evaluate(() => navigator.userAgent);
  await sample('open');
  if (mode === 'first') {
    await click(/Game projects/);
    await page.getByLabel('New project name').fill(game);
    await click('Create project');
    await button('Game projects · ' + game).waitFor();
    await page.getByLabel('Starting point').selectOption('boss');
    await page.getByLabel('Length (bars)').selectOption('8');
    await page.getByLabel('Seed (deterministic)').fill('46810');
    const start = performance.now();
    await click('Generate music');
    await page.getByRole('status').filter({ hasText: '46810' }).waitFor();
    time('compose', start);
    await button('Edit Lead notes').focus();
    await page.keyboard.press('Enter');
    await page.getByLabel('Velocity', { exact: true }).fill('71');
    await click('Hear note');
    await signal('note');
    await click('Apply note');
    await page.getByRole('textbox', { name: 'Asset name' }).fill('Moor gate');
    await click('Save to library');
    await page.getByRole('status').filter({ hasText: 'version 1' }).waitFor();
  } else {
    await button('Game projects · ' + game).waitFor();
    await click('Load');
    await page.getByRole('textbox', { name: 'Asset name' }).waitFor();
    assert.equal(await page.getByRole('textbox', { name: 'Asset name' }).inputValue(), 'Moor gate');
  }
  const score = JSON.parse((await download('Export JSON', 'score')).toString()).composition;
  if (previous) {
    const saved = JSON.parse(await readFile(join(dir, 'first.score.json'), 'utf8'));
    assert.deepEqual(score, saved.composition);
  }
  assert.equal(score.meta.settings.seed, 46810);
  assert.equal(score.tracks[0].events[0].velocity, 71);
  report.checks.eventDigest = digest(JSON.stringify(score.tracks));
  if (previous) assert.equal(report.checks.eventDigest, previous.checks.eventDigest);
  await click('Play');
  await signal('play');
  await click('Pause');
  await button('Play').waitFor();
  await click('Stop');
  await sample('after playback');
  const wav = await download('Export WAV', 'wav');
  assert.equal(wav.subarray(0, 4).toString(), 'RIFF');
  assert.equal(wav.readUInt32LE(4) + 8, wav.length);
  assert.ok(wav.indexOf('smpl') > 0);
  if (previous) {
    assert.equal(wav.length, previous.checks.wav.bytes);
    report.checks.sameWaveBytes = previous.checks.wav.sha256 === report.checks.wav.sha256;
    const before = await readFile(join(dir, 'first.wav'));
    assert.equal(digest(before), previous.checks.wav.sha256);
    const stop = 44 + wav.readUInt32LE(40);
    assert.deepEqual(before.subarray(0, 44), wav.subarray(0, 44));
    assert.deepEqual(before.subarray(stop), wav.subarray(stop));
    let maxDelta = 0,
      changed = 0,
      power = 0;
    for (let i = 44; i < stop; i += 2) {
      const delta = Math.abs(before.readInt16LE(i) - wav.readInt16LE(i));
      if (delta) changed++;
      maxDelta = Math.max(maxDelta, delta);
      power += delta * delta;
    }
    const samples = (stop - 44) / 2;
    report.checks.waveDifference = {
      changed,
      samples,
      maxDelta,
      rmsDbfs: power ? 10 * Math.log10(power / samples / 32768 ** 2) : null,
    };
    console.log('PCM comparison', report.checks.waveDifference);
    assert.ok(maxDelta <= 2 && power / samples < 1, 'Unexpected PCM difference across browser restart');
  }
  await sample('after WAV');
  await page.screenshot({ path: join(dir, mode + '-music.png') });
  const midi = await download('Export MIDI', 'midi');
  assert.equal(midi.subarray(0, 4).toString(), 'MThd');
  if (previous) assert.equal(report.checks.midi.sha256, previous.checks.midi.sha256);
  if (mode === 'first') {
    await click('Sound FX');
    await page.getByLabel('Search effects').fill('level');
    await page.locator('.preset-list button').first().click();
    await button('Preview effect').waitFor();
    await click('Preview effect');
    await signal('effect');
    await page.getByRole('textbox', { name: 'Asset name' }).fill('Signal beacon');
    await click('Save to library');
    await page.getByRole('status').filter({ hasText: 'version 1' }).waitFor();
  }
  await click('Library');
  await button('Open').first().waitFor();
  const method = await download('Back up project', 'backup');
  const backup = JSON.parse(method.toString());
  assert.equal(backup.data.name, game);
  assert.equal(digest(JSON.stringify(backup.data)), backup.sha256);
  assert.deepEqual(
    backup.data.assets.map((a) => a.name),
    ['Signal beacon', 'Moor gate']
  );
  if (previous) assert.equal(backup.sha256, previous.checks.libraryHash);
  report.checks.libraryHash = backup.sha256;
  await click('Listen to Signal beacon v1');
  await signal('library');
  await sample('library');
  await page.screenshot({ path: join(dir, mode + '-library.png') });
  assert.deepEqual(errors, []);
  time('total', begin);
  await writeFile(receipt, JSON.stringify(report, null, 2), { flag: 'wx' });
  console.log(JSON.stringify(report));
} finally {
  await context.close();
}
