import { checkAudio, type RenderedAudio } from './wav';

export const MAX_WAV_BYTES = 48 * 1024 * 1024;

/** Preserve the file's native rate and original bytes. Browser decodeAudioData
 * silently changes the rate to that of the current context. */
export function decodeWav(bytes: Uint8Array) {
  if (bytes.byteLength < 44 || bytes.byteLength > MAX_WAV_BYTES) throw new Error('Choose a WAV up to 48 MiB.');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (p: number) => v.getUint16(p, true);
  const u32 = (p: number) => v.getUint32(p, true);
  const tag = (p: number) => String.fromCharCode(...bytes.subarray(p, p + 4));
  const limit = u32(4) + 8;
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE' || limit !== bytes.length)
    throw new Error('Invalid or incomplete RIFF/WAVE file.');
  let fmt = 0,
    data = 0,
    size = 0,
    loop: { start: number; endExclusive: number } | undefined;
  let chunks = 0;
  for (let pos = 12; pos < limit;) {
    if (++chunks > 2048 || pos + 8 > limit) throw new Error('Invalid RIFF structure.');
    const id = tag(pos);
    const n = u32(pos + 4);
    const p = pos + 8;
    pos = p + n + (n % 2);
    if (pos > limit) throw new Error('Truncated WAV chunk.');
    if (id === 'fmt ') {
      if (fmt || n < 16) throw new Error('Invalid WAV format chunk.');
      fmt = p;
    } else if (id === 'data') {
      if (data) throw new Error('Multiple WAV streams are unsupported.');
      data = p;
      size = n;
    } else if (id === 'smpl' && n >= 60 && u32(p + 28) > 0 && u32(p + 40) === 0) {
      loop = { start: u32(p + 44), endExclusive: u32(p + 48) + 1 };
    }
  }
  if (!fmt || !size) throw new Error('Missing format or audio data.');
  const type = u16(fmt),
    count = u16(fmt + 2),
    sampleRate = u32(fmt + 4),
    width = u16(fmt + 14) / 8,
    stride = count * width;
  if ((type !== 1 || ![2, 3, 4].includes(width)) && !(type === 3 && width === 4))
    throw new Error('Use PCM16, PCM24, PCM32 or float32 WAV.');
  if (![1, 2].includes(count) || sampleRate < 8000 || sampleRate > 96000)
    throw new Error('Use a mono or stereo WAV between 8 and 96 kHz.');
  const frames = size / stride;
  if (
    !Number.isInteger(frames) ||
    frames > sampleRate * 420 ||
    u16(fmt + 12) !== stride ||
    u32(fmt + 8) !== sampleRate * stride
  )
    throw new Error('Check WAV duration (7 min maximum), frame alignment and sample rate.');
  if (loop && (loop.start >= loop.endExclusive || loop.endExclusive > frames))
    throw new Error('Invalid WAV loop.');
  const channels = Array.from({ length: count }, (_, c) => {
    const samples = new Float32Array(frames);
    for (let i = 0, p = data + c * width; i < frames; i++, p += stride) {
      const sample =
        type === 3
          ? v.getFloat32(p, true)
          : width === 2
            ? v.getInt16(p, true) / 32768
            : width === 3
              ? (v.getUint16(p, true) + 65536 * v.getInt8(p + 2)) / 8388608
              : v.getInt32(p, true) / 2147483648;
      if (!Number.isFinite(sample) || Math.abs(sample) > 16) throw new Error('Invalid floating point audio.');
      samples[i] = sample;
    }
    return samples;
  });
  return { channels, sampleRate, loop };
}

export async function encodeVorbis(audio: RenderedAudio) {
  const frames = checkAudio(audio);
  if (audio.sampleRate > 48000) throw new Error('Choose 48 kHz or lower for Ogg Vorbis.');
  const { default: ogg } = await import('@audio/encode-ogg');
  const encoder = await ogg({ sampleRate: audio.sampleRate, channels: audio.channels.length, quality: 6 });
  const chunks: Uint8Array[] = [];
  try {
    for (let start = 0; start < frames; start += 16384) {
      chunks.push(encoder.encode(audio.channels.map((x) => x.subarray(start, start + 16384))).slice());
    }
    chunks.push(encoder.flush().slice());
    const bytes = new Uint8Array(chunks.reduce((n, a) => n + a.length, 0));
    let pos = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, pos);
      pos += chunk.length;
    }
    if (new TextDecoder().decode(bytes.slice(0, 4)) !== 'OggS') throw new Error('Ogg encode failed.');
    return bytes;
  } finally {
    encoder.free();
  }
}

export function robloxCheck(size: number, seconds: number, rate: number, channels: number) {
  const issues: string[] = [];
  if (!Number.isSafeInteger(size) || size <= 0 || size >= 20_000_000)
    issues.push('Keep the file below 20 MB. Try Ogg Vorbis or mono.');
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds >= 420)
    issues.push('Duration must be under 7 minutes.');
  if (!Number.isInteger(rate) || rate < 8000 || rate > 48000) issues.push('Choose 48 kHz or lower.');
  if (![1, 2].includes(channels)) issues.push('Use mono or stereo for this profile.');
  return issues;
}
