import { describe, it, expect } from 'vitest';
import { generateComposition, serializeComposition, parseProject, renderComposition } from '../../src/engine';
const base = () => JSON.parse(serializeComposition(generateComposition({ styleId: 'pocket-pixel', moodId: 'joyful', sceneId: 'town', bars: 8, seed: 70, intensity: .5, complexity: .5, variation: .4 })));
describe('portable project failure boundaries', () => {
  it('rejects unsupported PPQ even when the symbolic times and duration agree', () => {
    const p = base(), c = p.composition;
    c.ppq = 960; c.meta.resolved.ppq = 960; c.totalTicks *= 2;
    c.loop.startTick *= 2; c.loop.endTick *= 2;
    for (const t of c.tracks) for (const e of t.events) { e.start *= 2; e.duration *= 2; }
    for (const h of c.harmony) { h.start *= 2; h.duration *= 2; }
    for (const m of c.motifs) for (const n of m.notes) { n.start *= 2; n.duration *= 2; }
    expect(parseProject(JSON.stringify(p)).valid).toBe(false);
  });
  it('rejects invalid render options before accessing or allocating browser audio', async () => {
    const c = base().composition;
    await expect(renderComposition(c, { tailSec: 3600 })).rejects.toThrow('Invalid render options');
    await expect(renderComposition(c, { sampleRate: Infinity })).rejects.toThrow('Invalid render options');
  });
  it('dictionary IDs reject nonstrings and inherited property names without coercion', () => {
    for (const value of [0, false, '', [], {}, { toString: null }, 'constructor', '__proto__']) {
      for (const field of ['mode', 'instrument', 'quality']) {
        const p = base();
        if (field === 'mode') p.composition.meta.resolved.key.mode = value;
        if (field === 'instrument') p.composition.tracks[0].instrumentId = value;
        if (field === 'quality') p.composition.harmony[0].chord.quality = value;
        expect(() => parseProject(JSON.stringify(p))).not.toThrow();
        expect(parseProject(JSON.stringify(p)).valid).toBe(false);
      }
    }
  });
  it('rejects malformed data at every nested boundary without throwing', () => {
    const mutations = [
      (p: any) => p.composition.meta = null,
      (p: any) => p.composition.meta.resolved.timeSignature.beats = 0,
      (p: any) => p.composition.ppq = 0,
      (p: any) => p.composition.durationSec = 999,
      (p: any) => p.composition.tracks[0].instrumentId = 'unknown',
      (p: any) => p.composition.tracks[0].events[0].velocity = null,
      (p: any) => p.composition.tracks[0].events[0].duration = -1,
      (p: any) => p.composition.sections = [null],
      (p: any) => p.composition.harmony = [null],
      (p: any) => p.composition.motifs = [null],
      (p: any) => p.composition.loop.endTick = -1,
      (p: any) => p.paletteId = 0,
      (p: any) => p.paletteId = false,
      (p: any) => p.composition.meta.settings.soundPalette = 0,
    ];
    for (const mutate of mutations) {
      const p = base(); mutate(p);
      expect(() => parseProject(JSON.stringify(p))).not.toThrow();
      expect(parseProject(JSON.stringify(p)).valid).toBe(false);
    }
  });
  it('rejects NaN-like and oversized generation inputs rather than hanging structure planning', () => {
    for (const patch of [{ bars: NaN }, { seed: -1 }, { tempo: 0 }, { complexity: Infinity }, { intensity: 2 }]) {
      expect(() => generateComposition({ ...base().composition.meta.settings, ...patch })).toThrow();
    }
  });
});
