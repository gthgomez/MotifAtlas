import { describe, expect, it } from 'vitest';
import {
  checkCompositionInvariants, createVariation, exportMidi, generateComposition,
  parseProject, reviewScore, serializeComposition, STYLE_IDS, SCENE_IDS,
} from '../../src/engine';

const waltz = {
  styleId: 'clockwork-waltz', moodId: 'melancholic', sceneId: 'story', intensity: .54,
  complexity: .55, variation: .48, bars: 24, seed: 7291,
};
const train = {
  styleId: 'metro-pulse', moodId: 'adventurous', sceneId: 'route', intensity: .84,
  complexity: .66, variation: .7, bars: 32, seed: 3812,
};

describe('Musical direction', () => {
  it('recognizes intentional silence and keeps the drum check for rhythmic scenes', () => {
    const c = generateComposition(waltz);
    expect(checkCompositionInvariants(c).failures).toEqual([]);
    expect(reviewScore(c).tips.join(' ')).toContain('Bar 7 repeats');
    const route = generateComposition(train);
    route.tracks = route.tracks.filter(t => t.role !== 'percussion');
    expect(checkCompositionInvariants(route).failures).toContain('percussion track missing or nearly empty');
  });

  it('develops the answer without replacing the call and clips all parts before the return', () => {
    const a = generateComposition(waltz);
    const b = generateComposition({ ...waltz, arc: 'resolve' });
    const pitches = (c: typeof a, from: number, to: number) => c.tracks[0]!.events
      .filter(e => e.start >= from * 1440 && e.start < to * 1440).map(e => e.pitch);
    expect(pitches(a, 0, 6)).toEqual(pitches(b, 0, 6));
    expect(pitches(a, 6, 12)).not.toEqual(pitches(b, 6, 12));
    const cut = 18 * 1440;
    expect(b.tracks.flatMap(t => t.events).every(e => e.start >= cut || e.start + e.duration <= cut - 960)).toBe(true);
    expect(reviewScore(b).tips.join(' ')).not.toContain('Bar 7 repeats');
    expect(b.tracks).toEqual(generateComposition(b.meta.settings).tracks);
    expect(createVariation(b, { seed: 12 }).meta.settings.arc).toBe('resolve');
    expect(parseProject(serializeComposition(b)).project?.composition.tracks).toEqual(b.tracks);
    expect(parseProject(serializeComposition(b).replace('"resolve"', '"oops"')).valid).toBe(false);
  });

  it('builds to the third section in A–B–A–C and evaluates that return separately from C', () => {
    const c = generateComposition({ ...train, form: 'A-B-A-C', arc: 'surge' });
    const at = c.sections[2]!.startBar * c.ppq * c.meta.resolved.timeSignature.beats;
    const coda = c.sections[3]!.startBar * c.ppq * c.meta.resolved.timeSignature.beats;
    expect(c.tracks.flatMap(t => t.events).every(e => e.start >= at || e.start + e.duration <= at - c.ppq)).toBe(true);
    for (const t of c.tracks) t.events = t.events.filter(e => e.start < at || e.start >= coda);
    expect(reviewScore(c).tips.join(' ')).toContain('return is lighter');
  });

  it('responds to mix and note edits even when section metadata stays fixed', () => {
    const c = generateComposition(train);
    const lead = c.tracks[0]!;
    const counter = c.tracks.find(t => t.role === 'counter')!;
    counter.events = [{ ...lead.events[0]!, start: 0, duration: 960 }];
    lead.events[0]!.start = 60;
    const a = reviewScore(c);
    expect(a.tips.join(' ')).toContain('close voices');
    counter.volume = 0;
    const b = reviewScore(c);
    expect(b.tips.join(' ')).not.toContain('close voices');
    expect(b.sections[0]!.activity).toBeLessThan(a.sections[0]!.activity);
  });

  for (const arc of ['surge', 'resolve'] as const) {
    it('preserves valid exports across styles and scenes for ' + arc, () => {
      for (const [i, styleId] of STYLE_IDS.entries()) {
        for (const sceneId of SCENE_IDS) {
          const settings = { ...train, styleId, sceneId, seed: i + 42, bars: 8 + (i % 3) * 8, orchestration: 'studio' as const };
          const c = generateComposition({ ...settings, arc });
          expect(parseProject(serializeComposition(c)).valid, styleId + sceneId).toBe(true);
          expect(exportMidi(c).length).toBeGreaterThan(50);
          expect(c.tracks.every(t => t.events.every(e => e.start + e.duration <= c.totalTicks))).toBe(true);
          if (sceneId === 'victory' || sceneId === 'defeat') {
            const end = c.totalTicks - 2 * c.ppq * c.meta.resolved.timeSignature.beats;
            const tail = (s: typeof c) => s.tracks.flatMap(t => t.events.filter(e => e.start >= end));
            expect(tail(c)).toEqual(tail(generateComposition(settings)));
          }
        }
      }
    }, 30000);
  }
});
