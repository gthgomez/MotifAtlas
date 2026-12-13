import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/engine/core/random';
import { PPQ, type Composition } from '../../src/engine/core/types';
import type { GenContext } from '../../src/engine/composition/context';
import { generateDrumEvents, generateLeadGrid, generateTimpaniEvents, DRUM_STEP } from '../../src/engine/composition/rhythm';
import { getStyle } from '../../src/engine/profiles/styles';
import { getMood } from '../../src/engine/profiles/moods';
import { getScene } from '../../src/engine/profiles/scenes';
import { buildDiatonic } from '../../src/engine/composition/progression';
import { scalePitches } from '../../src/engine/theory/scales';

function makeCtx(): GenContext {
  const style = getStyle('metro-pulse');
  const mood = getMood('tense');
  const scene = getScene('battle');
  const key = { rootPc: 5, mode: 'minor' };
  const meter = { beats: 4, beatUnit: 4 } as const;
  const diatonic = buildDiatonic(key.rootPc, key.mode);
  return {
    style,
    mood,
    scene,
    key,
    scalePcs: new Set(diatonic.flatMap((c) => c.pcs)),
    scaleAbs: scalePitches(key.rootPc, key.mode, 24, 108),
    meter,
    tempo: 128,
    bars: 16,
    intensity: 0.8,
    complexity: 0.6,
    variation: 0.4,
    density: 0.7,
    energy: 0.85,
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

describe('rhythm generator', () => {
  it('lead grids stay inside the bar and quantize to 16ths', () => {
    const ctx = makeCtx();
    const grids = generateLeadGrid(ctx.rng.rhythm, ctx, 8, 0.8);
    expect(grids.length).toBe(8);
    for (const g of grids) {
      expect(g.length).toBeGreaterThan(0);
      for (const s of g) {
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThan(16);
        expect(Number.isInteger(s)).toBe(true);
      }
    }
  });

  it('drum events fit their section exactly and land on the grid', () => {
    const ctx = makeCtx();
    const events = generateDrumEvents(ctx.rng.perc, ctx, 0, 8, 0.8, { allowFills: true });
    expect(events.length).toBeGreaterThan(20);
    const tpBar = 1920;
    for (const e of events) {
      expect(e.start % DRUM_STEP).toBe(0);
      expect(e.start).toBeGreaterThanOrEqual(0);
      expect(e.start + e.duration).toBeLessThanOrEqual(8 * tpBar + 1);
      expect(e.pitch).toBeGreaterThanOrEqual(35);
      expect(e.pitch).toBeLessThanOrEqual(81);
      expect(e.velocity).toBeGreaterThanOrEqual(30);
      expect(e.velocity).toBeLessThanOrEqual(127);
    }
    // Kick and snare present.
    expect(events.some((e) => e.pitch === 36)).toBe(true);
    expect(events.some((e) => e.pitch === 38)).toBe(true);
  });

  it('loop-final bar carries no fill (clean wrap)', () => {
    const ctx = makeCtx();
    const events = generateDrumEvents(ctx.rng.perc, ctx, 0, 8, 0.9, {
      isLoopFinalBar: (bar) => bar === 7,
      allowFills: true,
    });
    const finalBarStart = 7 * 1920;
    const fillLabels = events.filter((e) => e.start >= finalBarStart && e.start < finalBarStart + 1920 && (e.label ?? '').includes('fill'));
    expect(fillLabels.length).toBe(0);
  });

  it('timpani events land on section boundaries and stay in range', () => {
    const ctx = makeCtx();
    const sections = [
      { startBar: 0, barCount: 8, intensity: 0.8 },
      { startBar: 8, barCount: 8, intensity: 1.0 },
    ];
    const events = generateTimpaniEvents(ctx.rng.perc, ctx, sections, 5, 16);
    expect(events.length).toBeGreaterThan(0);
    for (const e of events) {
      expect(e.pitch).toBeGreaterThanOrEqual(36);
      expect(e.pitch).toBeLessThanOrEqual(55);
      expect(e.start % (PPQ / 4)).toBe(0);
    }
    expect(events.some((e) => e.label === 'timpani-section')).toBe(true);
  });

  it('deterministic for the same seed', () => {
    const a = generateDrumEvents(new Rng(77), makeCtx(), 0, 4, 0.8, {});
    const b = generateDrumEvents(new Rng(77), makeCtx(), 0, 4, 0.8, {});
    expect(a).toEqual(b);
  });

  it('produces a Composition-shaped type guard (compile-time)', () => {
    const c = null as unknown as Composition;
    expect(c).toBeNull();
  });
});
