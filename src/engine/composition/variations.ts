import { Rng } from '../core/random';
import { ticksPerBar } from '../core/time';
import type { Composition } from '../core/types';
import { scaleIndex } from '../theory/scales';
import { generateComposition, type CompositionConstraints } from './composer';
import type { ProgressionSlot } from '../profiles/types';

/**
 * Variation engine. A variation inherits the source's identity — key, form,
 * tempo, meter, and (probabilistically, by strength) its motifs and harmonic
 * skeleton — while re-rolling rhythm, ornament, arrangement, and percussion
 * streams. strength 0 ≈ faithful restatement, strength 1 ≈ near-fresh piece
 * in the same world.
 */

export interface VariationOptions {
  seed: number;
  /** 0..1 — how much diverges from the source. */
  strength?: number;
}

export function createVariation(base: Composition, opts: VariationOptions): Composition {
  const strength = Math.max(0, Math.min(1, opts.strength ?? 0.5));
  const rng = new Rng(opts.seed);

  const settings: import('../core/types').GenerationSettings = {
    styleId: base.meta.resolved.styleId,
    moodId: base.meta.resolved.moodId,
    sceneId: base.meta.resolved.sceneId,
    tempo: base.meta.resolved.tempo,
    timeSignature: base.meta.resolved.timeSignature,
    intensity: base.meta.settings.intensity,
    complexity: base.meta.settings.complexity,
    variation: strength,
    bars: barsOf(base),
    seed: opts.seed,
    key: base.meta.resolved.key,
    form: base.meta.resolved.form,
    soundPalette: base.meta.resolved.soundPalette === 'style-default' ? undefined : base.meta.resolved.soundPalette,
    arc: base.meta.settings.arc,
    expressive: base.meta.settings.expressive,
    orchestration: base.meta.settings.orchestration,
    drumRolls: base.meta.settings.drumRolls,
    variationOf: base.id,
    variationStrength: strength,
  };

  const keepMotif = rng.chance(1 - strength * 0.6);
  const keepHarmony = rng.chance(1 - strength * 0.6);

  const constraints: CompositionConstraints = {};
  if (keepMotif) {
    constraints.motifs = {
      primary: specOf(base.motifs.find((m) => m.name === 'primary'), ticksPerBar(base.meta.resolved.timeSignature)),
      contrast: specOf(base.motifs.find((m) => m.name === 'contrast'), ticksPerBar(base.meta.resolved.timeSignature)),
    };
  }
  if (keepHarmony) {
    constraints.progressionBySection = extractProgression(base);
    if (settings.form === 'journey') constraints.journeySeed = base.meta.resolved.seeds.journey;
  }

  return generateComposition(settings, constraints);
}

function barsOf(base: Composition): number {
  const tpBar = ticksPerBar(base.meta.resolved.timeSignature);
  return Math.round(base.totalTicks / tpBar);
}

function specOf(snapshot: import('../core/types').MotifSnapshot | undefined, barTicks: number) {
  if (!snapshot) return undefined;
  return {
    id: snapshot.id,
    name: snapshot.name,
    anchorPitch: snapshot.anchorPitch,
    notes: snapshot.notes.map((n) => ({ ...n })),
    barCount: Math.max(1, Math.ceil(Math.max(...snapshot.notes.map(n => n.start + n.duration)) / barTicks)),
    contour: 'inherited',
    transformations: [...snapshot.transformations],
  };
}

/** Reconstruct per-section progression slots from a finished composition. */
export function extractProgression(base: Composition): Record<string, ProgressionSlot[]> {
  const tpBar = ticksPerBar(base.meta.resolved.timeSignature);
  const bySection = new Map<string, ProgressionSlot[]>();
  for (const h of base.harmony) {
    const list = bySection.get(h.sectionId) ?? [];
    const degree = scaleIndex(base.meta.resolved.key.rootPc, base.meta.resolved.key.mode, h.chord.rootPc);
    list.push({
      degree: degree >= 0 ? degree + 1 : 1,
      // Exact root replay (borrowed chords included) + exact float duration
      // so constrained regeneration reproduces the source skeleton exactly.
      rootPc: h.chord.rootPc,
      quality: h.chord.quality,
      seventh: false,
      bars: Math.max(0.25, h.duration / tpBar),
    });
    bySection.set(h.sectionId, list);
  }
  return Object.fromEntries(bySection);
}
