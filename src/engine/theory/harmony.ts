import type { Rng } from '../core/random';
import type { Chord, ChordQuality, PitchClass } from '../core/types';
import { chordPitchClasses, chordLabel, type DiatonicChord } from './chords';
import { pitchClass, scalePitchClasses } from './scales';

/**
 * Key-aware harmony helpers: voicing selection with smooth voice leading,
 * consonance measurement against the current key, and cadence detection.
 */

/**
 * Choose an absolute voicing for a chord near a previous voicing.
 * Greedy nearest-voice-leading: bass first, then upper voices matched to
 * previous notes by sorted order. If the stack runs out of room, fit
 * a close inversion. A complete chord needs a sufficiently wide range.
 * The legacy mode reproduces archived sparse orchestrations.
 */
export function voiceLeadChord(
  prev: number[] | null,
  rootPc: PitchClass,
  quality: ChordQuality,
  targetSize: number,
  lo: number,
  hi: number,
  rng: Rng,
  preferInversion = false,
  voicing: 'complete' | 'legacy' = 'complete',
): number[] {
  if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < 0 || hi > 127 || lo > hi)
    throw new RangeError('Expected an ascending MIDI range between 0 and 127.');
  if (!Number.isInteger(rootPc) || rootPc < 0 || rootPc > 11 || !Number.isInteger(targetSize))
    throw new RangeError('Expected a root pitch class and a whole number of voices.');
  const pcs = chordPitchClasses(rootPc, quality);
  const size = Math.max(3, Math.min(5, targetSize));

  // Candidate pitches per chord tone inside the range.
  const candidates = pcs.map((pc) => {
    const list: number[] = [];
    for (let p = lo + pitchClass(pc - lo); p <= hi; p += 12) list.push(p);
    return list;
  });
  const available = candidates.filter((pitches) => pitches.length > 0);
  if (!candidates[0]!.length || available.length < 3)
    throw new RangeError('Choose a wider range to fit the root and two other chord tones.');

  let bass: number;
  let upperPcs: PitchClass[];
  if (preferInversion && prev && prev.length > 0 && rng.chance(0.35)) {
    // Pick a non-root bass nearest the previous bass for smoothness.
    let best = -1;
    let bestDist = Infinity;
    for (let i = 1; i < candidates.length; i++) {
      for (const c of candidates[i]!) {
        const d = Math.abs(c - prev[0]!);
        if (d < bestDist) {
          bestDist = d;
          best = c;
        }
      }
    }
    if (best >= 0) {
      bass = best;
      const bassPc = pitchClass(best);
      upperPcs = pcs.filter((pc) => pc !== bassPc);
      if (upperPcs.length === 0) upperPcs = pcs;
    } else {
      bass = nearestCandidate(candidates[0]!, prev ? prev[0]! : lo + 12);
      upperPcs = pcs.slice(1);
    }
  } else {
    bass = nearestCandidate(candidates[0]!, prev ? prev[0]! : lo + rng.int(0, 12));
    upperPcs = pcs.slice(1);
  }

  const tones = [bass];
  const prevUpper = prev ? [...prev].slice(1).sort((a, b) => a - b) : [];
  // Add upper voices cycling through chord tones, nearest to previous upper voices.
  let idx = 0;
  let guard = 0;
  while (tones.length < size && guard < 24) {
    guard++;
    const pc = upperPcs[idx % upperPcs.length]!;
    const prevTarget = prevUpper[Math.min(tones.length - 1, prevUpper.length - 1)] ?? bass + 12;
    const pitch = nearestAbove(candidates[pcs.indexOf(pc)] ?? [], Math.max(tones[tones.length - 1]! + 3, prevTarget - 7));
    if (pitch === null || pitch > hi) break;
    if (pitch - tones[tones.length - 1]! < 2) {
      idx++;
      continue;
    }
    tones.push(pitch);
    idx++;
  }
  // If too few voices (tight range), rebuild by simple stacking.
  if (tones.length < 3) {
    tones.length = 0;
    let m = bass;
    tones.push(m);
    for (let i = 1; i < size; i++) {
      m += rng.int(3, 6);
      tones.push(snapPcToRange(pcs, m, lo, hi));
    }
  }
  const original = [...new Set(tones)].sort((a, b) => a - b);
  if (voicing === 'legacy') return original;
  const heard = new Set(original.map(pitchClass));
  if (heard.size >= 3 && heard.has(rootPc)) return original;

  // The old stacking fallback can hit the ceiling repeatedly and round
  // several voices to the same note. Place a whole inversion instead.
  // Consecutive pitches in this pool cycle through every selected class.
  // Prefer smooth motion, with enough space to grow again on the next chord.
  const width = Math.min(size, available.length);
  const pool = available.slice(0, width).flat().sort((a, b) => a - b);
  let best = original;
  let cost = Infinity;
  for (let i = 0; i + width <= pool.length; i++) {
    const group = pool.slice(i, i + width);
    const motion = group.reduce((n, p, j) => n + Math.abs(p - (prev?.[j] ?? bass + 4 * j)), 0);
    const distance = Math.abs((group[0]! + group[width - 1]!) / 2 - (lo + hi) / 2);
    const rank = motion / width + distance;
    if (rank < cost) {
      best = group;
      cost = rank;
    }
  }
  return best;
}

function nearestCandidate(list: number[], target: number): number {
  let best = list[0] ?? target;
  let bestDist = Math.abs(best - target);
  for (const c of list) {
    const d = Math.abs(c - target);
    if (d < bestDist) {
      best = c;
      bestDist = d;
    }
  }
  return best;
}

function nearestAbove(list: number[], min: number): number | null {
  let best: number | null = null;
  for (const c of list) {
    if (c >= min && (best === null || c < best)) best = c;
  }
  return best;
}

function snapPcToRange(pcs: PitchClass[], target: number, lo: number, hi: number): number {
  let best = target;
  let bestDist = Infinity;
  for (let m = lo; m <= hi; m++) {
    if (pcs.includes(pitchClass(m))) {
      const d = Math.abs(m - target);
      if (d < bestDist) {
        bestDist = d;
        best = m;
      }
    }
  }
  return best;
}

/** Build a Chord object with an already-chosen voicing. */
export function makeChord(rootPc: PitchClass, quality: ChordQuality, tones: number[], bassPc?: PitchClass): Chord {
  return {
    rootPc,
    quality,
    label: chordLabel(rootPc, quality),
    tones: [...tones].sort((a, b) => a - b),
    bassPc: bassPc ?? pitchClass(tones[0] ?? rootPc),
  };
}

/** Count of chord tones (pitch classes) not belonging to the key's scale. */
export function nonScaleToneCount(chordPcs: PitchClass[], scalePcs: Set<number>): number {
  let n = 0;
  for (const pc of chordPcs) if (!scalePcs.has(pc)) n++;
  return n;
}

/**
 * Rough tension score: non-scale tones count double; added 7ths/9ths add
 * mild tension; diminished/suspended qualities add color tension.
 */
export function chordTension(chord: Chord, scalePcs: Set<number>): number {
  const pcs = chord.tones.map((t) => pitchClass(t));
  let score = nonScaleToneCount(pcs, scalePcs) * 2;
  if (chord.quality.includes('7') || chord.quality.includes('9')) score += 1;
  if (chord.quality === 'dim' || chord.quality === 'min7b5') score += 2;
  if (chord.quality === 'aug') score += 1.5;
  if (chord.quality.startsWith('sus')) score += 0.5;
  return score;
}

/** Consonance of a single melody pitch against a chord (0 = chord tone). */
export function pitchConsonance(pitch: number, chord: Chord, scalePcs: Set<number>): number {
  const pc = pitchClass(pitch);
  if (chord.tones.some((t) => pitchClass(t) === pc)) return 0;
  if (scalePcs.has(pc)) return 1;
  return 2;
}

export interface CadenceInfo {
  kind: 'authentic' | 'plagal' | 'half' | 'deceptive' | 'none';
  strength: number; // 0..1
}

/** Detect cadence between two consecutive chords in a key. */
export function detectCadence(prev: DiatonicChord, next: DiatonicChord, scaleLength: number): CadenceInfo {
  const p = prev.degree;
  const n = next.degree;
  const tonic = 1;
  const dominant = scaleLength >= 7 ? 5 : scaleLength - 1;
  const subdominant = scaleLength >= 7 ? 4 : 3;
  if (p === dominant && n === tonic) return { kind: 'authentic', strength: 1 };
  if (p === subdominant && n === tonic) return { kind: 'plagal', strength: 0.7 };
  if (n === dominant) return { kind: 'half', strength: 0.5 };
  if (p === dominant && n !== tonic) return { kind: 'deceptive', strength: 0.6 };
  return { kind: 'none', strength: 0 };
}

/** True when a chord's tones all belong to the key (no borrowed color). */
export function isDiatonic(chord: Chord, scalePcs: Set<number>): boolean {
  return chord.tones.every((t) => scalePcs.has(pitchClass(t)));
}

export { scalePitchClasses } from './scales';
