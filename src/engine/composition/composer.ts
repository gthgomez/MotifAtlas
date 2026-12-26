import { createMasterRng, deriveSeed, hashString, type Rng } from '../core/random';
import { ticksPerBar, ticksToSeconds } from '../core/time';
import {
  ENGINE_VERSION,
  PPQ,
  PROJECT_SCHEMA_VERSION,
  type Composition,
  type GenerationSettings,
  type KeySignature,
  type Section,
} from '../core/types';
import { INSTRUMENT_RANGES, validateComposition } from '../core/validation';
import { buildDiatonic, generateHarmonyTimeline } from './progression';
import { generateMotif, motifToSnapshot, type MotifSpec } from './motifs';
import { generateSectionMelody } from './melody';
import { generateSectionBass } from './bass';
import { generateSectionAccompaniment, generateAtmosDrone, generateCounterMelody } from './accompaniment';
import { generateDrumEvents, generateTimpaniEvents } from './rhythm';
import { CONCERT, FORMS, planStructure } from './structure';
import { deriveStreams, type GenContext } from './context';
import { buildTracks, clampLoopBounds, emptyParts, type ArrangedParts } from '../arrangement/arranger';
import { getMood, getScene, getStyle, MOODS, randomStyleId, validateStyleProfile } from '../profiles';
import type { AccompanimentKind } from '../profiles/types';
import { scalePitchClasses, scalePitches } from '../theory/scales';
import { prepareEnding, scoreScene } from './scoring';
import { JOURNEY, planJourney, developJourney } from './journey';
import { planConcert, orchestrateConcert } from './concert';
import { phrasePerformance } from '../arrangement/performance';
import { directScore } from '../arrangement/direction';
import { scoreStudio, studioMix } from '../arrangement/studio';
import {battleGroove,battleMotion,shapeBattlePart} from './battle';

/**
 * The composition pipeline. One shared generator reads style/mood/scene
 * profiles; nothing is hardcoded per style. Generation is fully deterministic
 * for a given (settings, seed) pair, with independent random streams per
 * subsystem recorded in composition metadata.
 */

export interface CompositionConstraints {
  motifs?: { primary?: MotifSpec; contrast?: MotifSpec };
  /** Per-section progression slots (variation inheritance). */
  progressionBySection?: Record<string, import('../profiles/types').ProgressionSlot[]>;
  form?: string;
  /** Reuse the section grid and key changes when inheriting Journey harmony. */
  journeySeed?: number;
}

export interface GenerateOptions extends GenerationSettings {}

export function generateComposition(options: GenerateOptions, constraints?: CompositionConstraints): Composition {
  const settings = normalizeSettings(constraints?.form === undefined ? options : { ...options, form:constraints.form });
  if (constraints?.journeySeed !== undefined && (!Number.isInteger(constraints.journeySeed) ||
      constraints.journeySeed < 0 || constraints.journeySeed > 4294967295)) throw new Error('Invalid Journey seed');
  const seed = settings.seed;
  const resolveRng = createMasterRng(seed).fork('resolve');

  // ---- Resolve style / mood / scene / key / meter / form / tempo --------
  const styleId = settings.styleId === 'random' ? randomStyleId(resolveRng) : settings.styleId;
  const style = getStyle(styleId);
  const styleValidation = validateStyleProfile(style);
  if (!styleValidation.valid) {
    throw new Error(`Style profile '${styleId}' failed validation: ${styleValidation.issues.map((i) => i.message).join('; ')}`);
  }
  const moodId = settings.moodId === 'random' ? pickWeightedMood(resolveRng, style) : settings.moodId;
  const mood = getMood(moodId);
  const scene = getScene(settings.sceneId);
  // A style's preferred modes are a bias, not a veto on melancholy or joy.
  const modes = [...new Set([...style.scalePreferences.map(p => p.mode), ...Object.keys(mood.modeWeights)])];

  const key: KeySignature =
    settings.key && settings.key !== 'random'
      ? settings.key
      : {
          rootPc: resolveRng.int(0, 11),
          mode: resolveRng.weightedPick(
            modes,
            modes.map(mode => (style.scalePreferences.find(p => p.mode === mode)?.weight ?? 1) * (mood.modeWeights[mode] ?? .15)),
          ),
        };

  const meter = settings.timeSignature ?? resolveRng.weightedPick(
    style.meters,
    style.meters.map((m) => (m.beats === 4 ? 3 : 1) * (m.beats === 3 && mood.id === 'peaceful' ? 2 : 1)),
  );

  const form = pickFormRaw(style, scene, resolveRng, settings.form);
  if (form === CONCERT && settings.bars < 32) throw new Error('Choose 32–64 bars for Concert');
  const journey = form === JOURNEY;
  if (journey && settings.bars < 32) throw new Error('Choose 32–96 bars for Journey');
  const bars = normalizeBars(settings.bars, 4, journey ? 96 : 64);
  const planSeed = constraints?.journeySeed ?? deriveSeed(seed, 'journey');
  const tempo =
    settings.tempo ??
    clamp(Math.round(
      (style.tempoDefault * .65 + resolveRng.range(style.tempo[0], style.tempo[1]) * .35) *
        ((mood.tempoMultiplier[0] + mood.tempoMultiplier[1]) / 2) *
        scene.tempoMultiplier *
        (0.97 + resolveRng.next() * 0.06),
    ), 40, 260);

  // ---- Generation context ------------------------------------------------
  const ctx: GenContext = {
    orchestration:settings.orchestration,
    style,
    mood,
    scene,
    key,
    scalePcs: scalePitchClasses(key.rootPc, key.mode),
    scaleAbs: scalePitches(key.rootPc, key.mode, 24, 108),
    meter,
    tempo,
    bars,
    intensity: settings.intensity,
    complexity: settings.complexity,
    variation: settings.variation,
    density: clamp(
      style.arrangement.density + mood.densityDelta + mood.arrangementDensityDelta * .25 + (settings.complexity - 0.5) * 0.4 + (scene.intensityBase - 0.5) * 0.15,
      0.15,
      0.95,
    ),
    energy: clamp(
      style.energy.base * 0.5 + mood.energy * 0.25 + scene.intensityBase * 0.35 + (settings.intensity - 0.5) * 0.35,
      0,
      1,
    ),
    rng: deriveStreams(seed),
    sections: [],
    harmony: [],
    loop: { startTick: 0, endTick: 0 },
    totalTicks: 0,
    diatonic: buildDiatonic(key.rootPc, key.mode),
    ppq: PPQ,
  };

  // ---- Structure + harmony ------------------------------------------------
  const plan = planStructure(ctx, form, bars, meter, planSeed);
  ctx.sections = plan.sections;
  ctx.loop = plan.loop;
  ctx.totalTicks = plan.totalTicks;
  const concert = journey ? planJourney(ctx, planSeed) : form === CONCERT ? planConcert(ctx) : undefined;
  ctx.harmony = generateHarmonyTimeline(ctx, constraints?.progressionBySection ?? concert?.slots);
  prepareEnding(ctx);
  if (concert) for (const part of concert.contexts) part.harmony = ctx.harmony;

  // ---- Motifs --------------------------------------------------------------
  const primary =
    constraints?.motifs?.primary ??
    generateMotif(ctx.rng.melody, ctx, {
      bars: 2,
      register: style.register.lead,
      registerDelta: mood.registerDelta,
      density: ctx.density,
      chordBias: tonicDominantBias(ctx),
    });
  primary.name = 'primary';

  const contrastContours = style.melodic.contours.filter((c) => c !== primary.contour);
  const contrast =
    constraints?.motifs?.contrast ??
    generateMotif(ctx.rng.melody, ctx, {
      bars: 2,
      // This is the lead's contrasting theme, not the supporting counter voice.
      register: battleMotion(ctx) ? style.register.lead : [style.register.counter[0], style.register.counter[1]],
      registerDelta: mood.registerDelta,
      density: clamp(ctx.density * 0.85, 0.15, 0.95),
      contour: contrastContours.length > 0 ? resolveRng.pick(contrastContours) : undefined,
      chordBias: tonicDominantBias(ctx),
    });
  contrast.name = 'contrast';

  const motifSnapshots = [motifToSnapshot(primary), motifToSnapshot(contrast)];

  // ---- Per-section parts ----------------------------------------------------
  const parts = emptyParts();
  const tpBar = ticksPerBar(meter);
  const loopFinalBar = Math.round(plan.loop.endTick / tpBar) - 1;
  let prevAccompaniment: AccompanimentKind | '' = '';

  for (const [index, section] of plan.sections.entries()) {
    const local = concert?.contexts[index] ?? ctx;
    const shift = (local.key.rootPc - key.rootPc + 18) % 12 - 6;
    const move = (motif: MotifSpec) => shift ? { ...motif, anchorPitch: motif.anchorPitch + shift } : motif;
    const leadEvents = generateSectionMelody(local, section, move(primary), move(contrast));
    parts.lead.push(...leadEvents);
    parts.bass.push(...generateSectionBass(local, section));

    // Accompaniment kind: pad for calm sections, varied otherwise.
    const kind: AccompanimentKind = concert && [1, 3, 6].includes(index) ? 'arpeggio' : chooseAccompaniment(local, section, prevAccompaniment);
    prevAccompaniment = kind;
    if (kind === 'pad') parts.pad.push(...generateSectionAccompaniment(local, section, 'pad'));
    else parts.harmony.push(...generateSectionAccompaniment(local, section, kind));

    parts.counter.push(...generateCounterMelody(local, section, leadEvents, move(contrast)));

    const skipPerc = section.formRole === 'intro' && !scene.loopOnly && section.intensity < 0.5;
    if (!skipPerc) {
      const pattern=settings.orchestration==='studio'&&battleMotion(ctx)
        ?battleGroove(ctx,section,loopFinalBar,settings.drumRolls)
        :generateDrumEvents(ctx.rng.perc, ctx, section.startBar, section.barCount, section.intensity, {
          isLoopFinalBar: (bar) => bar === loopFinalBar,
          allowFills: section.kind !== 'intro',
        });
      parts.percussion.push(...shapeBattlePart(ctx,section,pattern,'percussion'));
    }
    parts.atmos.push(...generateAtmosDrone(local, section));
  }

  if (style.instruments.timpani) {
    parts.timpani.push(
      ...generateTimpaniEvents(ctx.rng.perc, ctx, plan.sections, key.rootPc, bars),
    );
  }

  // ---- Arrange into tracks ---------------------------------------------------
  scoreScene(ctx, parts);
  if(settings.orchestration==='studio')scoreStudio(ctx,parts);
  if (concert) orchestrateConcert(ctx, parts);
  if (journey) developJourney(ctx, parts, planSeed);
  const tracks = buildTracks(ctx, parts, settings.soundPalette);
  if(settings.orchestration==='studio') studioMix(ctx,tracks,!settings.soundPalette||settings.soundPalette==='style-default');

  if (concert && (!settings.soundPalette || settings.soundPalette === 'style-default')) {
    const lead = tracks.find(t => t.role === 'lead');
    const answer = tracks.find(t => t.role === 'counter');
    if (answer && answer.instrumentId === lead?.instrumentId) {
      answer.instrumentId = lead.instrumentId === 'wood-flute' ? 'viola-section' : 'wood-flute';
      const range = INSTRUMENT_RANGES[answer.instrumentId];
      if (range) for (const note of answer.events) {
        while (note.pitch < range[0]) note.pitch += 12;
        while (note.pitch > range[1]) note.pitch -= 12;
      }
    }
  }

  // ---- Assemble ---------------------------------------------------------------
  const sections: Section[] = plan.sections.map((s) => ({
    id: s.id,
    kind: s.kind,
    label: s.label,
    startBar: s.startBar,
    barCount: s.barCount,
    intensity: s.intensity,
    variant: s.variant,
  }));

  const title = generateTitle(ctx.rng.title, style, mood, scene);
  const comp: Composition = {
    id: `comp-${seed}-${hashString(`${styleId}|${moodId}|${scene.id}|${form}|${key.rootPc}|${key.mode}`).toString(36)}`,
    title,
    meta: {
      settings,
      resolved: {
        styleId,
        moodId,
        sceneId: scene.id,
        key,
        form,
        tempo,
        timeSignature: meter,
        ppq: PPQ,
        seeds: {
          master: seed,
          ...(journey && { journey: planSeed }),
          ...Object.fromEntries(
            Object.keys(deriveStreams(seed)).map((k) => [k, deriveSeed(seed, k)]),
          ),
        },
        soundPalette: settings.soundPalette ?? 'style-default',
      },
      engineVersion: ENGINE_VERSION,
      schemaVersion: PROJECT_SCHEMA_VERSION,
      generatedAt: new Date().toISOString(),
    },
    ppq: PPQ,
    tracks,
    sections,
    harmony: ctx.harmony,
    loop: plan.loop,
    motifs: motifSnapshots,
    totalTicks: plan.totalTicks,
    durationSec: ticksToSeconds(plan.totalTicks, tempo, PPQ),
  };

  directScore(comp);
  if (settings.expressive ?? !!concert) phrasePerformance(comp);
  clampLoopBounds(comp.tracks, comp.loop, comp.totalTicks);
  const validation = validateComposition(comp, INSTRUMENT_RANGES);
  if (!validation.valid) {
    throw new Error(`Composition failed validation: ${validation.issues.filter(i => i.severity === 'error').map((i) => `${i.path}: ${i.message}`).join('; ')}`);
  }
  return comp;
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

function normalizeSettings(options: GenerateOptions): GenerationSettings {
  for (const key of ['intensity', 'complexity', 'variation'] as const) {
    const v = options[key];
    if (v !== undefined && (!Number.isFinite(v) || v < 0 || v > 1)) throw new Error(`${key} must be between 0 and 1`);
  }
  if (options.drumRolls !== undefined && typeof options.drumRolls!=='boolean')throw new Error('Invalid drum roll setting');
  if (options.expressive !== undefined && typeof options.expressive !== 'boolean') throw new Error('Invalid phrasing setting');
  if (options.arc !== undefined && options.arc !== 'surge' && options.arc !== 'resolve') throw new Error('Unknown musical arc');
  if (options.orchestration !== undefined && options.orchestration !== 'studio')throw new Error('Unknown orchestration');
  if (options.seed !== undefined && (!Number.isInteger(options.seed) || options.seed < 0 || options.seed > 4294967295)) throw new Error('seed must be an unsigned 32-bit integer');
  const maximum = options.form === JOURNEY ? 96 : 64;
  if (options.bars !== undefined && (!Number.isInteger(options.bars) || options.bars < 8 || options.bars > maximum))
    throw new Error('bars must be between 8 and ' + maximum);
  if (options.tempo !== undefined && (!Number.isFinite(options.tempo) || options.tempo < 40 || options.tempo > 260)) throw new Error('tempo must be between 40 and 260 BPM');
  if (options.timeSignature && (options.timeSignature.beatUnit !== 4 || ![3, 4].includes(options.timeSignature.beats))) throw new Error('supported meters are 3/4 and 4/4');
  if (options.form && options.form !== 'random' && !FORMS.some(f => f.id === options.form)) throw new Error('unknown form');
  if (options.key && options.key !== 'random' && (!Number.isInteger(options.key.rootPc) || options.key.rootPc < 0 || options.key.rootPc > 11)) throw new Error('key root must be a pitch class');
  return {
    styleId: options.styleId,
    moodId: options.moodId,
    sceneId: options.sceneId,
    tempo: options.tempo,
    timeSignature: options.timeSignature,
    intensity: options.intensity ?? 0.6,
    complexity: options.complexity ?? 0.5,
    variation: options.variation ?? 0.4,
    bars: options.bars ?? 32,
    seed: options.seed ?? Math.floor(Math.random() * 2147483647),
    key: options.key ?? 'random',
    form: options.form ?? 'random',
    soundPalette: options.soundPalette,
    ...(options.expressive !== undefined && { expressive: options.expressive }),
    ...(options.arc && { arc: options.arc }),
    orchestration: options.orchestration,
    drumRolls: options.drumRolls,
    variationOf: options.variationOf,
    variationStrength: options.variationStrength,
  };
}

function normalizeBars(bars: number, minSections: number, maximum: number): number {
  const rounded = Math.round(bars / 4) * 4;
  return clamp(Math.max(minSections * 2, Math.min(maximum, rounded)), 8, maximum);
}

function pickWeightedMood(rng: Rng, style: ReturnType<typeof getStyle>): string {
  return rng.weightedPick(MOODS, MOODS.map((m) => style.moodWeights[m.id] ?? 1)).id;
}

function pickFormRaw(
  style: ReturnType<typeof getStyle>,
  scene: ReturnType<typeof getScene>,
  rng: Rng,
  forced?: string | 'random',
): string {
  if (forced && forced !== 'random') return forced;
  const shared = scene.forms.filter((f) => style.preferredForms.includes(f));
  const pool = shared.length > 0 ? shared : [...new Set([...style.preferredForms, ...scene.forms])];
  return rng.pick(pool);
}

function tonicDominantBias(ctx: GenContext): (barIndex: number) => number[] | null {
  const tonicPcs = ctx.diatonic[0]?.pcs ?? [];
  const dominant = ctx.diatonic.length >= 5 ? ctx.diatonic[4]!.pcs : tonicPcs;
  return (barIndex: number) => (barIndex % 2 === 0 ? tonicPcs : [...new Set([...tonicPcs, ...dominant])]);
}

function chooseAccompaniment(ctx: GenContext, section: GenContext['sections'][number], prevKind: AccompanimentKind | ''): AccompanimentKind {
  if(battleMotion(ctx))return 'ostinato';
  const pool = ctx.style.accompaniment.patterns;
  if (section.formRole === 'intro' || section.formRole === 'outro' || section.intensity < 0.4) {
    return (pool.includes('pad') ? 'pad' : pool[0] ?? 'none') as AccompanimentKind;
  }
  if (ctx.density < 0.3) return 'pad';
  let kind: AccompanimentKind = ctx.rng.accomp.pick(pool);
  if (kind === prevKind && pool.length > 1) {
    const alternatives = pool.filter((k) => k !== kind);
    kind = ctx.rng.accomp.pick(alternatives);
  }
  return kind;
}

function generateTitle(rng: Rng, style: ReturnType<typeof getStyle>, mood: ReturnType<typeof getMood>, scene: ReturnType<typeof getScene>): string {
  const moodAdj: Record<string, string[]> = {
    joyful: ['Sunlit', 'Golden', 'Bright', 'Carefree'],
    peaceful: ['Quiet', 'Gentle', 'Still', 'Tranquil'],
    adventurous: ['Bold', 'Wandering', 'Far-Horizon', 'Open'],
    mysterious: ['Veiled', 'Hidden', 'Shadowed', 'Uncharted'],
    melancholic: ['Fading', 'Lonely', 'Rainwashed', 'Amber'],
    tense: ['Coiled', 'Watchful', 'Braced', 'Narrow'],
    triumphant: ['Rising', 'Victor', 'Glorious', 'Radiant'],
    ominous: ['Dread', 'Ashen', 'Forsaken', 'Hollow'],
  };
  const styleNoun: Record<string, string[]> = {
    'brassbound-expedition': ['Brassline', 'Vanguard', 'Standard'],
    'pocket-pixel': ['Pocket', 'Chiplight', 'Pixelway'],
    'silverlight-reverie': ['Reverie', 'Moonwater', 'Glasswork'],
    'metro-pulse': ['Circuit', 'Neon Rail', 'Pulseway'],
    'ancient-monarch': ['Monarch', 'Throne', 'Basalt'],
    'pastoral-hearth': ['Hearth', 'Meadow', 'Lantern'],
    'tidal-glass': ['Drift', 'Glass', 'Tide'], 'clockwork-waltz': ['Waltz', 'Carillon', 'Pendulum'],
  };
  const sceneNoun: Record<string, string[]> = {
    town: ['Town', 'Village', 'Square'],
    route: ['Route', 'Highway', 'Frontier'],
    dungeon: ['Crypt', 'Depths', 'Halls'],
    battle: ['Encounter', 'Skirmish', 'Stand'],
    boss: ['Titan', 'Siege', 'Crownfall'],
    forest: ['Canopy', 'Glen', 'Treetops'], menu: ['Threshold', 'Compass', 'Gate'],
    victory: ['Salute', 'Triumph', 'Ascent'], defeat: ['Echo', 'Embers', 'Farewell'],
    story: ['Lullaby', 'Tide', 'Memory'],
  };
  const adj = rng.pick(moodAdj[mood.id] ?? ['Wandering']);
  const noun = rng.pick(styleNoun[style.id] ?? ['Theme']);
  const place = rng.pick(sceneNoun[scene.id] ?? ['Unknown']);
  const pattern = rng.int(0, 2);
  if (pattern === 0) return `${adj} ${noun}`;
  if (pattern === 1) return `${noun} of the ${place}`;
  return `${adj} ${place}`;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
