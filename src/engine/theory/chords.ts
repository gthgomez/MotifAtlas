import type { ChordQuality, PitchClass } from '../core/types';
import { noteName, pitchClass } from './scales';

export interface ChordDef {
  intervals: number[];
  label: string;
}

export const CHORD_QUALITIES: Record<ChordQuality, ChordDef> = {
  maj: { intervals: [0, 4, 7], label: '' },
  min: { intervals: [0, 3, 7], label: 'm' },
  dim: { intervals: [0, 3, 6], label: 'dim' },
  aug: { intervals: [0, 4, 8], label: 'aug' },
  sus2: { intervals: [0, 2, 7], label: 'sus2' },
  sus4: { intervals: [0, 5, 7], label: 'sus4' },
  maj7: { intervals: [0, 4, 7, 11], label: 'maj7' },
  min7: { intervals: [0, 3, 7, 10], label: 'm7' },
  dom7: { intervals: [0, 4, 7, 10], label: '7' },
  min7b5: { intervals: [0, 3, 6, 10], label: 'm7b5' },
  add9: { intervals: [0, 4, 7, 14], label: 'add9' },
  maj9: { intervals: [0, 4, 7, 11, 14], label: 'maj9' },
  min9: { intervals: [0, 3, 7, 10, 14], label: 'm9' },
  dom9: { intervals: [0, 4, 7, 10, 14], label: '9' },
};

export const CHORD_QUALITY_NAMES = Object.keys(CHORD_QUALITIES) as ChordQuality[];

export function chordPitchClasses(rootPc: PitchClass, quality: ChordQuality): PitchClass[] {
  const def = CHORD_QUALITIES[quality];
  if (!def) throw new Error(`Unknown chord quality: ${quality}`);
  return def.intervals.map((i) => pitchClass(rootPc + i));
}

export function chordLabel(rootPc: PitchClass, quality: ChordQuality): string {
  const suffix = CHORD_QUALITIES[quality]!.label;
  return `${noteName(rootPc)}${suffix}`;
}

export interface DiatonicChord {
  degree: number; // 1-based
  rootPc: PitchClass;
  triad: 'maj' | 'min' | 'dim' | 'aug';
  seventh: 'maj7' | 'min7' | 'dom7' | 'min7b5' | null;
  pcs: PitchClass[];
}

const TRIAD_BY_STACK: Record<string, DiatonicChord['triad']> = {
  '4,3': 'maj',
  '3,4': 'min',
  '3,3': 'dim',
  '4,4': 'aug',
};

function triadFromIntervals(a: number, b: number): DiatonicChord['triad'] {
  return TRIAD_BY_STACK[`${a},${b}`] ?? 'maj';
}

function seventhFromInterval(seventhInterval: number, triad: DiatonicChord['triad']): DiatonicChord['seventh'] {
  if (seventhInterval === 11) {
    if (triad === 'min') return null; // minMaj7 unsupported → omit seventh
    return 'maj7';
  }
  if (seventhInterval === 10) {
    if (triad === 'maj') return 'dom7';
    if (triad === 'min') return 'min7';
    if (triad === 'dim') return 'min7b5';
    return 'min7'; // aug7 → treat as min7 color
  }
  return null; // diminished seventh (9) not in quality table
}

/**
 * Diatonic chords for every degree of a scale. Stacked-thirds construction
 * keeps everything key-aware so progressions never leave the mode.
 */
export function diatonicChords(rootPc: PitchClass, scaleName: string, scaleIntervals: number[]): DiatonicChord[] {
  const len = scaleIntervals.length;
  const out: DiatonicChord[] = [];
  for (let d = 0; d < len; d++) {
    const root = scaleIntervals[d]!;
    const third = scaleIntervals[(d + 2) % len]! + (d + 2 >= len ? 12 : 0);
    const fifth = scaleIntervals[(d + 4) % len]! + (d + 4 >= len ? 12 : 0);
    const seventhIdx = d + 6;
    const seventhPc = seventhIdx < len ? scaleIntervals[seventhIdx]! : scaleIntervals[seventhIdx - len]! + 12;
    const triad = triadFromIntervals(third - root, fifth - third);
    const seventh = seventhFromInterval(seventhPc - root, triad);
    const pcs = (seventh ? [root, third, fifth, seventhPc] : [root, third, fifth]).map(p => pitchClass(rootPc + p));
    out.push({ degree: d + 1, rootPc: pitchClass(rootPc + root), triad, seventh, pcs });
  }
  return out;
}

/** Roman-numeral style label for a diatonic degree (uppercase = major triad). */
export function romanLabel(degree: number, triad: DiatonicChord['triad']): string {
  const numerals = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];
  const base = numerals[(degree - 1) % numerals.length] ?? 'I';
  if (triad === 'min') return base.toLowerCase();
  if (triad === 'dim') return `${base.toLowerCase()}°`;
  if (triad === 'aug') return `${base}+`;
  return base;
}
