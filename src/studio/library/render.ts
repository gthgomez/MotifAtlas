import {
  defaultSfx,
  ticksPerBar,
  renderSfx,
  renderComposition,
  renderStems,
  layerGains,
  mixAudio,
  processAudio,
  decodeWav,
  encodeWav,
  encodeVorbis,
  exportMidi,
  serializeComposition,
  robloxCheck,
  measure,
  ENGINE_VERSION,
  type Composition,
  type RenderedAudio,
  type StemId,
  type AudioEdit,
} from '../../engine';
import { strToU8, zipSync } from 'fflate';
import { category, cleared, latest, sha256, type Asset, type Game, type Revision, type Source } from './model';
import { slug } from '../bridge';
import { matchKit } from './portfolio';
import { addSoundboard } from './soundboards';

export type Target = 'wav' | 'ogg' | 'roblox';
export type Files = Record<string, Uint8Array>;
export const json = (data: unknown) => strToU8(JSON.stringify(data, null, 2));
export const frames = (pcm: RenderedAudio) => pcm.channels[0]!.length;
export const loopFrames = (pcm: RenderedAudio) => ({ start: 0, endExclusive: frames(pcm) });
export function wave(pcm: RenderedAudio, loop: boolean, name = 'This sound') {
  const bytes = encodeWav(pcm, loop ? loopFrames(pcm) : undefined);
  // The float mix can be nonzero but become silent after shared gain and
  // PCM16 truncation. Check the encoded samples, excluding RIFF and smpl.
  const payload = bytes.subarray(44, 44 + frames(pcm) * pcm.channels.length * 2);
  if (!payload.some((byte) => byte !== 0))
    throw new Error(name + ' is silent at PCM16 resolution. Increase its track volume and try again.');
  return bytes;
}

export async function sourceAudio(game: Game, source: Source, loop: boolean): Promise<RenderedAudio> {
  switch (source.kind) {
    case 'music':
      return renderComposition(source.score, { loopBody: source.loopBody ?? loop });
    case 'effect':
      return renderSfx(source.recipe);
    case 'recording': {
      const data = game.sources[source.hash];
      if (!data || (await sha256(data)) !== source.hash) throw new Error('Source audio is missing or changed.');
      return decodeWav(data);
    }
  }
}

export async function prepare(game: Game, rev: Revision) {
  const base = await sourceAudio(game, rev.source, rev.edit.loop);
  if (!rev.overlay) return base;
  const second = rev.overlay;
  const added = await sourceAudio(game, second.source, second.edit.loop);
  return mixAudio(base, processAudio(added, second.edit).pcm, second.offset, second.gain);
}

export async function encodeDelivery(pcm: RenderedAudio, edit: AudioEdit, target: Target) {
  const raw = target === 'wav' ? wave(pcm, edit.loop) : await encodeVorbis(pcm);
  if (target === 'roblox') {
    const issues = robloxCheck(raw.length, frames(pcm) / pcm.sampleRate, pcm.sampleRate, pcm.channels.length);
    if (issues.length) throw new Error(issues.join(' '));
  }
  return raw;
}

export function checkDelivery(rev: Revision, stats: ReturnType<typeof measure>) {
  if (!cleared(rev)) throw new Error('Record usage rights for each source before exporting a game asset.');
  // A positive PCM16 sample below this bound truncates to zero. Require
  // at least one representable peak before delivering a game asset.
  if (stats.peak < 1 / 32767)
    throw new Error('No audible signal at PCM16 resolution. Check mute, layers and gain.');
  if (stats.clipped > 0) throw new Error('This asset clips. Lower the gain or normalize it.');
}

const MAX_PACK = 200 * 1024 * 1024;
export function zipFiles(files: Files) {
  if (Object.values(files).reduce((n, b) => n + b.length, 0) > MAX_PACK)
    throw new Error('Pack exceeds 200 MiB. Export a smaller selection.');
  // Already-encoded audio is expensive to deflate in the UI.
  return zipSync(files, { level: 0 });
}
export async function fileList(files: Files) {
  const result = [];
  for (const [path, bytes] of Object.entries(files))
    result.push({ path, bytes: bytes.byteLength, sha256: await sha256(bytes) });
  return result;
}

/** Files never carry local paths. Portable standalone originals are in
 * the game backup only. This pack references imported files by SHA-256. */
export async function libraryPack(
  game: Game,
  assets: Asset[],
  target: Target,
  progress?: (message: string) => void,
  signal?: AbortSignal
) {
  if (!assets.length) throw new Error('Choose assets for the pack.');
  for (const asset of assets)
    if (!cleared(latest(asset))) throw new Error('Check usage rights for ' + asset.name + '.');
  const files: Files = {};
  const kit = matchKit(assets);
  const webKit = kit?.key === 'reliquary' && target === 'wav';
  const board = webKit || (kit?.key === 'mananet' && target === 'ogg');
  const receipts = [];
  let size = 0;
  for (const [index, asset] of assets.entries()) {
    signal?.throwIfAborted();
    progress?.(index + 1 + ' / ' + assets.length + '   ' + asset.name);
    await new Promise((r) => setTimeout(r, 0));
    const rev = latest(asset);
    const base = String(index + 1).padStart(2, '0') + '-' + slug(asset.name).slice(0, 70);
    const event = kit?.events[index];
    if (board && rev.edit.loop)
      throw new Error(event + ' must be a one-shot. Turn off Loop selection in Editor and save a version.');
    const result = processAudio(await prepare(game, rev), rev.edit);
    checkDelivery(rev, result.stats);
    if (webKit && result.stats.seconds > 12)
      throw new Error(event + ' runs over 12 seconds in the mix. Trim this effect for the Reliquary soundboard.');
    const path = (kit ? kit.profile.folder + event : base) + (target === 'wav' ? '.wav' : '.ogg');
    const bytes = await encodeDelivery(result.pcm, rev.edit, target);
    if (webKit && bytes.length > 4 * 1024 * 1024)
      throw new Error(event + ' is larger than 4 MiB. Trim the effect or export a lower rate from Editor.');
    if ((size += bytes.length) > MAX_PACK) throw new Error('Pack exceeds 200 MiB. Export a smaller selection.');
    files[path] = bytes;
    files[base + '.recipe.json'] = json(rev);
    if (rev.source.kind === 'music') {
      files[base + '.mid'] = exportMidi(rev.source.score);
      files[base + '.motif.json'] = strToU8(serializeComposition(rev.source.score));
    }
    receipts.push({
      event,
      assetId: asset.id,
      name: asset.name,
      revision: asset.versions.length,
      category: category(rev.source),
      tags: asset.tags,
      rights: rev.rights,
      overlayRights: rev.overlay?.rights,
      path,
      recipe: base + '.recipe.json',
      loop: rev.edit.loop ? loopFrames(result.pcm) : null,
      preEncode: result.stats,
      appliedGainDb: result.appliedDb,
      operations: [
        'mix',
        'trim',
        'removeDC',
        'fades',
        'channel policy',
        'sinc resample',
        'overlap',
        'gain and peak protection',
        'encode',
      ],
      settings: rev.edit,
      sourceSha256: await sha256(JSON.stringify(rev.source)),
    });
  }
  signal?.throwIfAborted();
  if (kit) addSoundboard(files, kit.key, target);
  if (webKit) {
    // The public adapter needs only the event map and audio checksums.
    // Original filenames, provenance, project details and recipes stay private.
    files['atlas-effects.json'] = json({
      format: 'motif-atlas-library',
      version: 1,
      consumer: { profile: 'reliquary' },
      target,
      assets: receipts.map(({ event, path, loop }) => ({ event, path, loop })),
      files: await fileList(Object.fromEntries(receipts.map(({ path }) => [path, files[path]!]))),
    });
  }
  files['atlas-library.json'] = json({
    format: 'motif-atlas-library',
    version: 1,
    engine: ENGINE_VERSION,
    game: game.name,
    target,
    consumer: kit ? { profile: kit.key, source: kit.profile.source } : undefined,
    assets: receipts,
    files: await fileList(files),
  });
  return files;
}

export type AdaptiveBundle = Awaited<ReturnType<typeof buildAdaptive>>;
export async function buildAdaptive(score: Composition, progress?: (message: string) => void) {
  const bar = ticksPerBar(score.meta.resolved.timeSignature);
  if (score.loop.startTick % bar !== 0 || score.loop.endTick % bar !== 0)
    throw new Error(
      'Adaptive playback needs a loop starting and ending on bar boundaries. Use a whole-bar cue or export this selection as WAV.'
    );
  const rendered = await renderStems(score, { sampleRate: 44100, loopBody: true, targetLufs: -19 }, (id) =>
    progress?.('Rendering ' + id + '…')
  );
  const files: Files = {};
  const layers = new Set<StemId>();
  for (const stem of rendered.stems) {
    layers.add(stem.id);
    files[stem.id + '.wav'] = wave(stem.pcm, true, 'The ' + stem.id + ' layer');
  }
  for (const key of ['bed', 'theme', 'drive'] as const) {
    if (!layers.has(key))
      throw new Error(
        'The game needs bed, theme and drive. Restore the muted tracks or choose a fuller arrangement.'
      );
  }
  const pickup = defaultSfx('coin', score.meta.settings.seed);
  const event = renderSfx(pickup);
  files['event.wav'] = wave(event, false, 'The pickup');
  files['mix.wav'] = wave(rendered.mix, true, 'The full mix');
  files['score.mid'] = exportMidi(score);
  files['score.motif.json'] = strToU8(serializeComposition(score));
  files['event.recipe.json'] = json(pickup);
  const manifest = {
    format: 'motif-atlas-pack',
    version: 1,
    engine: ENGINE_VERSION,
    title: score.title,
    bpm: score.meta.resolved.tempo,
    beatsPerBar: score.meta.resolved.timeSignature.beats,
    sampleRate: rendered.mix.sampleRate,
    frames: frames(rendered.mix),
    loop: loopFrames(rendered.mix),
    scoreLoop: score.loop,
    gains: layerGains,
    masterGain: rendered.gain,
    targetLufs: -19,
    measuredMix: measure(rendered.mix),
    stems: rendered.stems.map((s) => ({ id: s.id, tracks: s.roles })),
    seed: score.meta.settings.seed,
    files: await fileList(files),
  };
  return { manifest, files };
}
