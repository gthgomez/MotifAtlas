# Motif Atlas engine

Use this local ES module to generate game music and effects without loading the studio. It ships the 480 PPQ composer, synthesizers, effect recipes, processing, MIDI, audio encoders, and adaptive session. The library creates no user accounts and makes no network requests for material. For packaging instructions, see `docs/verification.md` in the Motif Atlas source checkout. Keep its software license and third-party notices with the archive.

## Install from the local archive

From a game that uses npm, substitute the actual path and version.

```sh
npm install --offline --ignore-scripts --no-fund --no-audit ./motif-atlas-engine-2.0.0.tgz
```

The runtime JavaScript includes the engine dependencies. The archive also bundles the locked Zod dependency needed by the TypeScript declarations so a clean project can install the engine with an empty npm cache. Other dependencies in an existing game need their own local copies. For a plain browser project without npm, serve the package directory on a trusted local origin and import from `./index.js`. Keep the adjacent Ogg module and its notices. Do not import the declarations or TypeScript source in the browser.

## Score a location

```ts
import {
  composeCue, cueSettings, exportMidi, defaultSfx, renderSfx, encodeWav,
  renderCompositionToWav, MusicPlayer
} from '@motif-atlas/engine';

const theme = composeCue(cueSettings('town', 9137));
const scene = composeCue({ ...cueSettings('forest', 611), bars: 16 }, theme);
const midi = exportMidi(scene);
const pickup = encodeWav(renderSfx(defaultSfx('coin', 1024)));
```

The two byte arrays work in Node and browsers. Preserve the score, resolved settings and exact engine version with each asset. A seed alone cannot reproduce a hand edit or the source theme of a derived variation. Export complete project backups from the studio for those histories.

## Add browser playback

```ts
const player = new MusicPlayer();
await player.load(scene);
player.setLoopEnabled(true);
// Invoke from a user gesture.
const play = () => player.play();
const saveLoop = () => renderCompositionToWav(scene, { loopBody: true });
// When the game releases the scene, await player.dispose().
```

Web Audio is required for live music and offline music rendering. Browsers can differ in the last bits of audio samples. Cache the rendered bytes when exact identity matters. Prefer `renderStems` with a shared gain for synchronized layers. Use `AdaptiveSession` when the game owns a live transport. Keep one owner for transport and cleanup.

MIDI transfers notes and program hints. Multiple kits and more than fifteen pitched tracks require sequencer support for additional MIDI ports. Use WAV when you need the original timbre or when the receiving synth cannot route those ports.

Keep the native project, permission records and hashes private. Clear recordings and check generated material for resemblance before distributing it. No sample bank, game recording or model is included.
