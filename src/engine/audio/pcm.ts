import sinc from '@audio/resample-sinc';
import lufs from '@audio/loudness-lufs';
import truepeak from '@audio/loudness-truepeak';
import { z } from 'zod';
import type { RenderedAudio } from '../export/wav';
import { checkAudio } from '../export/wav';

export const outputRates = [22050, 32000, 44100, 48000] as const;
export const editSchema = z.strictObject({
  /** All cuts and fades use source frames. end=null follows the source end. */
  start: z.int().min(0),
  end: z.int().positive().nullable(),
  fadeIn: z.int().min(0),
  fadeOut: z.int().min(0),
  gain: z.number().min(-60).max(18),
  removeDC: z.boolean(),
  normalize: z.enum(['off', 'peak', 'loudness']),
  peakDb: z.number().min(-24).max(-0.2),
  targetLufs: z.number().min(-36).max(-9),
  channels: z.enum(['source', 'mono', 'stereo', 'left', 'right']),
  rate: z.union([z.literal(0), ...outputRates.map((r) => z.literal(r))]),
  loop: z.boolean(),
  smoothMs: z.number().min(0).max(100),
});
export type AudioEdit = z.infer<typeof editSchema>;
export function defaultEdit(loop = false): AudioEdit {
  return {
    start: 0,
    end: null,
    fadeIn: 0,
    fadeOut: 0,
    gain: 0,
    removeDC: false,
    normalize: 'off',
    peakDb: -1,
    targetLufs: -18,
    channels: 'source',
    rate: 0,
    loop,
    smoothMs: 0,
  };
}
export const linear = (db: number) => 10 ** (db / 20);
export const decibels = (x: number) => (x > 0 ? 20 * Math.log10(x) : null);
export function levels(audio: RenderedAudio) {
  const frames = checkAudio(audio);
  const byChannel = audio.channels.map((x) => {
    let sum = 0,
      power = 0,
      peak = 0,
      clipped = 0;
    for (const s of x) {
      sum += s;
      power += s * s;
      peak = Math.max(peak, Math.abs(s));
      if (Math.abs(s) >= 1) clipped++;
    }
    return {
      dc: sum / frames,
      peak,
      rms: Math.sqrt(power / frames),
      clipped,
      seam: Math.abs(x[0]! - x[frames - 1]!),
      slopeGap: frames < 3 ? 0 : Math.abs(x[1]! - x[0]! - (x[frames - 1]! - x[frames - 2]!)),
    };
  });
  const peak = Math.max(...byChannel.map((c) => c.peak));
  const rms = Math.sqrt(byChannel.reduce((sum, c) => sum + c.rms * c.rms, 0) / byChannel.length);
  return {
    frames,
    channels: byChannel.length,
    sampleRate: audio.sampleRate,
    seconds: frames / audio.sampleRate,
    peakDb: decibels(peak),
    rmsDb: decibels(rms),
    peak,
    rms,
    byChannel,
    clipped: byChannel.reduce((sum, c) => sum + c.clipped, 0),
    seam: Math.max(...byChannel.map((c) => c.seam)),
    slopeGap: Math.max(...byChannel.map((c) => c.slopeGap)),
  };
}
export function measure(audio: RenderedAudio) {
  const stats = levels(audio);
  const integrated =
    stats.seconds >= 0.4 && stats.peak > 0 ? lufs(audio.channels, { fs: audio.sampleRate }) : null;
  const tp = stats.peak > 0 ? truepeak(audio.channels, { fs: audio.sampleRate }) : null;
  return {
    ...stats,
    lufs: integrated !== null && Number.isFinite(integrated) ? integrated : null,
    truePeakDb: tp !== null && Number.isFinite(tp) ? tp : null,
  };
}
export type AudioStats = ReturnType<typeof measure>;

export function trimBounds(audio: RenderedAudio, thresholdDb = -56): [number, number] {
  const n = checkAudio(audio);
  const threshold = linear(thresholdDb);
  let start = 0,
    end = n;
  const quiet = (i: number) => audio.channels.every((x) => Math.abs(x[i]!) < threshold);
  while (start < end && quiet(start)) start++;
  while (end > start && quiet(end - 1)) end--;
  if (end === start) throw new Error('No signal above the trim threshold.');
  return [start, end];
}

/** Build a periodic edge by overlapping the tail and start. This operation
 * shortens a loose sample. Musical loops use the separate beat-locked render. */
function overlap(x: Float32Array, frames: number): Float32Array {
  if (frames < 2 || 2 * frames >= x.length) throw new Error('Use a shorter loop crossfade.');
  const out = x.slice(0, x.length - frames);
  for (let i = 0; i < frames; i++) {
    const f = 0.5 - 0.5 * Math.cos((Math.PI * i) / (frames - 1));
    out[i] = x[out.length + i]! * (1 - f) + x[i]! * f;
  }
  return out;
}

export function processAudio(source: RenderedAudio, recipe: AudioEdit) {
  const n = checkAudio(source);
  const edit = editSchema.parse(recipe);
  const end = edit.end ?? n;
  const length = end - edit.start;
  if (end > n || length < 1) throw new Error('Trim must leave audio inside the source.');
  if (edit.fadeIn + edit.fadeOut > length) throw new Error('Fades must fit within the trimmed range.');
  const sampleRate = edit.rate || source.sampleRate;
  if (Math.round((length * sampleRate) / source.sampleRate) < 1)
    throw new Error('Too short for this sample rate.');
  let channels: Float32Array[] = source.channels.map((x) => {
    const y = x.slice(edit.start, end);
    if (edit.removeDC) {
      const mean = y.reduce((s, v) => s + v, 0) / length;
      for (let i = 0; i < length; i++) y[i]! -= mean;
    }
    for (let i = 0; i < edit.fadeIn; i++) y[i]! *= Math.sin((Math.PI * 0.5 * i) / Math.max(1, edit.fadeIn - 1));
    for (let i = 0; i < edit.fadeOut; i++)
      y[length - 1 - i]! *= Math.sin((Math.PI * 0.5 * i) / Math.max(1, edit.fadeOut - 1));
    return y;
  });
  if (edit.channels === 'mono' && channels.length === 2) {
    const [l, r] = channels as [Float32Array, Float32Array];
    for (let i = 0; i < length; i++) l[i] = (l[i]! + r[i]!) * 0.5;
    channels = [l];
  } else if (edit.channels === 'left' || edit.channels === 'right') {
    if (edit.channels === 'right' && channels.length === 1)
      throw new Error('Source is mono. Choose the source channel.');
    channels = [channels[edit.channels === 'right' ? 1 : 0]!];
  } else if (edit.channels === 'stereo' && channels.length === 1) channels.push(channels[0]!.slice());
  if (source.sampleRate !== sampleRate) {
    channels = channels.map((x) => sinc(x, { from: source.sampleRate, to: sampleRate }));
  }
  if (edit.loop && edit.smoothMs > 0) {
    channels = channels.map((x) => overlap(x, Math.round((edit.smoothMs * sampleRate) / 1000)));
  }
  const pcm = { channels, sampleRate };
  const input = measure(pcm);
  let requested = edit.gain;
  if (edit.normalize === 'peak') {
    if (input.peakDb === null) throw new Error('Cannot normalize silence.');
    requested += edit.peakDb - input.peakDb;
  }
  if (edit.normalize === 'loudness') {
    if (input.lufs === null) throw new Error('Integrated loudness needs at least 400 ms of audible material.');
    requested += edit.targetLufs - input.lufs;
  }
  const ceiling = edit.normalize === 'off' ? decibels(0.985)! : edit.peakDb;
  const appliedDb = Math.min(
    requested,
    ceiling - Math.max(input.peakDb ?? -Infinity, input.truePeakDb ?? -Infinity)
  );
  const scale = linear(appliedDb);
  if (scale !== 1) for (const c of channels) for (let i = 0; i < c.length; i++) c[i]! *= scale;
  return {
    pcm,
    edit,
    appliedDb,
    limited: appliedDb < requested - 1e-5,
    stats: scale === 1 ? input : measure(pcm),
  };
}

/** Add a second sound without writing through either source. Offset in
 * seconds is rounded to a frame on the timeline of the first source. */
export function mixAudio(
  base: RenderedAudio,
  add: RenderedAudio,
  offsetSec: number,
  levelDb: number
): RenderedAudio {
  const n = checkAudio(base);
  checkAudio(add);
  if (
    !Number.isFinite(offsetSec) ||
    offsetSec < 0 ||
    offsetSec > n / base.sampleRate ||
    !Number.isFinite(levelDb) ||
    levelDb < -60 ||
    levelDb > 12
  )
    throw new Error('Check the placement and level of the second clip.');
  const offset = Math.round(offsetSec * base.sampleRate);
  const extra = add.channels.map((x) =>
    add.sampleRate === base.sampleRate ? x : sinc(x, { from: add.sampleRate, to: base.sampleRate })
  );
  const frames = Math.max(n, offset + extra[0]!.length);
  if (frames > base.sampleRate * 610) throw new Error('Mixed audio is too long.');
  const channels = Array.from({ length: Math.max(base.channels.length, extra.length) }, (_, i) => {
    const x = new Float32Array(frames);
    x.set(base.channels[i] ?? base.channels[0]!);
    const y = extra[i] ?? extra[0]!;
    const gain = linear(levelDb);
    for (let j = 0; j < y.length; j++) x[j + offset]! += gain * y[j]!;
    return x;
  });
  return { channels, sampleRate: base.sampleRate };
}
