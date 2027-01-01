/**
 * Motif Atlas engine — public API.
 *
 * The composition library is framework-agnostic and runs headlessly in Node
 * (generation, exports, metrics) and in the browser (audio playback,
 * offline rendering). Keep imports to this barrel from application code.
 *
 * Minimal usage:
 *   const comp = generateComposition({ styleId: 'brassbound-expedition',
 *     moodId: 'random', sceneId: 'route', intensity: 0.6, complexity: 0.5,
 *     variation: 0.4, bars: 32, seed: 42819 });
 *   const player = new MusicPlayer();  // studio-facing wrapper (audio/)
 *   await player.load(comp); await player.play();
 */

// ---------------------------------------------------------------------------
// Core
// ---------------------------------------------------------------------------
export { reviewAudio, analyzeStems } from './evaluation/listen';
export { comparePassages } from './evaluation/compare';
export { artisticReview, type ListeningNote } from './evaluation/artistry';
export { proposePassages, revisePassage, revisionIdeas, passageBounds, togglePassageLock,
  type Revision, type RevisionIdea } from './composition/revision';
export { reviewScore } from './evaluation/review';
export { PPQ, ENGINE_VERSION, PROJECT_SCHEMA_VERSION, ROLE_CHANNELS, LAYER_BY_ROLE } from './core/types';
export type {
  Articulation,
  BarRange,
  PassageLock,
  Chord,
  ChordQuality,
  Composition,
  GenerationMeta,
  GenerationSettings,
  HarmonyEvent,
  KeySignature,
  LayerId,
  LoopInfo,
  MotifNote,
  MotifSnapshot,
  NoteEvent,
  Pitch,
  PitchClass,
  ResolvedGeneration,
  Section,
  SectionKind,
  TimeSignature,
  Track,
  TrackRole,
} from './core/types';
export { Rng, createMasterRng, deriveSeed, hashString, mulberry32, randomSeed } from './core/random';
export {
  TICKS_PER_16TH,
  TICKS_PER_8TH,
  TICKS_PER_QUARTER,
  barOfTick,
  barPosition,
  clampDuration,
  formatTick,
  gridSteps,
  quantize,
  secondsToTicks,
  ticksPerBar,
  ticksToSeconds,
} from './core/time';
export { INSTRUMENT_RANGES, validateComposition, validateNoteEvent } from './core/validation';
export type { ValidationIssue, ValidationResult } from './core/validation';

// ---------------------------------------------------------------------------
// Theory
// ---------------------------------------------------------------------------
export { SCALES, SCALE_NAMES, midiName, noteName, pitchClass, scalePitchClasses, scalePitches, snapToScale, transposePc } from './theory/scales';
export { CHORD_QUALITIES, CHORD_QUALITY_NAMES, chordLabel, chordPitchClasses, diatonicChords, romanLabel } from './theory/chords';
export { detectCadence, isDiatonic, makeChord, nonScaleToneCount, pitchConsonance, voiceLeadChord, chordTension } from './theory/harmony';
export { chordPcs, harmonyAt } from './composition/progression';

// ---------------------------------------------------------------------------
// Profiles
// ---------------------------------------------------------------------------
export { INSTRUMENTS, INSTRUMENT_IDS, getInstrument, PERCUSSION_DRUM_IDS } from './profiles/instruments';
export { MOODS, MOOD_IDS, getMood } from './profiles/moods';
export { PALETTE_IDS, SOUND_PALETTES, getPalette } from './profiles/palettes';
export { SCENES, SCENE_IDS, getScene } from './profiles/scenes';
export { STYLES, STYLE_IDS, getStyle, randomStyleId } from './profiles/styles';
export { validateMoodProfile, validateStyleProfile } from './profiles/validate';
export { DIRECTION_PRESETS } from './profiles/reference-styles';
export type {
  AccompanimentKind,
  BassArchetype,
  DrumPattern,
  InstrumentDef,
  MoodProfile,
  ProgressionSlot,
  ProgressionTemplate,
  SceneProfile,
  SoundPalette,
  StyleHarmonic,
  StyleMelodic,
  StylePercussion,
  StyleProfile,
} from './profiles/types';

// ---------------------------------------------------------------------------
// Composition
// ---------------------------------------------------------------------------
export { generateComposition, type CompositionConstraints, type GenerateOptions } from './composition/composer';
export { createVariation, extractProgression, type VariationOptions } from './composition/variations';
export {
  augmentMotif,
  cadentialMotif,
  diminishMotif,
  expandMotif,
  fragmentMotif,
  generateMotif,
  invertMotif,
  motifFromSnapshot,
  motifToSnapshot,
  ornamentMotif,
  registerShiftMotif,
  rhythmicVariationMotif,
  sequenceMotif,
  transposeMotif,
  type MotifSpec,
} from './composition/motifs';
export { isSting } from './composition/scoring';
export { captureTheme, isThemeTrack } from './composition/theme';
export { CUE_RECIPES, cueSettings, composeCue, editNote } from './composition/cues';
export { FORMS, planStructure, pickForm } from './composition/structure';

// ---------------------------------------------------------------------------
// Arrangement
// ---------------------------------------------------------------------------
export { buildTracks, clampLoopBounds, type ArrangedParts } from './arrangement/arranger';

// ---------------------------------------------------------------------------
// Adaptive
// ---------------------------------------------------------------------------
export { MusicDirector, type Cue, type DirectorEvent, type DirectorState, type GameEvent } from './adaptive/director';
export { cuesCompatible, nextBoundaryTick, type TransitionBoundary, type TransitionPlan, type TransitionType } from './adaptive/transitions';
export { buildDemoScenario, DEMO_LAYERS, type DemoScenario } from './adaptive/demo';

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------
export { exportMidi, midiRoutes, parseMidi, type MidiParseResult } from './export/midi';
export { decodeWav, encodeVorbis, robloxCheck, MAX_WAV_BYTES } from './export/media';
export { defaultEdit, editSchema, levels, measure, processAudio, mixAudio, trimBounds, outputRates, type AudioEdit, type AudioStats } from './audio/pcm';
export * from './sfx';
export { encodeWav, checkAudio, type RenderedAudio } from './export/wav';
export { migrateProject, parseProject, serializeComposition, validateProjectFile, type ProjectFile, type ProjectParseResult } from './export/project';

// ---------------------------------------------------------------------------
// Audio (browser)
// ---------------------------------------------------------------------------
export { AudioEngine, createMixGraph, type MixGraph, type TrackChannel } from './audio/engine';
export { Transport, type TransportState } from './audio/transport';
export { INSTRUMENT_BUILDERS, getInstrumentBuilder, type VoiceFn } from './audio/instruments';
export { renderComposition, renderCompositionToWav, renderStems, layerGains, type Stem, type StemId, type Intensity, type RenderOptions } from './audio/renderer';

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------
export {
  checkCompositionInvariants,
  compareCompositions,
  computeMetrics,
  type CompositionMetrics,
} from './evaluation/metrics';
export { generateSamples, runGenerationMatrix, SAMPLE_MATRIX, type MatrixEntry, type MatrixReport, type MatrixOptions } from './evaluation/matrix';

// ---------------------------------------------------------------------------
// Studio-facing player (thin wrapper over engine + transport; UI convenience)
// ---------------------------------------------------------------------------
export { MusicPlayer } from './player';

export { AdaptiveSession } from './adaptive/session';

export { parseSoundFont, sampleVoice, type SoundFontBank, type SampleVoice } from './audio/sampler';
export { renderSession, programFor, type SessionMix, type BattlePhase } from './audio/session';
export { performBattle } from './composition/performance';
export { master, profile } from './audio/master';
