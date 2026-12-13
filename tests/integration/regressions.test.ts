import { describe, it, expect } from 'vitest';
import { parseMidi as readMidi } from 'midi-file';
import { generateComposition, createVariation, exportMidi, serializeComposition, parseProject, parseMidi, MusicPlayer } from '../../src/engine';

const make = (seed = 19) => generateComposition({ styleId: 'silverlight-reverie', moodId: 'peaceful', sceneId: 'town', intensity: .5, complexity: .5, variation: .4, bars: 16, seed });

describe('real integration regressions', () => {
  it('public MIDI inspection reports actual note lengths', () => {
    const c = make();
    const parsed = parseMidi(exportMidi(c));
    expect(parsed.firstNotes.map(n => n.durationTicks)).toEqual(c.tracks[0]!.events.slice(0, 8).map(e => e.duration));
  });
  it('rejects imported objects where the studio requires display strings', () => {
    const obj = JSON.parse(serializeComposition(make()));
    obj.composition.meta.resolved.form = { injected: 'object' };
    expect(parseProject(JSON.stringify(obj)).valid).toBe(false);
  });
  it('can load a piece without creating an audio context or accessing window', async () => {
    const p = new MusicPlayer();
    await p.load(make());
    expect(p.composition?.totalTicks).toBeGreaterThan(0);
    expect(p.engine.context).toBeNull();
    await p.dispose();
  });
  it('exports exact note timings and durations to an independent MIDI reader', () => {
    const c = make();
    const midi = readMidi(exportMidi(c));
    for (let i = 0; i < c.tracks.length; i++) {
      const open = new Map<number, number[]>();
      const actual: number[][] = [];
      let tick = 0;
      for (const e of midi.tracks[i + 1]!) {
        tick += e.deltaTime;
        if (e.type === 'noteOn') open.set(e.noteNumber, [...(open.get(e.noteNumber) ?? []), tick]);
        if (e.type === 'noteOff') {
          const start = open.get(e.noteNumber)?.shift();
          expect(start).toBeDefined();
          actual.push([e.noteNumber, start!, tick - start!]);
        }
      }
      const expected = c.tracks[i]!.events.map(e => [e.pitch, e.start, e.duration]);
      const sort = (a: number[], b: number[]) => a[1]! - b[1]! || a[0]! - b[0]! || a[2]! - b[2]!;
      expect(actual.sort(sort)).toEqual(expected.sort(sort));
    }
    let tick = 0;
    const markers = midi.tracks[0]!.flatMap(e => { tick += e.deltaTime; return e.type === 'marker' ? [{ tick, text: e.text }] : []; });
    expect(markers.filter(m => m.text.startsWith('section:')).map(m => m.tick)).toEqual(c.sections.map(s => s.startBar * c.ppq * c.meta.resolved.timeSignature.beats));
  });
  it('variations preserve the meter and harmonic durations of their source', () => {
    const base = Array.from({ length: 30 }, (_, i) => make(i + 1)).find(c => c.meta.resolved.timeSignature.beats === 3)!;
    expect(base).toBeDefined();
    for (const seed of [91, 92, 93]) {
      const v = createVariation(base, { seed, strength: 0 });
      expect(v.meta.resolved.timeSignature).toEqual(base.meta.resolved.timeSignature);
      expect(v.totalTicks).toBe(base.totalTicks);
      expect(v.harmony.map(h => [h.start, h.duration, h.chord.rootPc])).toEqual(base.harmony.map(h => [h.start, h.duration, h.chord.rootPc]));
    }
  });
  it('rejects unsupported versions and malformed nested project data without throwing', () => {
    const obj = JSON.parse(serializeComposition(make()));
    obj.schemaVersion = 900;
    expect(parseProject(JSON.stringify(obj)).valid).toBe(false);
    obj.schemaVersion = 1;
    for (const bad of [null, {}, { events: [null] }]) {
      obj.composition.tracks = [bad];
      expect(() => parseProject(JSON.stringify(obj))).not.toThrow();
      expect(parseProject(JSON.stringify(obj)).valid).toBe(false);
    }
  });
});
