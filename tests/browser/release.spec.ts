import { test, expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

test('short gates reach sustain smoothly at note-off, including a late story phrase', async ({ page }, info) => {
  await page.goto('/');
  const rows = await page.evaluate(async () => {
    const path = '/src/engine/index.ts';
    const { getInstrumentBuilder } = await import(path);
    async function check(id: string, rate: number, gate: number, at: number, pitch: number) {
      const end = at + gate;
      const ctx = new OfflineAudioContext(1, Math.ceil((end + 0.1) * rate), rate);
      if (id === 'hard cut') {
        const level = ctx.createConstantSource();
        level.offset.value = 0.25;
        level.connect(ctx.destination);
        level.start(at);
        level.stop(end);
      } else {
        const voice = getInstrumentBuilder(id)(ctx, ctx.destination, 76);
        voice(at, pitch, 92, gate, 'normal');
      }
      const pcm = (await ctx.startRendering()).getChannelData(0);
      // Compare curvature at the release boundary with the same pitched
      // signal immediately to either side. A large isolated spike sounds
      // like a click even if the waveform is well within peak headroom.
      const k = Math.round(end * rate);
      const side = Math.round(0.008 * rate);
      let step = 0,
        control = 0,
        peak = 0;
      for (let i = k - side; i <= k + side; i++) {
        const d = Math.abs(pcm[i - 1]! - 2 * pcm[i]! + pcm[i + 1]!);
        if (Math.abs(i - k) <= 5) step = Math.max(step, d);
        else control = Math.max(control, d);
        peak = Math.max(peak, Math.abs(pcm[i]!));
      }
      return { id, rate, gate, at, pitch, step, control, peak, abrupt: step > Math.max(0.001, 4 * control) };
    }
    const results = [];
    const tick = 60 / (76 * 480);
    results.push(await check('hard cut', 44100, 0.36, 0.05, 72));
    results.push(await check('electric-piano', 44100, 240 * tick, 6 + 22560 * tick, 72));
    for (const id of [
      'electric-piano',
      'piano',
      'analog-pad',
      'march-horns',
      'viola-section',
      'pluck-bass',
      'brass-lead',
      'triangle-lead',
      'festival-reed',
      'music-box',
    ])
      for (const rate of [44100, 48000])
        for (const [gate, at, pitch] of [
          [240 * tick, 0.012, 72],
          [0.117, 0.613, 57],
          [0.063, 1.882, 63],
          [0.065, 0.435, 69],
        ] as const)
          results.push(await check(id, rate, gate, at, pitch));
    return results;
  });
  await writeFile(info.outputPath('gates.json'), JSON.stringify(rows, null, 2));
  expect(rows[0]!.abrupt).toBe(true);
  expect(rows[1]!.peak).toBeGreaterThan(0.01);
  expect(
    rows
      .slice(1)
      .filter((r) => r.abrupt)
      .map((r) => [r.id, r.rate, r.pitch, r.step, r.control])
  ).toEqual([]);
});
