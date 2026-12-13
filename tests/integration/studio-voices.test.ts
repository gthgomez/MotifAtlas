import { describe, expect, it } from 'vitest';
import {
  composeCue,
  createVariation,
  cueSettings,
  generateComposition,
  parseProject,
  serializeComposition,
  defaultSfx,
  renderSfx,
  validateSfx,
} from '../../src/engine';
import { chordPitchClasses } from '../../src/engine/theory/chords';
import { harmonyAt } from '../../src/engine/composition/progression';
import { cues, exampleGame } from '../../src/studio/library/examples';

describe('orchestration and the listening set', () => {
  it('leaves the approved town recipe unchanged', () => {
    const s = cueSettings('town', 9137);
    expect(composeCue(s).tracks).toEqual(generateComposition({ ...s, orchestration: undefined }).tracks);
  });
  it('retains a low call, a distinct higher answer and space between bass phrases in both meters', () => {
    for (const scene of ['battle', 'boss'])
      for (const beats of [3, 4])
        for (const seed of [0, 65133, 497873, 9137]) {
          const s = composeCue({ ...cueSettings(scene, seed), timeSignature: { beats, beatUnit: 4 } });
          const lead = s.tracks.find((t) => t.role === 'lead')!;
          const answer = s.tracks.find((t) => t.role === 'counter')!;
          const bass = s.tracks.find((t) => t.role === 'bass')!;
          expect(lead.instrumentId).toBe('march-horns');
          expect(lead.events.some((e) => e.pitch < 65)).toBe(true);
          expect(answer.instrumentId).toBe('viola-section');
          expect(s.tracks.some((t) => t.instrumentId === 'hall-kit')).toBe(true);
          expect(bass.volume).toBeLessThan(lead.volume);
          const last = s.totalTicks - s.ppq;
          expect(bass.events.some((e) => e.start === last)).toBe(false);
          for (const track of s.tracks.filter((t) => ['harmony', 'counter', 'bass'].includes(t.role))) {
            const seen = new Set<string>();
            for (const n of track.events) {
              const h = harmonyAt(s.harmony, n.start)!.chord;
              expect(chordPitchClasses(h.rootPc, h.quality)).toContain(n.pitch % 12);
              const name = n.start + '-' + n.pitch;
              expect(seen.has(name), track.name + ' ' + name).toBe(false);
              seen.add(name);
            }
          }
          expect(generateComposition(s.meta.settings).tracks).toEqual(s.tracks);
          expect(createVariation(s, { seed: 55 }).meta.settings.orchestration).toBe('studio');
          expect(parseProject(serializeComposition(s)).valid).toBe(true);
        }
  });
  it('stores separate masters for the examples and uses distinct seeds for each challenge', () => {
    const set = exampleGame();
    const music = set.assets.filter((a) => a.versions[0]?.source.kind === 'music');
    expect(music.length).toEqual(cues.length);
    expect(music.every((a) => a.versions[0]!.edit.normalize === 'loudness')).toBe(true);
    const battles = cues.filter(([scene]) => ['boss', 'battle'].includes(scene));
    expect(new Set(battles.map((b) => b[2])).size).toEqual(battles.length);
  });
  it('keeps the changing modulation rate in a recipe and rejects non-finite or extreme sweeps', () => {
    const growl = defaultSfx('growl', 7);
    const original = renderSfx(growl, 16000);
    const clone = validateSfx(JSON.parse(JSON.stringify(growl)));
    expect(clone).toEqual(growl);
    const event = clone.layers[0]!.events[0]!;
    expect(event.endRate).toBeLessThan(event.rate);
    delete event.endRate;
    const fixed = renderSfx(clone, 16000);
    expect(fixed.channels[0]!.some((x, i) => Math.abs(original.channels[0]![i]! - x) > 0.01)).toBe(true);
    for (const invalid of [NaN, Infinity, -1, 1000]) {
      event.endRate = invalid;
      expect(() => renderSfx(clone, 16000)).toThrow();
    }
  });
});

it('varies march, duel and half-time accents around the phrase with one hit per drum', () => {
  for (const [scene, styleId] of [
    ['boss', 'obsidian-tribunal'],
    ['boss', 'sovereign-circuit'],
    ['battle', 'sovereign-circuit'],
  ] as const) {
    for (const beats of [3, 4]) {
      const s = composeCue({
        ...cueSettings(scene, 9137),
        styleId,
        timeSignature: { beats, beatUnit: 4 },
        bars: 32,
        form: 'A-B-A-C',
      });
      const hits = s.tracks.find((t) => t.instrumentId === 'hall-kit')!.events;
      const bowed = scene === 'boss' && styleId === 'sovereign-circuit' && beats === 3;
      expect(s.tracks.find((t) => t.role === 'lead')!.instrumentId).toBe(bowed ? 'viola-section' : 'march-horns');
      const width = s.ppq * beats;
      const stamps = hits.map((h) => h.start + '-' + h.pitch);
      expect(new Set(stamps).size).toBe(stamps.length);
      const words = Array.from({ length: 32 }, (_, i) =>
        hits
          .filter((h) => Math.floor(h.start / width) === i && [36, 38, 45, 47].includes(h.pitch))
          .map((h) => h.pitch + '@' + (h.start % width))
          .join(',')
      );
      expect(new Set(words).size).toBeGreaterThanOrEqual(5);
      expect(words.every((w) => w.includes('36@0'))).toBe(true);
      const b = s.sections.find((sec) => sec.kind === 'B')!;
      expect(
        hits
          .filter((h) => h.start >= b.startBar * width && h.start < (b.startBar + 2) * width)
          .some((h) => h.pitch === 38)
      ).toBe(false);
      expect(hits.some((h) => h.start >= s.loop.endTick - s.ppq / 2 && h.start < s.loop.endTick)).toBe(false);
      const c = s.sections.find((sec) => sec.kind === 'C')!;
      const end = (c.startBar + 2) * width;
      const response = s.tracks
        .find((t) => t.role === 'counter')!
        .events.filter((n) => n.start >= end - 2 * s.ppq && n.start < end);
      expect(response.length).toBeGreaterThanOrEqual(4);
      expect(new Set(response.map((n) => n.pitch)).size).toBeGreaterThanOrEqual(2);
    }
  }
});

it('keeps the selected drum pickup in scores and variations and does not change pitched parts', () => {
  const settings = { ...cueSettings('battle', 497873), bars: 24 };
  const rolls = composeCue(settings);
  const spare = composeCue({ ...settings, drumRolls: false });
  const notes = (s: typeof spare) => s.tracks.filter((t) => t.instrumentId !== 'hall-kit');
  expect(notes(rolls)).toEqual(notes(spare));
  expect(rolls.tracks.find((t) => t.instrumentId === 'hall-kit')!.events).not.toEqual(
    spare.tracks.find((t) => t.instrumentId === 'hall-kit')!.events
  );
  const serialized = serializeComposition(rolls);
  const roundtrip = parseProject(serialized);
  expect(roundtrip.project!.composition.meta.settings.drumRolls).toBe(true);
  expect(createVariation(rolls, { seed: 12932 }).meta.settings.drumRolls).toBe(true);
  const broken = JSON.parse(serialized);
  broken.composition.meta.settings.drumRolls = 'yes';
  expect(parseProject(JSON.stringify(broken)).valid).toBe(false);
  expect(() => generateComposition(broken.composition.meta.settings)).toThrow(/roll/);
});
