import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  CHORD_QUALITIES,
  SCENE_IDS,
  STYLE_IDS,
  Rng,
  chordPitchClasses,
  composeCue,
  cueSettings,
  parseProject,
  voiceLeadChord,
  type ChordQuality,
} from '../../src/engine';
import { cues } from '../../src/studio/library/examples';

describe('playable voicings near the edges of the register', () => {
  it('keeps at least three chord tones, including the root, even after a very high prior chord', () => {
    for (const quality of Object.keys(CHORD_QUALITIES) as ChordQuality[]) {
      for (let root = 0; root < 12; root++)
        for (const size of [3, 4, 5]) {
          const tones = voiceLeadChord([77, 78, 79], root, quality, size, 48, 79, new Rng(31 + root), true);
          const pcs = new Set(tones.map((p) => p % 12));
          const legal = chordPitchClasses(root, quality);
          expect(pcs.size, JSON.stringify({ quality, root, size, tones })).toBeGreaterThanOrEqual(3);
          expect(pcs.has(root)).toBe(true);
          expect(
            tones.every((p, i) => p >= 48 && p <= 79 && (i === 0 || p > tones[i - 1]!) && legal.includes(p % 12))
          ).toBe(true);
        }
    }
  });

  it('finds the last available root in a range beginning above C', () => {
    for (let lo = 48; lo < 60; lo++) {
      const tones = voiceLeadChord([83, 85, 88], 0, 'maj', 3, lo, lo + 11, new Rng(29));
      expect(tones, 'lo=' + lo).toEqual(
        Array.from({ length: 12 }, (_, i) => lo + i).filter((p) => [0, 4, 7].includes(p % 12))
      );
    }
  });

  it('fails clearly for impossible voicings instead of inventing out-of-range pitches', () => {
    for (const [lo, hi] of [
      [61, 71],
      [64, 62],
      [60, 62],
      [62.5, 77],
      [60, 129],
    ] as const)
      expect(() => voiceLeadChord([86, 89, 91], 0, 'maj', 3, lo, hi, new Rng(1))).toThrow(/range/);
  });

  it('keeps full chords when a signature sound is used for a scene introduced in 2.0', () => {
    for (const sceneId of ['forest', 'menu', 'story', 'victory', 'defeat']) {
      for (let seed = 101; seed < 123; seed++) {
        const settings = { ...cueSettings('boss', seed), sceneId, bars: 16 };
        delete settings.orchestration;
        const { harmony } = composeCue(settings);
        const thin = harmony.filter(({ chord }) => {
          const pcs = new Set(chord.tones.map((p) => p % 12));
          return pcs.size < 3 || !pcs.has(chord.rootPc);
        });
        expect(thin, sceneId + ' ' + seed).toHaveLength(0);
      }
    }
  });

  it('preserves the approved town and reaches full chords across the other twelve examples', () => {
    const baseline = parseProject(readFileSync('tests/fixtures/directions/lantern-borough-9137.motif.json', 'utf8'))
      .project!.composition;
    for (const [id, title, seed, , extra] of cues) {
      const c = composeCue({ ...cueSettings(id, seed), ...extra });
      if (c.meta.resolved.styleId === 'lantern-borough') {
        expect(c.tracks).toEqual(baseline.tracks);
        expect(c.harmony).toEqual(baseline.harmony);
        continue;
      }
      for (const h of c.harmony) {
        const pcs = new Set(h.chord.tones.map((p) => p % 12));
        expect(pcs.size, title + ' ' + h.start).toBeGreaterThanOrEqual(3);
        expect(pcs.has(h.chord.rootPc)).toBe(true);
      }
    }
  });

  it('retains the root and three distinct pitch classes across studio scenes, meters and styles', () => {
    for (const scene of SCENE_IDS)
      for (const styleId of STYLE_IDS)
        for (const beats of [3, 4]) {
          if (scene === 'town' && styleId === 'lantern-borough') continue;
          const c = composeCue({
            ...cueSettings(scene, 5841),
            styleId,
            timeSignature: { beats, beatUnit: 4 },
            bars: 16,
          });
          const weak = c.harmony.filter(({ chord }) => {
            const pcs = new Set(chord.tones.map((p) => p % 12));
            return !pcs.has(chord.rootPc) || pcs.size < 3;
          });
          expect(
            weak.map((h) => h.start),
            [scene, styleId, beats].join(' / ')
          ).toEqual([]);
        }
  });
});
