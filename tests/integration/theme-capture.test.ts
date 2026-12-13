import { expect, test } from 'vitest';
import {
  captureTheme,
  composeCue,
  cueSettings,
  DIRECTION_PRESETS,
  editNote,
  parseProject,
  SCENE_IDS,
  serializeComposition,
  type Composition,
} from '../../src/engine';

const source = composeCue(cueSettings('route', 42819));
const lead = (s: Composition) => s.tracks.find((t) => t.role === 'lead')!;
const part = lead(source);
const target = { ...cueSettings('route', 15), variation: 0, bars: 16 };
const line = (pitches: number[], starts = [0, 480, 720, 960, 1920, 2400, 2640, 2880]) => ({
  ...source,
  tracks: source.tracks.map((t) =>
    t !== part
      ? t
      : {
          ...t,
          events: pitches.map((pitch, i) => ({
            ...part.events[0]!,
            pitch,
            start: starts[i]!,
            duration: 180,
            id: 'edit-' + i,
          })),
        }
  ),
});

test('a register change cannot flatten a shared theme into a single repeated note', () => {
  const marker = source.motifs[0]!;
  const transform = (anchorPitch: number) =>
    composeCue(target, {
      ...source,
      motifs: [
        {
          ...marker,
          anchorPitch,
          notes: [0, 2, 4, 7, 5, 4, 2, 0].map((pitchOffset, i) => ({
            pitchOffset,
            start: i * 240,
            duration: 200,
          })),
        },
      ],
    });
  const reference = transform(67);
  const opening = (s: Composition) =>
    lead(s)
      .events.filter((e) => e.start < 1920)
      .map((e) => e.pitch);
  expect(new Set(opening(reference)).size).toBeGreaterThanOrEqual(3);
  for (const pitch of [31, 103]) {
    const adjusted = opening(transform(pitch));
    expect(adjusted.map((n) => n % 12)).toEqual(opening(reference).map((n) => n % 12));
  }
});

test('a selected line follows hand edits, survives a project round trip and changes rendered notes in another cue', () => {
  const src = line([67, 69, 71, 74, 72, 71, 69, 67]);
  const before = JSON.stringify(src);
  const edited = editNote(src, part.id, 2, { pitch: 76 });
  const first = captureTheme(src, part.id, 1, 2);
  const second = captureTheme(edited, part.id, 1, 2);
  expect(first.motifs[0]!.notes[2]!.pitchOffset).toBe(4);
  expect(second.motifs[0]!.notes[2]!.pitchOffset).toBe(9);
  expect(second.id).not.toBe(first.id);
  expect(captureTheme(edited, part.id, 1, 2).id).toBe(second.id);
  expect(lead(composeCue(target, first)).events.map((e) => e.pitch)).not.toEqual(
    lead(composeCue(target, second)).events.map((e) => e.pitch)
  );
  const copy = parseProject(serializeComposition(second)).project!.composition;
  for (const id of SCENE_IDS) {
    const cue = composeCue(cueSettings(id, 4819), copy);
    expect(parseProject(serializeComposition(cue)).valid, id).toBe(true);
    expect(cue.meta.settings.variationOf).toEqual(second.id);
    expect(cue.motifs[0]!.notes.map((n) => n.pitchOffset)).toEqual([0, 2, 9, 7, 5, 4, 2, 0]);
    expect(lead(cue).events.every((e) => e.start >= 0 && e.start + e.duration <= cue.totalTicks)).toBe(true);
  }
  expect(JSON.stringify(src)).toBe(before);
});

test('bar selection clips sustaining notes at both ends and keeps positions in the new meter', () => {
  const src = line([66, 67, 69, 71], [1840, 2160, 2400, 3780]);
  const captured = captureTheme(src, part.id, 2, 1);
  expect(captured.motifs[0]!.notes.map((n) => [n.start, n.duration])).toEqual([
    [0, 100],
    [240, 180],
    [480, 180],
    [1860, 60],
  ]);
  const waltz = composeCue({ ...target, timeSignature: { beats: 3, beatUnit: 4 } }, captured);
  expect(waltz.motifs[0]!.notes.map((n) => [n.start, n.duration])).toEqual([
    [0, 75],
    [180, 135],
    [360, 135],
    [1395, 45],
  ]);
  const one = line([67, 68, 69, 70], [0, 240, 480, 720]);
  expect(() => captureTheme(one, part.id, 1, 2)).toThrow(/last bar/i);
  expect(() => captureTheme(one, part.id, 4, 1)).toThrow(/two notes/i);
  expect(() => captureTheme(line([67, 68], [0, 120]), part.id, 1, 1)).toThrow(/overlap/i);
  expect(() => captureTheme(source, 'missing', 1, 2)).toThrow(/track/i);
  expect(() => captureTheme(source, source.tracks.find((t) => t.role === 'percussion')!.id, 1, 2)).toThrow(
    /track/i
  );
  for (const n of [NaN, 0, 1.3, 25]) expect(() => captureTheme(source, part.id, n, 2)).toThrow(/bar/i);
  expect(() => captureTheme(source, part.id, 24, 2)).toThrow(/bar/i);
});

test('a bass phrase also keeps its intervals in the raw Lantern Borough signature', () => {
  const town = DIRECTION_PRESETS.find((p) => p.id === 'lantern-borough')!.settings;
  expect(town.orchestration).toBeUndefined();
  const settings = { ...town, variation: 0, seed: 9137 };
  const opening = (offset: number) => {
    const source = line(
      [31, 33, 35, 38].map((p) => p + offset),
      [0, 240, 480, 720]
    );
    const bass = { ...part, role: 'bass' as const, instrumentId: 'picked-bass', events: lead(source).events };
    const theme = captureTheme(
      { ...source, tracks: source.tracks.map((t) => (t.id === part.id ? bass : t)) },
      part.id,
      1,
      1
    );
    return lead(composeCue(settings, theme))
      .events.filter((n) => n.start < 960)
      .map((n) => n.pitch % 12);
  };
  expect(new Set(opening(36)).size).toBeGreaterThanOrEqual(3);
  expect(opening(0)).toEqual(opening(36));
});

test('a forest call is heard even if the source selection started with a silent bar', () => {
  const onlySecondBar = line([67, 71], [1920, 2400]);
  const forest = { ...cueSettings('forest', 187), bars: 8, variation: 0 };
  // A silent first bar would put both notes in the suppressed part of the answer.
  expect(() => captureTheme(onlySecondBar, part.id, 1, 2)).toThrow(/first bar/i);
  const chosen = captureTheme(onlySecondBar, part.id, 2, 1);
  const cue = composeCue(forest, chosen);
  const leadFromTheme = lead(cue).events.filter((e) => e.label?.startsWith(chosen.id + '|'));
  expect(leadFromTheme.length).toBeGreaterThanOrEqual(2);
  expect(leadFromTheme[0]!.start).toBe(0);
});

test('compressing a 4/4 phrase to a waltz preserves even adjacent one-tick gestures', () => {
  const tiny = (starts: number[]) => {
    const src = line(
      starts.map((_, i) => 62 + (i % 6)),
      starts
    );
    for (const event of lead(src).events) event.duration = 1;
    const captured = captureTheme(src, part.id, 1, 1);
    const waltz = composeCue({ ...target, timeSignature: { beats: 3, beatUnit: 4 } }, captured);
    const notes = waltz.motifs[0]!.notes;
    expect(notes).toHaveLength(starts.length);
    expect(
      notes.every(
        (n, i) => n.start >= 0 && n.duration >= 1 && n.start + n.duration <= (notes[i + 1]?.start ?? 1440)
      )
    ).toBe(true);
    const heard = lead(waltz).events.filter((e) => e.start < 1440);
    expect(heard.map((n) => n.start)).toEqual(notes.map((n) => n.start));
    return notes;
  };
  expect(tiny([2, 3]).map((e) => e.start)).toEqual([2, 3]);
  tiny(Array.from({ length: 64 }, (_, i) => 1856 + i));
});
