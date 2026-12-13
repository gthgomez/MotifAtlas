import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('direction presets load distinct styles and patches without replacing the seed',async({page})=>{
  await page.goto('/');
  await page.getByLabel('Seed (deterministic)',{exact:true}).fill('497873');
  for(const [id,lead,tempo] of [['sovereign-circuit','low-brass','176'],['obsidian-tribunal','low-brass','160'],['lantern-borough','festival-reed','112']]){
    await page.getByLabel('Starting point',{exact:true}).selectOption(id!);
    await expect(page.getByLabel('Seed (deterministic)',{exact:true})).toHaveValue('497873');
    await expect(page.getByLabel('Tempo (BPM)',{exact:true})).toHaveValue(tempo!);
    await page.getByRole('button',{name:'Generate music'}).click();
    await expect(page.getByRole('status').filter({hasText:'seed 497873'})).toBeVisible();
    await expect.poll(()=>page.evaluate(async()=>{
      const path='/src/studio/bridge.ts';const {getPlayer}=await import(path);
      return getPlayer().composition?.meta.resolved.styleId;
    })).toBe(id);
    await expect(page.getByLabel('Instrument for Lead',{exact:true})).toHaveValue(lead!);
  }
});

test('library restores all generation controls and regenerates the same score', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Intensity',{exact:true}).fill('0.2');
  await page.getByLabel('Complexity',{exact:true}).fill('0.8');
  await page.getByLabel('Variation',{exact:true}).fill('0.7');
  await page.getByText('Structure options',{exact:true}).click();
  await page.getByLabel('Meter',{exact:true}).selectOption('3');
  await page.getByLabel('Form',{exact:true}).selectOption('A-B-A-C');
  await page.getByRole('button',{name:'Generate music'}).click();
  await expect(page.getByRole('heading',{name:'Composition',exact:true})).toBeVisible();
  const notes=await page.evaluate(async()=>{
    const path='/src/studio/bridge.ts';const m=await import(path);return JSON.stringify(m.getPlayer().composition.tracks);
  });
  await page.getByRole('button',{name:'Save to library'}).click();
  await page.reload();
  await page.getByRole('button',{name:'Load',exact:true}).click();
  await expect(page.getByLabel('Intensity',{exact:true})).toHaveValue('0.2');
  await expect(page.getByLabel('Complexity',{exact:true})).toHaveValue('0.8');
  await expect(page.getByLabel('Variation',{exact:true})).toHaveValue('0.7');
  await page.getByText('Structure options',{exact:true}).click();
  await expect(page.getByLabel('Meter',{exact:true})).toHaveValue('3');
  await expect(page.getByLabel('Form',{exact:true})).toHaveValue('A-B-A-C');
  await page.getByRole('button',{name:'Generate music'}).click();
  await expect(page.getByRole('status').filter({hasText:'seed 42819'})).toBeVisible();
  expect(await page.evaluate(async()=>{
    const path='/src/studio/bridge.ts';const m=await import(path);return JSON.stringify(m.getPlayer().composition.tracks);
  })).toBe(notes);
});

test('studio generates, plays actual audio, pauses, seeks, mixes, persists and downloads', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/');
  await page.getByLabel('Length (bars)').selectOption('16');
  await page.getByRole('button', { name: 'Generate music' }).click();
  await expect(page.getByRole('heading', { name: 'Composition', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  const signal = await page.evaluate(async () => {
    const path = '/src/studio/bridge.ts';
    const { getPlayer } = await import(path);
    const p = getPlayer();
    const analyser = p.engine.context.createAnalyser();
    analyser.fftSize = 2048;
    p.engine.requireGraph().limiter.connect(analyser);
    const data = new Float32Array(2048);
    let energy = 0;
    for (let i = 0; i < 15; i++) {
      await new Promise(r => setTimeout(r, 50));
      analyser.getFloatTimeDomainData(data);
      energy = Math.max(energy, Math.sqrt(data.reduce((s,x) => s+x*x,0)/data.length));
    }
    p.engine.requireGraph().limiter.disconnect(analyser);
    analyser.disconnect();
    return { energy, position: p.positionTick, state: p.engine.context.state };
  });
  expect(signal.energy).toBeGreaterThan(.001);
  expect(signal.position).toBeGreaterThan(100);
  expect(signal.state).toBe('running');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const paused = await page.getByLabel('Seek', { exact: true }).inputValue();
  const stoppedTick = await page.evaluate(async () => {
    const path='/src/studio/bridge.ts'; const {getPlayer}=await import(path);
    await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
    return getPlayer().transport.positionTick;
  });
  expect(Math.abs(Number(paused)-stoppedTick)).toBeLessThanOrEqual(.5);
  await expect.poll(() => page.getByLabel('Seek', { exact: true }).inputValue()).toBe(paused);
  await page.getByLabel('Seek', { exact: true }).fill('5000');
  await page.getByLabel('Sound palette', { exact: false }).selectOption('retro-chip');
  await page.getByLabel('Instrument for Lead').selectOption('music-box');
  await page.getByRole('button', { name: 'Playtest' }).click();
  await page.getByRole('button', { name: 'Music', exact: true }).click();
  expect(await page.evaluate(async () => {
    const path = '/src/studio/bridge.ts'; const { getPlayer } = await import(path);
    const p = getPlayer(); const lead = p.composition.tracks.find((t: any) => t.role === 'lead');
    return p.transport.overrides.get(lead.id);
  })).toBe('music-box');
  await page.getByRole('button', { name: 'Mute Bass', exact: true }).click();
  await page.getByRole('button', { name: 'Save to library' }).click();
  await page.reload();
  await page.getByRole('button', { name: 'Load', exact: true }).click();
  await expect(page.getByLabel('Instrument for Lead')).toHaveValue('music-box');
  for (const type of ['MIDI', 'JSON', 'WAV']) {
    const downloadP = page.waitForEvent('download');
    await page.getByRole('button', { name: new RegExp(`^Export ${type}$`) }).click();
    const download = await downloadP;
    const path = await download.path();
    const bytes = await readFile(path!);
    expect(bytes.length).toBeGreaterThan(100);
    if (type === 'MIDI') expect(bytes.toString('ascii',0,4)).toBe('MThd');
    if (type === 'WAV') {
      expect(bytes.toString('ascii',0,4)).toBe('RIFF');
      expect(bytes.readUInt32LE(24)).toBe(44100);
      let peak = 0; for (let i=44;i<bytes.length;i+=2) peak = Math.max(peak,Math.abs(bytes.readInt16LE(i)));
      expect(peak).toBeGreaterThan(300); expect(peak).toBeLessThan(32767);
    }
    if (type === 'JSON') {
      const obj = JSON.parse(bytes.toString());
      expect(obj.composition.tracks.find((t: any) => t.role === 'bass').volume).toBe(0);
      await page.locator('input[type=file]').setInputFiles({ name: 'restored.motif.json', mimeType: 'application/json', buffer: bytes });
      await expect(page.getByRole('status').filter({ hasText: 'Imported' })).toBeVisible();
    }
  }
  await page.getByRole('button', { name: 'New Composition · new seed', exact: true }).click();
  await page.getByRole('button', { name: /Create Variation/ }).click();
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await page.screenshot({ path: 'test-results/studio-desktop.png', fullPage: true });
  await info.attach('audio-signal', { body: JSON.stringify(signal), contentType: 'application/json' });
  expect(errors).toEqual([]);
});

test('mobile and tablet layouts keep controls inside viewport', async ({ page }) => {
  for (const width of [390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Generate music' }).click();
    await expect(page.getByRole('heading', { name: 'Composition', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/studio-${width}.png`, fullPage: true });
  }
});

test('adaptive demo applies audible layering, battle and route transitions', async ({ page }) => {
  const errors: string[]=[]; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Playtest' }).click();
  await page.getByRole('button', { name: 'Build Scenario', exact: true }).click();
  await page.getByLabel('Transition boundary').selectOption('next-beat');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('button', { name: 'Start battle', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('cue: battle');
  await page.getByRole('button', { name: 'Return to exploration', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('cue: route');
  await page.getByRole('button', { name: 'Night falls', exact: true }).click();
  await expect(page.getByText(/Applied arrangement/)).toBeVisible();
  await page.getByRole('button', { name: 'Danger approaches', exact: true }).click();
  await expect(page.getByText(/Applied vertical/)).toBeVisible();
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  expect(errors).toEqual([]);
});
