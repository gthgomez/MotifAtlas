import type { SceneProfile } from './types';

export const SCENES: SceneProfile[] = [
  {
    id: 'town',
    name: 'Town',
    description: 'Settlement themes: relaxed, hummable, gentle motion with clear phrases.',
    forms: ['A-A2-B-A', 'Intro-A-B-A2'],
    intensityBase: 0.35,
    tempoMultiplier: 1.0,
    layers: ['percussion', 'bass', 'harmony', 'pad', 'counter', 'lead'],
    loopOnly: false,
    energyCurve: 'arc',
  },
  {
    id: 'route',
    name: 'Exploration Route',
    description: 'Overworld exploration: forward momentum, memorable hooks, rising energy.',
    forms: ['A-A2-B-A', 'A-B-A-C'],
    intensityBase: 0.55,
    tempoMultiplier: 1.05,
    layers: ['percussion', 'bass', 'harmony', 'counter', 'lead'],
    loopOnly: false,
    energyCurve: 'arc',
  },
  {
    id: 'dungeon',
    name: 'Dungeon',
    description: 'Enclosed spaces: darker colors, sparser textures, suspenseful pacing.',
    forms: ['A-B-A-C', 'A-A2-B-A'],
    intensityBase: 0.45,
    tempoMultiplier: 0.95,
    layers: ['percussion', 'bass', 'harmony', 'pad', 'lead'],
    loopOnly: false,
    energyCurve: 'build',
  },
  {
    id: 'battle',
    name: 'Battle',
    description: 'Standard encounter: high energy, tight loop, driving rhythm.',
    forms: ['A-B-C-B', 'A-A2-B-A'],
    intensityBase: 0.8,
    tempoMultiplier: 1.08,
    layers: ['percussion', 'bass', 'harmony', 'counter', 'lead'],
    loopOnly: true,
    energyCurve: 'build',
  },
  {
    id: 'boss',
    name: 'Boss Battle',
    description: 'Maximum intensity: dense layers, dramatic leaps, relentless loop.',
    forms: ['A-B-C-B', 'A-B-A-C'],
    intensityBase: 1.0,
    tempoMultiplier: 1.12,
    layers: ['percussion', 'bass', 'harmony', 'pad', 'counter', 'lead', 'atmos'],
    loopOnly: true,
    energyCurve: 'build',
  },
  {
    id: 'forest', name: 'Forest', description: 'Light steps, overlapping calls and open spaces between answers.',
    forms: ['Intro-A-B-A2', 'A-A2-B-A'], intensityBase: .38, tempoMultiplier: .91,
    layers: ['bass', 'harmony', 'lead', 'counter', 'pad', 'percussion', 'atmos'], loopOnly: false, energyCurve: 'arc',
  },
  {
    id: 'victory', name: 'Victory', description: 'Celebratory flourish, held tonic and a final percussion accent.',
    forms: ['A-A2-B-A'], intensityBase: .88, tempoMultiplier: 1.09,
    layers: ['bass', 'harmony', 'lead', 'counter', 'percussion', 'pad'], loopOnly: false, energyCurve: 'build',
  },
  {
    id: 'defeat', name: 'Defeat', description: 'Falling phrases settle over a soft, sustained final chord.',
    forms: ['A-A2-B-A'], intensityBase: .24, tempoMultiplier: .73,
    layers: ['bass', 'harmony', 'lead', 'pad'], loopOnly: false, energyCurve: 'arc',
  },
  {
    id: 'menu', name: 'Menu', description: 'A restrained pulse and a short repeating idea leave room for UI sounds.',
    forms: ['A-A2-B-A', 'A-B-A-C'], intensityBase: .28, tempoMultiplier: .85,
    layers: ['bass', 'lead', 'harmony', 'pad', 'percussion'], loopOnly: true, energyCurve: 'flat',
  },
  {
    id: 'story', name: 'Atmospheric story', description: 'Spacious opening, swelling harmonies and an intimate close.',
    forms: ['Intro-A-B-A2', 'A-A2-B-A'], intensityBase: .32, tempoMultiplier: .8,
    layers: ['bass', 'lead', 'counter', 'harmony', 'pad', 'atmos'], loopOnly: false, energyCurve: 'arc',
  },
];

export const SCENE_IDS = SCENES.map((s) => s.id);

export function getScene(id: string): SceneProfile {
  const found = SCENES.find((s) => s.id === id);
  if (!found) throw new Error(`Unknown scene: ${id}`);
  return found;
}
