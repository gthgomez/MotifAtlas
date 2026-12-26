import { expect, test } from '@playwright/test';

test('generate a full Concert, render the mix for review and clear stale results', async ({ page }) => {
  await page.goto('/');
  await page.getByText('Structure options', { exact: true }).click();
  const bars = page.getByRole('combobox', { name: 'Length (bars)' });
  await bars.selectOption('16');
  await page.getByRole('combobox', { name: 'Form', exact: true }).selectOption('concert');
  await expect(bars).toHaveValue('64');
  await bars.selectOption('32');
  await expect(page.getByRole('checkbox', { name: 'Expressive phrasing' })).toBeChecked();
  const generate = page.getByRole('button', { name: 'Generate music' });
  await generate.click();
  await expect(page.getByRole('status').filter({ hasText: 'Generated' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Toggle loop' })).toHaveAttribute('aria-pressed', 'false');
  await page.getByText('Score review', { exact: false }).first().click();
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await play.click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Analyze rendered audio' }).click();
  const result = page.getByText(/No sustained audio issues|backing may mask|Sustained energy|Little level relief/).first();
  await expect(result).toBeVisible({ timeout: 30000 });
  await expect(play).toBeVisible();
  await generate.click();
  await expect(result).toBeHidden();
});

test('audio review fits the longest Concert at the slowest tempo', async ({ page }) => {
  await page.goto('/');
  const outcome = await page.evaluate(async () => {
    const path = '/src/engine/index.ts';
    const m = await import(path);
    const score = m.generateComposition({ ...m.cueSettings('story', 313),
      form: 'concert', bars: 64, tempo: 40, timeSignature: { beats: 4, beatUnit: 4 } });
    return { duration: score.durationSec, flags: await m.reviewAudio(score) };
  });
  expect(outcome.duration).toBe(384);
  expect(Array.isArray(outcome.flags)).toBe(true);
});

test('held flute, strings and electric piano evolve and release in Web Audio', async ({ page }) => {
  await page.goto('/');
  const levels = await page.evaluate(async () => {
    const path = '/src/engine/index.ts';
    const m = await import(path);
    const ratios = [];
    const rate = 22050;
    for (const name of ['wood-flute', 'viola-section', 'electric-piano']) {
      const ctx = new OfflineAudioContext(1, 6 * rate, rate);
      const gain = ctx.createGain();
      gain.gain.value = .1;
      gain.connect(ctx.destination);
      m.getInstrumentBuilder(name)(ctx, gain, 80)(0, 67, 83, 5, 'tenuto');
      const data = (await ctx.startRendering()).getChannelData(0);
      const rms = (t: number) => {
        let power = 0;
        for (const x of data.subarray(t * rate, (t + .22) * rate)) power += x * x;
        return Math.sqrt(power / (.22 * rate));
      };
      ratios.push({ middle: rms(2.8), end: rms(4.77), tail: rms(5.6) });
    }
    return ratios;
  });
  for (const { middle, end, tail } of levels) {
    expect(middle).toBeGreaterThan(.00005);
    expect(end).toBeLessThan(.95 * middle);
    expect(tail).toBeLessThan(.00001);
  }
  expect(levels[2]!.end).toBeLessThan(.5 * levels[2]!.middle);
});
