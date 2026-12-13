// Exercise a real Windows installation, then verify its file:// export in a new offline context.
// Pass the installed program directory, a new output folder and optionally a trusted
// Glasswater.atlas.json example backup to check against the built-in versions.
// Run after npm run verify:windows. No source imports in the page, no autoplay overrides.
import { chromium, expect } from '@playwright/test';
import { unzipSync } from 'fflate';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

const [install, output] = process.argv.slice(2);
assert(install && output, 'Pass the installed studio directory and a new evidence directory.');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const build = sha(await readFile(join(install, 'manifest.json')));
const origin = 'http://127.0.0.1:46127';
const health = await fetch(origin + '/__health', { redirect: 'error', signal: AbortSignal.timeout(3000) });
assert.equal(await health.text(), 'motif-atlas ' + build);
const dir = resolve(output);
await mkdir(dir);
const began = performance.now();
const memory = [];
const report = { build, utc: new Date().toISOString(), memory, times: {}, snapshots: [] };
const options = { viewport: { width: 1366, height: 864 }, acceptDownloads: true };
const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' });
const errors = [];
function observe(page, allowed) {
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 180)));
  page.on('request', (r) => {
    if (!allowed.some((prefix) => r.url().startsWith(prefix))) errors.push('Unexpected request');
  });
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push('HTTP ' + r.status());
  });
  page.setDefaultTimeout(45000);
}
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  report.version = browser.version();
  const sample = async (cdp, label) => {
    const { metrics } = await cdp.send('Performance.getMetrics');
    const fields = ['JSHeapUsedSize', 'JSHeapTotalSize', 'TaskDuration', 'Nodes', 'LayoutCount'];
    memory.push({
      label,
      ms: Math.round(performance.now() - began),
      ...Object.fromEntries(metrics.filter((m) => fields.includes(m.name)).map((m) => [m.name, m.value])),
    });
  };
  const app = await browser.newPage(options);
  observe(app, [origin + '/', 'blob:', 'data:']);
  const meter = await app.context().newCDPSession(app);
  await meter.send('Performance.enable');
  await app.goto(origin);
  await button(app, /Game projects/).click();
  await button(app, /Open example project/).click();
  // Use the same portable files a user gets. Only identity and creation
  // times can vary between independent example generations.
  const project = (bytes) => {
    const { data, sha256 } = JSON.parse(bytes.toString('utf8'));
    assert.equal(sha(JSON.stringify(data)), sha256);
    assert.equal(data.assets.length, 39);
    assert.equal(data.assets.filter((a) => a.versions[0].source.kind === 'music').length, 13);
    assert.equal(data.assets.filter((a) => a.versions[0].source.kind === 'effect').length, 26);
    return data;
  };
  const content = (data, regenerated = false) => {
    const { id, generation, name, ...rest } = structuredClone(data);
    if (regenerated) {
      delete rest.theme.score.meta.generatedAt;
      for (const asset of rest.assets) {
        delete asset.id;
        for (const rev of asset.versions) {
          delete rev.savedAt;
          if (rev.source.kind === 'music') delete rev.source.score.meta.generatedAt;
        }
      }
    }
    return sha(JSON.stringify(rest));
  };
  const builtIn = project(await take('Back up project', 'Example.atlas.json'));
  report.exampleContent = content(builtIn, true);
  if (process.argv[4]) {
    const source = resolve(process.argv[4]);
    const original = project(await readFile(source));
    assert.equal(original.name, builtIn.name);
    assert.equal(
      content(original, true),
      report.exampleContent,
      'Example scores or recipes changed since the saved collection'
    );
    await button(app, /Game projects/).click();
    await app.getByLabel('Restore project backup').setInputFiles(source);
    await button(app, /Game projects.*Glasswater.*\(copy\)/).waitFor();
    await button(app, 'Library').click();
    const restored = project(await take('Back up project', 'Restored.atlas.json'));
    assert.notEqual(original.id, restored.id);
    assert.equal(restored.name, original.name + ' (copy)');
    assert.equal(content(restored), content(original), 'Restore changed the saved project content');
    report.restoreContent = content(restored);
  }
  await expect(app.getByRole('checkbox', { name: 'All 39 shown' })).toBeVisible();
  await app.screenshot({ path: join(dir, 'Example.png') });
  await app.getByLabel('Search library').fill('Glasswater Pass');
  await button(app, /^Glasswater Pass/).click();
  await button(app, 'Playtest score').click();
  await sample(meter, 'library to playtest');
  const renderStart = performance.now();
  await button(app, 'Build game').click();
  await button(app, 'Download offline game').waitFor({ timeout: 180000 });
  report.times.renderMs = Math.round(performance.now() - renderStart);
  await sample(meter, 'three stems');
  async function take(buttonName, filename) {
    const start = performance.now();
    const ready = app.waitForEvent('download', { timeout: 120000 });
    await button(app, buttonName).click();
    const item = await ready;
    const path = join(dir, filename);
    await item.saveAs(path);
    const data = await readFile(path);
    report[filename] = { sha256: sha(data), bytes: data.length, ms: Math.round(performance.now() - start) };
    await sample(meter, filename);
    return data;
  }
  const zip = await take('Download game ZIP', 'Adaptive.zip');
  const files = unzipSync(zip);
  const json = (key) => JSON.parse(Buffer.from(files[key]).toString('utf8'));
  const pack = json('atlas-pack.json');
  assert.equal(Object.keys(files).length, pack.files.length + 1);
  for (const row of pack.files) {
    assert.equal(files[row.path].length, row.bytes);
    assert.equal(sha(files[row.path]), row.sha256);
  }
  const html = await take('Download offline game', 'Glasswater Pass.html');
  assert.equal(pack.frames, 2016000);
  const embedded = (key) => {
    const marker = '<script type="application/octet-stream" id="' + key + '">';
    const index = html.indexOf(marker);
    assert(index > 0);
    const end = html.indexOf('</script>', index);
    assert(end > index);
    return Buffer.from(html.toString('ascii', index + marker.length, end), 'base64');
  };
  const settings = json('atlas-runtime.json');
  assert.deepEqual(JSON.parse(embedded('atlas-settings').toString('utf8')), settings);
  assert.deepEqual(
    settings.files.map((row) => row.path),
    ['bed.wav', 'theme.wav', 'drive.wav', 'event.wav']
  );
  for (const row of settings.files) assert.equal(sha(embedded(row.path)), row.sha256);
  await app.close();
  console.log('Verified matching game files, starting offline soak', settings.title, settings.frames);
  const page = await browser.newPage({ ...options, offline: true });
  const file = pathToFileURL(join(dir, 'Glasswater Pass.html')).href;
  observe(page, [file]);
  const perf = await page.context().newCDPSession(page);
  await perf.send('Performance.enable');
  await page.addInitScript(() => {
    const taps = [];
    const starts = [];
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (to, ...args) {
      if (to instanceof AudioDestinationNode && this.context instanceof AudioContext) {
        const meter = this.context.createAnalyser();
        meter.fftSize = 32768;
        Reflect.apply(connect, this, [meter]);
        taps.push(meter);
      }
      return Reflect.apply(connect, this, [to, ...args]);
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.loop)
        starts.push({
          when: args[0],
          rate: this.buffer.sampleRate,
          frames: this.buffer.length,
          cycle: this.loopEnd,
        });
      return Reflect.apply(start, this, args);
    };
    window.stems = starts;
    // Capture on the real browser audio clock, independent of the animation frame
    // count. A small allowance covers the render quantum and display refresh.
    window.sliceAt = (t) =>
      new Promise((resolve, reject) => {
        const meter = taps[0],
          ctx = meter.context,
          rate = ctx.sampleRate;
        function step() {
          const elapsed = ctx.currentTime - starts[0].when;
          if (elapsed < t) return requestAnimationFrame(step);
          const data = new Float32Array(meter.fftSize);
          meter.getFloatTimeDomainData(data);
          const offset = Math.round(data.length - rate * (elapsed - t + 0.24));
          if (offset < 0 || offset + 8192 > data.length) return reject(Error('Capture missed its time window'));
          resolve({ t, elapsed, offset, rate, pcm: Array.from(data.slice(offset, offset + 8192)) });
        }
        step();
      });
  });
  const beginOpen = performance.now();
  await page.goto(file);
  const game = page.locator('.atlas-game');
  await button(page, 'Start game').click();
  await expect(game).toHaveAttribute('data-phase', 'running', { timeout: 45000 });
  report.times.loadAndStartMs = Math.round(performance.now() - beginOpen);
  const seconds = settings.frames / settings.sampleRate;
  const stems = await page.evaluate(() => window.stems);
  assert.equal(stems.length, 3);
  assert(
    stems.every(
      (s) =>
        s.rate === settings.sampleRate &&
        s.frames === settings.frames &&
        s.when === stems[0].when &&
        s.cycle === seconds
    )
  );
  report.stems = stems;
  const snap = async (label) => {
    const dataset = await game.evaluate((el) => ({ ...el.dataset }));
    assert.equal(dataset.phase, 'running');
    report.snapshots.push({ label, ...dataset });
    await sample(perf, label);
  };
  await page.keyboard.down('ArrowRight');
  try {
    await expect.poll(async () => Number(await game.getAttribute('data-pickups')), { timeout: 12000 }).toBe(7);
  } finally {
    await page.keyboard.up('ArrowRight');
  }
  await expect.poll(async () => Number(await game.getAttribute('data-pickup-signal'))).toBeGreaterThan(0.001);
  const go = async (name) => {
    await button(page, name).click();
    await expect(game).toHaveAttribute('data-state', name.toLowerCase());
    await snap(name);
  };
  await go('Explore');
  const clips = [];
  for (let iteration = 0; iteration < 3; iteration++) {
    const t = 15 + seconds * iteration;
    // A suspended audio clock can stall requestAnimationFrame indefinitely.
    // Keep the timeout on the runner so it still works if a page is frozen.
    let timer;
    const expiry = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('Audio clock stalled in cycle ' + iteration)), (seconds + 20) * 1000);
    });
    const { pcm, ...clock } = await Promise.race([page.evaluate((t) => window.sliceAt(t), t), expiry]).finally(() =>
      clearTimeout(timer)
    );
    const stats = await game.evaluate((el) => ({ ...el.dataset }));
    assert.equal(stats.state, 'explore');
    assert.equal(Number(stats.wraps), iteration);
    const rms = Math.sqrt(pcm.reduce((n, x) => n + x * x, 0) / pcm.length);
    assert(rms > 0.001);
    const bytes = Buffer.from(Float32Array.from(pcm).buffer);
    const label = 'cycle-' + iteration;
    await writeFile(join(dir, label + '.f32le'), bytes, { flag: 'wx' });
    report[label] = { ...clock, rms };
    clips.push(pcm);
    await snap(label);
    if (iteration === 2) break;
    for (const zone of ['Danger', 'Combat', 'Night', 'Explore']) {
      await go(zone);
      await expect.poll(async () => Number(await game.getAttribute('data-signal'))).toBeGreaterThan(0.0001);
      if (!iteration) await page.screenshot({ path: join(dir, zone + '.png') });
    }
  }
  // Normalized dot product over aligned samples. Reject a missing, muted,
  // restarted or drifting signal even if the game's own timer looks healthy.
  function match(a, b) {
    let best = { lag: 0, correlation: -1 };
    for (let lag = -512; lag <= 512; lag++) {
      let xy = 0,
        xx = 0,
        yy = 0;
      for (let i = 512; i < a.length - 512; i++) {
        const x = a[i],
          y = b[i + lag];
        xy += x * y;
        xx += x * x;
        yy += y * y;
      }
      const score = xy / Math.sqrt(xx * yy);
      if (score > best.correlation) best = { lag, correlation: score };
    }
    return best;
  }
  const matches = clips.slice(1).map((data) => match(clips[0], data));
  const control = match(clips[0], clips[0].slice().reverse());
  report.matches = matches;
  report.negative = control;
  await button(page, 'Stop').click();
  await expect(game).toHaveAttribute('data-phase', 'stopped');
  await sample(perf, 'stop');
  assert(
    matches.every((m) => m.correlation > 0.97 && Math.abs(m.lag) <= 256),
    'repeated audio drifted or changed'
  );
  assert(control.correlation < 0.95);
  assert.deepEqual(errors, []);
  report.ok = true;
  console.log(
    JSON.stringify({
      matches,
      control,
      wraps: 2,
      lights: 7,
      heapMax: Math.max(...memory.map((x) => x.JSHeapUsedSize)),
      ok: true,
    })
  );
} catch (error) {
  report.failure = error.message.slice(0, 512);
  throw error;
} finally {
  await browser.close();
  await writeFile(join(dir, 'soak.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
}
