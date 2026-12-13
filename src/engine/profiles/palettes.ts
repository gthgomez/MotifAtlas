import type { SoundPalette } from './types';

/**
 * Sound palettes decouple timbre from composition. Switching palettes
 * re-maps track instruments without touching a single note, which is how
 * the studio's style-comparison mode proves where musical identity lives.
 */
export const SOUND_PALETTES: SoundPalette[] = [
  {
    id: 'retro-chip',
    name: 'Retro Chip',
    description: 'Pulse/triangle leads, plucked electronic bass, noise-kit percussion — handheld console character.',
    mapping: {
      lead: 'pulse-lead',
      counter: 'triangle-lead',
      harmony: 'pulse-lead',
      bass: 'pluck-bass',
      pad: 'analog-pad',
      percussion: 'perc-kit',
      atmos: 'analog-pad',
    },
  },
  {
    id: 'analog-ensemble',
    name: 'Analog Ensemble',
    description: 'Brass and synth leads over warm pads — handheld orchestral electronics.',
    mapping: {
      lead: 'brass-lead',
      counter: 'triangle-lead',
      harmony: 'electric-piano',
      bass: 'pluck-bass',
      pad: 'analog-pad',
      percussion: 'perc-kit',
      atmos: 'analog-pad',
    },
  },
  {
    id: 'modern-retro',
    name: 'Modern Retro',
    description: 'FM electric piano, analog pads, and pulse accents — polished retro production.',
    mapping: {
      lead: 'brass-lead',
      counter: 'electric-piano',
      harmony: 'electric-piano',
      bass: 'pluck-bass',
      pad: 'analog-pad',
      percussion: 'perc-kit',
      atmos: 'analog-pad',
    },
  },
  {
    id: 'cinematic',
    name: 'Cinematic',
    description: 'Horns, strings, and timpani — dramatic fantasy production.',
    mapping: {
      lead: 'french-horn',
      counter: 'string-pad',
      harmony: 'string-pad',
      bass: 'analog-pad',
      pad: 'string-pad',
      percussion: 'perc-kit',
      atmos: 'string-pad',
    },
  },
  {
    id: 'music-box',
    name: 'Music Box',
    description: 'Bells, felt piano, and soft pads — reflective, intimate arrangements.',
    mapping: {
      lead: 'music-box',
      counter: 'music-box',
      harmony: 'piano',
      bass: 'piano',
      pad: 'analog-pad',
      percussion: 'perc-kit',
      atmos: 'analog-pad',
    },
  },
];

export const PALETTE_IDS = SOUND_PALETTES.map((p) => p.id);

export function getPalette(id: string): SoundPalette {
  const found = SOUND_PALETTES.find((p) => p.id === id);
  if (!found) throw new Error(`Unknown sound palette: ${id}`);
  return found;
}
