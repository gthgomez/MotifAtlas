import type { PitchClass } from '../core/types';

export interface ScaleDef {
  name: string;
  label: string;
  /** Interval offsets from the root in semitones, ascending, within one octave. */
  intervals: number[];
  /** Weighted mood affinity used by the mood engine. */
  family: 'major' | 'minor' | 'modal' | 'exotic';
}

export const SCALES: Record<string, ScaleDef> = {
  major: { name: 'major', label: 'Major (Ionian)', intervals: [0, 2, 4, 5, 7, 9, 11], family: 'major' },
  minor: { name: 'minor', label: 'Natural Minor (Aeolian)', intervals: [0, 2, 3, 5, 7, 8, 10], family: 'minor' },
  dorian: { name: 'dorian', label: 'Dorian', intervals: [0, 2, 3, 5, 7, 9, 10], family: 'modal' },
  phrygian: { name: 'phrygian', label: 'Phrygian', intervals: [0, 1, 3, 5, 7, 8, 10], family: 'modal' },
  lydian: { name: 'lydian', label: 'Lydian', intervals: [0, 2, 4, 6, 7, 9, 11], family: 'modal' },
  mixolydian: { name: 'mixolydian', label: 'Mixolydian', intervals: [0, 2, 4, 5, 7, 9, 10], family: 'modal' },
  aeolian: { name: 'aeolian', label: 'Aeolian (Natural Minor)', intervals: [0, 2, 3, 5, 7, 8, 10], family: 'minor' },
  harmonicMinor: { name: 'harmonicMinor', label: 'Harmonic Minor', intervals: [0, 2, 3, 5, 7, 8, 11], family: 'minor' },
  melodicMinor: { name: 'melodicMinor', label: 'Melodic Minor (asc.)', intervals: [0, 2, 3, 5, 7, 9, 11], family: 'minor' },
  pentatonicMajor: { name: 'pentatonicMajor', label: 'Major Pentatonic', intervals: [0, 2, 4, 7, 9], family: 'major' },
  pentatonicMinor: { name: 'pentatonicMinor', label: 'Minor Pentatonic', intervals: [0, 3, 5, 7, 10], family: 'minor' },
  blues: { name: 'blues', label: 'Blues', intervals: [0, 3, 5, 6, 7, 10], family: 'minor' },
  wholeTone: { name: 'wholeTone', label: 'Whole Tone', intervals: [0, 2, 4, 6, 8, 10], family: 'exotic' },
  octatonic: { name: 'octatonic', label: 'Octatonic (Dim.)', intervals: [0, 2, 3, 5, 6, 8, 9, 11], family: 'exotic' },
  hungarianMinor: { name: 'hungarianMinor', label: 'Hungarian Minor', intervals: [0, 2, 3, 6, 7, 8, 11], family: 'exotic' },
  phrygianDominant: { name: 'phrygianDominant', label: 'Phrygian Dominant', intervals: [0, 1, 4, 5, 7, 8, 10], family: 'exotic' },
};

export const SCALE_NAMES = Object.keys(SCALES);

export function pitchClass(midi: number): PitchClass {
  return ((midi % 12) + 12) % 12;
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function noteName(pc: PitchClass): string {
  return NOTE_NAMES[pc] ?? 'C';
}

export function midiName(midi: number): string {
  return `${noteName(pitchClass(midi))}${Math.floor(midi / 12) - 1}`;
}

export function transposePc(pc: PitchClass, semitones: number): PitchClass {
  return pitchClass(pc + semitones);
}

/** Absolute MIDI pitches of a scale across the full practical range, sorted. */
export function scalePitches(rootPc: PitchClass, scaleName: string, lo = 24, hi = 108): number[] {
  const def = SCALES[scaleName];
  if (!def) throw new Error(`Unknown scale: ${scaleName}`);
  const out: number[] = [];
  // Include the preceding octave: its upper degrees may lie above lo.
  let base = lo - pitchClass(lo) + rootPc;
  if (base > lo) base -= 12;
  for (let oct = base; oct <= hi + 12; oct += 12) {
    for (const iv of def.intervals) {
      const p = oct + iv;
      if (p >= lo && p <= hi) out.push(p);
    }
  }
  return out;
}

/** Scale pitch classes as a Set for membership tests. */
export function scalePitchClasses(rootPc: PitchClass, scaleName: string): Set<number> {
  return new Set(SCALES[scaleName]!.intervals.map((i) => (rootPc + i) % 12));
}

/** 1-based scale degree of a pitch class, or -1 when outside the scale. */
export function scaleDegreeOf(rootPc: PitchClass, scaleName: string, pc: PitchClass): number {
  const def = SCALES[scaleName];
  if (!def) return -1;
  const target = pitchClass(pc - rootPc);
  const idx = def.intervals.indexOf(target);
  return idx === -1 ? -1 : idx + 1;
}

/** Index (0-based) into scale intervals for a pitch class, or -1. */
export function scaleIndex(rootPc: PitchClass, scaleName: string, pc: PitchClass): number {
  const def = SCALES[scaleName];
  if (!def) return -1;
  return def.intervals.indexOf(pitchClass(pc - rootPc));
}

/** Nearest pitch inside an absolute scale pitch list to `target`. */
export function snapToScale(target: number, scalePcsSorted: number[], rng?: { chance(p: number): boolean }): number {
  if (scalePcsSorted.length === 0) return target;
  let best = scalePcsSorted[0]!;
  let bestDist = Math.abs(target - best);
  for (const p of scalePcsSorted) {
    const d = Math.abs(p - target);
    if (d < bestDist || (d === bestDist && rng && rng.chance(0.5))) {
      best = p;
      bestDist = d;
    }
  }
  return best;
}

/** Scale-family shortcut used by mood-driven mode selection. */
export function scaleFamily(scaleName: string): ScaleDef['family'] {
  return SCALES[scaleName]?.family ?? 'modal';
}
