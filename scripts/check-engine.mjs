// @ts-check
// Headless consumer of the published shape. Avoid importing any source modules here.
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import {
  CUE_RECIPES,
  ENGINE_VERSION,
  PPQ,
  SFX_PRESETS,
  composeCue,
  cueSettings,
  decodeWav,
  defaultEdit,
  defaultSfx,
  editNote,
  encodeVorbis,
  encodeWav,
  exportMidi,
  parseMidi,
  parseProject,
  processAudio,
  renderSfx,
  robloxCheck,
  serializeComposition,
} from '../dist-engine/index.js';

const theme = composeCue(cueSettings('town', 9137));
const scoreDigests = createHash('sha256');
const effects = createHash('sha256');
const cues = Object.keys(CUE_RECIPES);
assert.equal(cues.length, 10);
assert.equal(SFX_PRESETS.length, 26);
for (const scene of cues) {
  const cue = composeCue(cueSettings(scene, 441), theme);
  const lead = cue.tracks.find((t) => t.role === 'lead');
  assert.ok(lead);
  const edited = editNote(cue, lead.id, 0, { velocity: 67 });
  const loaded = parseProject(serializeComposition(edited));
  assert.ok(loaded.valid && loaded.project);
  const midi = exportMidi(edited);
  assert.deepEqual(exportMidi(loaded.project.composition), midi);
  const structure = parseMidi(midi);
  assert.equal(structure.division, PPQ);
  assert.ok(structure.noteCount > 0);
  scoreDigests.update(midi);
}
let oggBytes = 0;
for (const preset of SFX_PRESETS) {
  const recipe = defaultSfx(preset.id, 441);
  const source = renderSfx(recipe);
  const { pcm, stats } = processAudio(source, { ...defaultEdit(), channels: 'mono', rate: 32000 });
  assert.equal(stats.clipped, 0);
  assert.ok(stats.peak > 0);
  const bytes = encodeWav(pcm);
  assert.deepEqual(robloxCheck(bytes.length, stats.seconds, stats.sampleRate, stats.channels), []);
  const decoded = decodeWav(bytes);
  assert.equal(decoded.sampleRate, 32000);
  assert.equal(decoded.channels.length, 1);
  assert.equal(decoded.channels[0].length, stats.frames);
  effects.update(bytes);
  if (!oggBytes) {
    const ogg = await encodeVorbis(pcm);
    assert.equal(Buffer.from(ogg).toString('ascii', 0, 4), 'OggS');
    oggBytes = ogg.length;
  }
}
console.log(
  JSON.stringify({
    engine: ENGINE_VERSION,
    cues: cues.length,
    effects: SFX_PRESETS.length,
    midiSha256: scoreDigests.digest('hex'),
    effectSha256: effects.digest('hex'),
    oggBytes,
  })
);
