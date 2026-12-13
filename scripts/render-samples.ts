import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { readFile, mkdir, writeFile } from 'node:fs/promises';

const server = await createServer({ server: { host: '127.0.0.1', port: 5182, strictPort: true, watch: { ignored: ['**/samples/**', '**/test-results/**'] } } });
await server.listen();
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
try {
  browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true, args: ['--disable-gpu'] });
  await mkdir('samples', { recursive: true });
  const page = await browser.newPage({ acceptDownloads: true });
  await page.goto('http://127.0.0.1:5182');
  const manifest = JSON.parse(await readFile('public/samples/index.json', 'utf8'));
  const results = [];
  for (const sample of manifest) {
    const download = page.waitForEvent('download');
    const metrics = await page.evaluate(async (file: string) => {
      const path = '/src/engine/index.ts'; const m = await import(path);
      const p = m.parseProject(await (await fetch(`/samples/${file}`)).text()).project;
      if (!p) throw new Error('Invalid sample');
      const r = await m.renderComposition(p.composition, { paletteId: p.paletteId });
      let peak = 0, sum = 0;
      for (const ch of r.channels) for (const x of ch) { peak = Math.max(peak, Math.abs(x)); sum += x * x; }
      const wav = m.encodeWav(r);
      const url = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
      const a = document.createElement('a'); a.href = url; a.download = file.replace('.motif.json', '.wav'); a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      return { peak, rms: Math.sqrt(sum / (r.channels[0].length * 2)), duration: r.channels[0].length / r.sampleRate, sampleRate: r.sampleRate, bytes: wav.length };
    }, sample.file);
    await (await download).saveAs(`samples/${sample.label}.wav`);
    results.push({ label: sample.label, ...metrics });
    console.log(sample.label, metrics);
    if (metrics.rms < .001 || metrics.peak >= 1) throw new Error(`Invalid audio signal: ${sample.label}`);
  }
  await mkdir('docs/evidence', { recursive: true });
  await writeFile('docs/evidence/sample-audio.json', JSON.stringify(results, null, 2));
} finally { await browser?.close(); await server.close(); }
