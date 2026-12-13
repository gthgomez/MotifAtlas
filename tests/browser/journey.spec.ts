import { test, expect, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { unzipSync } from 'fflate';
import { decodeWav, encodeWav, levels } from '../../src/engine';

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });
async function download(page: Page, name: string) {
  const event = page.waitForEvent('download', { timeout: 60000 });
  await button(page, name).click();
  const path = await (await event).path();
  return readFile(path!);
}
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const json = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes));
function verifyFiles(bytes: Uint8Array, key: string) {
  const files = unzipSync(bytes);
  const receipt = json(files[key]!);
  expect(receipt.files.length).toBe(Object.keys(files).length - 1);
  for (const row of receipt.files) {
    expect(files[row.path]!.length).toBe(row.bytes);
    expect(hash(files[row.path]!)).toBe(row.sha256);
  }
  return { files, receipt };
}
function tone() {
  const channels = [0.4, 0.12].map((volume, i) =>
    Float32Array.from({ length: 44100 }, (_, n) =>
      n < 100 || n >= 44000 ? 0 : volume * Math.sin((2 * Math.PI * (i + 1) * 374 * n) / 44100)
    )
  );
  return Buffer.from(encodeWav({ sampleRate: 44100, channels }));
}

const faults = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const messages: string[] = [];
  faults.set(page, messages);
  page.on('pageerror', (e) => messages.push(e.message));
  page.on('console', (e) => {
    if (e.type() === 'error') messages.push(e.text().slice(0, 180));
  });
  page.on('response', (r) => {
    if (r.status() >= 400) messages.push(r.status() + ' ' + r.url());
  });
  page.on('request', (r) => {
    if (!/^(http:\/\/127\.0\.0\.1:|data:|blob:)/.test(r.url())) messages.push('Unexpected outbound resource');
  });
  // Passive probes are attached only where the app connects to the real destination.
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect;
    const probes: { analyser: AnalyserNode; buffer: Float32Array<ArrayBuffer> }[] = [];
    AudioNode.prototype.connect = function (this: AudioNode, target: AudioNode, ...args: number[]) {
      if (target instanceof AudioDestinationNode && this.context instanceof AudioContext) {
        const analyser = this.context.createAnalyser();
        analyser.fftSize = 4096;
        Reflect.apply(connect, this, [analyser]);
        probes.push({ analyser, buffer: new Float32Array(4096) });
      }
      return Reflect.apply(connect, this, [target, ...args]);
    } as typeof connect;
    (window as any).studioSignal = () => {
      let rms = 0;
      for (const { analyser, buffer } of probes)
        if (analyser.context.state === 'running') {
          analyser.getFloatTimeDomainData(buffer);
          rms = Math.max(rms, Math.sqrt(buffer.reduce((sum, v) => sum + v * v, 0) / buffer.length));
        }
      return { rms, count: probes.length };
    };
  });
  await page.goto('/');
  await expect(button(page, 'Music')).toBeVisible({ timeout: 40000 });
});
test.afterEach(({ page }) => expect(faults.get(page)).toEqual([]));
const signal = (page: Page) =>
  page.evaluate(() => (window as any).studioSignal() as { rms: number; count: number });

test('project, hand edit, A/B, revision, invalid import, tags, backup and restore', async ({ page }) => {
  await button(page, /Game projects/).click();
  await page.getByLabel('New project name').fill('Moon Orchard');
  await button(page, 'Create project').click();
  await expect(button(page, /Game projects · Moon Orchard/)).toBeVisible();
  const length = page.getByLabel('Length (bars)');
  await length.selectOption('8');
  await button(page, 'Generate music').click();
  await button(page, 'Create Variation').click();
  const newer = await page.getByLabel('Seed (deterministic)').inputValue();
  await button(page, /Switch to take A/).click();
  await expect(page.getByLabel('Seed (deterministic)')).toHaveValue('42819');
  await button(page, /Switch to take B/).click();
  await expect(page.getByLabel('Seed (deterministic)')).toHaveValue(newer);
  await button(page, 'Edit Lead notes').focus();
  await page.keyboard.press('Enter');
  await page.getByLabel('Velocity', { exact: true }).fill('47');
  await button(page, 'Apply note').click();
  await button(page, 'Undo note edit').click();
  await button(page, 'Redo note edit').click();
  await page.getByLabel('Instrument for Lead').selectOption('music-box');
  await page.getByRole('textbox', { name: 'Asset name' }).fill('Orchard trail');
  await button(page, 'Save to library').click();
  await expect(page.getByRole('status')).toContainText('version 1');
  const score = JSON.parse((await download(page, 'Export JSON')).toString());
  expect(score.composition.tracks[0].events[0].velocity).toBe(47);
  expect(score.composition.tracks[0].instrumentId).toBe('music-box');
  await button(page, 'Mute Bass').click();
  await button(page, 'Save version').click();
  await expect(page.getByRole('status')).toContainText('version 2');
  await button(page, 'Library').click();
  await button(page, 'Favorite Orchard trail').click();
  await expect(button(page, 'Favorite Orchard trail')).toHaveAttribute('aria-pressed', 'true');
  await button(page, /^Orchard trail/).click();
  await page.getByLabel(/Tags · comma/).fill('orchard, night');
  await button(page, 'Save details').click();
  await expect(page.getByRole('status')).toContainText('Details saved');
  await button(page, 'Favorites').click();
  await page.getByLabel('Search library').fill('night');
  await expect(button(page, 'Open')).toBeVisible();
  const backup = await download(page, 'Back up project');
  const saved = json(backup);
  expect(saved.data.assets[0].versions).toHaveLength(2);
  expect(saved.data.assets[0].tags).toEqual(['orchard', 'night']);
  await page.reload();
  await button(page, 'Load').click();
  const after = json(await download(page, 'Export JSON'));
  expect(after.composition.tracks.find((t: any) => t.role === 'bass').volume).toBe(0);
  expect(after.composition.tracks[0].events[0].velocity).toBe(47);
  await page
    .getByLabel('Import score JSON')
    .setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await expect(page.getByRole('alert')).toContainText(/Invalid project|unknown|invalid/i);
  expect(json(await download(page, 'Export JSON')).composition).toEqual(after.composition);
  await button(page, /Game projects/).click();
  await page
    .getByLabel('Restore project backup')
    .setInputFiles({ name: 'b.atlas.json', mimeType: 'application/json', buffer: backup });
  await expect(button(page, /Moon Orchard \(copy\)/)).toBeVisible();
  await button(page, 'Library').click();
  const copy = json(await download(page, 'Back up project')).data;
  expect(copy.assets).toEqual(saved.data.assets);
  expect(copy.id).not.toBe(saved.data.id);
  await button(page, /Game projects/).click();
  saved.data.name = 'Corrupted';
  await page.getByLabel('Restore project backup').setInputFiles({
    name: 'tampered.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(saved)),
  });
  await expect(page.getByRole('alert')).toContainText('checksum');
  await expect(button(page, /Moon Orchard \(copy\)/)).toBeVisible();
  await page.screenshot({ path: 'test-results/library.png' });
});

test('effects generate real audible PCM, reload a variation, create a related family and encode Ogg', async ({
  page,
}) => {
  await button(page, 'Sound FX').click();
  await page.getByLabel('Effect category').selectOption('Movement');
  await button(page, /Step through grass/).click();
  await page.getByRole('slider', { name: 'Pitch', exact: true }).fill('-3');
  await page.getByRole('slider', { name: 'Duration', exact: true }).fill('1.35');
  await page.getByRole('slider', { name: 'Brightness' }).fill('0.7');
  await page.getByLabel('Add layer from preset').selectOption('step-stone');
  await page.getByRole('slider', { name: 'Level' }).last().fill('0.18');
  await button(page, 'Preview effect').click();
  await expect
    .poll(async () => (await signal(page)).rms, { intervals: [30, 50, 80, 100] })
    .toBeGreaterThan(0.0001);
  await button(page, 'Stop preview').click();
  const wav = await download(page, 'Export audio');
  const stats = levels(decodeWav(wav));
  expect(stats.seconds).toBeCloseTo(1.35, 3);
  expect(stats.peak).toBeGreaterThan(0.05);
  expect(stats.clipped).toBe(0);
  await button(page, 'Vary effect').click();
  const next = await download(page, 'Export audio');
  expect(hash(next)).not.toBe(hash(wav));
  await button(page, /Switch to take A/).click();
  expect(hash(await download(page, 'Export audio'))).toEqual(hash(wav));
  await button(page, 'Save to library').click();
  await expect(page.getByRole('status')).toContainText('version 1');
  await button(page, 'Save four variations').click();
  await expect(page.getByRole('status')).toContainText('four variations');
  await page.screenshot({ path: 'test-results/effects.png', fullPage: true });
  await button(page, 'Library').click();
  await page.getByRole('checkbox', { name: 'All 5 shown' }).check();
  await page.getByRole('combobox', { name: 'Export format' }).selectOption('roblox');
  const { files, receipt } = verifyFiles(await download(page, 'Export pack'), 'atlas-library.json');
  expect(receipt.assets).toHaveLength(5);
  expect(new Set(receipt.assets.map((a: any) => hash(files[a.path]!))).size).toBe(5);
  for (const a of receipt.assets) {
    expect(Buffer.from(files[a.path]!).toString('ascii', 0, 4)).toBe('OggS');
    const audio = await page.evaluate(async (b) => {
      const c = new AudioContext({ sampleRate: 44100 });
      const buffer = await c.decodeAudioData(Uint8Array.from(atob(b), (v) => v.charCodeAt(0)).buffer);
      await c.close();
      return {
        stereo: buffer.numberOfChannels === 2,
        sec: buffer.duration,
        level: buffer.getChannelData(0).reduce((s, v) => Math.max(s, Math.abs(v)), 0),
      };
    }, Buffer.from(files[a.path]!).toString('base64'));
    expect(audio.stereo).toBe(true);
    expect(audio.sec).toBeCloseTo(1.35, 2);
    expect(audio.level).toBeGreaterThan(0.05);
  }
  await page.reload();
  await button(page, 'Library').click();
  await button(page, /^Step through grass/)
    .last()
    .click();
  await button(page, 'Edit effect').click();
  expect(hash(await download(page, 'Export audio'))).toEqual(hash(wav));
});

test('WAV importer, rights gate, exact edit history, reversible mix, portable recording and QA', async ({
  page,
}) => {
  await button(page, 'Sound FX').click();
  await button(page, 'Save to library').click();
  await expect(page.getByRole('status')).toContainText('version 1');
  await button(page, 'Editor').click();
  const input = page.getByLabel('Import WAV');
  const upload = (buffer: Buffer) => input.setInputFiles({ name: 'two-tone.wav', mimeType: 'audio/wav', buffer });
  await upload(Buffer.from('invalid'));
  await expect(page.getByRole('alert')).toContainText(/WAV|audio/);
  const bytes = tone();
  await upload(bytes);
  await expect(button(page, 'Export audio')).toBeDisabled();
  await button(page, 'Save to library').click();
  await expect(page.getByRole('status')).toContainText('version 1');
  await button(page, 'Library').click();
  await page.getByRole('checkbox', { name: 'Select two-tone' }).check();
  await button(page, 'Export pack').click();
  await expect(page.getByRole('alert')).toContainText(/rights/);
  await button(page, 'Editor').click();
  await page
    .getByRole('textbox', { name: 'Source and terms' })
    .fill('Local sine test fixture generated by this test. Permission for local QA.');
  await page.getByRole('checkbox', { name: /I have rights/ }).check();
  await page.getByLabel('Mix saved asset').selectOption({ index: 1 });
  await page.getByLabel('Offset (seconds)').fill('0.2');
  await expect(page.getByRole('button', { name: 'Remove layer' })).toBeVisible();
  await button(page, 'Trim silence').click();
  const start = page.getByLabel('Start frame', { exact: true });
  await expect(start).toHaveValue('100');
  await start.fill('4410');
  await page.getByLabel('End frame', { exact: true }).fill('39690');
  await button(page, 'Fade 10 ms').click();
  await page.getByLabel('Channels', { exact: true }).selectOption('mono');
  await page.getByLabel('Sample rate', { exact: true }).selectOption('32000');
  await page.getByLabel('Normalize', { exact: true }).selectOption('loudness');
  await page.getByLabel('Loudness target', { exact: true }).fill('-21');
  await page.getByLabel('Remove DC offset').check();
  await page.getByLabel('Loop selection').check();
  await page.getByLabel('Edge crossfade').fill('20');
  await button(page, 'Undo processing').click();
  await expect(page.getByLabel('Edge crossfade')).toHaveValue('0');
  await button(page, 'Redo processing').click();
  await expect(page.getByLabel('Edge crossfade')).toHaveValue('20');
  await button(page, 'Preview audio').click();
  await expect.poll(async () => (await signal(page)).rms).toBeGreaterThan(0.01);
  await button(page, 'Stop preview').click();
  const delivery = await download(page, 'Export audio');
  const pcm = decodeWav(delivery);
  expect(pcm.sampleRate).toBe(32000);
  expect(pcm.channels.length).toBe(1);
  expect(pcm.channels[0]).toHaveLength(24960);
  expect(pcm.loop).toEqual({ start: 0, endExclusive: 24960 });
  expect(levels(pcm).clipped).toBe(0);
  expect(hash(await download(page, 'Original WAV'))).toBe(hash(bytes));
  await button(page, 'Save version').click();
  await expect(page.getByRole('status')).toContainText('version 2');
  await page.screenshot({ path: 'test-results/editor.png', fullPage: true });
  await button(page, 'Library').click();
  const exported = await download(page, 'Back up project');
  const payload = json(exported).data;
  expect(payload.assets[0].versions[1].overlay.offset).toBe(0.2);
  expect(Object.keys(payload.sources)).toEqual([hash(bytes)]);
  await button(page, /Game projects/).click();
  await page
    .getByLabel('Restore project backup')
    .setInputFiles({ name: 'copy.atlas.json', mimeType: 'application/json', buffer: exported });
  await expect(button(page, /First soundtrack \(copy\)/)).toBeVisible();
  await button(page, 'Library').click();
  await page.getByLabel('Search library').fill('two-tone');
  await button(page, 'Open').click();
  expect(hash(await download(page, 'Export audio'))).toBe(hash(delivery));
  await page.getByLabel('End frame', { exact: true }).fill('1');
  await expect(page.getByRole('alert')).toContainText('Trim');
  await expect(button(page, 'Save version')).toBeDisabled();
  await button(page, 'Reset processing').click();
  const restored = decodeWav(await download(page, 'Export audio'));
  expect(restored.channels).toHaveLength(2);
  expect(restored.channels[0]).toHaveLength(44100);
});

test('soundtrack collections follow a shared theme and survive stale-window conflicts', async ({
  page,
  context,
}) => {
  await button(page, 'Library').click();
  await button(page, 'Generate soundtrack').click();
  await button(page, 'Create 10 cues').click();
  await expect(page.getByRole('checkbox', { name: 'All 10 shown' })).toBeChecked();
  const { data } = json(await download(page, 'Back up project'));
  expect(data.assets).toHaveLength(10);
  const theme = data.theme.score.motifs[0].notes.map((n: any) => n.pitchOffset);
  for (const item of data.assets) {
    const score = item.versions[0].source.score;
    expect(score.motifs[0].notes.map((n: any) => n.pitchOffset)).toEqual(theme);
  }
  const other = await context.newPage();
  await other.goto('/');
  await button(other, 'Library').click();
  await page
    .getByRole('button', { name: /Favorite / })
    .first()
    .click();
  await expect(page.getByRole('status')).toContainText('Added to favorites');
  await other
    .getByRole('button', { name: /Favorite / })
    .last()
    .click();
  await expect(other.getByRole('alert')).toContainText('another window');
  await other.reload();
  await button(other, 'Library').click();
  await button(other, 'Favorites').click();
  await expect(button(other, 'Open')).toHaveCount(1);
  await other.close();
});

test('browser game schedules transitions through an actual wrap and exports a hash-checked pack', async ({
  page,
}, info) => {
  await button(page, 'Playtest').click();
  await button(page, 'Game with stems').click();
  await button(page, 'Build game').click();
  const game = page.locator('.atlas-game');
  await expect(button(page, 'Start game')).toBeVisible({ timeout: 60000 });
  await button(page, 'Start game').click();
  await expect(game).toHaveAttribute('data-phase', 'running');
  await expect.poll(async () => (await signal(page)).rms).toBeGreaterThan(0.0001);
  await page.keyboard.down('ArrowRight');
  try {
    await expect.poll(async () => Number(await game.getAttribute('data-pickups'))).toBeGreaterThan(0);
  } finally {
    await page.keyboard.up('ArrowRight');
  }
  await expect.poll(async () => Number(await game.getAttribute('data-pickup-signal'))).toBeGreaterThan(0.001);
  const metrics = [];
  for (const [name, drive] of [
    ['Danger', 0.62],
    ['Combat', 1],
    ['Night', 0],
    ['Explore', 0.12],
  ] as const) {
    await button(page, name).click();
    await expect(game).toHaveAttribute('data-state', name.toLowerCase());
    await expect.poll(async () => Number(await game.getAttribute('data-drive'))).toBeCloseTo(drive, 2);
    metrics.push(await game.evaluate((el) => ({ ...(el as HTMLElement).dataset })));
    if (name === 'Combat') await page.screenshot({ path: 'test-results/playtest.png', fullPage: true });
  }
  await expect.poll(async () => Number(await game.getAttribute('data-transitions'))).toBeGreaterThanOrEqual(4);
  await expect
    .poll(async () => Number(await game.getAttribute('data-wraps')), { timeout: 32000 })
    .toBeGreaterThan(0);
  await expect.poll(async () => (await signal(page)).rms).toBeGreaterThan(0.001);
  metrics.push(await game.evaluate((el) => ({ ...(el as HTMLElement).dataset })));
  await info.attach('adaptive-mixer', { body: JSON.stringify(metrics), contentType: 'application/json' });
  await button(page, 'Stop').click();
  await expect(game).toHaveAttribute('data-phase', 'stopped');
  const bytes = await download(page, 'Download game ZIP');
  const { files, receipt } = verifyFiles(bytes, 'atlas-pack.json');
  expect(receipt.rights.status).toBe('generated');
  expect(receipt.stems).toHaveLength(3);
  expect(
    ['bed', 'theme', 'drive', 'mix'].map((key) => decodeWav(files[key + '.wav']!).channels[0]!.length)
  ).toEqual(Array(4).fill(receipt.frames));
  expect(files['project.godot']).toBeDefined();
  expect(files['browser/atlas.js']).toBeDefined();
  expect(files['roblox/AtlasAudio.luau']).toBeDefined();
  const { format, version, bpm, beatsPerBar, sampleRate, frames, loop, gains } = receipt;
  const config = { format, version, bpm, beatsPerBar, sampleRate, frames, loop, gains };
  expect(json(files['roblox/AtlasPack.json']!)).toEqual(config);
  expect(json(files['atlas-runtime.json']!)).toEqual({
    ...config,
    title: receipt.title,
    files: receipt.files.filter((r: { path: string }) =>
      ['bed.wav', 'theme.wav', 'drive.wav', 'event.wav'].includes(r.path)
    ),
  });
  await writeFile('test-results/adaptive-game.zip', bytes);
  const local = await download(page, 'Download offline game');
  const preview = info.outputPath('rehearsal.html');
  await writeFile(preview, local);
  const tab = await page.context().newPage();
  const outgoing: string[] = [];
  const errors: string[] = [];
  tab.on('pageerror', (error) => errors.push(error.message));
  tab.on('console', (entry) => {
    if (entry.type() === 'error') errors.push(entry.text().slice(0, 120));
  });
  tab.on('request', (r) => {
    if (!r.url().startsWith('file:')) outgoing.push(r.url());
  });
  await tab.route(/^https?:/, (r) => r.abort());
  try {
    await tab.goto(pathToFileURL(preview).href);
    const embedded = await tab
      .locator('script[type="application/octet-stream"]')
      .evaluateAll((nodes) => nodes.map((el) => el.id));
    expect(embedded).toEqual(['atlas-settings', 'bed.wav', 'theme.wav', 'drive.wav', 'event.wav']);
    const settings = await tab.locator('#atlas-settings').textContent();
    expect(json(Buffer.from(settings!, 'base64'))).toEqual(json(files['atlas-runtime.json']!));
    const localGame = tab.locator('.atlas-game');
    await button(tab, 'Start game').click();
    await expect(localGame).toHaveAttribute('data-phase', 'running');
    await button(tab, 'Combat').click();
    await expect(localGame).toHaveAttribute('data-state', 'combat');
    await expect.poll(async () => Number(await localGame.getAttribute('data-signal'))).toBeGreaterThan(0.0001);
    await expect
      .poll(async () => Number(await localGame.getAttribute('data-pickup-signal')))
      .toBeGreaterThan(0.0001);
    await button(tab, 'Stop').click();
    await expect(localGame).toHaveAttribute('data-phase', 'stopped');
    // Change a valid base64 character in a disposable preview only.
    const bad = info.outputPath('broken.html');
    const marker = 'id="theme.wav">';
    const at = local.indexOf(marker);
    expect(at).toBeGreaterThan(0);
    const pos = at + marker.length + 300;
    local[pos] = local[pos] === 65 ? 66 : 65;
    await writeFile(bad, local);
    await tab.goto(pathToFileURL(bad).href);
    await button(tab, 'Start game').click();
    await expect(localGame).toHaveAttribute('data-error', 'SHA-256 mismatch for theme.wav');
    const brokenSettings = info.outputPath('broken-settings.html');
    const settingsId = 'id="atlas-settings">';
    const settingsIndex = local.indexOf(settingsId);
    expect(settingsIndex).toBeGreaterThan(0);
    local[settingsIndex + settingsId.length + 1] = 33;
    await writeFile(brokenSettings, local);
    await tab.goto(pathToFileURL(brokenSettings).href);
    await expect(tab.locator('#trail')).toContainText('Download the game again', { timeout: 3000 });
    expect(outgoing).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await tab.close();
  }
});

test('a muted transport is silent from its first attack, then recovers on unmute', async ({ page }) => {
  const buttons = page.getByRole('button', { name: /^Mute / });
  expect(await buttons.count()).toBeGreaterThan(3);
  for (const b of await buttons.all()) await b.click();
  await button(page, 'Play').click();
  await expect(button(page, 'Pause')).toBeVisible();
  const result = await page.evaluate(async () => {
    let peak = 0;
    const end = performance.now() + 600;
    do {
      peak = Math.max(peak, (window as any).studioSignal().rms);
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
    } while (performance.now() < end);
    return { peak, count: (window as any).studioSignal().count };
  });
  expect(result.count).toBeGreaterThan(0);
  expect(result.peak).toBe(0);
  await button(page, 'Mute Lead').click();
  await expect.poll(async () => (await signal(page)).rms).toBeGreaterThan(0.0001);
  await button(page, 'Stop').click();
});

test('take history, loop choice and processed library audition survive switching without stray audio', async ({
  page,
}) => {
  await page.getByLabel('Length (bars)').selectOption('8');
  await button(page, 'Generate music').click();
  await page.getByRole('textbox', { name: 'Asset name' }).fill('Night crossing');
  await button(page, 'Toggle loop').click();
  await button(page, 'Save to library').click();
  await expect(page.getByRole('status')).toContainText('version 1');
  await button(page, 'Toggle loop').click();
  await button(page, 'Save version').click();
  await expect(page.getByRole('status')).toContainText('version 2');
  await button(page, 'Create Variation').click();
  await button(page, 'Toggle loop').click();
  await page.getByRole('textbox', { name: 'Asset name' }).fill('No loop');
  await button(page, 'Generate music').click();
  await button(page, 'Create Variation').click();
  await page.getByRole('combobox', { name: 'Previous takes' }).selectOption('1');
  await expect(page.getByRole('textbox', { name: 'Asset name' })).toHaveValue('No loop');
  await expect(button(page, 'Toggle loop')).toHaveAttribute('aria-pressed', 'false');
  await button(page, /Switch to take/).click();
  await expect(button(page, 'Toggle loop')).toHaveAttribute('aria-pressed', 'true');
  await button(page, /Switch to take/).click();
  await expect(button(page, 'Toggle loop')).toHaveAttribute('aria-pressed', 'false');
  await button(page, 'Library').click();
  await button(page, 'Listen to Night crossing v2').click();
  await expect.poll(async () => (await signal(page)).rms, { timeout: 30000 }).toBeGreaterThan(0.001);
  await button(page, /^Night crossing/).click();
  await page.getByLabel('Revision to open').selectOption('0');
  await expect.poll(async () => (await signal(page)).rms).toBeLessThan(0.00001);
  await button(page, 'Listen to Night crossing v1').click();
  await expect.poll(async () => (await signal(page)).rms, { timeout: 30000 }).toBeGreaterThan(0.001);
  const search = page.getByLabel('Search library');
  await search.fill('nothing matches');
  await expect.poll(async () => (await signal(page)).rms).toBeLessThan(0.00001);
  await search.clear();
  await expect(button(page, 'Listen to Night crossing v2')).toBeVisible();
  await expect(button(page, 'Pause preview')).toHaveCount(0);
  await button(page, 'Listen to Night crossing v2').click();
  await expect.poll(async () => (await signal(page)).rms, { timeout: 30000 }).toBeGreaterThan(0.001);
  await button(page, 'Music').click();
  await expect.poll(async () => (await signal(page)).rms).toBeLessThan(0.00001);
  await page.reload();
  await button(page, 'Library').click();
  await button(page, /^Night crossing/).click();
  await page.getByLabel('Revision to open').selectOption('0');
  await button(page, 'Edit score').click();
  await expect(button(page, 'Toggle loop')).toHaveAttribute('aria-pressed', 'false');
  expect(decodeWav(await download(page, 'Export WAV')).loop).toBeUndefined();
});

test('a documented theme retains its credit across generation, variations, soundtrack, backup and game delivery', async ({
  page,
}) => {
  const note = 'Local fixture by Studio QA. Permission recorded for local use and derivatives.';
  const settings = json(await download(page, 'Export JSON'));
  settings.composition.title = 'Shared theme';
  await page.getByLabel('Import score JSON').setInputFiles({
    name: 'theme.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(settings)),
  });
  await expect(button(page, 'Set as theme')).toBeDisabled();
  await button(page, 'Edit audio').click();
  await page.getByRole('textbox', { name: 'Source and terms' }).fill(note);
  await page.getByRole('checkbox', { name: /I have rights/ }).check();
  await button(page, 'Save to library').click({ timeout: 30000 });
  await expect(page.getByRole('status')).toContainText('version 1');
  await page.reload();
  await button(page, 'Load').click();
  await button(page, 'Set as theme').click();
  await page.getByRole('checkbox', { name: /Use game theme/ }).check();
  await page.getByLabel('Length (bars)').selectOption('8');
  await button(page, 'Generate music').click();
  await button(page, 'Create Variation').click();
  await page.getByRole('textbox', { name: 'Asset name' }).fill('Bridge');
  await button(page, 'Save to library').click();
  await expect(page.getByRole('status')).toContainText('Saved Bridge');
  await button(page, 'Library').click();
  await page.getByRole('checkbox', { name: 'Select Bridge', exact: true }).check();
  const { receipt } = verifyFiles(await download(page, 'Export pack'), 'atlas-library.json');
  expect(receipt.assets[0].rights).toEqual({ status: 'documented', note });
  await button(page, 'Generate soundtrack').click();
  await button(page, 'Create 10 cues').click();
  await expect(page.getByRole('checkbox', { name: 'All 10 shown' })).toBeChecked();
  const { data } = json(await download(page, 'Back up project'));
  expect(data.theme.rights).toEqual({ status: 'documented', note });
  expect(data.assets).toHaveLength(12);
  for (const asset of data.assets) expect(asset.versions[0].rights).toEqual(data.theme.rights);
});

test('a failed index write rolls back the entire save and the unsaved draft can be recovered', async ({
  page,
}) => {
  await button(page, 'Editor').click();
  const bytes = tone();
  await page.getByLabel('Import WAV').setInputFiles({ name: 'session.wav', mimeType: 'audio/wav', buffer: bytes });
  await page.getByLabel('Start frame', { exact: true }).fill('301');
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: any[]) {
      if (this.name === 'names') throw new DOMException('Simulated quota in the index', 'QuotaExceededError');
      return Reflect.apply(put, this, args);
    };
  });
  await button(page, 'Save to library').click();
  await expect(page.getByRole('alert')).toContainText('Simulated quota');
  const copy = await download(page, 'Back up draft');
  const data = json(copy).data;
  expect(data.assets).toHaveLength(1);
  expect(data.assets[0].versions[0].edit.start).toBe(301);
  expect(Buffer.from(data.sources[hash(bytes)], 'base64')).toEqual(bytes);
  await page.reload();
  await button(page, 'Library').click();
  await expect(page.getByText('Build your soundtrack')).toBeVisible();
  await button(page, /Game projects/).click();
  await page
    .getByLabel('Restore project backup')
    .setInputFiles({ name: 'draft.atlas.json', mimeType: 'application/json', buffer: copy });
  await expect(button(page, /draft \(copy\)/)).toBeVisible();
  await button(page, 'Library').click();
  await button(page, 'Open').click();
  await expect(page.getByLabel('Start frame', { exact: true })).toHaveValue('301');
  await expect(button(page, 'Export audio')).toBeDisabled();
});

test('a damaged preferred project never locks out the rest of the library or gets overwritten', async ({
  page,
}) => {
  await button(page, 'Save to library').click();
  await expect(page.getByRole('status')).toContainText('version 1');
  await button(page, /Game projects/).click();
  await page.getByLabel('New project name').fill('Bad fixture');
  await button(page, 'Create project').click();
  await expect(button(page, /Game projects · Bad fixture/)).toBeVisible();
  // Change the version only in this Playwright browser context.
  const badId = await page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const id = localStorage.getItem('motif-atlas-current-game')!;
        const req = indexedDB.open('motif-atlas-studio');
        req.onsuccess = () => {
          const tx = req.result.transaction('projects', 'readwrite');
          const store = tx.objectStore('projects');
          const load = store.get(id);
          load.onsuccess = () => store.put({ ...load.result, version: 99 });
          tx.oncomplete = () => {
            req.result.close();
            resolve(id);
          };
          tx.onabort = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      })
  );
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Unsupported or damaged');
  await button(page, 'First soundtrack').click();
  await expect(button(page, 'Load')).toBeVisible();
  await button(page, 'Library').click();
  expect(json(await download(page, 'Back up project')).data.assets.length).toBe(1);
  expect(
    await page.evaluate(
      (id) =>
        new Promise<number>((resolve, reject) => {
          const req = indexedDB.open('motif-atlas-studio');
          req.onsuccess = () => {
            const get = req.result.transaction('projects').objectStore('projects').get(id);
            get.onsuccess = () => {
              req.result.close();
              resolve(get.result.version);
            };
            get.onerror = () => reject(get.error);
          };
          req.onerror = () => reject(req.error);
        }),
      badId
    )
  ).toBe(99);
});

test('audition and place a new note in a real gap without changing transport or losing edits', async ({
  page,
}) => {
  const before = json(await download(page, 'Export JSON')).composition;
  await button(page, 'Edit Lead notes').focus();
  await page.keyboard.press('Enter');
  await button(page, 'Add note').click();
  await page.getByText('Exact MIDI values', { exact: true }).click();
  const start = Number(await page.getByLabel('Start tick', { exact: true }).inputValue());
  expect(start).toBeGreaterThan(0);
  await page.getByLabel('Pitch (MIDI)', { exact: true }).fill('69');
  await button(page, 'Hear note').click();
  await expect.poll(async () => (await signal(page)).rms).toBeGreaterThan(0.001);
  await expect(button(page, 'Play')).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Seek', exact: true })).toHaveValue('0');
  await button(page, 'Apply note').click();
  await expect(page.getByRole('status')).toContainText('Note saved');
  await expect.poll(async () => (await signal(page)).rms).toBeLessThan(0.00001);
  const after = json(await download(page, 'Export JSON')).composition;
  expect(after.tracks[0].events).toHaveLength(before.tracks[0].events.length + 1);
  const added = after.tracks[0].events.find((e: any) => e.start === start && e.pitch === 69);
  expect(added.id).toMatch(/^edit-/);
  await button(page, 'Undo note edit').click();
  expect(json(await download(page, 'Export JSON')).composition.tracks).toEqual(before.tracks);
});

test('reopening the same game discards exactly the confirmed drafts and rearms close warnings', async ({
  page,
}) => {
  const name = page.getByRole('textbox', { name: 'Asset name' });
  const warned = () => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  const prompts: string[] = [];
  let accept = false;
  page.on('dialog', async (dialog) => {
    prompts.push(dialog.message());
    if (accept) await dialog.accept();
    else await dialog.dismiss();
  });
  async function reopen() {
    await button(page, /Game projects/).click();
    await page
      .locator('.project-list')
      .getByRole('button', { name: /First soundtrack/ })
      .click();
  }
  const score = await name.inputValue();
  await name.fill('Unsaved score');
  await button(page, 'Sound FX').click();
  const effect = await name.inputValue();
  await name.fill('Unsaved effect');
  await expect.poll(warned).toBe(true);
  await reopen();
  expect(prompts[0]).toContain('discard unsaved');
  const dialog = page.getByRole('dialog');
  if (await dialog.isVisible()) await page.keyboard.press('Escape');
  await expect(name).toHaveValue('Unsaved effect');
  accept = true;
  await reopen();
  await expect(page.getByRole('status')).toContainText('Opened First soundtrack');
  await expect.poll(warned).toBe(false);
  expect.soft(await name.inputValue()).toBe(score);
  await button(page, 'Sound FX').click();
  expect.soft(await name.inputValue()).toBe(effect);
  await name.fill('Another edit');
  await expect.poll(warned).toBe(true);
  expect(prompts).toHaveLength(2);
});

test('one-shot trim of a music loop keeps exactly the selected samples across a save', async ({ page }) => {
  await page.getByLabel('Starting point').selectOption('forest');
  await page.getByLabel('Length (bars)').selectOption('16');
  await button(page, 'Generate music').click();
  const score = json(await download(page, 'Export JSON')).composition;
  expect(score.loop.startTick).toBeGreaterThan(0);
  await button(page, 'Edit audio').click();
  await page.getByLabel('End frame', { exact: true }).fill('44100');
  const looped = decodeWav(await download(page, 'Export audio'));
  expect(looped.loop).toEqual({ start: 0, endExclusive: 44100 });
  await page.getByLabel('Loop selection').uncheck();
  const compare = async () => {
    const oneShot = decodeWav(await download(page, 'Export audio'));
    expect(oneShot.loop).toBeUndefined();
    expect(oneShot.channels[0]).toHaveLength(44100);
    let max = 0;
    let rms = 0;
    for (let i = 0; i < 44100; i++)
      for (let c = 0; c < 2; c++) {
        const delta = Math.abs(oneShot.channels[c]![i]! - looped.channels[c]![i]!);
        max = Math.max(max, delta);
        rms += delta * delta;
      }
    expect(max).toBeLessThanOrEqual(2 / 32768);
    expect(Math.sqrt(rms / 88200)).toBeLessThan(1 / 32768);
  };
  await compare();
  await button(page, 'Save to library').click();
  await expect(page.getByRole('status')).toContainText('version 1');
  await button(page, 'Library').click();
  const rev = json(await download(page, 'Back up project')).data.assets[0].versions[0];
  expect(rev.edit.loop).toBe(false);
  await page.reload();
  await button(page, 'Library').click();
  await button(page, 'Open').click();
  await compare();
});

test('runtime synthesis starts with an independent monitor and transport after a muted one-shot', async ({
  page,
}) => {
  await page.getByLabel('Starting point').selectOption('victory');
  await button(page, 'Generate music').click();
  const monitor = page.getByLabel('Monitor volume');
  await monitor.focus();
  await monitor.press('Home');
  await expect(monitor).toHaveValue('0');
  await button(page, 'Playtest').click();
  await button(page, 'Build Scenario').click();
  await button(page, 'Play').click();
  await expect.poll(async () => (await signal(page)).rms).toBeGreaterThan(0.005);
  await button(page, 'Start battle').click();
  await expect(page.locator('.status-line')).toContainText('cue: battle', { timeout: 12000 });
  await button(page, 'Stop').click();
  await button(page, 'Music').click();
  await expect(monitor).toHaveValue('0');
  await expect.poll(async () => (await signal(page)).rms).toBeLessThan(0.0001);
});

test('a hand-edited phrase can be heard, applied across scenes, saved and split into a separate collection', async ({
  page,
}) => {
  await button(page, 'Edit Lead notes').focus();
  await page.keyboard.press('Enter');
  await page.getByText('Exact MIDI values', { exact: true }).click();
  const pitch = page.getByLabel('Pitch (MIDI)');
  const edited = Number(await pitch.inputValue()) === 70 ? 71 : 70;
  await pitch.fill(String(edited));
  await button(page, 'Apply note').click();
  await page.getByRole('textbox', { name: 'Asset name' }).fill('Copper Orchard');
  await button(page, 'Save to library').click();
  await page.getByText('Choose edited bars', { exact: true }).click();
  const start = page.getByLabel('First bar', { exact: true });
  await start.fill('99');
  await expect(page.getByText(/whole bars inside/)).toBeVisible();
  await expect(button(page, 'Use selected bars')).toHaveCount(0);
  await start.fill('1');
  await button(page, 'Hear phrase').click();
  await expect.poll(async () => (await signal(page)).rms).toBeGreaterThan(0.0001);
  await button(page, 'Stop phrase').click();
  await expect.poll(async () => (await signal(page)).rms).toBeLessThan(0.00001);
  await button(page, 'Use selected bars').click();
  await expect(page.getByText(/Game theme set/)).toBeVisible();
  await page.reload();
  await expect(page.getByRole('checkbox', { name: /Use game theme.*Copper Orchard/ })).toBeVisible();
  await page.getByLabel('Starting point').selectOption('forest');
  await page.getByRole('checkbox', { name: /Use game theme/ }).check();
  await button(page, 'Generate music').click();
  const next = json(await download(page, 'Export JSON')).composition;
  expect(next.meta.resolved.sceneId).toBe('forest');
  expect(next.meta.settings.variationOf).toMatch(/^phrase-/);
  await page.getByRole('textbox', { name: 'Asset name' }).fill('Sister wood');
  await button(page, 'Save to library').click();
  await button(page, 'Library').click();
  const whole = json(await download(page, 'Back up project')).data;
  expect(whole.assets).toHaveLength(2);
  const motif = whole.theme.score.motifs[0];
  expect(motif.anchorPitch).toBe(edited);
  expect(motif.notes).toEqual(next.motifs[0].notes);
  expect(whole.theme.score.id).toBe(next.meta.settings.variationOf);
  await page.getByLabel('Select Sister wood', { exact: true }).check();
  await page.getByLabel('Search library').fill('Copper');
  await expect(page.getByText(/1 hidden by filters/)).toBeVisible();
  const chosen = await download(page, 'Back up selection');
  const copy = json(chosen).data;
  expect(copy.assets.map((a: { name: string }) => a.name)).toEqual(['Sister wood']);
  expect(copy.theme).toBeUndefined();
  await button(page, /Game projects/).click();
  await page
    .getByLabel('Restore project backup')
    .setInputFiles({ name: 'subset.atlas.json', mimeType: 'application/json', buffer: chosen });
  await expect(button(page, /Game projects.*selection/)).toBeVisible();
  await button(page, 'Library').click();
  await expect(page.getByLabel('Select Sister wood', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Select Copper Orchard', { exact: true })).toHaveCount(0);
});

test('piano keys audition by ear and only an applied change alters the exported event', async ({ page }) => {
  const score = async () => json(await download(page, 'Export JSON')).composition;
  const original = await score();
  const first = original.tracks[0].events[0];
  await button(page, 'Edit Lead notes').focus();
  await page.keyboard.press('Enter');
  const keys = page.getByRole('radiogroup', { name: 'Pitch keys' });
  const selected = keys.getByRole('radio', { checked: true });
  const pitch = async () => Number(await selected.getAttribute('data-pitch'));
  expect(await pitch()).toBe(first.pitch);
  expect(await keys.getByRole('radio', { name: /chord tone/ }).count()).toBeGreaterThanOrEqual(3);
  await selected.focus();
  await page.keyboard.press('ArrowRight');
  await expect(selected).toBeFocused();
  expect(await pitch()).toBe(first.pitch + 1);
  await expect.poll(async () => (await signal(page)).rms).toBeGreaterThan(0.0002);
  await button(page, 'One octave lower').click();
  expect(await pitch()).toBe(first.pitch - 11);
  await keys.getByRole('radio', { name: /^B\d/ }).click();
  const top = await pitch();
  await page.keyboard.press('ArrowRight');
  expect(await pitch()).toBe(top + 1);
  await expect(selected).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Edit Lead notes')).toBeFocused();
  expect((await score()).tracks).toEqual(original.tracks);
  await button(page, 'Edit Bass notes').focus();
  await page.keyboard.press('Enter');
  const bass = original.tracks.find((t: any) => t.role === 'bass');
  const before = bass.events[0];
  await page.getByRole('radiogroup', { name: 'Pitch keys' }).getByRole('radio', { name: /^F#\d/ }).click();
  const changed = await pitch();
  await button(page, 'Apply note').click();
  const after = await score();
  const bassAfter = after.tracks.find((t: any) => t.role === 'bass');
  expect(bassAfter.events[0]).toEqual({ ...before, pitch: changed, label: 'Hand edit' });
  await button(page, 'Undo note edit').click();
  expect((await score()).tracks).toEqual(original.tracks);
});

test('musical timing and pads keep exact ticks and the sound chosen for the event', async ({ page }) => {
  const score = async () => json(await download(page, 'Export JSON')).composition;
  const source = await score();
  const bass = source.tracks.find((t: any) => t.role === 'bass');
  await button(page, 'Edit Bass notes').focus();
  await page.keyboard.press('Enter');
  const beat = page.getByLabel('Beat in bar', { exact: true });
  const duration = page.getByRole('combobox', { name: 'Note duration', exact: true });
  const bar = page.getByLabel('Bar', { exact: true });
  await page.getByLabel('Tempo (BPM)', { exact: true }).fill('120');
  await page.getByText('Structure options', { exact: true }).click();
  await page.getByLabel('Meter', { exact: true }).selectOption('3');
  const length = page.getByLabel('Length (bars)', { exact: true });
  await expect(length.locator('option[value="8"]')).toHaveText('8 bars · 12s');
  await page.getByLabel('Meter', { exact: true }).selectOption('4');
  await expect(length.locator('option[value="8"]')).toHaveText('8 bars · 16s');
  await page.getByLabel('Tempo (BPM)', { exact: true }).fill('');
  await expect(length.locator('option[value="8"]')).toHaveText('8 bars');
  await bar.selectOption({ label: '2' });
  await beat.selectOption({ label: '1½' });
  await duration.selectOption({ label: '¼ beat' });
  await page.getByText('Exact MIDI values', { exact: true }).click();
  await expect(page.getByLabel('Start tick', { exact: true })).toHaveValue('2160');
  await expect(page.getByLabel('Length in ticks', { exact: true })).toHaveValue('120');
  await bar.selectOption({ label: '1' });
  await duration.selectOption('fit');
  const room = bass.events[1].start - 240;
  await expect(page.getByLabel('Length in ticks', { exact: true })).toHaveValue(String(room));
  await button(page, 'Apply note').click();
  const adjusted = (await score()).tracks.find((t: any) => t.role === 'bass');
  expect(adjusted.events[0]).toEqual({ ...bass.events[0], start: 240, duration: room, label: 'Hand edit' });
  await button(page, 'Edit Percussion notes').focus();
  await page.keyboard.press('Enter');
  const pads = page.getByRole('radiogroup', { name: 'Drum pads' });
  await expect(pads.getByRole('radio')).toHaveCount(12);
  await pads.getByRole('radio', { name: 'Snare' }).click();
  await expect.poll(async () => (await signal(page)).rms).toBeGreaterThan(0.0002);
  await expect(pads.getByRole('radio', { name: 'Snare' })).toBeChecked();
  await button(page, 'Apply note').click();
  const drums = (await score()).tracks.find((t: any) => t.role === 'percussion');
  expect(drums.events.some((n: any) => n.start === 0 && n.pitch === 38)).toBe(true);
  await button(page, 'Undo note edit').click();
  await button(page, 'Undo note edit').click();
  expect((await score()).tracks).toEqual(source.tracks);
});

test('fill measures the closest collision in musical time even when an imported lane is unordered', async ({
  page,
}) => {
  const project = json(await download(page, 'Export JSON'));
  const track = project.composition.tracks.find((t: any) => t.role === 'bass');
  track.events = [0, 960, 480].map((start, i) => ({ ...track.events[i], start, duration: 120 }));
  project.composition.title = 'Out of order';
  await page.getByLabel('Import score JSON').setInputFiles({
    name: 'timing.motif.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByRole('textbox', { name: 'Asset name' })).toHaveValue('Out of order');
  await button(page, 'Edit Bass notes').focus();
  await page.keyboard.press('Enter');
  const duration = page.getByRole('combobox', { name: 'Note duration', exact: true });
  await duration.selectOption('fit');
  await expect(duration).toHaveValue('480');
  await button(page, 'Apply note').click();
  await expect(page.getByRole('status')).toContainText('Note saved');
  await button(page, 'Edit Bass notes').focus();
  await page.keyboard.press('Enter');
  await page.getByLabel('Beat in bar', { exact: true }).selectOption({ label: '2' });
  await expect(duration.locator('option[value="fit"]')).toHaveCount(0);
});

test('piano chord markers match the written timeline across reordered chords and rests', async ({ page }) => {
  const project = json(await download(page, 'Export JSON'));
  const h = project.composition.harmony;
  h[0].duration = 120;
  project.composition.harmony = [h[1], h[0], ...h.slice(2)];
  project.composition.title = 'A rest in the harmony';
  await page.getByLabel('Import score JSON').setInputFiles({
    name: 'harmonic-rest.motif.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByRole('textbox', { name: 'Asset name' })).toHaveValue('A rest in the harmony');
  await button(page, 'Edit Lead notes').focus();
  await page.keyboard.press('Enter');
  const highlighted = page.getByRole('radio', { name: /chord tone/ });
  await expect(highlighted).toHaveCount(3);
  await page.getByLabel('Beat in bar', { exact: true }).selectOption({ label: '2' });
  await expect(highlighted).toHaveCount(0);
  await page.getByLabel('Bar', { exact: true }).selectOption({ label: '2' });
  await expect(highlighted).toHaveCount(4);
});

test('very quiet imported layers must survive PCM16 conversion before either game is offered', async ({
  page,
}) => {
  await page.getByLabel('Length (bars)').selectOption('8');
  await button(page, 'Generate music').click();
  const settings = json(await download(page, 'Export JSON'));
  settings.composition.title = 'Whispered theme';
  for (const lane of settings.composition.tracks) {
    if (lane.role === 'lead' || lane.role === 'counter') lane.volume *= 0.000025;
  }
  await page.getByLabel('Import score JSON').setInputFiles({
    name: 'whisper.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(settings)),
  });
  await expect(button(page, 'Set as theme')).toBeDisabled();
  await button(page, 'Edit audio').click();
  await page.getByRole('textbox', { name: 'Source and terms' }).fill('Generated test score for local QA.');
  await page.getByRole('checkbox', { name: /I have rights/ }).check();
  await button(page, 'Save to library').click({ timeout: 30000 });
  await expect(page.getByRole('status')).toContainText('version 1');
  await button(page, 'Library').click();
  await button(page, /^Whispered theme/).click();
  await button(page, 'Playtest score').click();
  await button(page, 'Build game').click();
  const ready = button(page, 'Download game ZIP');
  const alert = page.locator('[role="alert"]:not([aria-busy])');
  await expect(alert.or(ready)).toBeVisible({ timeout: 60000 });
  if (await ready.isVisible()) {
    const { files } = verifyFiles(await download(page, 'Download game ZIP'), 'atlas-pack.json');
    const channels = decodeWav(files['theme.wav']!).channels;
    expect(
      channels.some((ch) => ch.some((sample) => sample !== 0)),
      'A downloaded game has silent theme.wav'
    ).toBe(true);
  }
  await expect(alert).toContainText(/theme.*PCM16/);
  await expect(ready).toHaveCount(0);
  await expect(button(page, 'Download offline game')).toHaveCount(0);
  await expect(button(page, 'Start game')).toHaveCount(0);
});
