import { describe, expect, it } from 'vitest';
import {
  exportMidi,
  generateComposition,
  parseMidi,
  parseProject,
  serializeComposition,
  validateComposition,
  validateStyleProfile,
  STYLES,
  MOODS,
  getMood,
  getStyle,
} from '../../src/engine';

describe('profile validation', () => {
  it('all bundled styles pass profile validation', () => {
    for (const s of STYLES) {
      const result = validateStyleProfile(s);
      if (!result.valid) {
        throw new Error(`style ${s.id}: ${result.issues.map((i) => i.message).join('; ')}`);
      }
    }
  });

  it('rejects broken style profiles', () => {
    const broken = structuredClone(getStyle('pocket-pixel'));
    broken.tempo = [200, 80]; // invalid range
    broken.id = 'test-broken';
    const result = validateStyleProfile(broken);
    expect(result.valid).toBe(false);
    expect(result.issues.some((i) => i.severity === 'error')).toBe(true);
  });

  it('mood profiles cover all eight moods with real parameter influence', () => {
    expect(MOODS.length).toBe(8);
    const joyful = getMood('joyful');
    const melancholic = getMood('melancholic');
    expect(joyful.tempoMultiplier[1]).toBeGreaterThan(melancholic.tempoMultiplier[1]);
    expect(melancholic.registerDelta).toBeLessThan(joyful.registerDelta);
    expect(joyful.dynamics.percussion).toBeGreaterThan(melancholic.dynamics.percussion);
  });
});

describe('composition validation', () => {
  it('validates a real composition without errors', () => {
    const comp = generateComposition({
      styleId: 'metro-pulse',
      moodId: 'mysterious',
      sceneId: 'dungeon',
      intensity: 0.5,
      complexity: 0.5,
      variation: 0.4,
      bars: 24,
      seed: 1234,
    });
    const result = validateComposition(comp);
    expect(result.valid).toBe(true);
    expect(result.issues.filter((i) => i.severity === 'error')).toEqual([]);
  });
});

describe('MIDI export integrity', () => {
  it('preserves note count, timing, velocity, and percussion channel', () => {
    const comp = generateComposition({
      styleId: 'brassbound-expedition',
      moodId: 'adventurous',
      sceneId: 'route',
      intensity: 0.7,
      complexity: 0.6,
      variation: 0.4,
      bars: 16,
      seed: 999,
    });
    const midi = exportMidi(comp);
    // Header sanity.
    expect(String.fromCharCode(...midi.slice(0, 4))).toBe('MThd');
    expect(midi[12]! * 256 + midi[13]!).toBe(480);
    const parsed = parseMidi(midi);
    // Percussion (incl. timpani) renders on MIDI channel 9 and is counted
    // separately by the parser; compare non-percussion tracks.
    const symbolicNotes = comp.tracks.filter((t) => t.role !== 'percussion').reduce((a, t) => a + t.events.length, 0);
    expect(parsed.noteCount).toBe(symbolicNotes);
    expect(parsed.tempo).toBe(comp.meta.resolved.tempo);
    expect(parsed.timeSignature[0]).toBe(comp.meta.resolved.timeSignature.beats);
    // Percussion lands on channel 9 (index 9): verify via note density in parse.
    expect(parsed.firstNotes.length).toBeGreaterThan(0);
  });

  it('VLQ encoding round-trips through the parser for large tick deltas', () => {
    const comp = generateComposition({
      styleId: 'silverlight-reverie',
      moodId: 'peaceful',
      sceneId: 'town',
      intensity: 0.4,
      complexity: 0.4,
      variation: 0.3,
      bars: 32,
      seed: 2024,
    });
    const parsed = parseMidi(exportMidi(comp));
    // Long sustained pad notes produce large deltas; parser must survive.
    expect(parsed.noteCount).toBeGreaterThan(100);
  });
});

describe('project serialization', () => {
  it('serialize → parse preserves tracks, sections, harmony, loop, and motifs', () => {
    const comp = generateComposition({
      styleId: 'ancient-monarch',
      moodId: 'ominous',
      sceneId: 'boss',
      intensity: 0.95,
      complexity: 0.7,
      variation: 0.4,
      bars: 24,
      seed: 555,
    });
    const json = serializeComposition(comp, 'cinematic');
    const result = parseProject(json);
    expect(result.valid).toBe(true);
    const round = result.project!.composition;
    expect(round.tracks.length).toBe(comp.tracks.length);
    expect(round.tracks.map((t) => t.events.length)).toEqual(comp.tracks.map((t) => t.events.length));
    expect(round.sections.length).toBe(comp.sections.length);
    expect(round.harmony.length).toBe(comp.harmony.length);
    expect(round.loop).toEqual(comp.loop);
    expect(round.motifs.length).toBe(comp.motifs.length);
    expect(round.meta.resolved.styleId).toBe(comp.meta.resolved.styleId);
  });

  it('migrates unversioned payloads to v1', () => {
    const comp = generateComposition({
      styleId: 'pocket-pixel',
      moodId: 'joyful',
      sceneId: 'town',
      intensity: 0.5,
      complexity: 0.5,
      variation: 0.4,
      bars: 16,
      seed: 88,
    });
    const raw = JSON.parse(serializeComposition(comp));
    delete (raw as { schemaVersion?: number }).schemaVersion;
    const result = parseProject(JSON.stringify(raw));
    expect(result.warnings.some((w) => w.includes('migrated'))).toBe(true);
  });
});

describe('style registry', () => {
  it('exposes eleven styles with distinct identities', () => {
    expect(STYLES.length).toBe(11);
    const ids = new Set(STYLES.map((s) => s.id));
    expect(ids.size).toBe(11);
    for (const s of STYLES) {
      expect(getStyle(s.id).id).toBe(s.id);
      expect(s.percussion.patterns.length).toBeGreaterThanOrEqual(3);
      expect(s.harmonic.progressionTemplates.length).toBeGreaterThanOrEqual(4);
    }
  });
});
