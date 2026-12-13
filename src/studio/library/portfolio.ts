import { defaultSfx, deriveSeed, SFX_PRESETS } from '../../engine';
import { latest, revision, saveAsset, setMetadata, type Game } from './model';

export type Profile = 'mananet' | 'reliquary';
type Slot = [string, string, number, number]; // event, patch, transposition, duration in seconds
type ProfileSpec = { name: string; description: string; source: string; folder: string; slots: Slot[] };
export const profiles: Record<Profile, ProfileSpec> = {
  mananet: {
    name: 'ManaNet',
    description: 'Godot · assets/sfx/*.ogg',
    folder: 'assets/sfx/',
    source: 'Motif Atlas 2.0 · ManaNet · 15 Godot effects',
    slots: [
      ['btn_press', 'ui-click', -2, 0.09],
      ['tower_place', 'latch', -4, 0.32],
      ['tower_upgrade', 'coin', 4, 0.38],
      ['tower_promote', 'level-up', 3, 1.12],
      ['tower_sell', 'ui-confirm', -6, 0.26],
      ['enemy_death', 'impact', 4, 0.36],
      ['boss_appear', 'growl', -6, 1.7],
      ['wave_start', 'notification', -3, 0.72],
      ['wave_clear', 'heal', 3, 0.92],
      ['wave_shop', 'gears', 7, 0.46],
      ['game_over', 'ui-error', -10, 1.14],
      ['win', 'level-up', 0, 1.82],
      ['integrity_lost', 'clang', -8, 0.6],
      ['error', 'ui-error', 1, 0.28],
      ['purchase', 'coin', 0, 0.21],
    ],
  },
  reliquary: {
    name: 'Reliquary',
    description: 'Web Audio · sfxPlay keys and WAV files',
    folder: 'audio/',
    source: 'Motif Atlas 2.0 · Reliquary · 15 Web Audio events',
    slots: [
      ['confirm', 'ui-confirm', 1, 0.16],
      ['cancel', 'ui-error', 1, 0.16],
      ['menu', 'ui-click', 2, 0.065],
      ['hit', 'impact', -1, 0.2],
      ['crit', 'clang', 3, 0.31],
      ['heal', 'heal', 1, 0.65],
      ['catch', 'coin', 2, 0.42],
      ['fail', 'ui-error', -6, 0.3],
      ['faint', 'growl', 2, 0.55],
      ['step', 'step-grass', 1, 0.17],
      ['encounter', 'notification', -6, 0.37],
      ['save', 'coin', -6, 0.44],
      ['awaken', 'frost', -3, 1.15],
      ['evolve', 'level-up', -2, 1.42],
      ['level', 'level-up', 3, 0.9],
    ],
  },
};
export function createKit(game: Game, key: Profile, seed: number) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295)
    throw new Error('Choose a whole seed between 0 and 4294967295.');
  let next = game;
  for (const [event, patch, pitch, duration] of profiles[key].slots) {
    const recipe = defaultSfx(patch, deriveSeed(seed, key + '-' + event));
    const scale = duration / recipe.duration;
    Object.assign(recipe, {
      pitch,
      duration,
      attack: recipe.attack * scale,
      release: recipe.release * scale,
      loop: false,
    });
    const label = SFX_PRESETS.find((p) => p.id === patch)!.category;
    next = saveAsset(next, event, revision({ kind: 'effect', recipe }));
    next = setMetadata(next, next.assets[0]!.id, { tags: [key, 'slot-' + event, 'kit-' + seed, label] });
  }
  return next;
}
export function matchKit(assets: Game['assets']) {
  for (const key of ['mananet', 'reliquary'] as const) {
    const spec = profiles[key];
    if (
      assets.length !== spec.slots.length ||
      !assets.every((a) => a.tags.includes(key) && latest(a).source.kind === 'effect')
    )
      continue;
    const slots = assets.map((a) => spec.slots.filter(([id]) => a.tags.includes('slot-' + id)));
    if (slots.some((s) => s.length !== 1) || new Set(slots.map((s) => s[0]![0])).size !== spec.slots.length)
      continue;
    return { key, profile: spec, events: slots.map((s) => s[0]![0]) };
  }
  return undefined;
}
