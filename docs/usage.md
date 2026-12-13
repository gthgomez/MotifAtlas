# Engine API and game integration

The 2.0 API works in three places. Use the [local npm package](engine-package.md) in another game, `src/engine/index.ts` in this checkout or `dist-engine/index.js` with its sibling modules in a browser. Run `npm run build:engine` first for the last option. Node can generate scores and effects, process samples, encode WAV and Vorbis and prepare adaptive sessions. Use a browser with Web Audio for live music and offline synthesis of music. The engine has no React dependency.

## Edit a melody and carry it into another scene

```ts
import {
  composeCue, cueSettings, editNote, captureTheme,
  parseProject, serializeComposition, exportMidi
} from '@motif-atlas/engine';

const town = composeCue(cueSettings('town', 9137));
const lead = town.tracks.find(t => t.role === 'lead')!;
const revised = editNote(town, lead.id, 0, { pitch: 64 });
const theme = captureTheme(revised, lead.id, 1, 2);
const copy = parseProject(serializeComposition(theme));
if (!copy.valid || !copy.project) throw new Error('Theme did not reload');
const woods = composeCue({ ...cueSettings('forest', 611), bars: 16 }, copy.project.composition);
const midi = exportMidi(woods);
```

The first bar is numbered 1. Capture one or two bars from a pitched lead, counter or bass. Use 2–64 nonoverlapping notes and some sound in each bar. The selection clips sustained notes at its boundaries. The destination revoices and develops the motif. Rounding must preserve distinct attacks when the meter changes. To keep an arrangement intact, retain the exact native score. The complete game backup also holds processing steps, project credits, prior versions and source recordings.

`editNote` uses an event’s zero-based index within its track. At the end of the list it inserts a new note. Passing `null` removes a note if the track still has another. After a move, look up the new position in the sorted events. One quarter note is 480 ticks. Bounds in the score and runtime JSON are end-exclusive. A WAV sample loop stores the last included frame instead.

Use `cueSettings` for route, town, forest, dungeon, battle, boss, victory, defeat, menu and story. Victory and defeat resolve and stop. The other recipes are intended to loop. Use a fixed version and seed for repeats. The lower-level `voiceLeadChord` needs a MIDI range that admits the root and at least two other chord tones. It throws for a range that cannot accommodate them.

## Make a related sound and prepare it for a game

```ts
import {
  defaultSfx, varySfx, renderSfx, defaultEdit,
  processAudio, encodeWav, encodeVorbis, robloxCheck
} from '@motif-atlas/engine';

const pickup = defaultSfx('coin', 1024);
const related = varySfx(pickup, 1025);
const audio = renderSfx(related);
const { pcm, stats } = processAudio(audio, {
  ...defaultEdit(), channels: 'mono', rate: 32000, fadeOut: 96,
});
const wave = encodeWav(pcm);
const ogg = await encodeVorbis(pcm);
const issues = robloxCheck(wave.length, stats.seconds, stats.sampleRate, stats.channels);
```

Trims and fades use input frames. Resampling and optional loop smoothing follow. Inspect the final frame count, peak, RMS and any available integrated loudness. The delivery check covers technical limits. Rights, moderation and experience access are separate. Keep the original source, exact settings, encoded file, hash and usage permissions. See the [game delivery guide](studio-guide.md#deliver-to-a-game).

The [standalone TypeScript example](../examples/sdk/consume.mts) imports the real archive from a game folder with its own npm cache. Run it with the procedure in [verification](verification.md).

## Use lower-level playback and variation controls


```ts
import {
  generateComposition, createVariation, MusicPlayer,
  exportMidi, renderCompositionToWav, serializeComposition, parseProject,
} from '@motif-atlas/engine';

const composition = generateComposition({
  styleId: 'brassbound-expedition', moodId: 'random', sceneId: 'route',
  intensity: 0.6, complexity: 0.5, variation: 0.4, bars: 32, seed: 42819,
});
const player = new MusicPlayer();
await player.load(composition); // no AudioContext or user gesture needed
// Call in response to a click/tap:
await player.play();
player.pause();
player.seekFraction(0.5);
await player.play();
player.setLoopEnabled(true);
player.setMasterVolume(0.7);
player.setIntensity(0.8);
player.setLayerEnabled('counter', true);
player.setPalette('retro-chip'); // same note events
const first = composition.tracks[0]!;
player.setTrackMuted(first.id, true);
player.setTrackMuted(first.id, false);
player.setInstrumentOverride(first.id, 'french-horn');
const variation = createVariation(composition, { seed: 9137, strength: 0.35 });
const midiBytes = exportMidi(composition);
const wavBytes = await renderCompositionToWav(composition); // offline stereo
const json = serializeComposition(composition, 'retro-chip');
const restored = parseProject(json);
if (restored.valid && restored.project) await player.load(restored.project.composition, { paletteId: restored.project.paletteId });
await player.dispose();
```

Generation supports `timeSignature: {beats: 3, beatUnit: 4}`, `tempo`, `key: {rootPc: 0, mode: 'dorian'}`, and `form: 'A-A2-B-A'` overrides. See exported TypeScript types for the full contract. Invalid ranges throw actionable errors. Use `randomSeed()` for fresh work. `styleId: 'random'` and `moodId: 'random'` resolve deterministically and record the actual choices.

Exports take a Composition. Runtime mixer changes do not mutate its notes or persist automatically through the low-level API. Create a copy of its tracks with desired instruments/levels before rendering or saving. The studio does this for its current mix. A muted track can retain events with volume zero in a portable arrangement. MIDI uses GM program hints, channel volume and pan. It cannot embed the original synthesizers or effects.

## Connect a game to live synthesis

```ts
import { MusicPlayer, AdaptiveSession, buildDemoScenario } from '@motif-atlas/engine';

const player = new MusicPlayer();
const scenario = buildDemoScenario(42819);
const session = new AdaptiveSession(player, scenario.cues);
await session.prepare();
const begin = () => player.play(); // bind to a user gesture
const danger = () => session.handleEvent('increase-intensity');
const enterCombat = () => session.handleEvent('start-battle', undefined, 'next-measure');
const recover = () => session.handleEvent('end-battle', undefined, 'next-phrase');
const night = () => session.handleEvent('change-time-of-day', {timeOfDay: 'night'});
const closeScene = async () => {
  session.dispose();
  await player.dispose();
};
```

Register custom Cue objects with a composition, layer plan and scene tag. MusicDirector is also available separately for a game using its own audio adapter. Transition boundaries are next beat, next measure, or next four-bar phrase. Small intensity changes alter the layers within the current cue. Queued changes freeze when playback pauses. Cue handoffs use short envelopes. The live path has no long overlapping cue crossfade. Use pre-rendered stems for fixed musical alignment across engines.

A browser may require another tap after interruption by the OS. Hidden tabs pause deliberately. Return and press Play. Close/dispose players when their owners are removed. Do not create a player for every game event.
