import { expect, test } from 'vitest';
import { composeCue, cueSettings, parseProject, serializeComposition } from '../../src/engine';
const score = () => JSON.parse(serializeComposition(composeCue(cueSettings('town', 9137))));
test('prevent invalid generation inputs, oversized metadata and ambiguous identities from entering a game library', () => {
  for (const fn of [
    (c: any) => (c.meta.settings.key = { rootPc: 21, mode: 'major' }),
    (c: any) => (c.meta.resolved.soundPalette = 'missing'),
    (c: any) => (c.meta.settings.variationStrength = 3),
    (c: any) => (c.tracks[0].id = '__proto__'),
    (c: any) => (c.sections[1].id = c.sections[0].id),
    (c: any) => (c.loop.endTick = c.loop.startTick + 1),
    (c: any) => (c.meta.resolved.seeds.master = 'unbounded'),
    (c: any) => (c.harmony[0].chord.tones = Array(130).fill(42)),
    (c: any) => (c.tracks[0].events = Array(160).fill(c.tracks[0].events[0])),
    (c: any) =>
      (c.tracks[0].events = Array.from({ length: 1501 }, (_, i) => ({
        ...c.tracks[0].events[0],
        start: i,
        duration: 1,
      }))),
  ]) {
    const p = score();
    fn(p.composition);
    expect(parseProject(JSON.stringify(p)).valid, fn.toString()).toBe(false);
  }
});
test('portable validation permits a valid unsorted legacy take', () => {
  const p = score();
  p.composition.tracks[0].events.reverse();
  expect(parseProject(JSON.stringify(p)).valid).toBe(true);
});
