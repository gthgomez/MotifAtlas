import type { InstrumentDef } from './types';

/**
 * Instrument metadata. Synthesis parameters live in audio/instruments.ts;
 * this registry is the arrangement/orchestration vocabulary and is used for
 * range validation and UI display. All patches are original synthesis
 * designs — no samples, no proprietary soundfonts.
 */
export const INSTRUMENTS: Record<string, InstrumentDef> = {
  'brass-lead': {
    id: 'brass-lead',
    name: 'Brass Lead',
    family: 'brass',
    range: [45, 84],
    polyphony: 8,
    paletteHint: 'orchestral',
    description: 'Sawtooth brass stack with filtered attack swells, vibrato, and bright legato response.',
  },
  'french-horn': {
    id: 'french-horn',
    name: 'French Horn',
    family: 'brass',
    range: [40, 79],
    polyphony: 8,
    paletteHint: 'orchestral',
    description: 'Sine/triangle blend with slow rounded attack and warm low-mid emphasis.',
  },
  'pulse-lead': {
    id: 'pulse-lead',
    name: 'Pulse Lead',
    family: 'synth',
    range: [48, 96],
    polyphony: 6,
    paletteHint: 'chip',
    description: 'Square-wave pulse lead with snappy decay — handheld RPG melody voice.',
  },
  'triangle-lead': {
    id: 'triangle-lead',
    name: 'Triangle Lead',
    family: 'synth',
    range: [50, 93],
    polyphony: 6,
    paletteHint: 'chip',
    description: 'Soft triangle-wave lead, gentle attack, nostalgic handheld character.',
  },
  piano: {
    id: 'piano',
    name: 'Piano',
    family: 'keys',
    range: [36, 96],
    polyphony: 10,
    paletteHint: 'acoustic',
    description: 'Additive hammer model: fundamental with octave and fifth partials, fast decay.',
  },
  'electric-piano': {
    id: 'electric-piano',
    name: 'Electric Piano',
    family: 'keys',
    range: [36, 93],
    polyphony: 10,
    paletteHint: 'electronic',
    description: 'Two-operator FM electric piano with tine-like attack and mellow sustain.',
  },
  'music-box': {
    id: 'music-box',
    name: 'Music Box',
    family: 'bell',
    range: [60, 96],
    polyphony: 8,
    paletteHint: 'acoustic',
    description: 'Bell/music-box tone with inharmonic partials and long glassy decay.',
  },
  'pluck-bass': {
    id: 'pluck-bass',
    name: 'Plucked Bass',
    family: 'pluck',
    range: [24, 52],
    polyphony: 6,
    paletteHint: 'chip',
    description: 'Filtered saw pluck with fast lowpass envelope — electronic bass with snap.',
  },
  'string-pad': {
    id: 'string-pad',
    name: 'String Pad',
    family: 'pad',
    range: [36, 84],
    polyphony: 16,
    paletteHint: 'orchestral',
    description: 'Detuned saw ensemble with slow attack and chorus-like shimmer.',
  },
  'analog-pad': {
    id: 'analog-pad',
    name: 'Analog Pad',
    family: 'pad',
    range: [33, 84],
    polyphony: 16,
    paletteHint: 'analog',
    description: 'Warm saw/triangle pad with slow filter movement and long releases.',
  },
  'perc-kit': {
    id: 'perc-kit',
    name: 'Retro Percussion Kit',
    family: 'percussion',
    range: [35, 81],
    polyphony: 12,
    paletteHint: 'chip',
    description: 'Synthesized drum kit: pitch-dropped kick, noise snare, filtered hats, toms, clap, crash, ride, shaker.',
  },
  timpani: {
    id: 'timpani',
    name: 'Timpani',
    family: 'percussion',
    range: [36, 55],
    polyphony: 4,
    paletteHint: 'orchestral',
    description: 'Membrane drum with pitched attack sweep and long low sustain, plus roll capability.',
  },
};

Object.assign(INSTRUMENTS, {
  'wood-flute': {id:'wood-flute',name:'Wood Flute',family:'synth',range:[48,91],polyphony:6,paletteHint:'acoustic',
    description:'A band of air over a gentle hollow tone with delayed pitch vibrato.'},
  'felt-harp': {id:'felt-harp',name:'Felt Harp',family:'pluck',range:[32,93],polyphony:12,paletteHint:'acoustic',
    description:'Rounded plucked strings with a bright short attack and long fundamental decay.'},
  'march-horns': {id:'march-horns',name:'March Horns',family:'brass',range:[36,88],polyphony:6,paletteHint:'orchestral',
    description:'Rounded brass choir with a brief lip bend and velocity-driven overtones.'},
  'viola-section': {id:'viola-section',name:'Viola Section',family:'pad',range:[36,88],polyphony:10,paletteHint:'orchestral',
    description:'Sustained inner strings, bowed attack, delayed vibrato and a soft release.'},
  'hall-kit': {id:'hall-kit',name:'Hall Drums',family:'percussion',range:[35,81],polyphony:20,paletteHint:'orchestral',
    description:'Damped kick and ringing drumheads with layered snare wires.'},
  'low-brass': {id:'low-brass',name:'Low Brass',family:'brass',range:[36,76],polyphony:6,paletteHint:'orchestral',
    description:'Fundamental-rich triangle/saw brass, no upper octave, 10ms attack and a dark velocity filter.'},
  'cello-motor': {id:'cello-motor',name:'Cello Motor',family:'pad',range:[36,76],polyphony:10,paletteHint:'orchestral',
    description:'Low bowed synth ensemble with 7ms attack, narrow detuning and a 950Hz filter sustain.'},
  'battle-brass': {id:'battle-brass',name:'Battle Brass',family:'brass',range:[48,91],polyphony:6,paletteHint:'orchestral',
    description:'Forward saw ensemble with octave edge, 8ms attack, velocity brightness and 55ms release.'},
  'battle-strings': {id:'battle-strings',name:'Battle Strings',family:'pad',range:[36,91],polyphony:10,paletteHint:'orchestral',
    description:'Bright bowed motor with 4ms attack, tight 45ms release and slight ensemble detuning.'},
  'battle-kit': {id:'battle-kit',name:'Battle Percussion',family:'percussion',range:[35,81],polyphony:16,paletteHint:'orchestral',
    description:'Stronger synthesized kick transient and wider snare/body, with velocity-sensitive impact.'},
  'concert-brass': {id:'concert-brass',name:'Concert Brass',family:'brass',range:[45,88],polyphony:6,paletteHint:'orchestral',
    description:'Fast articulated saw/square brass; velocity opens the filter, short 90ms release.'},
  'bowed-ostinato': {id:'bowed-ostinato',name:'Bowed Ostinato',family:'pad',range:[36,88],polyphony:10,paletteHint:'orchestral',
    description:'Tight detuned bowed ensemble, 8ms attack and 80ms release for rhythmic figures.'},
  'picked-bass': {id:'picked-bass',name:'Picked Bass',family:'pluck',range:[24,55],polyphony:4,paletteHint:'electronic',
    description:'Triangle body and saw attack with a fast filter pluck and 70ms release.'},
  'festival-reed': {id:'festival-reed',name:'Festival Reed',family:'synth',range:[48,91],polyphony:6,paletteHint:'acoustic',
    description:'Warm triangle/square reed-like tone; rounded 14ms attack and 120ms release.'},
} satisfies Record<string, InstrumentDef>);
export const INSTRUMENT_IDS = Object.keys(INSTRUMENTS);

export function getInstrument(id: string): InstrumentDef {
  const def = INSTRUMENTS[id];
  if (!def) throw new Error(`Unknown instrument: ${id}`);
  return def;
}

export const PERCUSSION_DRUM_IDS: Record<string, number> = {
  kick: 36,
  snare: 38,
  clap: 39,
  'closed-hat': 42,
  'open-hat': 46,
  'low-tom': 45,
  'mid-tom': 47,
  'high-tom': 48,
  crash: 49,
  ride: 51,
  shaker: 70, // maracas family; synthesized as soft noise shaker
  'ride-bell': 53,
};
