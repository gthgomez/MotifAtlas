import { PPQ, type TimeSignature } from './types';

/**
 * Integer-tick musical time utilities. All functions operate on integer
 * ticks; seconds are derived only at the audio boundary.
 */

export const TICKS_PER_16TH = PPQ / 4; // 120
export const TICKS_PER_8TH = PPQ / 2; // 240
export const TICKS_PER_8TH_TRIPLET = Math.floor(PPQ / 3); // 160
export const TICKS_PER_QUARTER = PPQ; // 480

export function ticksPerBar(meter: TimeSignature): number {
  return PPQ * meter.beats * (4 / meter.beatUnit);
}

/** Seconds for a tick span at a given tempo. */
export function ticksToSeconds(ticks: number, tempoBpm: number, ppq = PPQ): number {
  return (ticks / ppq) * (60 / tempoBpm);
}

export function secondsToTicks(seconds: number, tempoBpm: number, ppq = PPQ): number {
  return Math.round((seconds * tempoBpm * ppq) / 60);
}

/** Quantize a tick value to the given grid divisor (e.g. 4 = 16th notes). */
export function quantize(ticks: number, gridDivisor: number, ppq = PPQ): number {
  const step = ppq / gridDivisor;
  return Math.round(ticks / step) * step;
}

export interface BarPosition {
  bar: number; // 0-based
  beat: number; // 0-based within bar
  tickInBar: number;
}

export function barOfTick(tick: number, meter: TimeSignature): number {
  return Math.floor(tick / ticksPerBar(meter));
}

export function barPosition(tick: number, meter: TimeSignature): BarPosition {
  const tpBar = ticksPerBar(meter);
  const bar = Math.floor(tick / tpBar);
  const tickInBar = tick - bar * tpBar;
  const beat = Math.floor(tickInBar / PPQ);
  return { bar, beat, tickInBar };
}

/**
 * Human-readable position, e.g. "bar 5, beat 2, +240 ticks".
 */
export function formatTick(tick: number, meter: TimeSignature): string {
  const { bar, beat, tickInBar } = barPosition(tick, meter);
  return `bar ${bar + 1}, beat ${beat + 1}, tick ${tickInBar}`;
}

/**
 * Split a tick span into events on a fixed grid, consuming a pattern of
 * on/off steps. Returns integer start ticks. The caller owns durations.
 */
export function gridSteps(barCount: number, meter: TimeSignature, stepsPerBeat: number): number[] {
  const stepTicks = PPQ / stepsPerBeat;
  const total = ticksPerBar(meter) * barCount;
  const steps: number[] = [];
  for (let t = 0; t < total; t += stepTicks) steps.push(t);
  return steps;
}

/** Greatest common duration fitting a note into a remaining span without overflow. */
export function clampDuration(start: number, duration: number, limit: number): number {
  const end = start + duration;
  return Math.max(1, Math.min(duration, limit - start));
}
