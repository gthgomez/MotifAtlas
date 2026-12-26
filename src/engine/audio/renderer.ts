import type { Composition, NoteEvent, Track } from '../core/types';
import { getPalette } from '../profiles/palettes';
import { encodeWav, type RenderedAudio } from '../export/wav';
import { createMixGraph } from './engine';
import { linear, measure } from './pcm';
import { getInstrumentBuilder } from './instruments';

export interface RenderOptions {
  sampleRate?: number;
  /** A full, non-looping file includes this much release. */
  tailSec?: number;
  paletteId?: string;
  /** Exclude the intro, warm up the effects, and retain exactly one cycle. */
  loopBody?: boolean;
}

interface Timed {
  note: NoteEvent;
  when: number;
  length: number;
}

function timing(comp: Composition, opts: RenderOptions) {
  const sampleRate = opts.sampleRate ?? 44100;
  // A one-shot stinger needs room for the hall decay, without an extra
  // two seconds of silence before the next game event.
  const ending = ['victory', 'defeat'].includes(comp.meta.resolved.sceneId);
  const tailSec = opts.tailSec ?? (ending ? 2 : 4);
  if (
    !Number.isInteger(sampleRate) ||
    sampleRate < 8000 ||
    sampleRate > 96000 ||
    !Number.isFinite(tailSec) ||
    tailSec < 0 ||
    tailSec > 10
  )
    throw new Error('Invalid render options');
  if (!Number.isFinite(comp.durationSec) || comp.durationSec <= 0 || comp.durationSec > 600)
    throw new Error('Invalid composition render duration');
  const seconds = 60 / (comp.meta.resolved.tempo * comp.ppq);
  const from = opts.loopBody ? comp.loop.startTick : 0;
  const to = opts.loopBody ? comp.loop.endTick : comp.totalTicks;
  const length = opts.loopBody
    ? Math.round((to - from) * seconds * sampleRate)
    : Math.ceil((comp.durationSec + tailSec) * sampleRate);
  if (
    !Number.isSafeInteger(length) ||
    length > 610 * sampleRate ||
    length < 1 ||
    (opts.loopBody && length < sampleRate * 0.25)
  )
    throw new Error('Loop must contain at least a quarter second of music.');
  // Render a preceding partial cycle so delay and reverb are already present.
  // Render through the wrap as well: the first few ms can then be stitched
  // to the actual continuation without shortening the musical clock.
  const pre = opts.loopBody ? Math.min(length, Math.round(6 * sampleRate)) : 0;
  const post = opts.loopBody ? Math.round(0.018 * sampleRate) : 0;
  const frames = pre + length + post;
  const events = (track: Track) => {
    const timed: Timed[] = [];
    for (const note of track.events) {
      if (note.start < from || note.start >= to) continue;
      const when = (note.start - from) * seconds;
      const gate = Math.min(note.duration, to - note.start) * seconds;
      for (const offset of opts.loopBody ? [-length, 0, length] : [0]) {
        const start = (pre + offset) / sampleRate + when;
        if (start >= -0.0000001 && start < frames / sampleRate)
          timed.push({ note, when: Math.max(0, start), length: gate });
      }
    }
    return timed.sort((a, b) => a.when - b.when);
  };
  const cut = (x: Float32Array) => {
    if (!opts.loopBody) return x;
    const body = x.slice(pre, pre + length);
    for (let i = 0; i < post; i++) {
      const blend = 0.5 - 0.5 * Math.cos((Math.PI * i) / (post - 1));
      body[i] = x[pre + length + i]! * (1 - blend) + body[i]! * blend;
    }
    return body;
  };
  return { sampleRate, frames, length, events, cut };
}

async function render(comp: Composition, opts: RenderOptions, linearBus: boolean): Promise<RenderedAudio> {
  const t = timing(comp, opts);
  const tempo = comp.meta.resolved.tempo;
  const ctx = new OfflineAudioContext(2, t.frames, t.sampleRate);
  const graph = createMixGraph(ctx, { tempoBpm: tempo, masterVolume: 0.9, linearBus });
  const palette = opts.paletteId && opts.paletteId !== 'style-default' ? getPalette(opts.paletteId) : null;
  const streams = comp.tracks
    .filter((track) => track.volume > 0)
    .map((track) => {
      const channel = graph.createTrackChannel(track.role);
      channel.gain.gain.setValueAtTime(track.volume, 0);
      channel.pan.pan.value = track.pan;
      const id =
        track.instrumentId === 'timpani' ? 'timpani' : (palette?.mapping[track.role] ?? track.instrumentId);
      return { events: t.events(track), ptr: 0, voice: getInstrumentBuilder(id)(ctx, channel.input, tempo) };
    });
  // Bound simultaneous Web Audio nodes for long renders and untrusted scores.
  const blocks = new Uint16Array(Math.ceil(t.frames / (4 * t.sampleRate)));
  for (const stream of streams)
    for (const event of stream.events) {
      const slot = Math.floor(event.when / 4);
      if (++blocks[slot]! > 3500)
        throw new Error('Too many simultaneous notes. Thin this arrangement before rendering.');
    }
  function schedule(end: number) {
    for (const stream of streams) {
      while (stream.ptr < stream.events.length) {
        const { note, when, length } = stream.events[stream.ptr]!;
        if (when >= end) break;
        stream.voice(when, note.pitch, note.velocity, length, note.articulation);
        stream.ptr++;
      }
    }
  }
  let boundary = 4;
  schedule(boundary);
  const suspend = () => (boundary * t.sampleRate < t.frames ? ctx.suspend(boundary) : null);
  let next = suspend();
  const rendering = ctx.startRendering();
  while (next) {
    await next;
    boundary += 4;
    try {
      schedule(boundary);
      next = suspend();
    } finally {
      // Even an unexpected instrument failure must release the offline context.
      await ctx.resume();
    }
  }
  const rendered = await rendering;
  return {
    channels: [t.cut(rendered.getChannelData(0)), t.cut(rendered.getChannelData(1))],
    sampleRate: t.sampleRate,
  };
}

export function renderComposition(comp: Composition, opts: RenderOptions = {}): Promise<RenderedAudio> {
  return render(comp, opts, false);
}

export async function renderCompositionToWav(comp: Composition, opts: RenderOptions = {}): Promise<Uint8Array> {
  const pcm = await renderComposition(comp, opts);
  return encodeWav(pcm, opts.loopBody ? { start: 0, endExclusive: pcm.channels[0]!.length } : undefined);
}

export type StemId = 'bed' | 'theme' | 'drive';
export type Stem = { id: StemId; roles: string[]; pcm: RenderedAudio };
export const layerGains = {
  explore: { bed: 1, theme: 0.82, drive: 0.12 },
  danger: { bed: 0.94, theme: 0.39, drive: 0.62 },
  combat: { bed: 1, theme: 1, drive: 1 },
  night: { bed: 0.72, theme: 0.26, drive: 0 },
} as const;
export type Intensity = keyof typeof layerGains;

const isTheme = (role: string) => role === 'lead' || role === 'counter';

// Audio review only needs two buffers. Reuse the accompaniment buffer for
// the additive mix so even 64 bars at 40 BPM fit the stem memory budget.
export async function renderReviewMix(comp: Composition) {
  const opts = { sampleRate: 22050, tailSec: 0 };
  const tracks = comp.tracks.filter(t => t.volume > 0 && t.events.length);
  if (!tracks.length) throw new Error('No audible layers. Check mute and solo settings.');
  const theme = tracks.filter(t => isTheme(t.role));
  const backing = tracks.filter(t => !isTheme(t.role));
  if (!theme.length || !backing.length) return { mix: await render({ ...comp, tracks }, opts, true) };
  const melody = await render({ ...comp, tracks: theme }, opts, true);
  const mix = await render({ ...comp, tracks: backing }, opts, true);
  mix.channels.forEach((channel, i) => {
    const part = melody.channels[i]!;
    for (let j = 0; j < channel.length; j++) channel[j]! += part[j]!;
  });
  return { mix, theme: melody };
}

export async function renderStems(
  comp: Composition,
  opts: RenderOptions & { targetLufs?: number } = {},
  progress?: (name: string) => void
) {
  const { length, sampleRate } = timing(comp, opts);
  if (length * 2 * 4 * 4 > 220 * 1024 * 1024)
    throw new Error('Choose a shorter cue or lower sample rate for stems (220 MiB of PCM maximum).');
  const groups: Record<StemId, Track[]> = { bed: [], theme: [], drive: [] };
  const hasRhythm = comp.tracks.some((t) => t.volume > 0 && t.role === 'percussion');
  for (const track of comp.tracks) {
    if (!track.volume || !track.events.length) continue;
    const role = track.role;
    const group =
      isTheme(role)
        ? 'theme'
        : role === 'percussion' || (role === 'bass' && !hasRhythm)
          ? 'drive'
          : 'bed';
    groups[group].push(track);
  }
  const stems: Stem[] = [];
  for (const id of Object.keys(groups) as StemId[]) {
    const tracks = groups[id];
    if (!tracks.length) continue;
    progress?.(id);
    const pcm = await render({ ...comp, tracks }, opts, true);
    if (pcm.channels.some((ch) => ch.some((x) => Math.abs(x) > 1e-6)))
      stems.push({ id, roles: tracks.map((t) => t.name), pcm });
  }
  if (!stems.length) throw new Error('No audible layers. Check mute and solo settings.');
  const channels = [new Float32Array(length), new Float32Array(length)];
  // Any combination of these gains in [0,1] must stay below full scale,
  // including a subset whose peaks used to cancel in the full mix.
  let peak = 0;
  for (let c = 0; c < 2; c++)
    for (let i = 0; i < length; i++) {
      let pos = 0,
        neg = 0;
      for (const stem of stems) {
        const x = stem.pcm.channels[c]![i]!;
        if (x > 0) pos += x;
        else neg -= x;
      }
      peak = Math.max(peak, pos, neg);
      channels[c]![i] = pos - neg;
    }
  let requested = 1;
  if (opts.targetLufs !== undefined) {
    if (!Number.isFinite(opts.targetLufs) || opts.targetLufs < -36 || opts.targetLufs > -9)
      throw new Error('Use a stem target between -36 and -9 LUFS.');
    const loudness = measure({ channels, sampleRate }).lufs;
    if (loudness !== null) requested = linear(Math.min(15, opts.targetLufs - loudness));
  }
  // Scale together. Independent normalization would defeat the mix.
  const gain = Math.min(requested, 0.85 / peak);
  for (const ch of channels) ch.fill(0);
  for (const stem of stems)
    stem.pcm.channels.forEach((ch, c) => {
      for (let i = 0; i < length; i++) {
        ch[i]! *= gain;
        channels[c]![i]! += ch[i]!;
      }
    });
  return { stems, mix: { channels, sampleRate }, gain };
}
