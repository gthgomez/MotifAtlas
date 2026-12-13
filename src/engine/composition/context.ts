import { Rng } from '../core/random';
import type { HarmonyEvent, KeySignature, LoopInfo, SectionKind, TimeSignature } from '../core/types';
import type { MoodProfile, SceneProfile, StyleProfile } from '../profiles/types';
import { deriveSeed } from '../core/random';

/**
 * Shared generation context threaded through every composition subsystem.
 * Holds resolved style/mood/scene parameters, derived random streams, and
 * the growing harmony/section timeline that later subsystems read.
 */

export interface PlannedSection {
  id: string;
  kind: SectionKind;
  label: string;
  startBar: number;
  barCount: number;
  /** Effective arrangement intensity 0..1 after mood development curve. */
  intensity: number;
  variant: string;
  formRole: 'intro' | 'main' | 'outro';
}

export interface GenContext {
  orchestration?: 'studio';
  style: StyleProfile;
  mood: MoodProfile;
  scene: SceneProfile;
  key: KeySignature;
  scalePcs: Set<number>;
  /** Absolute scale pitches across a wide range (MIDI 24..108). */
  scaleAbs: number[];
  meter: TimeSignature;
  tempo: number;
  bars: number;
  intensity: number;
  complexity: number;
  variation: number;
  /** Effective melodic density after style × mood × complexity. */
  density: number;
  /** Effective energy after style × mood × scene. */
  energy: number;
  rng: {
    structure: Rng;
    harmony: Rng;
    melody: Rng;
    rhythm: Rng;
    bass: Rng;
    accomp: Rng;
    perc: Rng;
    ornament: Rng;
    title: Rng;
  };
  sections: PlannedSection[];
  harmony: HarmonyEvent[];
  loop: LoopInfo;
  totalTicks: number;
  diatonic: import('../theory/chords').DiatonicChord[];
  ppq: number;
}

export function deriveStreams(masterSeed: number): GenContext['rng'] {
  return {
    structure: new Rng(deriveSeed(masterSeed, 'structure')).tag('structure'),
    harmony: new Rng(deriveSeed(masterSeed, 'harmony')).tag('harmony'),
    melody: new Rng(deriveSeed(masterSeed, 'melody')).tag('melody'),
    rhythm: new Rng(deriveSeed(masterSeed, 'rhythm')).tag('rhythm'),
    bass: new Rng(deriveSeed(masterSeed, 'bass')).tag('bass'),
    accomp: new Rng(deriveSeed(masterSeed, 'accomp')).tag('accomp'),
    perc: new Rng(deriveSeed(masterSeed, 'percussion')).tag('percussion'),
    ornament: new Rng(deriveSeed(masterSeed, 'ornament')).tag('ornament'),
    title: new Rng(deriveSeed(masterSeed, 'title')).tag('title'),
  };
}

/** Effective bars-per-chord after mood/energy adjustments. */
export function effectiveHarmonicRhythm(ctx: GenContext, sectionIntensity: number): number {
  let bpc = ctx.style.harmonic.harmonicRhythmBars + ctx.mood.harmonicRhythmDelta;
  if (sectionIntensity > 0.75) bpc -= 0.5;
  if (ctx.energy > 0.8) bpc -= 0.25;
  // Stable half/whole/two-bar harmonic pulses divide phrases exactly.
  // Arbitrary .75/1.25-bar changes drift across the rhythm section's grid.
  return bpc < .8 ? .5 : bpc < 1.4 ? 1 : 2;
}
