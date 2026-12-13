import { describe, expect, it } from 'vitest';
import { PPQ, type TimeSignature } from '../../src/engine/core/types';
import { barOfTick, quantize, secondsToTicks, ticksPerBar, ticksToSeconds } from '../../src/engine/core/time';
import { CHORD_QUALITIES, chordPitchClasses, chordLabel, diatonicChords } from '../../src/engine/theory/chords';
import { detectCadence } from '../../src/engine/theory/harmony';
import { midiName, pitchClass, scalePitchClasses, scalePitches, snapToScale, transposePc } from '../../src/engine/theory/scales';

describe('musical time', () => {
  it('converts ticks to seconds and back', () => {
    expect(ticksToSeconds(PPQ, 120)).toBeCloseTo(0.5, 6);
    expect(ticksToSeconds(PPQ * 4, 60)).toBeCloseTo(4, 6);
    expect(secondsToTicks(1.0, 120)).toBe(PPQ * 2);
  });

  it('computes ticks per bar for supported meters', () => {
    const m44: TimeSignature = { beats: 4, beatUnit: 4 };
    const m34: TimeSignature = { beats: 3, beatUnit: 4 };
    expect(ticksPerBar(m44)).toBe(1920);
    expect(ticksPerBar(m34)).toBe(1440);
  });

  it('quantizes to grids without drift', () => {
    expect(quantize(123, 4)).toBe(120);
    expect(quantize(1199, 4)).toBe(1200);
    expect(barOfTick(1920, { beats: 4, beatUnit: 4 })).toBe(1);
    expect(barOfTick(1919, { beats: 4, beatUnit: 4 })).toBe(0);
  });
});

describe('scales', () => {
  it('builds correct major scale pitch classes', () => {
    const pcs = scalePitchClasses(0, 'major'); // C major
    expect([...pcs].sort((a, b) => a - b)).toEqual([0, 2, 4, 5, 7, 9, 11]);
  });

  it('builds absolute pitches across octaves', () => {
    const pitches = scalePitches(60 - 60, 'major', 48, 84); // C major, two octaves+
    expect(pitches).toContain(60);
    expect(pitches).toContain(72);
    expect(pitches.every((p) => p >= 48 && p <= 84)).toBe(true);
    // No duplicates, sorted.
    expect(pitches).toEqual([...pitches].sort((a, b) => a - b));
    expect(new Set(pitches).size).toBe(pitches.length);
  });

  it('snaps targets onto the scale', () => {
    const scale = scalePitches(0, 'major', 48, 84);
    expect(snapToScale(61, scale)).toBe(60); // tie (60 vs 62) breaks deterministically to the lower pitch
    expect(snapToScale(63, scale)).toBe(62); // tie (62 vs 64) breaks to the lower pitch
    expect(snapToScale(70, scale)).toBe(69); // tie (69 vs 71) breaks to the lower pitch
  });

  it('transposes pitch classes with wrap', () => {
    expect(transposePc(11, 2)).toBe(1);
    expect(pitchClass(-1)).toBe(11);
    expect(midiName(60)).toBe('C4');
    expect(midiName(69)).toBe('A4');
  });
});

describe('chords', () => {
  it('constructs triads and sevenths from pitch classes', () => {
    expect(chordPitchClasses(0, 'maj')).toEqual([0, 4, 7]);
    expect(chordPitchClasses(0, 'min')).toEqual([0, 3, 7]);
    expect(chordPitchClasses(0, 'dom7')).toEqual([0, 4, 7, 10]);
    expect(chordPitchClasses(0, 'min7b5')).toEqual([0, 3, 6, 10]);
  });

  it('labels chords', () => {
    expect(chordLabel(0, 'maj')).toBe('C');
    expect(chordLabel(0, 'min')).toBe('Cm');
    expect(chordLabel(1, 'dom7')).toBe('C#7');
  });

  it('builds diatonic chords for major and natural minor', () => {
    const major = diatonicChords(0, 'major', [0, 2, 4, 5, 7, 9, 11]);
    expect(major[0]!.triad).toBe('maj'); // I
    expect(major[4]!.triad).toBe('maj'); // V
    expect(major[4]!.seventh).toBe('dom7'); // V7
    expect(major[6]!.triad).toBe('dim'); // vii°
    const minor = diatonicChords(0, 'minor', [0, 2, 3, 5, 7, 8, 10]);
    expect(minor[0]!.triad).toBe('min'); // i
    expect(minor[4]!.triad).toBe('min'); // v (natural minor)
    expect(minor[6]!.triad).toBe('maj'); // VII
  });

  it('exposes all supported qualities with valid intervals', () => {
    for (const [name, def] of Object.entries(CHORD_QUALITIES)) {
      expect(def.intervals[0]).toBe(0);
      expect(def.intervals.length).toBeGreaterThanOrEqual(3);
      expect(new Set(def.intervals).size).toBe(def.intervals.length);
      void name;
    }
  });
});

describe('harmony helpers', () => {
  it('detects authentic cadences', () => {
    const major = diatonicChords(0, 'major', [0, 2, 4, 5, 7, 9, 11]);
    const cad = detectCadence(major[4]!, major[0]!, 7);
    expect(cad.kind).toBe('authentic');
    expect(cad.strength).toBe(1);
    const half = detectCadence(major[0]!, major[4]!, 7);
    expect(half.kind).toBe('half');
  });

  it('pitch class sets support membership tests', () => {
    const pcs = scalePitchClasses(0, 'major');
    expect(pcs.has(0)).toBe(true);
    expect(pcs.has(1)).toBe(false);
  });
});

describe('roundtrips', () => {
  it('ticks→seconds→ticks is stable', () => {
    const t = 12345;
    expect(secondsToTicks(ticksToSeconds(t, 132), 132)).toBe(t);
  });
});
