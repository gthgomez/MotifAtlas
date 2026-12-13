import { PPQ, type TimeSignature } from '../core/types';
import { ticksPerBar } from '../core/time';

/**
 * Horizontal/vertical transition boundaries. All transitions land on
 * musical boundaries — never mid-phrase — so cue switches sound intentional.
 */

export type TransitionBoundary = 'next-beat' | 'next-measure' | 'next-phrase';

export type TransitionType = 'horizontal' | 'vertical' | 'arrangement';

export interface TransitionPlan {
  type: TransitionType;
  boundary: TransitionBoundary;
  /** Absolute tick at which the transition fires. */
  boundaryTick: number;
  targetCueId?: string;
  layerChanges?: Record<string, boolean>;
  paletteId?: string;
  crossfadeSec: number;
  reason: string;
}

export function nextBoundaryTick(positionTick: number, meter: TimeSignature, kind: TransitionBoundary, barsPerPhrase = 4): number {
  const tpBar = ticksPerBar(meter);
  if (kind === 'next-beat') {
    return (Math.floor(positionTick / PPQ) + 1) * PPQ;
  }
  if (kind === 'next-measure') {
    return (Math.floor(positionTick / tpBar) + 1) * tpBar;
  }
  const phraseTicks = tpBar * barsPerPhrase;
  return (Math.floor(positionTick / phraseTicks) + 1) * phraseTicks;
}

/** Two cues are transition-compatible when meter and tempo are close. */
export function cuesCompatible(a: { meter: TimeSignature; tempo: number }, b: { meter: TimeSignature; tempo: number }): boolean {
  if (a.meter.beats !== b.meter.beats) return false;
  return Math.abs(a.tempo - b.tempo) <= 24;
}
