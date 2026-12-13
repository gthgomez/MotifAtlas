import {
  composeCue,
  cueSettings,
  computeMetrics,
  defaultSfx,
  deriveSeed,
  measure,
  encodeWav,
  renderSfx,
  SFX_PRESETS,
  type Composition,
} from '../src/engine';
import { createKit, type Profile } from '../src/studio/library/portfolio';
import { backup, createGame, latest, sha256, type Asset, type Game } from '../src/studio/library/model';
import { exampleGame } from '../src/studio/library/examples';
import { gameFiles, renderGame } from '../src/studio/library/adaptive';
import { json, libraryPack, zipFiles } from '../src/studio/library/render';
import { bytesBlob, downloadBlob } from '../src/studio/bridge';

const examples = exampleGame();
const send = (name: string, bytes: Uint8Array) => downloadBlob(name, bytesBlob(bytes, 'application/octet-stream'));
const progress = (message: string) => console.log('PROGRESS ' + message);
function metrics(score: Composition) {
  const m = computeMetrics(score);
  return {
    scene: score.meta.resolved.sceneId,
    style: score.meta.resolved.styleId,
    seed: score.meta.settings.seed,
    ...m,
  };
}
export async function collect(name: string) {
  const start = performance.now();
  const music = examples.assets.filter((a) => latest(a).source.kind === 'music');
  const effects = examples.assets.filter((a) => latest(a).source.kind === 'effect');
  let bytes: Uint8Array;
  if (name === 'Glasswater.atlas.json') {
    bytes = new TextEncoder().encode(await backup(examples));
  } else if (name === 'Study.json') {
    const all = [];
    for (const a of music) {
      const s = latest(a).source;
      if (s.kind !== 'music') continue;
      const scores = [
        s.score,
        ...Array.from({ length: 7 }, (_, i) =>
          composeCue({ ...s.score.meta.settings, seed: deriveSeed(s.score.meta.settings.seed, 'study-' + i) })
        ),
      ];
      for (const score of scores) {
        const lead = score.tracks.find((t) => t.role === 'lead')!;
        all.push({
          cue: a.name,
          ...metrics(score),
          mode: score.meta.resolved.key.mode,
          pitches: lead.events.map((n) => n.pitch),
          starts: lead.events.map((n) => n.start),
          lengths: lead.events.map((n) => n.duration),
          instruments: score.tracks.map((t) => t.instrumentId),
          tempo: score.meta.resolved.tempo,
        });
      }
    }
    const family = [];
    for (const preset of SFX_PRESETS) {
      let reference: Float32Array[] | undefined;
      for (let seed = 51; seed < 55; seed++) {
        const pcm = renderSfx(defaultSfx(preset.id, seed));
        reference ??= pcm.channels;
        // Remove overall level as an explanation for variation. A gain-only
        // copy is collinear with its reference regardless of peak or hash.
        let cross = 0,
          x2 = 0,
          y2 = 0;
        for (let c = 0; c < pcm.channels.length; c++) {
          const x = reference[c]!,
            y = pcm.channels[c]!;
          if (x.length !== y.length) throw new Error('Preset duration changed');
          for (let i = 0; i < x.length; i++) {
            cross += x[i]! * y[i]!;
            x2 += x[i]! ** 2;
            y2 += y[i]! ** 2;
          }
        }
        const residual = Math.sqrt(Math.max(0, 1 - (cross * cross) / (x2 * y2)));
        family.push({
          preset: preset.id,
          seed,
          ...measure(pcm),
          pcm16Sha256: await sha256(encodeWav(pcm)),
          residual,
        });
      }
    }
    bytes = json({ all, family });
  } else if (name === 'Adaptive.zip') {
    const rev = latest(music[0]!);
    const result = await renderGame(rev, progress);
    bytes = zipFiles(await gameFiles(result, rev.rights));
  } else if (name === 'Music.zip' || name === 'Effects.zip') {
    const files = await libraryPack(examples, name === 'Music.zip' ? music : effects, 'wav', progress);
    bytes = zipFiles(files);
  } else if (name === 'ManaNet.zip' || name === 'Reliquary.zip') {
    const key = name.startsWith('Mana') ? 'mananet' : 'reliquary';
    const game = createKit(createGame(key), key, 42819);
    const files = await libraryPack(game, game.assets, key === 'mananet' ? 'ogg' : 'wav', progress);
    bytes = zipFiles(files);
  } else throw new Error('Unknown output ' + name);
  send(name, bytes);
  return {
    name,
    bytes: bytes.length,
    renderMs: Math.round(performance.now() - start),
    browser: navigator.userAgent,
  };
}
