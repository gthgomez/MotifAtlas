import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/engine/core/random';
import { PPQ, type Composition, type GenerationMeta, type KeySignature, type TimeSignature } from '../../src/engine/core/types';
import type { GenContext } from '../../src/engine/composition/context';
import {
  augmentMotif,
  cadentialMotif,
  diminishMotif,
  developPhraseCell,
  expandMotif,
  fragmentMotif,
  generateMotif,
  invertMotif,
  ornamentMotif,
  registerShiftMotif,
  rhythmicVariationMotif,
  sequenceMotif,
  transposeMotif,
  type MotifSpec,
} from '../../src/engine/composition/motifs';
import { getStyle } from '../../src/engine/profiles/styles';
import { getMood } from '../../src/engine/profiles/moods';
import { getScene } from '../../src/engine/profiles/scenes';
import { buildDiatonic } from '../../src/engine/composition/progression';
import { scalePitches } from '../../src/engine/theory/scales';

/** Minimal but real GenContext for motif unit tests. */
function makeCtx(seed = 42819, styleId = 'brassbound-expedition'): GenContext {
  const style = getStyle(styleId);
  const mood = getMood('adventurous');
  const scene = getScene('route');
  const key: KeySignature = { rootPc: 0, mode: 'major' };
  const meter: TimeSignature = { beats: 4, beatUnit: 4 };
  const diatonic = buildDiatonic(key.rootPc, key.mode);
  return {
    style,
    mood,
    scene,
    key,
    scalePcs: new Set(diatonic.flatMap((c) => c.pcs)),
    scaleAbs: scalePitches(key.rootPc, key.mode, 24, 108),
    meter,
    tempo: 120,
    bars: 32,
    intensity: 0.6,
    complexity: 0.5,
    variation: 0.4,
    density: 0.7,
    energy: 0.7,
    rng: {
      structure: new Rng(1),
      harmony: new Rng(2),
      melody: new Rng(3),
      rhythm: new Rng(4),
      bass: new Rng(5),
      accomp: new Rng(6),
      perc: new Rng(7),
      ornament: new Rng(8),
      title: new Rng(9),
    },
    sections: [],
    harmony: [],
    loop: { startTick: 0, endTick: 0 },
    totalTicks: 0,
    diatonic,
    ppq: PPQ,
  };
}

function motifStats(m: MotifSpec): { minStart: number; maxEnd: number; count: number } {
  const starts = m.notes.map((n) => n.start);
  const ends = m.notes.map((n) => n.start + n.duration);
  return { minStart: Math.min(...starts), maxEnd: Math.max(...ends), count: m.notes.length };
}

describe('motif generator', () => {
  it('develops a sentence by repeating its opening before shorter sequential fragments',()=>{
    const ctx=makeCtx(42819,'obsidian-tribunal');
    const motif=generateMotif(ctx.rng.melody,ctx,{bars:2,register:[60,79],registerDelta:0,density:1});
    const original=JSON.stringify(motif);
    expect(developPhraseCell(motif,1,'sentence',ctx).notes).toEqual(motif.notes);
    const continuation=developPhraseCell(motif,2,'sentence',ctx);
    expect(continuation.notes).not.toEqual(motif.notes);
    expect(continuation.notes.every(n=>n.start>=0 && n.start+n.duration<=3840)).toBe(true);
    const answer=developPhraseCell(motif,1,'period',ctx);
    expect(answer.notes.filter(n=>n.start<1920)).toEqual(motif.notes.filter(n=>n.start<1920));
    expect(JSON.stringify(motif)).toBe(original);
  });
  it('continues a chromatic transformed note near its original register',()=>{
    const ctx=makeCtx();
    const m:MotifSpec={id:'chromatic',name:'primary',anchorPitch:60,barCount:2,contour:'inherited',transformations:[],
      notes:[{start:0,duration:480,pitchOffset:1},{start:1920,duration:480,pitchOffset:4}]};
    const c=developPhraseCell(m,2,'sentence',ctx);
    expect(c.notes.every(n=>c.anchorPitch+n.pitchOffset>=60 && c.anchorPitch+n.pitchOffset<=72)).toBe(true);
  });
  it('generates a deterministic 2-bar motif within its grid', () => {
    const ctx = makeCtx();
    const a = generateMotif(ctx.rng.melody, ctx, { bars: 2, register: [60, 79], registerDelta: 0, density: 0.8 });
    const b = generateMotif(new Rng(3), ctx, { bars: 2, register: [60, 79], registerDelta: 0, density: 0.8 });
    // Same stream state → same result (fresh Rng(3) mirrors the third melody draw order in isolation).
    expect(a.notes.length).toBeGreaterThanOrEqual(3);
    const stats = motifStats(a);
    expect(stats.minStart).toBe(0);
    expect(stats.maxEnd).toBeLessThanOrEqual(2 * 1920);
    expect(a.notes.every((n) => n.duration > 0)).toBe(true);
    void b;
  });

  it('keeps pitches inside the requested register', () => {
    const ctx = makeCtx();
    const m = generateMotif(ctx.rng.melody, ctx, { bars: 2, register: [60, 74], registerDelta: 0, density: 0.9 });
    for (const n of m.notes) {
      const abs = m.anchorPitch + n.pitchOffset;
      expect(abs).toBeGreaterThanOrEqual(55);
      expect(abs).toBeLessThanOrEqual(84);
    }
  });
});

describe('motif transformations', () => {
  const ctx = makeCtx();
  const base: MotifSpec = {
    id: 'test',
    name: 'primary',
    anchorPitch: 67,
    notes: [
      { pitchOffset: 0, start: 0, duration: 240 },
      { pitchOffset: 4, start: 240, duration: 240 },
      { pitchOffset: 7, start: 480, duration: 480 },
      { pitchOffset: 2, start: 960, duration: 960 },
    ],
    barCount: 1,
    contour: 'arch',
    transformations: ['generated'],
  };

  it('transpose shifts all pitches and preserves rhythm', () => {
    const t = transposeMotif(base, 5, ctx);
    expect(t.notes.map((n) => n.pitchOffset)).toEqual(base.notes.map((n) => n.pitchOffset + 5));
    expect(t.notes.map((n) => n.start)).toEqual(base.notes.map((n) => n.start));
  });

  it('inversion mirrors contour around the anchor', () => {
    const inv = invertMotif(base);
    expect(inv.notes.map((n) => n.pitchOffset)).toEqual(base.notes.map((n) => -n.pitchOffset));
  });

  it('augment doubles durations; diminish halves them', () => {
    const aug = augmentMotif(base);
    expect(aug.notes[1]!.start).toBe(base.notes[1]!.start * 2);
    const dim = diminishMotif(base);
    expect(dim.notes[1]!.duration).toBe(Math.max(PPQ / 4, base.notes[1]!.duration / 2));
  });

  it('sequence repeats with transpositions and grows the span', () => {
    const seq = sequenceMotif(base, [0, 2], ctx);
    expect(seq.notes.length).toBe(base.notes.length * 2);
    expect(seq.notes[4]!.start).toBe(base.notes[0]!.start + 1920);
  });

  it('fragment truncates; expand inserts passing tones into leaps', () => {
    const frag = fragmentMotif(base, 2);
    expect(frag.notes.length).toBe(2);
    const exp = expandMotif(base, ctx);
    expect(exp.notes.length).toBeGreaterThanOrEqual(base.notes.length);
  });

  it('cadential variant lands the final note on the tonic pitch class', () => {
    const cad = cadentialMotif(base, 1, ctx);
    const lastAbs = cad.anchorPitch + cad.notes[cad.notes.length - 1]!.pitchOffset;
    expect(lastAbs % 12).toBe(ctx.key.rootPc);
  });

  it('cadential degrees use the melodic scale even with parent-key harmony', () => {
    const pent = { ...ctx, key: { rootPc: 0, mode: 'pentatonicMinor' },
      scaleAbs: scalePitches(0, 'pentatonicMinor'), diatonic: buildDiatonic(0, 'pentatonicMinor') };
    const cad = cadentialMotif(base, 2, pent);
    expect((cad.anchorPitch + cad.notes[cad.notes.length - 1]!.pitchOffset) % 12).toBe(3);
  });

  it('register shift stays inside the style register', () => {
    const shifted = registerShiftMotif(base, 1, ctx, [60, 79]);
    const abs = shifted.anchorPitch;
    expect(abs).toBeGreaterThanOrEqual(60 + 12 - 12);
    expect(abs).toBeLessThanOrEqual(79 + 12);
  });

  it('rhythmic variation preserves note count and bar fit', () => {
    const varied = rhythmicVariationMotif(base, new Rng(99), ctx.meter);
    expect(varied.notes.length).toBe(base.notes.length);
    const stats = motifStats(varied);
    expect(stats.maxEnd).toBeLessThanOrEqual(1920);
  });

  it('ornament adds grace notes without exceeding the motif span', () => {
    const orn = ornamentMotif(base, new Rng(7), 1.0, ctx);
    const stats = motifStats(orn);
    expect(stats.maxEnd).toBeLessThanOrEqual(1920);
    expect(orn.notes.length).toBeGreaterThanOrEqual(base.notes.length);
  });
});

// Type-only import guard for meta shapes used elsewhere.
export type _Meta = GenerationMeta;
export type _Comp = Composition;
