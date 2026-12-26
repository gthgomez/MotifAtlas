import { describe, expect, it } from 'vitest';
import {
  analyzeStems, captureTheme, composeCue, createVariation, generateComposition, parseProject, reviewScore,
  serializeComposition, STYLE_IDS, SCENE_IDS, ticksPerBar, type Composition,
} from '../../src/engine';

const settings = {
  form: 'concert', bars: 64, seed: 8012, tempo: 80, styleId: 'clockwork-waltz',
  sceneId: 'story', moodId: 'melancholic', intensity: .6, complexity: .54, variation: .51,
  key: { rootPc: 7, mode: 'minor' }, timeSignature: { beats: 4, beatUnit: 4 },
};
const bar = ticksPerBar(settings.timeSignature);

describe('Concert', () => {
  it('modulates, sidesteps the cadence, and restores the call after a rest', () => {
    const c = generateComposition({ ...settings, arc: 'surge' });
    expect(c.durationSec).toBe(192);
    expect(c.sections.map(s => s.label.split(' ')[0])).toEqual([
      'Prelude', 'Theme', 'Answer', 'Departure', 'Climb', 'Suspension', 'Reprise', 'Coda',
    ]);
    const chords = c.harmony.map(h => [h.chord.rootPc, h.chord.quality]);
    expect(chords.slice(23, 25)).toEqual([[5, 'dom7'], [10, 'maj']]);
    expect(chords.slice(44, 49)).toEqual([[2, 'dom7'], [3, 'maj7'], [2, 'sus4'], [2, 'dom7'], [7, 'min']]);
    const phrase = (role: string, start: number) => c.tracks.find(t => t.role === role)!.events
      .filter(e => e.start >= start * bar && e.start < (start + 2) * bar)
      .map(e => [e.start - start * bar, e.pitch % 12]);
    const call = phrase('lead', 8);
    expect(call.length).toBeGreaterThan(1);
    expect(phrase('counter', 16)).toEqual(call);
    expect(phrase('lead', 16)).toEqual([]);
    expect(phrase('lead', 48)).toEqual(call);
    expect(c.tracks.every(t => t.events.every(e => e.start >= 48 * bar ||
      e.start + e.duration <= 48 * bar - c.ppq))).toBe(true);
    expect(chords.slice(-2)).toEqual([[2, 'dom7'], [7, 'min']]);
  });

  it('keeps shared onsets together and pinned boundaries fixed, including on variation', () => {
    const c = generateComposition(settings);
    const plain = generateComposition({ ...settings, expressive: false });
    expect(c.tracks).toEqual(generateComposition({ ...settings, expressive: true }).tracks);
    expect(c.tracks).not.toEqual(plain.tracks);
    const times = new Map<number, number>();
    for (const t of plain.tracks) {
      const played = c.tracks.find(track => track.role === t.role)!;
      t.events.forEach((e, i) => {
        const tick = played.events[i]!.start;
        if (e.start % bar === 0) expect(tick).toBe(e.start);
        if (times.has(e.start)) expect(tick).toBe(times.get(e.start));
        times.set(e.start, tick);
      });
    }
    expect([...times].some(([from, to]) => to < from)).toBe(true);
    const variation = createVariation(plain, { seed: 812, strength: 0 });
    expect(variation.harmony.map(h => h.chord.rootPc)).toEqual(c.harmony.map(h => h.chord.rootPc));
    expect(variation.meta.settings.expressive).toBe(false);
    expect(parseProject(serializeComposition(variation)).project?.composition.tracks).toEqual(variation.tracks);
    expect(() => generateComposition({ ...settings, bars: 24 })).toThrow(/32/);
    const short = generateComposition({ ...settings, bars: 16, form: 'A-A2-B-A' });
    short.meta.settings.bars = 32;
    short.meta.settings.form = short.meta.resolved.form = 'concert';
    expect(parseProject(serializeComposition(short)).project).toBeFalsy();
    const bad = JSON.parse(serializeComposition(plain));
    bad.composition.meta.settings.expressive = 'false';
    expect(parseProject(JSON.stringify(bad)).project).toBeFalsy();
  });

  it('keeps a long captured opening on integer ticks in triple meter', () => {
    const s = { ...settings, key: { rootPc: 0, mode: 'major' }, timeSignature: { beats: 3, beatUnit: 4 } };
    const sketch = generateComposition({ ...s, form: 'A-A2-B-A', bars: 8 });
    const lead = sketch.tracks.find(t => t.role === 'lead')!;
    lead.events = [
      { ...lead.events[0]!, pitch: 60, start: 0, duration: 2160 },
      { ...lead.events[1]!, pitch: 64, start: 2160, duration: 480 },
    ];
    const theme = captureTheme(sketch, lead.id, 1, 2);
    for (const expressive of [false, true]) {
      const c = composeCue({ ...s, expressive }, theme);
      expect(c.tracks.every(t => t.events.every(e => Number.isInteger(e.duration)))).toBe(true);
    }
  });

  it('covers both meters, every length, style and scene without invalid gates', () => {
    for (const [i, styleId] of STYLE_IDS.entries()) for (const [j, sceneId] of SCENE_IDS.entries()) {
      const bars = 32 + (i + j) % 9 * 4;
      const c = generateComposition({ ...settings, styleId, sceneId, bars, seed: 2400 + i * 100 + j,
        orchestration: 'studio', arc: i % 2 ? 'resolve' : 'surge',
        key: { rootPc: i % 12, mode: j % 2 ? 'major' : 'minor' },
        timeSignature: { beats: (i + j) % 2 ? 3 : 4, beatUnit: 4 } });
      const last = c.harmony[c.harmony.length - 1]!;
      expect(last.start + last.duration).toBe(c.totalTicks);
      expect(c.sections.reduce((sum, s) => sum + s.barCount, 0)).toBe(bars);
      expect(c.tracks.every(t => t.events.every(e => Number.isInteger(e.start) &&
        e.duration > 0 && e.start + e.duration <= c.totalTicks))).toBe(true);
      expect(parseProject(serializeComposition(c)).project, styleId + ' ' + sceneId).toBeTruthy();
    }
  }, 30000);
});

describe('Listening prompts', () => {
  const c: Composition = generateComposition(settings);
  const sampleRate = 22050;
  const tone = (hz: number, level: number, seconds = 2) =>
    Float32Array.from({ length: Math.round(seconds * sampleRate) }, (_, i) =>
      level * Math.sin(2 * Math.PI * hz * i / sampleRate));
  const pcm = (...channels: Float32Array[]) => ({ sampleRate, channels });

  it('distinguishes overlapping bands from spatial separation and silence', () => {
    const quiet = tone(800, .03), loud = tone(800, .3), zero = tone(800, 0);
    expect(analyzeStems(c, pcm(loud), pcm(quiet)).map(f => f.kind)).toEqual(['masking']);
    expect(analyzeStems(c, pcm(quiet, loud), pcm(quiet, zero))).toEqual([]);
    expect(analyzeStems(c, pcm(loud), pcm(tone(120, .08)))).toEqual([]);
    expect(analyzeStems(c, pcm(zero), pcm(zero))).toEqual([]);
    expect(() => analyzeStems(c, pcm(loud), pcm(zero, quiet))).toThrow(/clock/);
  });

  it('preserves out-of-phase brightness and requires real elapsed time for fatigue', () => {
    const stereo = pcm(tone(3200, .1, 12), tone(3200, -.1, 12));
    expect(analyzeStems(c, stereo).map(f => f.kind)).toEqual(['harshness', 'fatigue']);
    expect(analyzeStems(c, pcm(tone(3200, .1, 1.25))).map(f => f.kind)).toEqual(['harshness']);
    expect(analyzeStems(c, pcm(tone(3200, .1, .91)))).toEqual([]);
    expect(analyzeStems(c, pcm(tone(400, .1, 11.95)))).toEqual([]);
  });

  it('flags long gates, repeated pitches and loud static backbeats only on active tracks', () => {
    const score = generateComposition({ ...settings, styleId: 'metro-pulse', sceneId: 'route' });
    const lead = score.tracks.find(t => t.role === 'lead')!;
    const drum = score.tracks.find(t => t.role === 'percussion' && t.instrumentId !== 'timpani')!;
    const first = lead.events[0]!;
    lead.events = [{ ...first, start: 0, duration: 2 * bar }, ...Array.from({ length: 5 }, (_, i) =>
      ({ ...first, pitch: 70, start: 2 * bar + i * 240, duration: 200 }))];
    drum.events = Array.from({ length: 8 }, (_, i) => ({ ...first, start: i * bar, pitch: 38, velocity: 102 }));
    const tips = () => reviewScore(score).tips.join(' ');
    expect(tips()).toContain('six seconds');
    expect(tips()).toContain('five repeats');
    expect(tips()).toContain('strong snare');
    drum.volume = lead.volume = 0;
    expect(tips()).not.toMatch(/six seconds|strong snare|one lead pitch/);
  });
});
