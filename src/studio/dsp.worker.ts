import { processAudio, type AudioEdit } from '../engine/audio/pcm';
import { renderSfx, type SfxRecipe } from '../engine/sfx';
import type { RenderedAudio } from '../engine/export/wav';

export type Request = { source: RenderedAudio | SfxRecipe; edit: AudioEdit };
export type Response = { audio: ReturnType<typeof processAudio> } | { error: string };
self.onmessage = ({ data: { source, edit } }: MessageEvent<Request>) => {
  try {
    const pcm = 'presetId' in source ? renderSfx(source) : source;
    const audio = processAudio(pcm, edit);
    self.postMessage({ audio }, { transfer: audio.pcm.channels.map((c) => c.buffer) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
