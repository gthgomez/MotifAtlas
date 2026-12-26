import type { Composition, NoteEvent } from '../core/types';
import { pitchClass, SCALES } from '../theory/scales';
import { validateComposition } from '../core/validation';

/**
 * Diagnostic metrics + invariant checks. These describe generated music;
 * they are not optimization targets — the generator is not tuned to game
 * these numbers, they exist to detect defects and document differences.
 */

export interface CompositionMetrics {
  noteCount: number;
  trackNoteCounts: Record<string, number>;
  pitchDiversity: number; // unique pitch classes / 12
  pitchRange: number; // semitones (lead)
  registerCenter: number; // mean lead pitch
  intervalHistogram: Record<number, number>; // signed semitone intervals (lead)
  melodicStepRate: number; // fraction of |interval| <= 2
  densityPerBar: number; // lead notes per bar
  restRate: number; // fraction of 16th grid steps without a lead onset
  motifRecurrence: number; // repeated exact 4-note (pitch,duration) subsequences
  harmonicTension: number; // avg non-scale tones per chord
  trackIndependence: number; // 1 - |onset correlation| lead vs bass
  structuralContrast: number; // variance of section intensities
  loopValidity: boolean;
  emptyTracks: string[];
}

export function computeMetrics(comp: Composition): CompositionMetrics {
  const lead = comp.tracks.find((t) => t.role === 'lead');
  const bass = comp.tracks.find((t) => t.role === 'bass');
  const leadEvents = lead?.events ?? [];
  const bassEvents = bass?.events ?? [];

  const trackNoteCounts: Record<string, number> = {};
  let noteCount = 0;
  const emptyTracks: string[] = [];
  for (const t of comp.tracks) {
    trackNoteCounts[t.id] = t.events.length;
    noteCount += t.events.length;
    if (t.events.length === 0) emptyTracks.push(t.name);
  }

  // Pitch diversity + register (lead).
  const pcs = new Set<number>();
  let minP = Infinity;
  let maxP = -Infinity;
  let sumP = 0;
  for (const e of leadEvents) {
    pcs.add(pitchClass(e.pitch));
    minP = Math.min(minP, e.pitch);
    maxP = Math.max(maxP, e.pitch);
    sumP += e.pitch;
  }
  const pitchDiversity = pcs.size / 12;
  const pitchRange = leadEvents.length > 0 ? maxP - minP : 0;
  const registerCenter = leadEvents.length > 0 ? sumP / leadEvents.length : 0;

  // Interval histogram + step rate.
  const intervalHistogram: Record<number, number> = {};
  let steps = 0;
  let intervals = 0;
  for (let i = 1; i < leadEvents.length; i++) {
    const d = leadEvents[i]!.pitch - leadEvents[i - 1]!.pitch;
    intervalHistogram[d] = (intervalHistogram[d] ?? 0) + 1;
    intervals++;
    if (Math.abs(d) <= 2) steps++;
  }
  const melodicStepRate = intervals > 0 ? steps / intervals : 0;

  // Density + rest rate on the 16th grid.
  const bars = comp.totalTicks / (comp.ppq * comp.meta.resolved.timeSignature.beats);
  const densityPerBar = bars > 0 ? leadEvents.length / bars : 0;
  const gridSteps = Math.ceil(comp.totalTicks / (comp.ppq / 4));
  const onsetSteps = new Set(leadEvents.map((e) => Math.floor(e.start / (comp.ppq / 4))));
  const restRate = gridSteps > 0 ? 1 - onsetSteps.size / gridSteps : 1;

  // Motif recurrence: exact repeated 4-note (pitch, quantized duration) windows.
  const motifRecurrence = countRepeats(leadEvents);

  // Harmonic tension vs key.
  const scaleIntervals = SCALES[comp.meta.resolved.key.mode]?.intervals ?? [];
  const scalePcs = new Set(scaleIntervals.map((i: number) => pitchClass(comp.meta.resolved.key.rootPc + i)));
  let tensionSum = 0;
  for (const h of comp.harmony) {
    for (const t of h.chord.tones) {
      if (!scalePcs.has(pitchClass(t))) tensionSum += 1;
    }
  }
  const harmonicTension = comp.harmony.length > 0 ? tensionSum / comp.harmony.length : 0;

  // Track independence: onset correlation lead vs bass on the 16th grid.
  const trackIndependence = onsetIndependence(leadEvents, bassEvents, comp.ppq / 4);

  // Structural contrast: variance of section intensities.
  const intensities = comp.sections.map((s) => s.intensity);
  const meanI = intensities.reduce((a, b) => a + b, 0) / Math.max(1, intensities.length);
  const structuralContrast = intensities.length > 1 ? intensities.reduce((a, b) => a + (b - meanI) ** 2, 0) / intensities.length : 0;

  const loopValidity =
    comp.loop.startTick >= 0 &&
    comp.loop.endTick <= comp.totalTicks &&
    comp.loop.startTick < comp.loop.endTick &&
    comp.loop.startTick % (comp.ppq * comp.meta.resolved.timeSignature.beats) === 0 &&
    comp.loop.endTick % (comp.ppq * comp.meta.resolved.timeSignature.beats) === 0;

  return {
    noteCount,
    trackNoteCounts,
    pitchDiversity,
    pitchRange,
    registerCenter,
    intervalHistogram,
    melodicStepRate,
    densityPerBar,
    restRate,
    motifRecurrence,
    harmonicTension,
    trackIndependence,
    structuralContrast,
    loopValidity,
    emptyTracks,
  };
}

function countRepeats(events: NoteEvent[]): number {
  const sig = events.map((e) => `${e.pitch}:${Math.round(e.duration / 60)}`);
  let repeats = 0;
  const seen = new Map<string, number>();
  for (let i = 0; i + 4 <= sig.length; i++) {
    const key = sig.slice(i, i + 4).join('|');
    const count = seen.get(key) ?? 0;
    seen.set(key, count + 1);
    if (count === 1) repeats++;
  }
  return repeats;
}

function onsetIndependence(a: NoteEvent[], b: NoteEvent[], step: number): number {
  if (a.length === 0 || b.length === 0) return 0;
  const maxTick = Math.max(a[a.length - 1]!.start, b[b.length - 1]!.start);
  const bins = Math.ceil(maxTick / step) + 1;
  const va = new Array(bins).fill(0);
  const vb = new Array(bins).fill(0);
  for (const e of a) va[Math.floor(e.start / step)]!++;
  for (const e of b) vb[Math.floor(e.start / step)]!++;
  const ma = va.reduce((x, y) => x + y, 0) / bins;
  const mb = vb.reduce((x, y) => x + y, 0) / bins;
  let cov = 0;
  let va2 = 0;
  let vb2 = 0;
  for (let i = 0; i < bins; i++) {
    const da = va[i]! - ma;
    const db = vb[i]! - mb;
    cov += da * db;
    va2 += da * da;
    vb2 += db * db;
  }
  const denom = Math.sqrt(va2 * vb2);
  if (denom === 0) return 0;
  return Math.max(0, 1 - Math.abs(cov / denom));
}

/** Difference score between two compositions (0 = identical shape). */
export function compareCompositions(a: Composition, b: Composition): { pitchDistance: number; rhythmDistance: number; densityDelta: number } {
  const leadA = a.tracks.find((t) => t.role === 'lead')?.events ?? [];
  const leadB = b.tracks.find((t) => t.role === 'lead')?.events ?? [];
  const histA = pitchHistogram(leadA);
  const histB = pitchHistogram(leadB);
  let pitchDistance = 0;
  for (let i = 0; i < 12; i++) pitchDistance += Math.abs((histA[i] ?? 0) - (histB[i] ?? 0));
  const grid = a.ppq / 4;
  const rhythmA = onsetVector(leadA, grid, Math.max(a.totalTicks, b.totalTicks));
  const rhythmB = onsetVector(leadB, grid, Math.max(a.totalTicks, b.totalTicks));
  let rhythmDistance = 0;
  for (let i = 0; i < rhythmA.length; i++) rhythmDistance += Math.abs(rhythmA[i]! - rhythmB[i]!);
  const densityDelta = Math.abs(leadA.length - leadB.length) / Math.max(1, leadA.length);
  return { pitchDistance, rhythmDistance, densityDelta };
}

function pitchHistogram(events: NoteEvent[]): number[] {
  const h = new Array(12).fill(0);
  for (const e of events) h[pitchClass(e.pitch)]!++;
  return h;
}

function onsetVector(events: NoteEvent[], step: number, totalTicks: number): number[] {
  const bins = Math.ceil(totalTicks / step);
  const v = new Array(bins).fill(0);
  for (const e of events) {
    const i = Math.floor(e.start / step);
    if (i >= 0 && i < bins) v[i]!++;
  }
  return v;
}

/** Musical invariant checks beyond raw validation. */
export function checkCompositionInvariants(comp: Composition): { ok: boolean; failures: string[]; metrics: CompositionMetrics } {
  const failures: string[] = [];
  const metrics = computeMetrics(comp);
  const validation = validateComposition(comp);
  if (!validation.valid) failures.push(...validation.issues.filter((i) => i.severity === 'error').map((i) => `${i.path}: ${i.message}`));

  const lead = comp.tracks.find((t) => t.role === 'lead');
  const bass = comp.tracks.find((t) => t.role === 'bass');
  const perc = comp.tracks.find((t) => t.role === 'percussion');
  if (!lead || lead.events.length < 8) failures.push('lead track missing or nearly empty');
  if (!bass || bass.events.length < 4) failures.push('bass track missing or nearly empty');
  const drumless = ['story', 'defeat'].includes(comp.meta.resolved.sceneId);
  if (!drumless && (!perc || perc.events.length < 4)) failures.push('percussion track missing or nearly empty');
  if (metrics.motifRecurrence < 1) failures.push('no recurring motif material detected in lead');
  if (metrics.trackIndependence < 0.15) failures.push('lead and bass onset streams are not sufficiently independent');
  if (metrics.pitchDiversity < 0.35) failures.push('lead pitch diversity suspiciously low');
  if (!metrics.loopValidity) failures.push('loop bounds invalid');

  // Primary motif must recur (labels carry motif provenance).
  const primaryId = comp.motifs.find((m) => m.name === 'primary')?.id;
  if (primaryId) {
    const primaryEvents = (lead?.events ?? []).filter((e) => e.label?.startsWith(primaryId)).length;
    if (primaryEvents < 4) failures.push(`primary motif appears only ${primaryEvents} times (expected >= 4)`);
  }

  return { ok: failures.length === 0, failures, metrics };
}
