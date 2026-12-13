import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { layerGains, measure, ENGINE_VERSION } from '../../src/engine';
import { offlineGame } from '../../src/studio/library/adaptive';
import { fileList, type AdaptiveBundle } from '../../src/studio/library/render';

// This fixture exercises packaging only. The browser journey renders real
// audio, then opens its downloaded HTML and checks the running game.
async function envelope(): Promise<AdaptiveBundle> {
  const files = {
    'event.wav': Uint8Array.of(0, 255),
    'bed.wav': Uint8Array.of(1, 254),
    'theme.wav': Uint8Array.of(2, 253),
    'drive.wav': Uint8Array.of(3, 252),
    'score.motif.json': new TextEncoder().encode('private project details'),
  };
  return {
    files,
    manifest: {
      title: 'North <Pass> & Lighthouse — 海',
      format: 'motif-atlas-pack',
      version: 1,
      engine: ENGINE_VERSION,
      bpm: 120,
      beatsPerBar: 4,
      sampleRate: 44100,
      frames: 88200,
      loop: { start: 0, endExclusive: 88200 },
      scoreLoop: { startTick: 0, endTick: 1920 },
      gains: layerGains,
      masterGain: 1,
      targetLufs: -19,
      measuredMix: measure({ channels: [new Float32Array(88200)], sampleRate: 44100 }),
      stems: [],
      seed: 80193,
      files: await fileList(files),
    },
  };
}
test('only playback data is embedded, and the hash names the exact bundled game code', async () => {
  const bundle = await envelope();
  const doc = await (await offlineGame(bundle)).text();
  expect(doc).toContain('MIT License');
  expect(doc).not.toContain('<Pass>');
  expect(doc).not.toContain(Buffer.from('private project details').toString('base64'));
  const raw = /id="atlas-settings">([^<]+)<\/script>/.exec(doc)![1]!;
  const model = JSON.parse(Buffer.from(raw, 'base64').toString());
  expect(model.title).toBe(bundle.manifest.title);
  expect(model).not.toHaveProperty('seed');
  expect(model.files.map((f: { path: string }) => f.path)).toEqual([
    'bed.wav',
    'theme.wav',
    'drive.wav',
    'event.wav',
  ]);
  const code = /<script type="module">([\s\S]+)<\/script>/.exec(doc)![1]!;
  const digest = createHash('sha256').update(code).digest('base64');
  expect(doc).toContain("script-src 'sha256-" + digest + "'");
});
test('missing, changed and oversized rehearsal data stop before download', async () => {
  const bundle = await envelope();
  bundle.files['theme.wav']![0] = 7;
  await expect(offlineGame(bundle)).rejects.toThrow(/changed/);
  delete bundle.files['drive.wav'];
  await expect(offlineGame(bundle)).rejects.toThrow(/incomplete/);
  const bytes = new Uint8Array(12 * 1024 * 1024 + 1);
  for (const row of bundle.manifest.files) {
    bundle.files[row.path] = bytes;
    row.bytes = bytes.length;
  }
  await expect(offlineGame(bundle)).rejects.toThrow(/48 MiB/);
});
