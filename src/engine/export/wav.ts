/**
 * WAV encoding for offline renders. 16-bit PCM, stereo interleaved, with
 * peak protection that preserves dynamics (only scales when clipping would
 * occur, never normalizes quietly-mixed passages up).
 */

export interface RenderedAudio {
  channels: Float32Array[]; // [left, right]
  sampleRate: number;
}

export function checkAudio({channels, sampleRate}: RenderedAudio) {
  const n=channels[0]?.length??0;
  if(!Number.isInteger(sampleRate) || sampleRate<8000 || sampleRate>96000 ||
    channels.length<1 || channels.length>2 || !n || n>sampleRate*610 ||
    channels.some(x=>x.length!==n)) throw new Error('Expected a bounded mono or stereo signal with equal channel lengths.');
  for(const x of channels) for(let i=0;i<n;i++) if(!Number.isFinite(x[i])) throw new Error('Invalid audio sample.');
  return n;
}

export function encodeWav(rendered: RenderedAudio, loop?: { start:number; endExclusive:number }): Uint8Array {
  const frames=checkAudio(rendered);
  if(loop && (!Number.isInteger(loop.start)||!Number.isInteger(loop.endExclusive)||
    loop.start<0||loop.start>=loop.endExclusive||loop.endExclusive>frames))throw new Error('Invalid loop frames.');
  const { channels, sampleRate } = rendered;
  const numChannels = channels.length;
  const length = channels[0]?.length ?? 0;

  // Peak protection: scale down only if the render would clip.
  let peak = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      const a = Math.abs(ch[i]!);
      if (a > peak) peak = a;
    }
  }
  const gain = peak > 0.985 ? 0.985 / peak : 1;

  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = length * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize + (loop ? 68 : 0));
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, buffer.byteLength - 8, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true); // byte rate
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < numChannels; c++) {
      const v = Math.max(-1, Math.min(1, (channels[c]![i] ?? 0) * gain));
      view.setInt16(offset, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      offset += 2;
    }
  }
  if(loop) {
    // RIFF 'smpl' uses an inclusive last frame. A trailing chunk preserves
    // compatibility with PCM parsers that require 'data' at offset 36.
    writeAscii(view,offset,'smpl');
    view.setUint32(offset+4,60,true);
    view.setUint32(offset+16,Math.round(1e9/sampleRate),true);
    view.setUint32(offset+20,60,true);
    view.setUint32(offset+36,1,true);
    view.setUint32(offset+52,loop.start,true);
    view.setUint32(offset+56,loop.endExclusive-1,true);
  }
  return new Uint8Array(buffer);
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
}
