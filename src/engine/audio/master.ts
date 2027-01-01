import truepeak from '@audio/loudness-truepeak';
import type { Track } from '../core/types';
import { checkAudio } from '../export/wav';

function quantile(sorted: number[], q: number) {
  return sorted[Math.floor(q * (sorted.length - 1))] ?? 0;
}

// Calibrate from active 10 ms windows so long rests don't inflate a sparse part.
function referenceLevel(stem: Float32Array, rate: number) {
  const window = Math.round(rate / 100);
  const levels: number[] = [];
  let peak = 0;
  for (let i = 0; i < stem.length; i += window) {
    const end = Math.min(i + window, stem.length);
    let energy = 0;
    for (let j = i; j < end; j++) energy += stem[j]! ** 2;
    const level = Math.sqrt(energy / (end - i));
    peak = Math.max(level, peak);
    levels.push(level);
  }
  if (peak < 1e-6) return 0;
  return quantile(levels.filter(x => x > 0.06 * peak).sort((a,b) => a-b), 0.82);
}

/** Mono sources in score order. Returned gains are the applied linear trims,
 * before constant-power placement (center = 1 per side) and linked soft knee.
 * No lookahead, tail or extra frames, so beat-locked loops keep their length. */
export function master(stems: Float32Array[], tracks: Track[], rate: number) {
  const frames = stems[0]?.length;
  if (!frames || stems.length !== tracks.length) throw new Error('Expected a mono stem per track.');
  for (const stem of stems) {
    if (checkAudio({ channels: [stem], sampleRate: rate }) !== frames)
      throw new Error('All stems must have equal lengths.');
  }
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  const gains = stems.map((stem, i) => {
    const { volume, pan } = tracks[i]!;
    if (!(volume >= 0 && volume <= 1 && Math.abs(pan) <= 1)) throw new Error('Invalid fader or pan.');
    const level = referenceLevel(stem, rate);
    if (!volume || !level) return 0;
    const gain = volume / level;
    const l = gain * Math.sqrt(1 - pan), r = gain * Math.sqrt(1 + pan);
    for (let t = 0; t < frames; t++) {
      left[t]! += stem[t]! * l;
      right[t]! += stem[t]! * r;
    }
    return gain;
  });
  let power = 0;
  for (let i = 0; i < frames; i++) power += left[i]! ** 2 + right[i]! ** 2;
  // Aim for -15 dBFS stereo RMS. Cap make-up for sparse or very quiet arrangements.
  const trim = Math.min(0.42, 10 ** (-15 / 20) / Math.max(1e-8, Math.sqrt(power / (2 * frames))));
  for (let i = 0; i < frames; i++) {
    const peak = trim * Math.max(Math.abs(left[i]!), Math.abs(right[i]!));
    const scale = peak <= 0.63 ? trim : trim * (0.63 + 0.29 * Math.tanh((peak - 0.63) / 0.29)) / peak;
    left[i]! *= scale;
    right[i]! *= scale;
  }
  // Reserve reconstruction and codec headroom without changing stereo balance.
  const tp = power > 0 ? truepeak([left,right], { fs:rate }) : null;
  const headroom = tp !== null && Number.isFinite(tp) ? Math.min(1, 10 ** ((-2 - tp) / 20)) : 1;
  if (headroom < 1) for (let i=0; i<frames; i++) {
    left[i]! *= headroom;
    right[i]! *= headroom;
  }
  return { left, right, gains: gains.map(g => g * trim * headroom) };
}

// Two-pole Butterworth power estimates. The crossover has a gradual slope.
function bandPower(x: Float32Array, rate: number, hz: number, high: boolean) {
  const k = Math.tan(Math.PI * hz / rate);
  const d = 1 / (1 + Math.SQRT2 * k + k*k);
  const b = (high ? 1 : k*k) * d;
  const b1 = high ? -2*b : 2*b;
  const a1 = 2 * (k*k - 1) * d, a2 = (1 - Math.SQRT2*k + k*k) * d;
  let s1 = 0, s2 = 0, power = 0;
  for (let i = 0; i < x.length; i++) {
    const sample = x[i]!;
    const y = b * sample + s1;
    s1 = b1 * sample - a1 * y + s2;
    s2 = b * sample - a2 * y;
    power += y*y;
  }
  return power;
}

/** Descriptive comparison of full stereo mixes. Sample peaks (not true peak),
 * RMS (not LUFS), and P90-P10 spread of 400 ms windows above -60 dBFS.
 * Exact silence is reported at the finite -120 dBFS floor. */
export function profile(left: Float32Array, right: Float32Array, rate: number): Record<string, number> {
  const frames = checkAudio({ channels: [left, right], sampleRate: rate });
  const window = Math.round(0.4 * rate);
  const db = (amplitude: number) => 20 * Math.log10(Math.max(1e-6, amplitude));
  const active: number[] = [];
  let peak = 0, energy = 0, side = 0, local = 0;
  for (let i = 0; i < frames; i++) {
    const l = left[i]!, r = right[i]!;
    peak = Math.max(peak, Math.abs(l), Math.abs(r));
    local += l*l + r*r;
    side += (l-r)**2 / 2;
    if ((i+1) % window === 0 || i === frames-1) {
      energy += local;
      const level = db(Math.sqrt(local / (2 * (i % window + 1))));
      if (level > -60) active.push(level);
      local = 0;
    }
  }
  active.sort((a,b) => a-b);
  const band = (hz: number, high: boolean) => energy
    ? 100 * (bandPower(left, rate, hz, high) + bandPower(right, rate, hz, high)) / energy : 0;
  const rmsDbFS = db(Math.sqrt(energy / (2 * frames)));
  return {
    durationSec: frames / rate, peakDbFS: db(peak), rmsDbFS, crestDb: db(peak) - rmsDbFS,
    sideEnergyPct: energy ? 100 * side / energy : 0,
    below150HzPct: band(150, false), above3000HzPct: band(3000, true),
    dynamicRangeDb: quantile(active, 0.9) - quantile(active, 0.1),
  };
}
