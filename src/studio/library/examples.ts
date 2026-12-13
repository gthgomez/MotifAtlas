import {
  composeCue,
  cueSettings,
  defaultSfx,
  deriveSeed,
  SFX_PRESETS,
  type GenerationSettings,
} from '../../engine';
import { createGame, original, revision, saveAsset, setMetadata, type Game } from './model';

/** Hand-directed examples. Preserve the reviewed town seed and include three
 * arrangements outside the handheld RPG family for meaningful comparison. */
type Example = [string, string, number, string, Partial<GenerationSettings>?];
export const cues: Example[] = [
  ['route', 'Glasswater Pass', 42819, 'Exploration'],
  ['town', 'Lantern Borough', 9137, 'Town'],
  ['forest', 'The Fern Canopy', 61731, 'Forest', { form: 'A-B-A-C' }],
  ['dungeon', 'Under the Floodgate', 2057, 'Dungeon', { form: 'Intro-A-B-A2' }],
  ['battle', 'Rivals at Daybreak', 497873, 'Combat', { bars: 24 }],
  ['boss', 'Tribunal of Ash', 9137, 'Boss'],
  ['victory', 'Bright Pennants', 83377, 'Victory'],
  ['defeat', 'The Last Ferry', 3201, 'Defeat'],
  ['menu', 'Pocket Observatory', 77881, 'Menu', { styleId: 'pocket-pixel', form: 'A-A2-B-A' }],
  [
    'story',
    'A Letter Home',
    1890412,
    'Story',
    {
      styleId: 'pastoral-hearth',
      moodId: 'peaceful',
      key: { rootPc: 3, mode: 'major' },
      timeSignature: { beats: 4, beatUnit: 4 },
      tempo: 94,
      bars: 16,
      complexity: 0.54,
      intensity: 0.38,
      form: 'A-A2-B-A',
    },
  ],
  [
    'town',
    'Clockwork Market',
    524161,
    'Chamber waltz',
    {
      styleId: 'clockwork-waltz',
      key: { rootPc: 5, mode: 'major' },
      bars: 24,
      timeSignature: { beats: 3, beatUnit: 4 },
      tempo: 138,
    },
  ],
  [
    'battle',
    'Neon Switchyard',
    17765,
    'Arcade chase',
    { styleId: 'metro-pulse', bars: 16, tempo: 149, moodId: 'tense', intensity: 0.74 },
  ],
  [
    'boss',
    'Below the Throne',
    65133,
    'Champion challenge',
    {
      styleId: 'sovereign-circuit',
      bars: 32,
      tempo: 168,
      moodId: 'tense',
      key: { mode: 'harmonicMinor', rootPc: 11 },
      timeSignature: { beats: 3, beatUnit: 4 },
    },
  ],
];
export const exampleId = 'a0402f02-fae3-4a90-adbe-657b88d566d1';
export function exampleGame(): Game {
  let game = createGame('Glasswater · Examples');
  for (const [i, [scene, title, seed, label, overrides]] of cues.entries()) {
    const score = composeCue({ ...cueSettings(scene, seed), ...overrides });
    score.title = title;
    if (!i) game.theme = { name: title, score, rights: original() };
    const master = revision({ kind: 'music', score });
    // These are starting points for this soundtrack, not platform mandates.
    const target: Record<string, number> = {
      route: -20,
      town: -20,
      forest: -22,
      dungeon: -21,
      battle: -18,
      boss: -18,
      victory: -18,
      defeat: -22,
      menu: -22,
      story: -23,
    };
    master.edit = { ...master.edit, normalize: 'loudness', targetLufs: target[scene]!, peakDb: -1.5 };
    game = saveAsset(game, title, master);
    game = setMetadata(game, game.assets[0]!.id, { tags: ['examples', scene, label], favorite: i < 2 });
  }
  for (const preset of SFX_PRESETS) {
    const recipe = defaultSfx(preset.id, deriveSeed(9137, preset.id));
    game = saveAsset(game, preset.name, revision({ kind: 'effect', recipe }));
    game = setMetadata(game, game.assets[0]!.id, { tags: ['examples', preset.category, preset.id] });
  }
  return { ...game, id: exampleId, assets: game.assets.slice().reverse() };
}
