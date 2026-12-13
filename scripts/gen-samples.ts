import { mkdir, writeFile } from 'node:fs/promises';
import { generateSamples, generateComposition, SAMPLE_MATRIX, exportMidi, serializeComposition } from '../src/engine';
await mkdir('public/samples', { recursive: true });
await mkdir('samples', { recursive: true });
const comps = generateSamples();
comps.push(generateComposition({ styleId: 'random', moodId: 'random', sceneId: 'route', seed: 20261105, bars: 32, intensity: .6, complexity: .55, variation: .4 }));
const index = [];
for (let i = 0; i < comps.length; i++) {
  const c = comps[i]!; const label = SAMPLE_MATRIX[i]?.label ?? 'random-style-mood';
  await writeFile(`public/samples/${label}.motif.json`, serializeComposition(c));
  await writeFile(`samples/${label}.mid`, exportMidi(c));
  index.push({ label, title: c.title, style: c.meta.resolved.styleId, mood: c.meta.resolved.moodId, seed: c.meta.settings.seed, file: `${label}.motif.json` });
}
const route = comps[1]!;
await writeFile('public/samples/route-retro-chip.motif.json', serializeComposition(route, 'retro-chip'));
index.push({ label: 'route-retro-chip', title: route.title + ' · Retro Chip', style: route.meta.resolved.styleId, mood: route.meta.resolved.moodId, seed: route.meta.settings.seed, file: 'route-retro-chip.motif.json' });
await writeFile('public/samples/index.json', JSON.stringify(index, null, 2));
console.log(`Generated ${index.length} reproducible project examples and ${comps.length} MIDI files.`);
