import type { Composition } from '../core/types';
import { renderReviewMix } from '../audio/renderer';
import { checkAudio, type RenderedAudio } from '../export/wav';

type Warning = 'masking' | 'harshness' | 'fatigue';
interface Passage {
  kind: Warning;
  seconds: number;
  bar: number;
  suggestion: string;
}

const centers = [100, 200, 400, 800, 1600, 3200, 5400, 8000];
const frameSeconds = .25;

// Constant-peak bandpass biquads, integrated separately per ear. Avoid
// folding stereo to mono (phase cancellation can hide a bright side part).
function spectrum(pcm: RenderedAudio, subtract?: RenderedAudio) {
  const n = checkAudio(pcm);
  const rate = pcm.sampleRate;
  if (rate < 20000) throw new Error('Audio review needs a sample rate of at least 20 kHz');
  if (subtract && (subtract.sampleRate !== rate || checkAudio(subtract) !== n ||
    subtract.channels.length !== pcm.channels.length)) throw new Error('Theme and mix must share the same clock and channels');
  const width = rate * frameSeconds;
  // Count only frames whose rounded first sample lies inside the buffer.
  // At 22,050 Hz a quarter second spans 5,512.5 samples.
  const frames = Array.from({ length: Math.ceil((n - .5) / width) }, () => new Float64Array(centers.length * pcm.channels.length));
  centers.forEach((hz, band) => {
    const w = 2 * Math.PI * hz / rate;
    const alpha = Math.sin(w) / (2 * 1.45);
    const b = alpha / (1 + alpha);
    const a1 = -2 * Math.cos(w) / (1 + alpha);
    const a2 = (1 - alpha) / (1 + alpha);
    pcm.channels.forEach((samples, ch) => {
      const minus = subtract?.channels[ch];
      let z1 = 0, z2 = 0;
      for (let i = 0; i < frames.length; i++) {
        const start = Math.round(i * width);
        const end = Math.min(n, Math.round((i + 1) * width));
        let sum = 0;
        for (let j = start; j < end; j++) {
          const x = samples[j]! - (minus ? minus[j]! : 0);
          const y = b * x + z1;
          z1 = z2 - a1 * y;
          z2 = -b * x - a2 * y;
          sum += y * y;
        }
        frames[i]![band + ch * centers.length] = sum / (end - start);
      }
    });
  });
  return frames;
}

/** Expects an additive mix and the identically scaled theme from renderStems.
 * These are audition prompts, not perceptual scores or mastering targets. */
export function analyzeStems(score: Composition, mix: RenderedAudio, theme?: RenderedAudio) {
  const full = spectrum(mix);
  const melody = theme && spectrum(theme);
  const backing = theme && spectrum(mix, theme);
  const power = (bands: Float64Array) => bands.reduce((sum, x) => sum + x, 0);
  const levels = full.map(power);
  const peak = Math.max(...levels);
  const flags: Passage[] = [];
  const { tempo, timeSignature } = score.meta.resolved;
  function flag(kind: Warning, mask: boolean[], minimum: number, suggestion: string) {
    let length = 0, longest = 0, first = 0;
    mask.forEach((yes, i) => {
      length = yes ? length + 1 : 0;
      const start = i + 1 - length;
      const end = Math.min(mix.channels[0]!.length / mix.sampleRate, (i + 1) * frameSeconds);
      const duration = end - start * frameSeconds;
      if (duration > longest) { longest = duration; first = start; }
    });
    if (longest < minimum) return;
    const seconds = first * frameSeconds;
    flags.push({ kind, seconds, bar: 1 + Math.floor(seconds * tempo / (60 * timeSignature.beats)), suggestion });
  }
  const audible = (i: number) => levels[i]! > Math.max(1e-10, peak * .003);
  if (melody && backing) {
    flag('masking', melody.map((bands, i) => {
      const total = power(bands);
      if (!audible(i) || total < peak * .0001) return false;
      let covered = 0;
      for (let j = 0; j < bands.length; j++) {
        const band = j % centers.length;
        if (band >= 1 && band <= 6 && backing[i]![j]! > 1.6 * bands[j]!) covered += bands[j]!;
      }
      return covered > total * .62;
    }), 1, 'The backing may mask the theme. Compare with the accompaniment turned down.');
  }
  flag('harshness', full.map((bands, i) => {
    let bright = 0;
    for (let ch = 0; ch < mix.channels.length; ch++) {
      const offset = ch * centers.length;
      bright += bands[offset + 5]! + bands[offset + 6]!;
    }
    return audible(i) && bright > .43 * levels[i]!;
  }), 1,
    'Sustained energy around 3–5 kHz may sound sharp. Check the upper voices.');
  // A long stretch with little level relief is worth checking even if the
  // written pitches and orchestration change throughout it.
  const active = levels.filter((_, i) => audible(i)).sort((a, b) => a - b);
  const reference = active[Math.floor(active.length * .9)] ?? 0;
  flag('fatigue', levels.map((p, i) => audible(i) && p >= reference * .2), 12,
    'Little level relief for at least 12 seconds. Try a rest or a thinner texture.');
  return flags.sort((a, b) => a.seconds - b.seconds);
}

export async function reviewAudio(score: Composition) {
  const { mix, theme } = await renderReviewMix(score);
  return analyzeStems(score, mix, theme);
}
