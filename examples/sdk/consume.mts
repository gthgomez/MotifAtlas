import {
  composeCue,
  cueSettings,
  editNote,
  captureTheme,
  isThemeTrack,
  serializeComposition,
  parseProject,
  exportMidi,
  renderSfx,
  defaultSfx,
  encodeWav,
  encodeVorbis,
  decodeWav,
  type Composition,
  defaultEdit,
  type AudioEdit,
  processAudio,
  MusicPlayer,
  AdaptiveSession,
  buildDemoScenario,
} from '@motif-atlas/engine';

const theme: Composition = composeCue(cueSettings('town', 9137));
const part = theme.tracks.find((t) => isThemeTrack(t) && t.role === 'lead');
if (!part) throw new Error('Expected the town lead');
const edited = editNote(theme, part.id, 0, { pitch: 64 });
const captured = captureTheme(edited, part.id, 1, 2);
const saved = parseProject(serializeComposition(captured));
if (!saved.valid || !saved.project) throw new Error('Failed to reload the edited theme');
const scene = composeCue({ ...cueSettings('forest', 611), bars: 16 }, saved.project.composition);
if (scene.meta.settings.variationOf !== captured.id || !captured.id.startsWith('phrase-'))
  throw new Error('Theme link missing');
const midi = exportMidi(scene);
const pickup = renderSfx(defaultSfx('coin', 1024));
const edit: AudioEdit = { ...defaultEdit(), channels: 'mono', rate: 32000 };
const { pcm } = processAudio(pickup, edit);
const wave = encodeWav(pcm);
const ogg = await encodeVorbis(pcm);
const actual = decodeWav(wave);
const check = (bytes: Uint8Array, signature: string) => new TextDecoder().decode(bytes.slice(0, 4)) === signature;
if (
  !check(midi, 'MThd') ||
  !check(wave, 'RIFF') ||
  !check(ogg, 'OggS') ||
  actual.channels.length !== 1 ||
  actual.sampleRate !== 32000
)
  throw new Error('Invalid engine media');
const scenario = buildDemoScenario(701);
const player = new MusicPlayer();
const session = new AdaptiveSession(player, scenario.cues);
await session.prepare();
if (player.composition !== scenario.cues[0]?.composition || player.isLayerEnabled('counter'))
  throw new Error('Initial state mismatch');
session.dispose();
await player.dispose();
console.log(
  JSON.stringify({
    ok: true,
    theme: captured.id,
    tracks: scene.tracks.length,
    midi: midi.length,
    wav: wave.length,
    ogg: ogg.length,
    frames: actual.channels[0]!.length,
  })
);
