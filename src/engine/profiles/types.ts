import type { ChordQuality, PitchClass, TimeSignature, TrackRole } from '../core/types';

/**
 * Style, mood, scene, and palette profile shapes. Profiles are data-driven:
 * the composer pipeline reads them; adding a style means adding a profile
 * (plus optional reusable pattern implementations) — never a new composer.
 */

export interface RhythmStep {
  /** 16th-step indices within one bar (0..15 for 4/4 grid). */
  steps: number[];
  weight: number;
}

export interface StyleMelodic {
  /** Optional multi-cell phrase grammar; absent retains classic behavior. */
  phraseDesign?: 'period' | 'sentence';
  /** Relative weights for stepwise vs leap motion. */
  stepWeight: number;
  leapWeight: number;
  maxLeap: number;
  contours: ('ascending' | 'descending' | 'arch' | 'wave' | 'static')[];
  repeatedNoteBias: number; // 0..1
  phraseLengthBars: [number, number];
  ornamentDensity: number; // 0..1
  endings: ('resolve' | 'sustain' | 'leap')[];
  /** 0..1 likelihood of off-beat placement. */
  syncopation: number;
  /** Lead rhythm vocabulary as 16th-step grids within one bar. */
  leadRhythms: { steps: number[]; weight: number }[];
}

export interface ProgressionSlot {
  /** 1-based scale degree; negative = borrowed/chromatic degree marker. */
  degree: number;
  /** Explicit root pitch class override for borrowed harmony. */
  rootPc?: PitchClass;
  quality?: ChordQuality;
  seventh?: boolean;
  /** Bars this chord sustains (default 1). */
  bars?: number;
}

export interface ProgressionTemplate {
  id: string;
  label: string;
  slots: ProgressionSlot[];
  weight: number;
  /** Prefer at section endings. */
  cadential?: boolean;
}

export interface StyleHarmonic {
  /** Plan half/closed cadences on the phrase grid and preserve A returns. */
  phraseCadences?: boolean;
  progressionTemplates: ProgressionTemplate[];
  /** Bars per chord change (1 = every bar, 2 = every other bar). */
  harmonicRhythmBars: number;
  /** 0..1 likelihood of 7th/extended colors. */
  richness: number;
  /** 0..1 likelihood of borrowed/secondary dominants. */
  surprise: number;
  /** 0..1 strength of section-ending cadences. */
  cadenceStrength: number;
  /**
   * Borrowed harmony pool: rootOffset is semitones from the tonic
   * (negative allowed, e.g. -1 = flat-VII), quality is the chord color.
   */
  borrowedColors: { rootOffset: number; quality: ChordQuality }[];
}

export type BassArchetype =
  | 'root-fifth'
  | 'walking'
  | 'arpeggio'
  | 'driving'
  | 'syncopated'
  | 'sustained'
  | 'ostinato';

export type AccompanimentKind = 'arpeggio' | 'stabs' | 'pad' | 'ostinato' | 'block-chords' | 'none';

export interface DrumPattern {
  id: string;
  label: string;
  /** Grid resolution in steps per bar (16 = 16th notes in 4/4). */
  steps: number;
  kick: number[];
  snare: number[];
  hat: number[];
  openHat: number[];
  clap: number[];
  tom: number[];
  crash: number[];
  ride: number[];
  shaker: number[];
}

export interface StylePercussion {
  kit: 'retro' | 'electronic' | 'orchestral' | 'minimal';
  patterns: DrumPattern[];
  fillDensity: number; // 0..1
  /** Extra drum voice ids this style favors (e.g. ['tom','ride']). */
  favoredVoices: string[];
}

export interface StyleProfile {
  id: string;
  name: string;
  tagline: string;
  description: string;
  era: string;
  tempo: [number, number];
  tempoDefault: number;
  meters: TimeSignature[];
  preferredForms: string[];
  scalePreferences: { mode: string; weight: number }[];
  register: {
    lead: [number, number];
    counter: [number, number];
    /** Optional accompaniment register; preserves legacy voicing when absent. */
    harmony?: [number, number];
    pad: [number, number];
    bass: [number, number];
  };
  melodic: StyleMelodic;
  harmonic: StyleHarmonic;
  bass: {
    archetypes: BassArchetype[];
    activity: number; // 0..1
    range: [number, number];
  };
  accompaniment: {
    patterns: AccompanimentKind[];
    density: number; // 0..1
  };
  percussion: StylePercussion;
  arrangement: {
    /** Optional battle grammar: continuous pursuit or heavier siege accents.
     * Active in battle/boss scenes; other scenes keep ordinary phrasing. */
    battleMotion?: 'pursuit' | 'siege';
    defaultLayers: string[];
    density: number; // 0..1
    texture: 'homophonic' | 'polyphonic' | 'sparse';
    climaxLayering: boolean;
  };
  articulation: {
    leadLegato: number; // 0..1
    staccatoBias: number; // 0..1
    dynamicsRange: number; // 0..1 velocity swing
  };
  energy: { base: number; climaxBoost: number };
  /** Style–mood compatibility weights (random mood uses these). */
  moodWeights: Partial<Record<string, number>>;
  /** Style–scene compatibility weights. */
  sceneWeights: Partial<Record<string, number>>;
  instruments: {
    lead: string[];
    counter: string[];
    harmony: string[];
    bass: string[];
    pad: string[];
    percussion: string;
    atmos?: string[];
    timpani?: boolean;
  };
}

export interface MoodProfile {
  id: string;
  name: string;
  description: string;
  color: string;
  /** Multiplier weights per scale name. */
  modeWeights: Partial<Record<string, number>>;
  /** Tempo multiplier range applied over style tempo. */
  tempoMultiplier: [number, number];
  /** Additive density delta -0.5..0.5. */
  densityDelta: number;
  /** Semitone register shift for the lead. */
  registerDelta: number;
  /** 0..1 allowed non-chord tones and borrowed harmony. */
  dissonance: number;
  /** 0..1 harmonic surprise (borrowed chords, secondary dominants). */
  harmonicSurprise: number;
  /** Bars added to/subtracted from phrase length. */
  phraseLengthDelta: number;
  /** Harmonic rhythm adjustment in bars per chord (may be fractional). */
  harmonicRhythmDelta: number;
  dynamics: { lead: number; bass: number; pad: number; percussion: number };
  articulation: { legato: number; staccato: number };
  /** 0..1 target energy influencing arrangement density. */
  energy: number;
  arrangementDensityDelta: number;
  instrumentHints: string[];
  /** Secondary emotional development inside the piece. */
  development: 'static' | 'rising' | 'falling' | 'arc';
}

export interface SceneProfile {
  id: string;
  name: string;
  description: string;
  forms: string[];
  /** 0..1 baseline arrangement intensity. */
  intensityBase: number;
  /** Tempo multiplier. */
  tempoMultiplier: number;
  layers: string[];
  /** Battle/boss scenes loop the whole piece. */
  loopOnly: boolean;
  energyCurve: 'flat' | 'build' | 'arc';
}

export interface InstrumentDef {
  id: string;
  name: string;
  family: 'brass' | 'keys' | 'pluck' | 'pad' | 'percussion' | 'synth' | 'bell';
  range: [number, number];
  polyphony: number;
  paletteHint: 'chip' | 'analog' | 'orchestral' | 'electronic' | 'acoustic';
  description: string;
}

export interface SoundPalette {
  id: string;
  name: string;
  description: string;
  /** Role → preferred instrument id (falls back to style defaults). */
  mapping: Partial<Record<TrackRole, string>>;
}
