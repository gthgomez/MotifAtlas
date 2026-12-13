import { STYLE_IDS, MOOD_IDS } from '../profiles';
import { generateComposition, type GenerateOptions } from '../composition/composer';
import { checkCompositionInvariants, compareCompositions } from './metrics';
import { ENGINE_VERSION, type Composition } from '../core/types';

/**
 * Style–mood generation matrix. Runs the registered style/mood grid with
 * multiple seeds headlessly (no audio), asserting hard invariants and
 * measuring differentiation. Results feed tests and the verification report.
 */

export interface MatrixEntry {
  styleId: string;
  moodId: string;
  seed: number;
  ok: boolean;
  error?: string;
  invariantFailures: string[];
  durationMs: number;
  metrics: {
    noteCount: number;
    pitchDiversity: number;
    densityPerBar: number;
    motifRecurrence: number;
    trackIndependence: number;
    structuralContrast: number;
    tempo: number;
    key: string;
    form: string;
    loopValidity: boolean;
  };
}

export interface MatrixReport {
  generatedAt: string;
  engineVersion: string;
  entries: MatrixEntry[];
  summary: {
    total: number;
    passed: number;
    failed: number;
    avgDurationMs: number;
    p95DurationMs: number;
    avgNoteCount: number;
    styleSeparation: number; // mean pairwise pitch distance across styles (same mood/seed)
    moodEffect: number; // mean pitch distance same style across moods
    seedEffect: number; // mean pitch distance same style+mood across seeds
  };
}

export interface MatrixOptions {
  styles?: string[];
  moods?: string[];
  seeds?: number[];
  scene?: string;
  bars?: number;
}

export function runGenerationMatrix(options: MatrixOptions = {}): MatrixReport {
  const styles = options.styles ?? STYLE_IDS;
  const moods = options.moods ?? MOOD_IDS;
  const seeds = options.seeds ?? [42819, 913777];
  const scene = options.scene ?? 'route';
  const bars = options.bars ?? 32;

  const entries: MatrixEntry[] = [];
  const byStyleMood = new Map<string, Composition>();

  for (const styleId of styles) {
    for (const moodId of moods) {
      for (const seed of seeds) {
        const started = performance.now();
        try {
          const settings: GenerateOptions = {
            styleId,
            moodId,
            sceneId: scene,
            intensity: 0.6,
            complexity: 0.5,
            variation: 0.4,
            bars,
            seed,
          };
          const comp = generateComposition(settings);
          const invariants = checkCompositionInvariants(comp);
          const durationMs = performance.now() - started;
          entries.push({
            styleId,
            moodId,
            seed,
            ok: invariants.ok,
            invariantFailures: invariants.failures,
            durationMs,
            metrics: {
              noteCount: invariants.metrics.noteCount,
              pitchDiversity: invariants.metrics.pitchDiversity,
              densityPerBar: invariants.metrics.densityPerBar,
              motifRecurrence: invariants.metrics.motifRecurrence,
              trackIndependence: invariants.metrics.trackIndependence,
              structuralContrast: invariants.metrics.structuralContrast,
              tempo: comp.meta.resolved.tempo,
              key: `${comp.meta.resolved.key.rootPc}:${comp.meta.resolved.key.mode}`,
              form: comp.meta.resolved.form,
              loopValidity: invariants.metrics.loopValidity,
            },
          });
          byStyleMood.set(`${styleId}|${moodId}|${seed}`, comp);
        } catch (err) {
          entries.push({
            styleId,
            moodId,
            seed,
            ok: false,
            error: err instanceof Error ? err.message : String(err),
            invariantFailures: [`crash: ${err instanceof Error ? err.message : String(err)}`],
            durationMs: performance.now() - started,
            metrics: {
              noteCount: 0,
              pitchDiversity: 0,
              densityPerBar: 0,
              motifRecurrence: 0,
              trackIndependence: 0,
              structuralContrast: 0,
              tempo: 0,
              key: '?',
              form: '?',
              loopValidity: false,
            },
          });
        }
      }
    }
  }

  // Differentiation measurements.
  const pick = (s: string, m: string, seed: number) => byStyleMood.get(`${s}|${m}|${seed}`);
  const seed0 = seeds[0] ?? 42819;
  let styleSepSum = 0;
  let styleSepN = 0;
  for (let i = 0; i < styles.length; i++) {
    for (let j = i + 1; j < styles.length; j++) {
      const a = pick(styles[i]!, 'adventurous', seed0);
      const b = pick(styles[j]!, 'adventurous', seed0);
      if (a && b) {
        styleSepSum += compareCompositions(a, b).pitchDistance;
        styleSepN++;
      }
    }
  }
  let moodEffectSum = 0;
  let moodEffectN = 0;
  for (const s of styles) {
    for (let i = 0; i < moods.length; i++) {
      for (let j = i + 1; j < moods.length; j++) {
        const a = pick(s, moods[i]!, seed0);
        const b = pick(s, moods[j]!, seed0);
        if (a && b) {
          moodEffectSum += compareCompositions(a, b).pitchDistance;
          moodEffectN++;
        }
      }
    }
  }
  let seedEffectSum = 0;
  let seedEffectN = 0;
  if (seeds.length > 1) {
    for (const s of styles) {
      for (const m of moods) {
        const a = pick(s, m, seeds[0]!);
        const b = pick(s, m, seeds[1]!);
        if (a && b) {
          seedEffectSum += compareCompositions(a, b).pitchDistance;
          seedEffectN++;
        }
      }
    }
  }

  const durations = entries.map((e) => e.durationMs).sort((x, y) => x - y);
  const summary = {
    total: entries.length,
    passed: entries.filter((e) => e.ok).length,
    failed: entries.filter((e) => !e.ok).length,
    avgDurationMs: durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : 0,
    p95DurationMs: durations.length ? durations[Math.floor(durations.length * 0.95)] ?? 0 : 0,
    avgNoteCount: entries.reduce((a, e) => a + e.metrics.noteCount, 0) / Math.max(1, entries.length),
    styleSeparation: styleSepN ? styleSepSum / styleSepN : 0,
    moodEffect: moodEffectN ? moodEffectSum / moodEffectN : 0,
    seedEffect: seedEffectN ? seedEffectSum / seedEffectN : 0,
  };

  return {
    generatedAt: new Date().toISOString(),
    engineVersion: ENGINE_VERSION,
    entries,
    summary,
  };
}

/** Convenience: the canonical listening-evaluation sample set. */
export const SAMPLE_MATRIX: Array<{ styleId: string; moodId: string; sceneId: string; label: string }> = [
  { styleId: 'pastoral-hearth', moodId: 'peaceful', sceneId: 'town', label: 'peaceful-town' },
  { styleId: 'brassbound-expedition', moodId: 'adventurous', sceneId: 'route', label: 'adventurous-route' },
  { styleId: 'silverlight-reverie', moodId: 'mysterious', sceneId: 'dungeon', label: 'mysterious-forest' },
  { styleId: 'silverlight-reverie', moodId: 'melancholic', sceneId: 'dungeon', label: 'melancholic-location' },
  { styleId: 'metro-pulse', moodId: 'tense', sceneId: 'battle', label: 'normal-battle' },
  { styleId: 'ancient-monarch', moodId: 'ominous', sceneId: 'boss', label: 'boss-battle' },
  { styleId: 'pocket-pixel', moodId: 'joyful', sceneId: 'town', label: 'joyful-town' },
  { styleId: 'brassbound-expedition', moodId: 'triumphant', sceneId: 'battle', label: 'triumphant-battle' },
];

export function generateSamples(seedBase = 42819): Composition[] {
  return SAMPLE_MATRIX.map((s, i) =>
    generateComposition({
      styleId: s.styleId,
      moodId: s.moodId,
      sceneId: s.sceneId,
      intensity: s.sceneId === 'boss' ? 0.95 : 0.6,
      complexity: 0.55,
      variation: 0.4,
      bars: 32,
      seed: seedBase + i * 101,
    }),
  );
}
