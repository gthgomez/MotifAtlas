import { describe, expect, it } from 'vitest';
import {
  checkCompositionInvariants,
  computeMetrics,
  compareCompositions,
  createVariation,
  exportMidi,
  FORMS,
  generateComposition,
  getMood,
  getStyle,
  MOOD_IDS,
  MOODS,
  parseMidi,
  parseProject,
  SCENE_IDS,
  serializeComposition,
  STYLE_IDS,
  STYLES,
} from '../../src/engine';
import type { Composition, GenerationSettings } from '../../src/engine';

const SETTINGS: Omit<GenerationSettings, 'styleId' | 'moodId' | 'seed'> = {
  sceneId: 'route',
  intensity: 0.6,
  complexity: 0.5,
  variation: 0.4,
  bars: 32,
};

function gen(styleId: string, moodId: string, seed: number, extra: Partial<GenerationSettings> = {}): Composition {
  return generateComposition({ ...SETTINGS, styleId, moodId, seed, ...extra });
}

describe('vertical slice: full generation pipeline', () => {
  it('generates a complete multi-track composition for one style–mood pair', () => {
    const comp = gen('brassbound-expedition', 'adventurous', 42819);
    expect(comp.tracks.length).toBeGreaterThanOrEqual(4);
    const roles = comp.tracks.map((t) => t.role);
    expect(roles).toContain('lead');
    expect(roles).toContain('bass');
    expect(roles).toContain('percussion');
    const lead = comp.tracks.find((t) => t.role === 'lead')!;
    expect(lead.events.length).toBeGreaterThan(30);
    expect(comp.sections.length).toBeGreaterThanOrEqual(4);
    expect(comp.harmony.length).toBeGreaterThanOrEqual(16);
    expect(comp.motifs.length).toBeGreaterThanOrEqual(2);
    expect(comp.totalTicks).toBeGreaterThan(0);
    expect(comp.durationSec).toBeGreaterThan(30);
  });

  it('passes symbolic validation and musical invariants', () => {
    const comp = gen('brassbound-expedition', 'adventurous', 42819);
    const result = checkCompositionInvariants(comp);
    if (!result.ok) {
      // eslint-disable-next-line no-console
      console.log('invariant failures:', result.failures, JSON.stringify(result.metrics, null, 2).slice(0, 800));
    }
    expect(result.ok).toBe(true);
  });
});

describe('complete style–mood matrix with two seeds', () => {
  const failures: string[] = [];
  let totalMs = 0;
  let totalNotes = 0;

  it('generates the full matrix without crashes and with valid output', () => {
    for (const styleId of STYLE_IDS) {
      for (const moodId of MOOD_IDS) {
        for (const seed of [42819, 913777]) {
          const t0 = performance.now();
          let comp: Composition;
          try {
            comp = gen(styleId, moodId, seed);
          } catch (err) {
            failures.push(`crash ${styleId}/${moodId}/${seed}: ${err instanceof Error ? err.message : String(err)}`);
            continue;
          }
          totalMs += performance.now() - t0;
          const check = checkCompositionInvariants(comp);
          if (!check.ok) failures.push(`${styleId}/${moodId}/${seed}: ${check.failures.join(' | ')}`);
          if (comp.tracks.every((t) => t.events.length === 0)) failures.push(`${styleId}/${moodId}/${seed}: all tracks empty`);
          totalNotes += check.metrics.noteCount;
        }
      }
    }
    // eslint-disable-next-line no-console
    const count=STYLE_IDS.length*MOOD_IDS.length*2;
    console.log(`matrix: ${count} compositions, total ${totalMs.toFixed(0)}ms, avg ${(totalMs / count).toFixed(1)}ms, total notes ${totalNotes}`);
    expect(failures).toEqual([]);
    expect(totalMs / count).toBeLessThan(2000); // generous perf budget per composition
  }, 300000);

  it('styles are materially different from each other', () => {
    const a = gen('brassbound-expedition', 'adventurous', 42819);
    const b = gen('pastoral-hearth', 'adventurous', 42819);
    const c = gen('ancient-monarch', 'adventurous', 42819);
    const d = gen('silverlight-reverie', 'adventurous', 42819);
    const ab = compareCompositions(a, b).pitchDistance;
    const ac = compareCompositions(a, c).pitchDistance;
    const ad = compareCompositions(a, d).pitchDistance;
    // eslint-disable-next-line no-console
    console.log('style separation distances:', { ab, ac, ad });
    expect(ab).toBeGreaterThan(4);
    expect(ac).toBeGreaterThan(4);
    expect(ad).toBeGreaterThan(4);
  });

  it('moods materially change the composition', () => {
    const joyful = gen('silverlight-reverie', 'joyful', 42819);
    const melancholic = gen('silverlight-reverie', 'melancholic', 42819);
    const dist = compareCompositions(joyful, melancholic).pitchDistance;
    // eslint-disable-next-line no-console
    console.log('mood distance (joyful vs melancholic):', dist, 'register centers:', computeMetrics(joyful).registerCenter, computeMetrics(melancholic).registerCenter);
    expect(dist).toBeGreaterThan(4);
  });

  it('seeds produce different compositions', () => {
    const a = gen('metro-pulse', 'tense', 1000);
    const b = gen('metro-pulse', 'tense', 2000);
    const dist = compareCompositions(a, b);
    expect(dist.pitchDistance).toBeGreaterThan(4);
    expect(dist.rhythmDistance).toBeGreaterThan(10);
  });
});

describe('determinism', () => {
  it('same settings + seed reproduce the same symbolic composition', () => {
    const a = gen('pocket-pixel', 'joyful', 777);
    const b = gen('pocket-pixel', 'joyful', 777);
    expect(stripMeta(a)).toBe(stripMeta(b));
  });

  it('different seeds differ', () => {
    const a = gen('pocket-pixel', 'joyful', 777);
    const b = gen('pocket-pixel', 'joyful', 778);
    expect(stripMeta(a)).not.toBe(stripMeta(b));
  });
});

describe('random resolution', () => {
  it('random mood resolves via style weights and is recorded in metadata', () => {
    const comp = gen('ancient-monarch', 'random', 555);
    expect(MOOD_IDS).toContain(comp.meta.resolved.moodId);
    expect(comp.meta.settings.moodId).toBe('random');
    expect(getMood(comp.meta.resolved.moodId).id).toBe(comp.meta.resolved.moodId);
  });

  it('random style resolves to a valid style', () => {
    const comp = generateComposition({ ...SETTINGS, styleId: 'random', moodId: 'peaceful', seed: 99 });
    expect(STYLE_IDS).toContain(comp.meta.resolved.styleId);
    expect(comp.meta.settings.styleId).toBe('random');
  });
});

describe('variations', () => {
  it('strength 0 preserves motifs and harmony skeleton', () => {
    const base = gen('brassbound-expedition', 'triumphant', 31337);
    const variation = createVariation(base, { seed: 31338, strength: 0 });
    expect(variation.motifs[0]!.id).toBe(base.motifs[0]!.id);
    const baseRoots = base.harmony.map((h) => h.chord.rootPc).join(',');
    const varRoots = variation.harmony.map((h) => h.chord.rootPc).join(',');
    expect(varRoots).toBe(baseRoots);
  });

  it('strength 1 diverges while keeping key/form/tempo', () => {
    const base = gen('metro-pulse', 'mysterious', 31337);
    const variation = createVariation(base, { seed: 31338, strength: 1 });
    expect(variation.meta.resolved.key.rootPc).toBe(base.meta.resolved.key.rootPc);
    expect(variation.meta.resolved.form).toBe(base.meta.resolved.form);
    expect(variation.meta.resolved.tempo).toBe(base.meta.resolved.tempo);
    expect(stripMeta(variation)).not.toBe(stripMeta(base));
    expect(variation.meta.settings.variationOf).toBe(base.id);
  });
});

describe('structure and looping', () => {
  it('every form generates and sections tile the piece', () => {
    for (const form of FORMS) {
      const comp = gen('pastoral-hearth', 'peaceful', 222, { form: form.id, bars: 32 });
      expect(comp.meta.resolved.form).toBe(form.id);
      let cursor = 0;
      for (const s of comp.sections) {
        expect(s.startBar).toBe(cursor);
        cursor += s.barCount;
      }
      const tpBar = comp.ppq * comp.meta.resolved.timeSignature.beats;
      expect(cursor * tpBar).toBe(comp.totalTicks);
    }
  });

  it('loop bounds are valid and bar-aligned', () => {
    const comp = gen('brassbound-expedition', 'adventurous', 42819);
    expect(comp.loop.endTick).toBeGreaterThan(comp.loop.startTick);
    expect(comp.loop.startTick % 1920).toBe(0);
    expect(comp.loop.endTick % 1920).toBe(0);
    expect(comp.loop.endTick).toBeLessThanOrEqual(comp.totalTicks);
  });

  it('battle/boss scenes loop the whole piece', () => {
    const battle = gen('ancient-monarch', 'ominous', 888, { sceneId: 'boss' });
    expect(battle.meta.resolved.sceneId).toBe('boss');
    expect(battle.loop.startTick).toBe(0);
    expect(battle.loop.endTick).toBe(battle.totalTicks);
  });

  it('configurable length works', () => {
    const short = gen('pocket-pixel', 'joyful', 55, { bars: 16 });
    const long = gen('pocket-pixel', 'joyful', 55, { bars: 48 });
    expect(short.totalTicks).toBe(16 * 1920);
    expect(long.totalTicks).toBe(48 * 1920);
  });
});

describe('scenes and meters', () => {
  it('all registered scenes generate', () => {
    for (const sceneId of SCENE_IDS) {
      const comp = gen('brassbound-expedition', 'adventurous', 77, { sceneId });
      expect(comp.meta.resolved.sceneId).toBe(sceneId);
      expect(comp.tracks.length).toBeGreaterThan(0);
    }
  });

  it('3/4 meter appears for styles that support it', () => {
    let saw34 = false;
    for (let seed = 1; seed <= 24 && !saw34; seed++) {
      const comp = gen('silverlight-reverie', 'peaceful', seed * 13);
      if (comp.meta.resolved.timeSignature.beats === 3) saw34 = true;
    }
    expect(saw34).toBe(true);
  });
});

describe('exports', () => {
  it('MIDI export round-trips through the parser with notes and tempo', () => {
    const comp = gen('brassbound-expedition', 'adventurous', 42819);
    const midi = exportMidi(comp);
    expect(midi.length).toBeGreaterThan(100);
    const parsed = parseMidi(midi);
    expect(parsed.division).toBe(480);
    expect(parsed.tempo).toBe(comp.meta.resolved.tempo);
    expect(parsed.noteCount).toBeGreaterThan(400);
    expect(parsed.tracks).toBe(comp.tracks.length + 1);
    expect(parsed.firstNotes.length).toBeGreaterThan(0);
  });

  it('JSON project serialize/parse round-trips compositions', () => {
    const comp = gen('silverlight-reverie', 'mysterious', 2024);
    const json = serializeComposition(comp, 'music-box');
    const result = parseProject(json);
    expect(result.valid).toBe(true);
    expect(result.project).not.toBeNull();
    expect(result.project!.composition.id).toBe(comp.id);
    expect(result.project!.composition.tracks.length).toBe(comp.tracks.length);
    expect(result.project!.paletteId).toBe('music-box');
    const reparsed = parseProject(serializeComposition(comp));
    expect(reparsed.valid).toBe(true);
  });

  it('rejects corrupted project JSON with an error', () => {
    const bad = parseProject('{"app":"motif-atlas","schemaVersion":1}');
    expect(bad.valid).toBe(false);
    expect(bad.error).toBeDefined();
    const notJson = parseProject('not json at all');
    expect(notJson.valid).toBe(false);
  });
});

describe('metrics', () => {
  it('lead melody has diversity, recurrence, and independence from bass', () => {
    const comp = gen('brassbound-expedition', 'adventurous', 42819);
    const m = computeMetrics(comp);
    expect(m.pitchDiversity).toBeGreaterThan(0.3);
    expect(m.motifRecurrence).toBeGreaterThanOrEqual(1);
    expect(m.trackIndependence).toBeGreaterThan(0.15);
    expect(m.densityPerBar).toBeGreaterThan(0.5);
    expect(m.emptyTracks).toEqual([]);
  });
});

describe('profile coverage', () => {
  it('all styles and moods are registered and valid', () => {
    expect(STYLES.length).toBe(11);
    expect(MOODS.length).toBe(8);
    for (const s of STYLES) expect(getStyle(s.id).id).toBe(s.id);
    for (const m of MOODS) expect(getMood(m.id).id).toBe(m.id);
  });
});

function stripMeta(comp: Composition): string {
  return JSON.stringify({
    tracks: comp.tracks,
    sections: comp.sections,
    harmony: comp.harmony,
    loop: comp.loop,
    motifs: comp.motifs,
    totalTicks: comp.totalTicks,
  });
}
