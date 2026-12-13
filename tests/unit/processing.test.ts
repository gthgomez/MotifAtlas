import { test, expect } from 'vitest';
import {
  decodeWav,
  defaultEdit,
  encodeVorbis,
  encodeWav,
  levels,
  measure,
  mixAudio,
  processAudio,
  robloxCheck,
  trimBounds,
} from '../../src/engine';
const tone = (hz: number, rate = 48000, amplitude = 0.5, sec = 1) =>
  Float32Array.from(
    { length: Math.round(rate * sec) },
    (_, i) => amplitude * Math.sin((i * 2 * Math.PI * hz) / rate)
  );
const stereo = { channels: [tone(440), tone(880)], sampleRate: 48000 };

test('PCM stereo, numeric loop ends and channel identity survive real RIFF encoding', () => {
  const bytes = encodeWav(stereo, { start: 200, endExclusive: 46000 });
  const r = decodeWav(bytes);
  expect(r.loop).toEqual({ start: 200, endExclusive: 46000 });
  expect(r.channels.map((x) => x[123])).toEqual(stereo.channels.map((x) => expect.closeTo(x[123]!, 3)));
  const v = new DataView(bytes.buffer);
  expect(v.getUint32(bytes.length - 12, true)).toBe(45999);
  expect(() => encodeWav(stereo, { start: 0, endExclusive: 48001 })).toThrow();
  expect(() => decodeWav(bytes.subarray(1))).toThrow();
  for (const [at, value] of [
    [16, 0xffffffff],
    [22, 0],
    [28, 245],
    [40, 800000],
    [bytes.length - 12, 800000],
  ] as const) {
    const clone = bytes.slice();
    new DataView(clone.buffer).setUint32(at, value, true);
    expect(() => decodeWav(clone)).toThrow();
  }
  expect(() => encodeWav({ channels: [new Float32Array([NaN])], sampleRate: 48000 })).toThrow();
  expect(() => encodeWav({ ...stereo, channels: [tone(500), tone(100, 44100)] })).toThrow();
});

test('frame cuts, fades, crossfade, DC and explicit channel conversion leave sources unmodified', () => {
  const a = new Float32Array(1000),
    b = a.slice();
  a.fill(0.25, 91, 952);
  b.fill(0.5, 22, 802);
  const src = { channels: [a, b], sampleRate: 48000 };
  expect(trimBounds(src)).toEqual([22, 952]);
  const e = { ...defaultEdit(), start: 22, end: 952, fadeIn: 24, fadeOut: 64 };
  const out = processAudio(src, { ...e, channels: 'mono' });
  expect(out.pcm.channels).toHaveLength(1);
  expect(out.stats.frames).toBe(930);
  expect(out.pcm.channels[0]![0]).toBe(0);
  expect(out.pcm.channels[0]![100]).toBe(0.375);
  expect(out.pcm.channels[0]![929]).toBe(0);
  expect(processAudio(src, { ...e, channels: 'right' }).pcm.channels[0]![100]).toBe(0.5);
  const dc = processAudio(src, { ...defaultEdit(), removeDC: true });
  for (const c of dc.stats.byChannel) expect(Math.abs(c.dc)).toBeLessThan(1e-6);
  expect(src.channels[1]![22]).toBe(0.5);
  expect(processAudio(src, { ...e, loop: true, smoothMs: 3 }).stats.frames).toBe(930 - 144);
  expect(() => processAudio(src, { ...e, fadeIn: 2000 })).toThrow();
  expect(() => processAudio(src, { ...e, loop: true, smoothMs: 95 })).toThrow();
  expect(() => processAudio(src, { ...e, end: 1500 })).toThrow();
});

test('filtered conversion keeps passband but rejects aliases compared to unfiltered decimation', () => {
  const high = tone(18750);
  const source = { channels: [tone(1000), high], sampleRate: 48000 };
  const converted = processAudio(source, { ...defaultEdit(), rate: 22050 });
  expect(converted.stats.frames).toBe(22050);
  const trim = (x: Float32Array) => levels({ channels: [x.slice(100, -100)], sampleRate: 22050 }).rms;
  const aliased = Float32Array.from({ length: 22050 }, (_, i) => high[Math.floor((i * 48000) / 22050)]!);
  expect(trim(aliased)).toBeGreaterThan(0.3);
  expect(trim(converted.pcm.channels[0]!)).toBeCloseTo(0.5 / Math.SQRT2, 3);
  expect(trim(converted.pcm.channels[1]!)).toBeLessThan(trim(aliased) * 0.001);
});

test('loudness, peak, silence, short cues and a broken seam are distinct', () => {
  const mono = { channels: [tone(1000)], sampleRate: 48000 };
  const m = measure(mono);
  expect(m.peakDb).toBeCloseTo(-6.02, 1);
  expect(m.rmsDb).toBeCloseTo(-9.03, 1);
  expect(m.lufs).toBeCloseTo(-9.02, 1);
  expect(m.truePeakDb).toBeCloseTo(-6, 0);
  const normalized = processAudio(mono, { ...defaultEdit(), normalize: 'loudness', targetLufs: -18 });
  expect(normalized.stats.lufs).toBeCloseTo(-18, 1);
  const broken = tone(1000);
  broken[0] = 1;
  expect(measure({ channels: [broken], sampleRate: 48000 }).seam).toBeGreaterThan(0.9);
  const silent = { channels: [new Float32Array(48000)], sampleRate: 48000 };
  expect(measure(silent).lufs).toBeNull();
  expect(measure({ channels: [tone(440, 48000, 0.5, 0.11)], sampleRate: 48000 }).lufs).toBeNull();
  expect(() => processAudio(silent, { ...defaultEdit(), normalize: 'peak' })).toThrow();
  expect(() => trimBounds(silent)).toThrow();
});

test('mix placement, optional Ogg stream and Roblox size limits', async () => {
  const added = mixAudio(stereo, { channels: [tone(440, 44100)], sampleRate: 44100 }, 0.2, -6);
  expect(added.channels[1]!.length).toBe(57600);
  expect(added.channels[0]![1234]).toBe(stereo.channels[0]![1234]);
  const bytes = await encodeVorbis(stereo);
  expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe('OggS');
  expect(bytes.length).toBeGreaterThan(4000);
  expect(robloxCheck(19999999, 419, 48000, 2)).toEqual([]);
  expect(robloxCheck(20000000, 420, 96000, 4)).toHaveLength(4);
});
