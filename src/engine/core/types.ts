/**
 * Motif Atlas — canonical symbolic music types.
 *
 * All musical time is represented as integer MIDI ticks with an explicit
 * pulses-per-quarter-note (PPQ) value. No floating-point timing accumulates
 * anywhere in the symbolic layer.
 */

export const PPQ = 480;
export const ENGINE_VERSION = '2.1.0';
export const PROJECT_SCHEMA_VERSION = 1;

/** MIDI pitch 0..127. */
export type Pitch = number;
export type PitchClass = number; // 0..11

export type Articulation = 'normal' | 'legato' | 'staccato' | 'accent' | 'tenuto';

export interface NoteEvent {
  id: string;
  pitch: Pitch;
  /** Integer tick offset from composition start. */
  start: number;
  /** Integer tick duration; always > 0. */
  duration: number;
  /** 1..127 */
  velocity: number;
  articulation: Articulation;
  /** Provenance: motif id, pattern name, or section label. */
  label?: string;
}

export type TrackRole =
  | 'lead'
  | 'counter'
  | 'harmony'
  | 'bass'
  | 'pad'
  | 'percussion'
  | 'atmos';

/** Adaptive layer identifiers used by vertical layering. */
export type LayerId =
  | 'percussion'
  | 'bass'
  | 'harmony'
  | 'pad'
  | 'counter'
  | 'lead'
  | 'atmos';

export interface Track {
  /** Optional zero-based GM preset for sampled playback and MIDI. */
  sampleProgram?: number;
  id: string;
  name: string;
  role: TrackRole;
  instrumentId: string;
  /** MIDI channel 0..15. Percussion uses 9. */
  channel: number;
  events: NoteEvent[];
  /** Linear gain 0..1. */
  volume: number;
  /** Stereo placement -1..1. */
  pan: number;
  layerId: LayerId;
}

export type ChordQuality =
  | 'maj'
  | 'min'
  | 'dim'
  | 'aug'
  | 'sus2'
  | 'sus4'
  | 'maj7'
  | 'min7'
  | 'dom7'
  | 'min7b5'
  | 'add9'
  | 'maj9'
  | 'min9'
  | 'dom9';

export interface Chord {
  rootPc: PitchClass;
  quality: ChordQuality;
  /** Display label, e.g. "Cm7". */
  label: string;
  /** Absolute MIDI voicing chosen by voice leading (3..5 notes). */
  tones: Pitch[];
  /** Bass pitch class (supports inversions / slash chords). */
  bassPc: PitchClass;
}

export interface HarmonyEvent {
  start: number;
  duration: number;
  chord: Chord;
  sectionId: string;
}

export type SectionKind = 'intro' | 'A' | 'A2' | 'B' | 'C' | 'outro';

export interface Section {
  id: string;
  kind: SectionKind;
  label: string;
  startBar: number;
  barCount: number;
  /** 0..1 arrangement intensity for this section. */
  intensity: number;
  /** e.g. 'statement' | 'development' | 'climax' | 'resolution' */
  variant: string;
}

export interface LoopInfo {
  startTick: number;
  endTick: number;
  /** If set, ticks before this play once (intro). */
  introEndTick?: number;
  /** If set, standalone outro begins here (non-looping exports). */
  outroStartTick?: number;
}

/** Relative motif representation used for tracing and adaptive reuse. */
export interface MotifNote {
  pitchOffset: number; // semitones from motif anchor
  start: number; // ticks from motif start
  duration: number;
}

export interface MotifSnapshot {
  id: string;
  name: string;
  anchorPitch: Pitch;
  notes: MotifNote[];
  transformations: string[];
}

export interface TimeSignature {
  beats: number;
  beatUnit: number;
}

export interface KeySignature {
  rootPc: PitchClass;
  /** Scale name from SCALES, e.g. 'major', 'minor', 'dorian'. */
  mode: string;
}

export interface GenerationSettings {
  styleId: string | 'random';
  moodId: string | 'random';
  sceneId: string;
  /** Tempo override in BPM; when omitted the profile distribution picks. */
  tempo?: number;
  /** Explicit supported meter, also preserved by theme variations. */
  timeSignature?: TimeSignature;
  /** 0..1 */
  intensity: number;
  /** 0..1 */
  complexity: number;
  /** 0..1 */
  variation: number;
  bars: number;
  seed: number;
  key?: KeySignature | 'random';
  form?: string | 'random';
  /** Sound palette used for arrangement; composition stays palette-independent. */
  /** Omitted on recovered generation recipes. Stored scores retain their own mix. */
  orchestration?: 'studio';
  /** Optional expressive arrangement applied during generation. */
  arc?: 'surge' | 'resolve';
  /** Bake coordinated phrasing into the written events. Defaults on for Concert. */
  expressive?: boolean;
  /** Roll into the next battle phrase. Quiet tom turns are the fallback. */
  drumRolls?: boolean;
  soundPalette?: string;
  /** Present on variations: id of the source composition. */
  variationOf?: string;
  /** 0..1 how strongly a variation diverges from its source. */
  variationStrength?: number;
}

export interface ResolvedGeneration {
  styleId: string;
  moodId: string;
  sceneId: string;
  key: KeySignature;
  form: string;
  tempo: number;
  timeSignature: TimeSignature;
  ppq: number;
  seeds: Record<string, number>;
  soundPalette: string;
}

export interface GenerationMeta {
  settings: GenerationSettings;
  resolved: ResolvedGeneration;
  engineVersion: string;
  schemaVersion: number;
  generatedAt: string;
}

export interface BarRange { first: number; last: number }
export interface PassageLock extends BarRange { trackId?: string }

export interface Composition {
  /** Edits belong to this score. Whole-score generation creates a separate take. */
  workshop?: { locks: PassageLock[]; decisions: string[] };
  id: string;
  title: string;
  meta: GenerationMeta;
  ppq: number;
  tracks: Track[];
  sections: Section[];
  harmony: HarmonyEvent[];
  loop: LoopInfo;
  motifs: MotifSnapshot[];
  totalTicks: number;
  /** Symbolic duration in seconds at final tempo (excludes release tails). */
  durationSec: number;
}

export const ROLE_CHANNELS: Record<TrackRole, number> = {
  lead: 0,
  counter: 1,
  harmony: 2,
  bass: 3,
  pad: 4,
  atmos: 5,
  percussion: 9,
};

export const LAYER_BY_ROLE: Record<TrackRole, LayerId> = {
  lead: 'lead',
  counter: 'counter',
  harmony: 'harmony',
  bass: 'bass',
  pad: 'pad',
  atmos: 'atmos',
  percussion: 'percussion',
};
