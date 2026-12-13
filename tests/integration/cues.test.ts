import { expect, test } from 'vitest';
import {
  composeCue,
  cueSettings,
  editNote,
  parseProject,
  serializeComposition,
  CUE_RECIPES,
  SCENE_IDS,
  STYLES,
  isSting,
  generateComposition,
  getStyle,
} from '../../src/engine';

test('ten use cases in 3/4 and 4/4 have reproducible, editable music and resolved stings', () => {
  expect(Object.keys(CUE_RECIPES).sort()).toEqual([...SCENE_IDS].sort());
  for (const id of SCENE_IDS)
    for (const beats of [3, 4])
      for (const seed of [17, 9137, 0]) {
        const settings = { ...cueSettings(id, seed), timeSignature: { beats, beatUnit: 4 }, bars: 8 };
        const c = composeCue(settings);
        expect(composeCue(settings).tracks).toEqual(c.tracks);
        expect(parseProject(serializeComposition(c)).valid, id).toBe(true);
        const lead = c.tracks.find((t) => t.role === 'lead')!;
        expect(lead.events.length).toBeGreaterThan(2);
        expect(c.tracks.some((t) => t.role === 'bass')).toBe(true);
        if (isSting(id)) {
          expect(c.harmony.slice(-2).map((h) => h.chord.rootPc)).toEqual([
            (c.meta.resolved.key.rootPc + 7) % 12,
            c.meta.resolved.key.rootPc,
          ]);
          expect(lead.events[lead.events.length - 1]!.pitch % 12).toBe(c.meta.resolved.key.rootPc);
        }
        if (id === 'defeat' || id === 'story') expect(c.tracks.some((t) => t.role === 'percussion')).toBe(false);
        if (id === 'forest')
          expect(c.tracks.some((t) => t.events.some((e) => e.label === 'Canopy echo'))).toBe(true);
      }
});

test('a game theme can move into a new key, meter and scene without modifying the original', () => {
  const original = composeCue(cueSettings('town', 9137));
  const before = JSON.stringify(original);
  const related = composeCue(cueSettings('defeat', 23), original);
  expect(related.motifs[0]!.notes.map((n) => n.pitchOffset)).toEqual(
    original.motifs[0]!.notes.map((n) => n.pitchOffset)
  );
  expect(related.meta.settings.variationOf).toBe(original.id);
  expect(related.tracks).not.toEqual(original.tracks);
  expect(JSON.stringify(original)).toBe(before);
  expect(parseProject(serializeComposition(related)).valid).toBe(true);
});

test('reject note collisions and malformed velocity, persist additions, edits and removals', () => {
  const c = composeCue(cueSettings('town', 9137)),
    t = c.tracks[0]!;
  const changed = editNote(c, t.id, 0, { pitch: 62, velocity: 99 });
  expect(changed.tracks[0]!.events[0]!.velocity).toBe(99);
  expect(parseProject(serializeComposition(changed)).project!.composition.tracks).toEqual(changed.tracks);
  expect(() => editNote(c, t.id, 0, { velocity: NaN })).toThrow();
  expect(() => editNote(c, t.id, 0, { start: c.totalTicks - 1, duration: 4 })).toThrow();
  expect(() => editNote(c, t.id, t.events.length, { ...t.events[1]! })).toThrow();
  const removed = editNote(c, t.id, 0, null);
  const added = editNote(removed, t.id, t.events.length - 1, { start: 0, pitch: 66, duration: 1 });
  expect(added.tracks[0]!.events).toHaveLength(t.events.length);
});

test('score grid retains all styles for each scene and respects the bar grid', () => {
  for (const style of STYLES)
    for (const sceneId of SCENE_IDS) {
      const settings = {
        ...cueSettings(sceneId, 267),
        styleId: style.id,
        timeSignature: undefined,
        tempo: undefined,
        bars: 12,
      };
      const c = generateComposition(settings);
      expect(c.totalTicks).toBe(12 * c.ppq * c.meta.resolved.timeSignature.beats);
      expect(c.tracks.every((t) => t.events.every((e) => e.duration + e.start <= c.totalTicks))).toBe(true);
      if (getStyle(style.id).id === 'clockwork-waltz') expect(c.meta.resolved.timeSignature.beats).toBe(3);
    }
});
