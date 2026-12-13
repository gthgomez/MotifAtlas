import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname } from 'node:path';
import { parseMidi } from 'midi-file';
import { runGenerationMatrix, STYLE_IDS, MOOD_IDS, generateComposition, exportMidi, serializeComposition, parseProject } from '../src/engine';
const seeds = [42819, 913777, 20261105];
const report = runGenerationMatrix({ seeds });
const hashes = new Set<string>();
let exportsChecked = 0;
for (const styleId of STYLE_IDS) for (const moodId of MOOD_IDS) for (const seed of seeds) {
  const c = generateComposition({ styleId, moodId, seed, sceneId: 'route', bars: 32, intensity: .6, complexity: .5, variation: .4 });
  const midi = parseMidi(exportMidi(c));
  const count = midi.tracks.flat().filter(e => e.type === 'noteOn').length;
  if (count !== c.tracks.reduce((s, t) => s + t.events.length, 0)) throw new Error('MIDI note count mismatch');
  if (!parseProject(serializeComposition(c)).valid) throw new Error('JSON round trip failed');
  const hash = createHash('sha256').update(JSON.stringify(c.tracks.map(t => t.events))).digest('hex');
  if (hashes.has(hash)) throw new Error('Unexpected duplicate symbolic composition');
  hashes.add(hash); exportsChecked++;
}
const destination = process.argv[2] ?? 'docs/evidence/matrix.json';
await mkdir(dirname(destination), { recursive: true });
await writeFile(destination, JSON.stringify({ ...report, exportsChecked, uniqueCompositions: hashes.size }, null, 2),{flag:process.argv[2]?'wx':'w'});
console.log(JSON.stringify({ ...report.summary, exportsChecked, uniqueCompositions: hashes.size }, null, 2));
if (report.summary.failed) process.exitCode = 1;
