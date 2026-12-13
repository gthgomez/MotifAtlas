import { expect, test } from 'vitest';
import { parseMidi } from 'midi-file';
import {
  composeCue,
  cueSettings,
  exportMidi,
  encodeWav,
  processAudio,
  decodeWav,
  levels,
  type Track,
} from '../../src/engine';
import { createGame, importWav, saveAsset } from '../../src/studio/library/model';
import { libraryPack, checkDelivery, buildAdaptive, wave } from '../../src/studio/library/render';

const score = composeCue(cueSettings('boss', 46810));
function track(instrumentId: string, role: Track['role'], channel: number, pitch: number): Track {
  return {
    ...score.tracks[0]!,
    instrumentId,
    role,
    channel,
    events: [{ ...score.tracks[0]!.events[0]!, start: 0, pitch }],
  };
}
function read(...tracks: Track[]) {
  const smf = parseMidi(exportMidi({ ...score, tracks }));
  return smf.tracks.slice(1).map((events) => {
    const program = events.find((event) => event.type === 'programChange');
    const note = events.find((event) => event.type === 'noteOn');
    const volume = events.find((event) => event.type === 'controller' && event.controllerType === 7);
    const pan = events.find((event) => event.type === 'controller' && event.controllerType === 10);
    if (!note || note.type !== 'noteOn') throw new Error('Expected a note');
    for (const control of [volume, pan, program])
      if (control && 'channel' in control) expect(control.channel).toBe(note.channel);
    return {
      channel: note.channel,
      pitch: note.noteNumber,
      program: program?.type === 'programChange' ? program.programNumber : null,
    };
  });
}

test('effective instruments follow melodic and kit overrides without rewriting piano notes', () => {
  const [piano, drum] = read(track('piano', 'percussion', 9, 60), track('hall-kit', 'lead', 0, 38));
  expect(piano?.channel).not.toBe(9);
  expect(piano).toMatchObject({ pitch: 60, program: 0 });
  expect(drum).toEqual({ pitch: 38, program: null, channel: 9 });
});

test('pitched drums and colliding channel hints have independent program changes and mixer control', () => {
  const notes = read(
    track('timpani', 'lead', 0, 45),
    track('timpani', 'percussion', 9, 48),
    track('music-box', 'counter', 6, 65),
    track('piano', 'harmony', 6, 62)
  );
  expect(notes.map((n) => n.program)).toEqual([47, 47, 10, 0]);
  expect(new Set(notes.map((n) => n.channel)).size).toBe(4);
  expect(notes.every((n) => n.channel !== 9)).toBe(true);
});

test('a recording entirely below PCM16 resolution cannot be delivered as an all-zero WAV', async () => {
  const samples = Float32Array.from({ length: 8000 }, (_, i) => (i % 2 === 0 ? -600 : 600) / 32767);
  const bytes = encodeWav({ channels: [samples], sampleRate: 8000 });
  const base = createGame('Faint');
  const imported = await importWav(base, bytes, 'tone.wav');
  const rev = imported.rev;
  rev.edit.gain = -60;
  rev.rights = { status: 'documented', note: 'Synthetic fixture' };
  const { pcm, stats } = processAudio(decodeWav(bytes), rev.edit);
  expect(stats.peak).toBeGreaterThan(0);
  expect(levels(decodeWav(encodeWav(pcm))).peak).toBe(0);
  expect.soft(() => checkDelivery(rev, stats)).toThrow(/signal|silence|level/i);
  const game = saveAsset(imported.game, 'Too quiet', rev);
  await expect(libraryPack(game, game.assets, 'wav')).rejects.toThrow(/signal|silence|level/i);
});

test('a second GM kit or sixteenth pitched track gets a distinct MIDI port', () => {
  const kit = track('perc-kit', 'percussion', 9, 38);
  for (const tracks of [[kit, kit], Array.from({ length: 16 }, () => track('piano', 'lead', 0, 60))]) {
    const lanes = parseMidi(exportMidi({ ...score, tracks })).tracks.slice(1);
    const addresses = lanes.map((lane) => {
      const prefix = lane.find((e) => e.type === 'portPrefix');
      const port = prefix?.type === 'portPrefix' ? prefix.port : 0;
      const note = lane.find((e) => e.type === 'noteOn');
      if (note?.type !== 'noteOn') throw new Error('Missing channel');
      return port + '-' + note.channel;
    });
    expect(new Set(addresses).size).toBe(lanes.length);
  }
});
test('MIDI minor keys retain both the accidental count and minor flag', () => {
  for (const mode of ['minor', 'melodicMinor', 'harmonicMinor', 'pentatonicMinor', 'blues']) {
    const comp = composeCue({ ...cueSettings('battle', 443), key: { mode, rootPc: 2 } });
    const meta = parseMidi(exportMidi(comp)).tracks[0]!;
    expect(meta.find((e) => e.type === 'keySignature')).toMatchObject({ key: -1, scale: 1 });
  }
});

test('native irregular score loops are rejected as clocked adaptive packs before audio allocation', async () => {
  for (const [start, end] of [
    [0, 240],
    [240, 0],
    [240, 240],
  ] as const) {
    const loop = { ...score.loop, startTick: score.loop.startTick + start, endTick: score.loop.endTick - end };
    await expect(buildAdaptive({ ...score, loop })).rejects.toThrow(/bar|measure/);
  }
});

test('studio checks PCM16 data after encoding, excluding both WAV headers and loop metadata', () => {
  for (const loop of [false, true]) {
    for (const count of [1, 2]) {
      const pcm = {
        sampleRate: 44100,
        channels: Array.from({ length: count }, () => new Float32Array(512).fill(1 / 65536)),
      };
      expect(() => wave(pcm, loop, 'The theme layer')).toThrow(/theme.*PCM16/);
      // One negative least-significant bit in the very last channel and frame.
      pcm.channels[count - 1]![511] = -1 / 32768;
      const decoded = decodeWav(wave(pcm, loop));
      expect(decoded.channels[count - 1]![511]).toBe(-1 / 32768);
      expect(!!decoded.loop).toBe(loop);
    }
  }
});
