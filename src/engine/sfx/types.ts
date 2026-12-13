/** Pure synthesis instructions. Saved sounds carry their own events, not a preset lookup at render time. */
export type SfxSource = 'tone' | 'chime' | 'wood' | 'metal' | 'reed' | 'noise';

/** A short sound repeated at irregular intervals, e.g. drops or fragments. */
export interface SfxScatter {
  count: number;
  span: number; // Trigger window as a fraction of the sound duration.
  detune: number; // Maximum pitch offset in semitones.
  width: number; // Stereo spread, 0..1.
}

export interface SfxEvent {
  source: SfxSource;
  start: number; // All event times are fractions so duration edits stretch the design.
  length: number;
  gain: number;
  hz: number; // Noise uses the center frequency of a resonant band-pass.
  endHz: number;
  attack: number; // Fraction of this event's length.
  decay: number; // Exponential damping in nepers over this event.
  bend: number; // Semitones at the midpoint of a curved pitch sweep.
  rate: number; // Vibrato / amplitude modulation rate, Hz.
  endRate?: number; // Sweep modulation frequency during a call or a mechanical movement.
  vibrato: number; // Semitones.
  tremolo: number; // 0..1.
  resonance: number; // Q for filtered noise.
  scatter?: SfxScatter;
}

export interface SfxLayer {
  name: string;
  gain: number;
  pitch: number; // Semitones.
  pan: number; // -1..1
  events: SfxEvent[];
}

export interface SfxRecipe {
  version: 1;
  presetId: string;
  seed: number;
  pitch: number; // Semitones.
  duration: number; // Seconds, independent of pitch.
  attack: number; // Seconds.
  release: number; // Seconds.
  brightness: number;
  variation: number;
  loop: boolean;
  layers: SfxLayer[];
}

export interface SfxPreset {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly description: string;
  readonly duration: number;
  readonly loop: boolean;
}
