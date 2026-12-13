import { describe, expect, it } from 'vitest';
import { Rng, createMasterRng, deriveSeed, hashString } from '../../src/engine/core/random';

describe('seeded random', () => {
  it('reproduces identical sequences for the same seed', () => {
    const a = new Rng(12345);
    const b = new Rng(12345);
    const seqA = Array.from({ length: 20 }, () => a.next());
    const seqB = Array.from({ length: 20 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });

  it('produces different sequences for different seeds', () => {
    const a = new Rng(1);
    const b = new Rng(2);
    const seqA = Array.from({ length: 20 }, () => a.next());
    const seqB = Array.from({ length: 20 }, () => b.next());
    expect(seqA).not.toEqual(seqB);
  });

  it('covers the full [0,1) range without NaN', () => {
    const r = new Rng(999);
    const values = Array.from({ length: 10000 }, () => r.next());
    expect(values.every((v) => Number.isFinite(v) && v >= 0 && v < 1)).toBe(true);
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    expect(mean).toBeGreaterThan(0.45);
    expect(mean).toBeLessThan(0.55);
  });

  it('int()/range()/chance() respect bounds', () => {
    const r = new Rng(7);
    for (let i = 0; i < 500; i++) {
      const i5 = r.int(3, 8);
      expect(i5).toBeGreaterThanOrEqual(3);
      expect(i5).toBeLessThanOrEqual(8);
      const f = r.range(-2, 2);
      expect(f).toBeGreaterThanOrEqual(-2);
      expect(f).toBeLessThan(2);
    }
    let trues = 0;
    for (let i = 0; i < 1000; i++) if (r.chance(0.3)) trues++;
    expect(trues).toBeGreaterThan(200);
    expect(trues).toBeLessThan(400);
  });

  it('forked streams are independent but reproducible', () => {
    const master = createMasterRng(42);
    const melodyA = master.fork('melody');
    const melodyB = createMasterRng(42).fork('melody');
    const perc = master.fork('percussion');
    const m1 = Array.from({ length: 10 }, () => melodyA.next());
    const m2 = Array.from({ length: 10 }, () => melodyB.next());
    expect(m1).toEqual(m2);
    // Consuming percussion stream does not alter melody stream.
    Array.from({ length: 50 }, () => perc.next());
    const melodyC = createMasterRng(42).fork('melody');
    const m3 = Array.from({ length: 10 }, () => melodyC.next());
    expect(m3).toEqual(m1);
  });

  it('weightedPick honors weights and records derivable seeds', () => {
    const r = new Rng(5);
    const items = ['a', 'b', 'c'] as const;
    const counts: Record<string, number> = { a: 0, b: 0, c: 0 };
    for (let i = 0; i < 3000; i++) {
      const pick = r.weightedPick(items, [10, 1, 1]);
      counts[pick] = (counts[pick] ?? 0) + 1;
    }
    expect(counts.a).toBeGreaterThan(2000);
    expect(deriveSeed(42819, 'melody')).toBe(deriveSeed(42819, 'melody'));
    expect(deriveSeed(42819, 'melody')).not.toBe(deriveSeed(42819, 'percussion'));
    expect(hashString('motif')).toBe(hashString('motif'));
  });

  it('shuffle is deterministic and preserves elements', () => {
    const r = new Rng(11);
    const a = r.shuffle([1, 2, 3, 4, 5]);
    const b = new Rng(11).shuffle([1, 2, 3, 4, 5]);
    expect(a).toEqual(b);
    expect([...a].sort()).toEqual([1, 2, 3, 4, 5]);
  });
});
