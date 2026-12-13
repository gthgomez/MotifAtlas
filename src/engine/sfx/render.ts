import { deriveSeed, Rng } from '../core/random';
import type { RenderedAudio } from '../export/wav';
import { validateSfx } from './recipe';
import type { SfxEvent, SfxLayer, SfxRecipe, SfxSource } from './types';

const TAU = 2 * Math.PI;

// Frequency ratio, amplitude, extra damping. Inharmonic modes lose their high
// components quickly on wood, more slowly on metal. A reed uses harmonic modes.
type Mode = [number, number, number];
const modes: Record<Exclude<SfxSource, 'noise'>, Mode[]> = {
  tone: [[1, 1, 0]],
  chime: [
    [1, 0.85, 0],
    [2.01, 0.39, 1.9],
    [3.98, 0.23, 4],
    [5.44, 0.14, 8],
  ],
  wood: [
    [1, 0.83, 0],
    [1.53, 0.46, 3.9],
    [2.31, 0.35, 6],
    [4.12, 0.27, 12],
  ],
  metal: [
    [1, 0.55, 0],
    [1.48, 0.44, 1],
    [2.21, 0.4, 2.1],
    [3.07, 0.37, 3],
    [4.14, 0.3, 5],
    [6.17, 0.19, 7],
  ],
  reed: [
    [1, 0.79, 0],
    [2, 0.42, 0.35],
    [3, 0.27, 0.6],
    [4, 0.18, 0.9],
    [5, 0.16, 1.8],
    [7, 0.11, 3],
  ],
};

interface Mix {
  sampleRate: number;
  left: Float32Array;
  right: Float32Array;
  recipe: SfxRecipe;
  pitch: number;
}

function smooth(x: number): number {
  return x >= 1 ? 1 : x * x * (3 - 2 * x);
}

function soundEvent(mix: Mix, layer: SfxLayer, event: SfxEvent, key: string): void {
  const { left, right, sampleRate, recipe } = mix;
  const { variation, brightness } = recipe;
  const { scatter } = event;
  // The fixed stream supplies the base texture. Cross-mixing a second stream
  // means zero variation really holds a performance across different seeds.
  const base = new Rng(key);
  const live = new Rng(deriveSeed(recipe.seed, key));
  const randomPoint = () => (1 + base.next() + variation * (live.next() - 0.5)) % 1;
  const at = event.start + (scatter ? scatter.span * randomPoint() : 0);
  const offset = Math.min(at, 0.012) * variation * live.range(-1, 1);
  const first = Math.min(left.length - 3, Math.round((at + offset) * left.length));
  const frames = Math.min(left.length - first, Math.max(3, Math.round(event.length * left.length)));
  const last = frames - 1;
  const drift = variation * live.range(-0.22, 0.22);
  const detune = scatter ? (2 * randomPoint() - 1) * scatter.detune : 0;
  const tilt = event.source === 'noise' ? (brightness - 0.5) * 22 : 0;
  const transpose = 2 ** ((mix.pitch + layer.pitch + detune + drift + tilt) / 12);
  const spread = scatter ? (2 * randomPoint() - 1) * scatter.width : 0;
  const pan = layer.pan + spread * (1 - Math.abs(layer.pan));
  const accent = scatter ? 0.42 + 0.58 * randomPoint() : 1;
  const gain = event.gain * layer.gain * accent * (1 + variation * live.range(-0.12, 0.12));
  const gainL = gain * Math.sqrt((1 - pan) * 0.5);
  const gainR = gain * Math.sqrt((1 + pan) * 0.5);

  const attack = Math.max(1, event.attack * last);
  const release = Math.max(1, Math.min(last * 0.2, 0.009 * sampleRate));
  const damping = Math.exp((-event.decay * (1 + variation * live.range(-0.14, 0.14))) / last);
  const lfoPhase = TAU * randomPoint();
  const rateScale = (TAU / sampleRate) * (1 + variation * live.range(-0.08, 0.08));
  const lfoStep = event.rate * rateScale;
  // Integral of a linear sweep. Multiplying by instantaneous frequency
  // would double the sweep depth, which makes slow hinges sound like motors.
  const lfoBend = ((event.endRate ?? event.rate) - event.rate) * rateScale * 0.5;
  let frequency = event.hz * transpose;
  const glide = (event.endHz / event.hz) ** (1 / last);
  const partials =
    event.source === 'noise'
      ? null
      : modes[event.source].map(([ratio, gain, extra]) => ({
          ratio,
          amplitude: gain * (ratio === 1 ? 1 : 0.3 + 1.15 * brightness),
          decay: Math.exp(-extra / last),
        }));

  // Two integrators for a topology-preserving state-variable band-pass.
  const k = 1 / event.resonance;
  const fixedWeight = Math.cos((variation * Math.PI) / 2);
  const liveWeight = Math.sin((variation * Math.PI) / 2);
  let state1 = 0;
  let state2 = 0;
  let phase = 0;
  let energy = 1;
  for (let i = 0; i < frames; i++) {
    const t = i / last;
    const wobble = lfoStep || lfoBend ? Math.sin(lfoPhase + (lfoStep + lfoBend * t) * i) : 0;
    const bend = event.bend * 4 * t * (1 - t) + event.vibrato * wobble;
    const hz = Math.min(0.4 * sampleRate, Math.max(26, frequency * (bend ? 2 ** (bend / 12) : 1)));
    frequency *= glide;
    let sample = 0;
    if (partials) {
      for (const partial of partials) {
        // Roll off approaching Nyquist instead of folding ultrasonic modes into the signal.
        const fade = Math.min(1, (0.48 - (hz * partial.ratio) / sampleRate) / 0.08);
        if (fade > 0) sample += partial.amplitude * fade * Math.sin(phase * partial.ratio);
        partial.amplitude *= partial.decay;
      }
      phase += (TAU * hz) / sampleRate;
    } else {
      const white = fixedWeight * (base.next() * 2 - 1) + liveWeight * (live.next() * 2 - 1);
      const g = Math.tan((Math.PI * hz) / sampleRate);
      const a = 1 / (1 + g * (g + k));
      const band = (state1 + g * (white - state2)) * a;
      const low = state2 + g * band;
      state1 = 2 * band - state1;
      state2 = 2 * low - state2;
      // Compensate bandwidth so sweeping a noise band down doesn't erase it.
      sample = band * 0.82 * Math.sqrt(k / (g * a));
    }

    const env = smooth(i / attack) * energy * smooth((last - i) / release);
    const value = sample * env * (1 - event.tremolo * (1 - wobble) * 0.5);
    if (i >= attack) energy *= damping;
    left[first + i] = left[first + i]! + value * gainL;
    right[first + i] = right[first + i]! + value * gainR;
  }
}

/** Keep one-shot endpoints quiet. A loop instead wraps extra audio into the
 * front, so its last sample and first sample are consecutive in the source. */
function finish(mix: Mix, frames: number): RenderedAudio {
  const { left, right, sampleRate, recipe } = mix;
  const overlap = left.length - frames;
  const edge = Math.max(1, 0.0005 * sampleRate);
  let attack = Math.max(edge, recipe.attack * sampleRate);
  let release = Math.max(edge, recipe.release * sampleRate);
  const fit = overlap
    ? Math.min(1, (overlap - 1) / Math.max(attack, release))
    : Math.min(1, (frames - 1) / (attack + release));
  attack *= fit;
  release *= fit;
  const cut = Math.min(sampleRate * 0.46, 730 * 29 ** recipe.brightness);
  const treble = 1 - Math.exp((-TAU * cut) / sampleRate);
  const dc = 1 - Math.exp((-TAU * 19) / sampleRate);
  let peak = 0;
  const channels = [left, right].map((channel) => {
    let filtered = 0;
    let offset = 0;
    for (let i = 0; i < channel.length; i++) {
      filtered += treble * (channel[i]! - filtered);
      offset += dc * (filtered - offset);
      channel[i] = filtered - offset;
    }
    for (let i = 0; i < frames; i++) {
      if (i < overlap) {
        const a = smooth(i / attack);
        const b = smooth((overlap - 1 - i) / release);
        channel[i] = (a * channel[i]! + b * channel[i + frames]!) / Math.sqrt(a * a + b * b);
      } else if (!overlap) {
        channel[i] =
          i === 0 || i === frames - 1 ? 0 : channel[i]! * smooth(i / attack) * smooth((frames - 1 - i) / release);
      }
      peak = Math.max(peak, Math.abs(channel[i]!));
    }
    return overlap ? channel.slice(0, frames) : channel;
  });
  // A single stereo gain reduction only when necessary. Quiet edits stay quiet.
  const gain = peak > 1 ? 0.86 / peak : 0.86;
  for (const channel of channels) {
    for (let i = 0; i < frames; i++) channel[i] = channel[i]! * gain;
  }
  return { sampleRate, channels };
}

/** Offline stereo PCM, with no AudioContext, device or clock dependency. */
export function renderSfx(input: SfxRecipe, sampleRate = 44100): RenderedAudio {
  const recipe = validateSfx(input);
  if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 96000)
    throw new Error('Invalid sound effect sample rate');
  const frames = Math.round(recipe.duration * sampleRate);
  const overlap = recipe.loop
    ? Math.min(Math.floor(frames / 2), Math.round(sampleRate * Math.max(0.012, recipe.attack, recipe.release)))
    : 0;
  const tuning = new Rng(deriveSeed(recipe.seed, 'effect tuning')).range(-1.65, 1.65);
  const mix: Mix = {
    recipe,
    sampleRate,
    pitch: recipe.pitch + tuning * recipe.variation,
    left: new Float32Array(frames + overlap),
    right: new Float32Array(frames + overlap),
  };
  recipe.layers.forEach((layer, i) => {
    if (!layer.gain) return;
    layer.events.forEach((event, j) => {
      if (!event.gain) return;
      const count = event.scatter?.count ?? 1;
      for (let hit = 0; hit < count; hit++) soundEvent(mix, layer, event, `${recipe.presetId}:${i}:${j}:${hit}`);
    });
  });
  return finish(mix, frames);
}
