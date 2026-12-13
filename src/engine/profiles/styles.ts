import type { StyleProfile } from './types';
import { createReferenceStyles } from './reference-styles';

/**
 * Style profiles. A style controls tempo distribution, melodic contour and
 * interval preferences, rhythmic vocabulary, syncopation, density, harmony,
 * bass archetypes, percussion, register, articulation, phrasing, arrangement
 * density, texture, and mood compatibility. Styles share one composition
 * pipeline — nothing here is a separate composer.
 */

const M4 = { beats: 4, beatUnit: 4 } as const;
const M3 = { beats: 3, beatUnit: 4 } as const;

export const STYLES: StyleProfile[] = [
  {
    id: 'brassbound-expedition',
    name: 'Brassbound Expedition',
    tagline: 'Heroic brass over driving bass',
    description:
      'Expressive brass leads and rising figures over active basslines and punchy handheld percussion.',
    era: 'Handheld exploration',
    tempo: [112, 150],
    tempoDefault: 132,
    meters: [M4],
    preferredForms: ['A-A2-B-A', 'A-B-A-C'],
    scalePreferences: [
      { mode: 'major', weight: 4 },
      { mode: 'lydian', weight: 2 },
      { mode: 'mixolydian', weight: 1.5 },
      { mode: 'dorian', weight: 1 },
    ],
    register: { lead: [60, 79], counter: [55, 74], pad: [48, 72], bass: [36, 52] },
    melodic: {
      stepWeight: 3,
      leapWeight: 2,
      maxLeap: 9,
      contours: ['arch', 'wave', 'ascending'],
      repeatedNoteBias: 0.15,
      phraseLengthBars: [2, 2],
      ornamentDensity: 0.25,
      endings: ['resolve', 'resolve', 'leap'],
      syncopation: 0.25,
      leadRhythms: [
        { steps: [0, 4, 6, 8, 12], weight: 3 },
        { steps: [0, 4, 8, 12], weight: 2 },
        { steps: [0, 3, 6, 8, 11, 14], weight: 2 },
        { steps: [0, 2, 4, 8, 10, 12], weight: 1.5 },
      ],
    },
    harmonic: {
      progressionTemplates: [
        { id: 'anthem', label: 'I–V–vi–IV', slots: [{ degree: 1 }, { degree: 5 }, { degree: 6 }, { degree: 4 }], weight: 3 },
        { id: 'round', label: 'I–vi–ii–V', slots: [{ degree: 1 }, { degree: 6 }, { degree: 2 }, { degree: 5 }], weight: 2 },
        { id: 'lift', label: 'IV–V–I–vi', slots: [{ degree: 4 }, { degree: 5 }, { degree: 1 }, { degree: 6 }], weight: 2 },
        { id: 'epic8', label: 'I–V–vi–iii–IV–I–IV–V', slots: [{ degree: 1 }, { degree: 5 }, { degree: 6 }, { degree: 3 }, { degree: 4 }, { degree: 1 }, { degree: 4 }, { degree: 5 }], weight: 1.5 },
        { id: 'hero', label: 'I–IV–V–I', slots: [{ degree: 1 }, { degree: 4 }, { degree: 5 }, { degree: 1 }], weight: 2 },
        { id: 'question', label: 'vi–IV–I–V', slots: [{ degree: 6 }, { degree: 4 }, { degree: 1 }, { degree: 5 }], weight: 1 },
      ],
      harmonicRhythmBars: 1,
      richness: 0.35,
      surprise: 0.2,
      cadenceStrength: 0.85,
      borrowedColors: [
        { rootOffset: 5, quality: 'min' },
        { rootOffset: -1, quality: 'maj' },
      ],
    },
    bass: { archetypes: ['root-fifth', 'driving', 'walking'], activity: 0.75, range: [36, 52] },
    accompaniment: { patterns: ['arpeggio', 'stabs'], density: 0.55 },
    percussion: {
      kit: 'retro',
      patterns: [
        {
          id: 'expedition-standard', label: 'Driving 8ths', steps: 16,
          kick: [0, 8], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], openHat: [14], clap: [], tom: [], crash: [0], ride: [], shaker: [],
        },
        {
          id: 'expedition-intense', label: 'Four-on-floor', steps: 16,
          kick: [0, 4, 8, 12], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], openHat: [6, 14], clap: [4, 12], tom: [], crash: [0], ride: [0, 4, 8, 12], shaker: [],
        },
        {
          id: 'expedition-calm', label: 'Half-time', steps: 16,
          kick: [0], snare: [8], hat: [0, 4, 8, 12], openHat: [], clap: [], tom: [], crash: [0], ride: [0, 4, 8, 12], shaker: [2, 6, 10, 14],
        },
      ],
      fillDensity: 0.35,
      favoredVoices: ['crash', 'ride', 'open-hat'],
    },
    arrangement: {
      defaultLayers: ['percussion', 'bass', 'harmony', 'lead', 'counter', 'pad'],
      density: 0.65,
      texture: 'homophonic',
      climaxLayering: true,
    },
    articulation: { leadLegato: 0.35, staccatoBias: 0.4, dynamicsRange: 0.3 },
    energy: { base: 0.7, climaxBoost: 0.35 },
    moodWeights: { adventurous: 3, joyful: 2.5, triumphant: 2.5, tense: 1.2, mysterious: 1, peaceful: 0.6, melancholic: 0.9, ominous: 0.6 },
    sceneWeights: { route: 3, battle: 2, town: 1.5, dungeon: 1, boss: 1.2 },
    instruments: {
      lead: ['brass-lead', 'french-horn'],
      counter: ['triangle-lead', 'pulse-lead'],
      harmony: ['electric-piano', 'piano'],
      bass: ['pluck-bass'],
      pad: ['string-pad', 'analog-pad'],
      percussion: 'perc-kit',
      atmos: ['analog-pad'],
    },
  },

  {
    id: 'pocket-pixel',
    name: 'Pocket Pixel',
    tagline: 'Chiptune hooks, compact arrangements',
    description:
      'Nostalgic handheld sound: pulse and triangle leads, plucked electronic bass, short recognizable motifs, lively accompaniment.',
    era: '8/16-bit handheld',
    tempo: [104, 168],
    tempoDefault: 140,
    meters: [M4],
    preferredForms: ['A-A2-B-A', 'A-B-A-C'],
    scalePreferences: [
      { mode: 'major', weight: 3 },
      { mode: 'pentatonicMajor', weight: 2 },
      { mode: 'mixolydian', weight: 2 },
      { mode: 'dorian', weight: 1.5 },
      { mode: 'minor', weight: 1.5 },
    ],
    register: { lead: [67, 88], counter: [62, 84], pad: [55, 79], bass: [36, 48] },
    melodic: {
      stepWeight: 3,
      leapWeight: 1.5,
      maxLeap: 7,
      contours: ['arch', 'wave', 'static'],
      repeatedNoteBias: 0.35,
      phraseLengthBars: [2, 2],
      ornamentDensity: 0.2,
      endings: ['resolve', 'leap'],
      syncopation: 0.45,
      leadRhythms: [
        { steps: [0, 2, 4, 6, 8, 10, 12, 14], weight: 2 },
        { steps: [0, 3, 4, 6, 8, 11, 12, 14], weight: 3 },
        { steps: [0, 4, 6, 8, 12, 14], weight: 2 },
        { steps: [0, 2, 3, 4, 8, 10, 11, 12], weight: 1 },
      ],
    },
    harmonic: {
      progressionTemplates: [
        { id: 'pixel-pop', label: 'I–V–vi–IV', slots: [{ degree: 1 }, { degree: 5 }, { degree: 6 }, { degree: 4 }], weight: 3 },
        { id: '50s', label: 'I–vi–IV–V', slots: [{ degree: 1 }, { degree: 6 }, { degree: 4 }, { degree: 5 }], weight: 2 },
        { id: 'folk', label: 'I–IV–V–I', slots: [{ degree: 1 }, { degree: 4 }, { degree: 5 }, { degree: 1 }], weight: 2 },
        { id: 'loop', label: 'vi–IV–I–V', slots: [{ degree: 6 }, { degree: 4 }, { degree: 1 }, { degree: 5 }], weight: 1.5 },
        { id: 'epic8', label: 'I–V–vi–iii–IV–I–IV–V', slots: [{ degree: 1 }, { degree: 5 }, { degree: 6 }, { degree: 3 }, { degree: 4 }, { degree: 1 }, { degree: 4 }, { degree: 5 }], weight: 1 },
      ],
      harmonicRhythmBars: 1,
      richness: 0.15,
      surprise: 0.1,
      cadenceStrength: 0.7,
      borrowedColors: [
        { rootOffset: -1, quality: 'maj' },
        { rootOffset: -4, quality: 'maj' },
      ],
    },
    bass: { archetypes: ['driving', 'root-fifth', 'arpeggio'], activity: 0.85, range: [36, 50] },
    accompaniment: { patterns: ['arpeggio', 'stabs'], density: 0.6 },
    percussion: {
      kit: 'retro',
      patterns: [
        {
          id: 'pixel-standard', label: 'Chip groove', steps: 16,
          kick: [0, 8], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], openHat: [14], clap: [], tom: [], crash: [0], ride: [], shaker: [2, 6, 10, 14],
        },
        {
          id: 'pixel-intense', label: '16th push', steps: 16,
          kick: [0, 4, 8, 12], snare: [4, 12], hat: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], openHat: [7, 15], clap: [12], tom: [6, 14], crash: [0], ride: [], shaker: [],
        },
        {
          id: 'pixel-calm', label: 'Sparse', steps: 16,
          kick: [0], snare: [8], hat: [0, 4, 8, 12], openHat: [], clap: [], tom: [], crash: [0], ride: [], shaker: [4, 12],
        },
      ],
      fillDensity: 0.4,
      favoredVoices: ['crash', 'open-hat', 'shaker'],
    },
    arrangement: {
      defaultLayers: ['percussion', 'bass', 'harmony', 'counter', 'lead'],
      density: 0.6,
      texture: 'homophonic',
      climaxLayering: true,
    },
    articulation: { leadLegato: 0.1, staccatoBias: 0.6, dynamicsRange: 0.2 },
    energy: { base: 0.75, climaxBoost: 0.3 },
    moodWeights: { joyful: 3, adventurous: 2.5, peaceful: 1.5, triumphant: 2, mysterious: 1, tense: 0.8, melancholic: 0.7, ominous: 0.4 },
    sceneWeights: { town: 3, route: 2.5, battle: 2, boss: 1.5, dungeon: 1 },
    instruments: {
      lead: ['pulse-lead', 'triangle-lead'],
      counter: ['triangle-lead', 'pulse-lead'],
      harmony: ['pulse-lead', 'triangle-lead'],
      bass: ['pluck-bass'],
      pad: ['analog-pad'],
      percussion: 'perc-kit',
      atmos: ['analog-pad'],
    },
  },

  {
    id: 'silverlight-reverie',
    name: 'Silverlight Reverie',
    tagline: 'Piano-led atmospheric warmth',
    description:
      'Long piano phrases, music-box textures and soft pads over extended chords.',
    era: 'Atmospheric handheld',
    tempo: [66, 108],
    tempoDefault: 84,
    meters: [{ ...M4 }, { ...M3 }],
    preferredForms: ['A-B-A-C', 'A-A2-B-A', 'Intro-A-B-A2'],
    scalePreferences: [
      { mode: 'major', weight: 2.5 },
      { mode: 'dorian', weight: 2 },
      { mode: 'aeolian', weight: 2 },
      { mode: 'lydian', weight: 1.5 },
      { mode: 'pentatonicMajor', weight: 1.5 },
      { mode: 'harmonicMinor', weight: 1 },
    ],
    register: { lead: [60, 79], counter: [64, 84], pad: [45, 72], bass: [33, 48] },
    melodic: {
      stepWeight: 4,
      leapWeight: 1.5,
      maxLeap: 8,
      contours: ['arch', 'wave', 'descending'],
      repeatedNoteBias: 0.2,
      phraseLengthBars: [3, 4],
      ornamentDensity: 0.35,
      endings: ['resolve', 'sustain'],
      syncopation: 0.15,
      leadRhythms: [
        { steps: [0, 6, 8, 14], weight: 2 },
        { steps: [0, 4, 10, 12], weight: 2 },
        { steps: [0, 3, 8, 12], weight: 1.5 },
        { steps: [0, 2, 4, 8, 10, 12], weight: 1 },
      ],
    },
    harmonic: {
      progressionTemplates: [
        { id: 'reverie1', label: 'I–iii–vi–IV', slots: [{ degree: 1 }, { degree: 3 }, { degree: 6 }, { degree: 4 }], weight: 2.5 },
        { id: 'reverie2', label: 'I–vi–ii–V', slots: [{ degree: 1 }, { degree: 6 }, { degree: 2 }, { degree: 5 }], weight: 2 },
        { id: 'reverie3', label: 'ii–V–I–vi', slots: [{ degree: 2 }, { degree: 5 }, { degree: 1 }, { degree: 6 }], weight: 1.5 },
        { id: 'reverie4', label: 'I–IV–vi–V', slots: [{ degree: 1 }, { degree: 4 }, { degree: 6 }, { degree: 5 }], weight: 1.5 },
        { id: 'reverie5', label: 'I–V–vi–IV', slots: [{ degree: 1 }, { degree: 5 }, { degree: 6 }, { degree: 4 }], weight: 1 },
      ],
      harmonicRhythmBars: 2,
      richness: 0.7,
      surprise: 0.35,
      cadenceStrength: 0.7,
      borrowedColors: [
        { rootOffset: 5, quality: 'min' },
        { rootOffset: 8, quality: 'min' },
        { rootOffset: -1, quality: 'maj' },
      ],
    },
    bass: { archetypes: ['sustained', 'arpeggio', 'root-fifth'], activity: 0.35, range: [33, 48] },
    accompaniment: { patterns: ['pad', 'arpeggio', 'block-chords'], density: 0.45 },
    percussion: {
      kit: 'minimal',
      patterns: [
        {
          id: 'reverie-standard', label: 'Brush groove', steps: 16,
          kick: [0, 8], snare: [4, 12], hat: [0, 4, 8, 12], openHat: [], clap: [], tom: [], crash: [], ride: [0, 4, 8, 12], shaker: [2, 6, 10, 14],
        },
        {
          id: 'reverie-intense', label: 'Soft push', steps: 16,
          kick: [0, 8], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], openHat: [14], clap: [], tom: [], crash: [0], ride: [0, 4, 8, 12], shaker: [],
        },
        {
          id: 'reverie-calm', label: 'Ride only', steps: 16,
          kick: [0], snare: [], hat: [8], openHat: [], clap: [], tom: [], crash: [], ride: [0, 4, 8, 12], shaker: [2, 6, 10, 14],
        },
      ],
      fillDensity: 0.1,
      favoredVoices: ['ride', 'shaker', 'open-hat'],
    },
    arrangement: {
      defaultLayers: ['pad', 'harmony', 'bass', 'lead', 'counter'],
      density: 0.5,
      texture: 'polyphonic',
      climaxLayering: true,
    },
    articulation: { leadLegato: 0.7, staccatoBias: 0.1, dynamicsRange: 0.45 },
    energy: { base: 0.35, climaxBoost: 0.45 },
    moodWeights: { peaceful: 3, melancholic: 2.5, mysterious: 2, joyful: 1.2, tense: 1, triumphant: 1, adventurous: 0.8, ominous: 1 },
    sceneWeights: { town: 2.5, route: 2, dungeon: 2.5, battle: 0.5, boss: 0.3 },
    instruments: {
      lead: ['piano', 'electric-piano'],
      counter: ['music-box', 'electric-piano'],
      harmony: ['piano', 'electric-piano'],
      bass: ['piano', 'analog-pad'],
      pad: ['analog-pad', 'string-pad'],
      percussion: 'perc-kit',
      atmos: ['analog-pad'],
    },
  },

  {
    id: 'metro-pulse',
    name: 'Metro Pulse',
    tagline: 'Syncopated electronic RPG',
    description:
      'Modernized retro electronics: syncopated funk bass, layered rhythmic patterns, electronic leads with piano and synth-brass accents. Calm and intense variants differ sharply.',
    era: 'Modern retro',
    tempo: [100, 140],
    tempoDefault: 122,
    meters: [M4],
    preferredForms: ['A-B-A-C', 'A-A2-B-A'],
    scalePreferences: [
      { mode: 'minor', weight: 3 },
      { mode: 'dorian', weight: 2 },
      { mode: 'blues', weight: 1.5 },
      { mode: 'pentatonicMinor', weight: 1.5 },
      { mode: 'phrygian', weight: 1 },
      { mode: 'harmonicMinor', weight: 1 },
    ],
    register: { lead: [62, 81], counter: [58, 79], pad: [48, 72], bass: [33, 48] },
    melodic: {
      stepWeight: 2,
      leapWeight: 2.5,
      maxLeap: 10,
      contours: ['wave', 'static', 'ascending'],
      repeatedNoteBias: 0.25,
      phraseLengthBars: [2, 2],
      ornamentDensity: 0.2,
      endings: ['resolve', 'leap'],
      syncopation: 0.6,
      leadRhythms: [
        { steps: [0, 3, 6, 10, 12], weight: 3 },
        { steps: [0, 2, 7, 8, 11, 14], weight: 2.5 },
        { steps: [0, 6, 8, 14], weight: 2 },
        { steps: [2, 4, 7, 10, 12], weight: 1.5 },
      ],
    },
    harmonic: {
      progressionTemplates: [
        { id: 'metro1', label: 'i–v–VI–IV', slots: [{ degree: 1 }, { degree: 5 }, { degree: 6 }, { degree: 4 }], weight: 2 },
        { id: 'metro2', label: 'ii–V–i–VI', slots: [{ degree: 2 }, { degree: 5 }, { degree: 1 }, { degree: 6 }], weight: 2 },
        { id: 'metro3', label: 'i–III–VI–IV', slots: [{ degree: 1 }, { degree: 3 }, { degree: 6 }, { degree: 4 }], weight: 1.5 },
        { id: 'metro4', label: 'i–iv–v–i', slots: [{ degree: 1 }, { degree: 4 }, { degree: 5 }, { degree: 1 }], weight: 1.5 },
        { id: 'metro5', label: 'VI–iv–i–v', slots: [{ degree: 6 }, { degree: 4 }, { degree: 1 }, { degree: 5 }], weight: 1 },
      ],
      harmonicRhythmBars: 1,
      richness: 0.5,
      surprise: 0.4,
      cadenceStrength: 0.55,
      borrowedColors: [
        { rootOffset: -1, quality: 'maj' },
        { rootOffset: 1, quality: 'maj' },
        { rootOffset: 6, quality: 'maj' },
      ],
    },
    bass: { archetypes: ['syncopated', 'walking', 'driving'], activity: 0.85, range: [33, 50] },
    accompaniment: { patterns: ['stabs', 'ostinato', 'arpeggio'], density: 0.65 },
    percussion: {
      kit: 'electronic',
      patterns: [
        {
          id: 'metro-standard', label: 'Funk pocket', steps: 16,
          kick: [0, 10], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], openHat: [2, 14], clap: [4, 12], tom: [], crash: [0], ride: [], shaker: [],
        },
        {
          id: 'metro-intense', label: 'Four + 16ths', steps: 16,
          kick: [0, 4, 8, 12], snare: [4, 12], hat: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], openHat: [6, 14], clap: [12], tom: [14], crash: [0], ride: [0, 4, 8, 12], shaker: [],
        },
        {
          id: 'metro-calm', label: 'Sparse pocket', steps: 16,
          kick: [0, 8], snare: [4, 12], hat: [0, 4, 8, 12], openHat: [14], clap: [], tom: [], crash: [0], ride: [0, 8], shaker: [2, 6, 10, 14],
        },
      ],
      fillDensity: 0.4,
      favoredVoices: ['clap', 'open-hat', 'ride'],
    },
    arrangement: {
      defaultLayers: ['percussion', 'bass', 'harmony', 'counter', 'lead'],
      density: 0.7,
      texture: 'polyphonic',
      climaxLayering: true,
    },
    articulation: { leadLegato: 0.4, staccatoBias: 0.5, dynamicsRange: 0.3 },
    energy: { base: 0.7, climaxBoost: 0.4 },
    moodWeights: { adventurous: 2, joyful: 2, mysterious: 2, tense: 1.5, triumphant: 1.5, peaceful: 0.7, melancholic: 1.2, ominous: 1 },
    sceneWeights: { battle: 3, route: 2, town: 1.5, boss: 2, dungeon: 1.5 },
    instruments: {
      lead: ['pulse-lead', 'brass-lead', 'triangle-lead'],
      counter: ['electric-piano', 'pulse-lead'],
      harmony: ['electric-piano', 'piano'],
      bass: ['pluck-bass'],
      pad: ['analog-pad'],
      percussion: 'perc-kit',
      atmos: ['analog-pad'],
    },
  },

  {
    id: 'ancient-monarch',
    name: 'Ancient Monarch',
    tagline: 'Low brass, ostinatos, timpani',
    description:
      'Imposing dramatic fantasy: low brass leads, string synthesis, timpani and heavy percussion, ostinatos, large leaps at climaxes, strong boss-battle potential.',
    era: 'Orchestral fantasy',
    tempo: [88, 132],
    tempoDefault: 108,
    meters: [{ ...M4 }, { ...M3 }],
    preferredForms: ['A-B-C-B', 'A-A2-B-A', 'Intro-A-B-A2'],
    scalePreferences: [
      { mode: 'minor', weight: 3 },
      { mode: 'phrygian', weight: 2 },
      { mode: 'harmonicMinor', weight: 2 },
      { mode: 'dorian', weight: 1.5 },
      { mode: 'phrygianDominant', weight: 1.5 },
      { mode: 'octatonic', weight: 0.5 },
    ],
    register: { lead: [55, 74], counter: [62, 79], pad: [40, 67], bass: [28, 45] },
    melodic: {
      stepWeight: 1.5,
      leapWeight: 3,
      maxLeap: 12,
      contours: ['arch', 'ascending', 'static'],
      repeatedNoteBias: 0.2,
      phraseLengthBars: [2, 2],
      ornamentDensity: 0.1,
      endings: ['resolve', 'leap'],
      syncopation: 0.2,
      leadRhythms: [
        { steps: [0, 4, 8, 12], weight: 2 },
        { steps: [0, 6, 8, 14], weight: 2 },
        { steps: [0, 3, 6, 8, 11, 14], weight: 1.5 },
        { steps: [0, 8], weight: 1.5 },
      ],
    },
    harmonic: {
      progressionTemplates: [
        { id: 'monarch1', label: 'i–VI–III–VII', slots: [{ degree: 1 }, { degree: 6 }, { degree: 3 }, { degree: 7 }], weight: 3 },
        { id: 'monarch2', label: 'i–VII–VI–VII', slots: [{ degree: 1 }, { degree: 7 }, { degree: 6 }, { degree: 7 }], weight: 2 },
        { id: 'monarch3', label: 'i–iv–V–i', slots: [{ degree: 1 }, { degree: 4 }, { degree: 5 }, { degree: 1 }], weight: 2 },
        { id: 'monarch4', label: 'i–iv–VI–v', slots: [{ degree: 1 }, { degree: 4 }, { degree: 6 }, { degree: 5 }], weight: 1.5 },
        { id: 'monarch5', label: 'VI–iv–i–V', slots: [{ degree: 6 }, { degree: 4 }, { degree: 1 }, { degree: 5 }], weight: 1 },
      ],
      harmonicRhythmBars: 2,
      richness: 0.4,
      surprise: 0.3,
      cadenceStrength: 0.85,
      borrowedColors: [
        { rootOffset: 1, quality: 'maj' },
        { rootOffset: 8, quality: 'min' },
        { rootOffset: -1, quality: 'maj' },
      ],
    },
    bass: { archetypes: ['driving', 'ostinato', 'root-fifth'], activity: 0.6, range: [28, 45] },
    accompaniment: { patterns: ['ostinato', 'pad', 'stabs'], density: 0.6 },
    percussion: {
      kit: 'orchestral',
      patterns: [
        {
          id: 'monarch-standard', label: 'Heavy quarter', steps: 16,
          kick: [0, 8], snare: [4, 12], hat: [0, 4, 8, 12], openHat: [], clap: [], tom: [6, 14], crash: [0], ride: [], shaker: [],
        },
        {
          id: 'monarch-intense', label: 'War drum', steps: 16,
          kick: [0, 4, 8, 12], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], openHat: [], clap: [], tom: [2, 6, 10, 14], crash: [0, 8], ride: [], shaker: [],
        },
        {
          id: 'monarch-calm', label: 'Timpani pulse', steps: 16,
          kick: [0], snare: [12], hat: [], openHat: [], clap: [], tom: [8], crash: [0], ride: [], shaker: [],
        },
      ],
      fillDensity: 0.25,
      favoredVoices: ['tom', 'crash', 'ride'],
    },
    arrangement: {
      defaultLayers: ['percussion', 'bass', 'harmony', 'pad', 'lead', 'counter'],
      density: 0.65,
      texture: 'homophonic',
      climaxLayering: true,
    },
    articulation: { leadLegato: 0.5, staccatoBias: 0.3, dynamicsRange: 0.5 },
    energy: { base: 0.8, climaxBoost: 0.5 },
    moodWeights: { ominous: 3, tense: 2.5, triumphant: 2, mysterious: 1.5, melancholic: 1, adventurous: 1.2, joyful: 0.4, peaceful: 0.2 },
    sceneWeights: { boss: 3, battle: 2.5, dungeon: 2, route: 0.8, town: 0.5 },
    instruments: {
      lead: ['french-horn', 'brass-lead'],
      counter: ['brass-lead', 'french-horn'],
      harmony: ['string-pad', 'piano'],
      bass: ['pluck-bass', 'analog-pad'],
      pad: ['string-pad', 'analog-pad'],
      percussion: 'perc-kit',
      atmos: ['analog-pad'],
      timpani: true,
    },
  },

  {
    id: 'pastoral-hearth',
    name: 'Pastoral Hearth',
    tagline: 'Gentle folk settlement warmth',
    description:
      'Comforting settlement music: gentle plucked instruments, warm keyboards, simple memorable melodies, light percussion, folk phrasing, subtle harmonic variation.',
    era: 'Pastoral folk',
    tempo: [72, 112],
    tempoDefault: 92,
    meters: [{ ...M4 }, { ...M3 }],
    preferredForms: ['A-A2-B-A', 'Intro-A-B-A2', 'A-B-A-C'],
    scalePreferences: [
      { mode: 'major', weight: 3 },
      { mode: 'mixolydian', weight: 2 },
      { mode: 'pentatonicMajor', weight: 2 },
      { mode: 'dorian', weight: 1.5 },
      { mode: 'lydian', weight: 1 },
    ],
    register: { lead: [62, 79], counter: [58, 76], pad: [48, 72], bass: [36, 48] },
    melodic: {
      stepWeight: 3.5,
      leapWeight: 1.5,
      maxLeap: 7,
      contours: ['wave', 'arch'],
      repeatedNoteBias: 0.25,
      phraseLengthBars: [2, 4],
      ornamentDensity: 0.2,
      endings: ['resolve'],
      syncopation: 0.25,
      leadRhythms: [
        { steps: [0, 4, 8, 12], weight: 2 },
        { steps: [0, 2, 4, 8, 10, 12], weight: 2 },
        { steps: [0, 6, 8, 12], weight: 1.5 },
        { steps: [0, 3, 4, 8, 11, 12], weight: 1 },
      ],
    },
    harmonic: {
      progressionTemplates: [
        { id: 'hearth1', label: 'I–V–vi–IV', slots: [{ degree: 1 }, { degree: 5 }, { degree: 6 }, { degree: 4 }], weight: 2 },
        { id: 'hearth2', label: 'I–vi–ii–V', slots: [{ degree: 1 }, { degree: 6 }, { degree: 2 }, { degree: 5 }], weight: 1.5 },
        { id: 'hearth3', label: 'I–iii–IV–V', slots: [{ degree: 1 }, { degree: 3 }, { degree: 4 }, { degree: 5 }], weight: 1.5 },
        { id: 'hearth4', label: 'I–IV–V–I', slots: [{ degree: 1 }, { degree: 4 }, { degree: 5 }, { degree: 1 }], weight: 2 },
        { id: 'hearth5', label: 'I–IV–I–V', slots: [{ degree: 1 }, { degree: 4 }, { degree: 1 }, { degree: 5 }], weight: 1 },
      ],
      harmonicRhythmBars: 2,
      richness: 0.25,
      surprise: 0.15,
      cadenceStrength: 0.75,
      borrowedColors: [
        { rootOffset: 7, quality: 'min' },
        { rootOffset: 5, quality: 'min' },
      ],
    },
    bass: { archetypes: ['root-fifth', 'walking'], activity: 0.4, range: [36, 48] },
    accompaniment: { patterns: ['arpeggio', 'pad', 'block-chords'], density: 0.4 },
    percussion: {
      kit: 'minimal',
      patterns: [
        {
          id: 'hearth-standard', label: 'Shaker sway', steps: 16,
          kick: [0, 8], snare: [4, 12], hat: [0, 4, 8, 12], openHat: [], clap: [], tom: [], crash: [], ride: [0, 8], shaker: [0, 2, 4, 6, 8, 10, 12, 14],
        },
        {
          id: 'hearth-intense', label: 'Folk dance', steps: 16,
          kick: [0, 8], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], openHat: [14], clap: [12], tom: [], crash: [0], ride: [0, 4, 8, 12], shaker: [2, 6, 10],
        },
        {
          id: 'hearth-calm', label: 'Bare', steps: 16,
          kick: [0], snare: [], hat: [8], openHat: [], clap: [], tom: [], crash: [], ride: [0, 4, 8, 12], shaker: [4, 12],
        },
      ],
      fillDensity: 0.15,
      favoredVoices: ['shaker', 'ride', 'open-hat'],
    },
    arrangement: {
      defaultLayers: ['percussion', 'bass', 'harmony', 'lead', 'counter', 'pad'],
      density: 0.5,
      texture: 'homophonic',
      climaxLayering: true,
    },
    articulation: { leadLegato: 0.6, staccatoBias: 0.2, dynamicsRange: 0.35 },
    energy: { base: 0.3, climaxBoost: 0.35 },
    moodWeights: { peaceful: 3, joyful: 2.5, adventurous: 1, melancholic: 1.2, mysterious: 0.8, tense: 0.5, triumphant: 1.5, ominous: 0.3 },
    sceneWeights: { town: 3, route: 1.5, dungeon: 0.8, battle: 0.6, boss: 0.4 },
    instruments: {
      lead: ['triangle-lead', 'electric-piano'],
      counter: ['music-box', 'triangle-lead'],
      harmony: ['electric-piano', 'piano'],
      bass: ['pluck-bass', 'piano'],
      pad: ['analog-pad', 'string-pad'],
      percussion: 'perc-kit',
      atmos: ['analog-pad'],
    },
  },
];

STYLES.push(...createReferenceStyles(STYLES));

const glass = STYLES.find(style => style.id === 'silverlight-reverie')!;
const dance = STYLES.find(style => style.id === 'pastoral-hearth')!;
STYLES.push(
  {
    ...glass, id: 'tidal-glass', name: 'Tidal Glass', era: 'Ambient electronica',
    tagline: 'Slow washes and a bell-like horizon',
    description: 'Slow harmonic movement, suspended electric keys, sustained bass and distant chimes.',
    tempo: [65, 95], tempoDefault: 78, meters: [{ beats: 4, beatUnit: 4 }],
    preferredForms: ['Intro-A-B-A2', 'A-A2-B-A'],
    scalePreferences: [{mode:'dorian', weight:3}, {mode:'lydian', weight:2}, {mode:'minor', weight:1}],
    melodic: { ...glass.melodic, phraseDesign: 'sentence', maxLeap: 7, syncopation: .12, ornamentDensity: .03,
      contours: ['wave', 'descending', 'arch'], leadRhythms: [{steps:[0,6,12],weight:4},{steps:[2,8],weight:2},{steps:[0,3,10],weight:2}] },
    harmonic: { ...glass.harmonic, harmonicRhythmBars: 2, surprise: .04, richness: .62,
      progressionTemplates: [
        { id:'tide', label:'Tide', slots: [1,4,6,3].map(degree=>({degree,seventh:true})), weight: 3 },
        { id:'fathom', label:'Fathom', slots:[6,1,2,4].map(degree=>({degree,seventh:true})), weight:2 },
        { id:'drift', label:'Drift', slots:[2,5,3,6].map(degree=>({degree})), weight:1 },
        { id:'swell', label:'Swell', slots: [4,2,5,1].map(degree=>({degree})), weight: 2 },
      ] },
    bass: { archetypes: ['sustained'], activity: .18, range: [33,50] },
    accompaniment: { patterns: ['pad','arpeggio'], density: .26 },
    arrangement: { ...glass.arrangement, texture:'sparse', density:.29 },
    energy: {base:.22,climaxBoost:.2},
    instruments: { ...glass.instruments, lead:['electric-piano'], counter:['music-box'], harmony:['piano'], pad:['analog-pad'], atmos:['string-pad'] },
  },
  {
    ...dance, id: 'clockwork-waltz', name: 'Clockwork Waltz', era: 'Chamber music',
    tagline: 'Three-beat steps, reed and piano',
    description: 'A turning triple-meter dance with a clipped accompaniment and a more lyrical answer.',
    meters: [{beats:3,beatUnit:4}], tempo:[110,152], tempoDefault:132,
    melodic: { ...dance.melodic, phraseDesign:'period', ornamentDensity:.14, syncopation:.06, contours:['arch','wave'],
      leadRhythms: [{steps:[0,4,6,8],weight:4},{steps:[0,3,4,8,10],weight:2},{steps:[2,4,8],weight:2}] },
    harmonic: { ...dance.harmonic, phraseCadences:true, harmonicRhythmBars:1, surprise:.08 },
    bass: { ...dance.bass, archetypes:['root-fifth'], activity:.4 },
    accompaniment:{patterns:['block-chords','arpeggio'],density:.48},
    instruments:{...dance.instruments, lead:['festival-reed'], harmony:['piano'], bass:['picked-bass'], counter:['french-horn'], pad:['string-pad']},
  },
);
export const STYLE_IDS = STYLES.map((s) => s.id);

export function getStyle(id: string): StyleProfile {
  const found = STYLES.find((s) => s.id === id);
  if (!found) throw new Error(`Unknown style: ${id}`);
  return found;
}

/** Random style selection using a provided stream (uniform over styles). */
export function randomStyleId(rng: { pick<T>(items: readonly T[]): T }): string {
  return rng.pick(STYLES)!.id;
}
