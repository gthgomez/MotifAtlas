import type { LayerId } from '../core/types';
import { generateComposition } from '../composition/composer';
import { createVariation } from '../composition/variations';
import { motifSpecFromSnapshot } from '../composition/melody';
import type { Cue } from './director';

/**
 * Demonstration scenario: a peaceful route evolves into danger and returns
 * to exploration. All three cues share the primary motif (persistent musical
 * identity) while mood, scene, intensity, and layering change around it.
 */

export interface DemoScenario {
  cues: Cue[];
  routeCueId: string;
  battleCueId: string;
  victoryCueId: string;
  script: Array<{ event: string; payload?: Record<string, unknown>; note: string }>;
}

export function buildDemoScenario(seed: number): DemoScenario {
  const route = generateComposition({
    styleId: 'pastoral-hearth',
    moodId: 'peaceful',
    sceneId: 'route',
    intensity: 0.45,
    complexity: 0.45,
    variation: 0.3,
    bars: 24,
    seed,
  });

  const sharedMotif = route.motifs.find((m) => m.name === 'primary');

  const battle = generateComposition({
    styleId: 'pastoral-hearth',
    moodId: 'tense',
    sceneId: 'battle',
    intensity: 0.85,
    complexity: 0.6,
    variation: 0.5,
    bars: 16,
    seed: seed + 1,
    key: route.meta.resolved.key,
    timeSignature: route.meta.resolved.timeSignature,
    tempo: route.meta.resolved.tempo,
  }, sharedMotif ? { motifs: { primary: motifSpecFromSnapshot(sharedMotif, route.meta.resolved.timeSignature) } } : undefined);

  const victory = generateComposition({ ...route.meta.settings, moodId: 'triumphant', seed: seed + 2, key: route.meta.resolved.key, timeSignature: route.meta.resolved.timeSignature, tempo: route.meta.resolved.tempo }, sharedMotif ? { motifs: { primary: motifSpecFromSnapshot(sharedMotif, route.meta.resolved.timeSignature) } } : undefined);

  const routeLayers: Record<string, boolean> = {
    percussion: true,
    bass: true,
    harmony: true,
    pad: true,
    counter: false,
    lead: true,
    atmos: false,
  };
  const battleLayers: Record<string, boolean> = {
    percussion: true,
    bass: true,
    harmony: true,
    pad: true,
    counter: true,
    lead: true,
    atmos: true,
  };

  const cues: Cue[] = [
    { id: 'route', label: 'Route — Peaceful Exploration', composition: route, layerPlan: routeLayers, paletteId: 'analog-ensemble', sceneTag: 'route' },
    { id: 'battle', label: 'Wild Battle — Danger', composition: battle, layerPlan: battleLayers, paletteId: 'analog-ensemble', sceneTag: 'battle' },
    { id: 'victory', label: 'Victory — Triumphant Return', composition: victory, layerPlan: battleLayers, paletteId: 'analog-ensemble', sceneTag: 'story' },
  ];

  return {
    cues,
    routeCueId: 'route',
    battleCueId: 'battle',
    victoryCueId: 'victory',
    script: [
      { event: 'enter-location', payload: { location: 'route', cueId: 'route' }, note: 'Step onto the route — peaceful exploration loops.' },
      { event: 'increase-intensity', note: 'Danger approaches — countermelody and pad layers fade in.' },
      { event: 'start-battle', note: 'Wild encounter! Horizontal switch to the battle loop at the next measure.' },
      { event: 'increase-intensity', note: 'Battle intensifies — atmos layer joins.' },
      { event: 'decrease-intensity', note: 'Enemy weakened — atmospheric layer drops.' },
      { event: 'end-battle', note: 'Victory! Horizontal return to the route theme at the next phrase.' },
      { event: 'change-time-of-day', payload: { timeOfDay: 'night' }, note: 'Night falls — same route theme re-rendered with the Music Box palette.' },
      { event: 'exit-location', note: 'Leaving the route — atmospheric layers strip away.' },
    ],
  };
}

/** Layers a demo exposes for the studio's adaptive view. */
export const DEMO_LAYERS: LayerId[] = ['percussion', 'bass', 'harmony', 'pad', 'counter', 'lead', 'atmos'];
