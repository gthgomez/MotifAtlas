import type { Composition, Track } from '../core/types';
import { SCALES } from '../theory/scales';
import { getInstrument, PERCUSSION_DRUM_IDS } from '../profiles/instruments';

/**
 * Standard MIDI file export (format 1, 480 PPQ). One MIDI track per
 * composition track plus a meta track with tempo, time signature, section
 * markers, and loop markers. Percussion maps to channel 9 with General MIDI
 * drum note numbers.
 */

/** GM-like program map for our synthesized instruments. */
export const INSTRUMENT_PROGRAMS: Record<string, number> = {
  'wood-flute': 73,
  'felt-harp': 46,
  'march-horns': 61,
  'viola-section': 48,
  'low-brass': 57,
  'cello-motor': 42,
  'battle-brass': 61,
  'battle-strings': 48,
  'concert-brass': 61,
  'bowed-ostinato': 48,
  'picked-bass': 34,
  'festival-reed': 71,
  'brass-lead': 61, // Brass Section
  'french-horn': 60, // French Horn
  'pulse-lead': 80, // Lead 1 (square)
  'triangle-lead': 82, // Lead 3 (calliope)
  piano: 0, // Acoustic Grand
  'electric-piano': 4, // Electric Piano 1
  'music-box': 10, // Music Box
  'pluck-bass': 34, // Electric Bass (finger)
  'string-pad': 48, // String Ensemble 1
  'analog-pad': 89, // Pad 2 (warm)
  timpani: 47, // Pitched GM voice, independent of the unpitched kit.
};

/** A channel hint belongs to the original orchestration. A kit can replace
 * a piano and vice versa. Only overflow or additional kits need a second port. */
export function midiRoutes(comp: Composition) {
  const busy = new Set<number>();
  const melodic = Array.from({ length: 16 }, (_, i) => i).filter((i) => i !== 9);
  let kits = 0;
  return comp.tracks.map(({ instrumentId, channel }) => {
    if (instrumentId !== 'timpani' && getInstrument(instrumentId).family === 'percussion') {
      return { channel: 9, port: kits++ };
    }
    const preferred = channel === 9 ? 6 : channel;
    const next = !busy.has(preferred) ? preferred : melodic.find((i) => !busy.has(i));
    if (next === undefined) return { channel: 0, port: 1 }; // Native scores have at most 16 tracks.
    busy.add(next);
    return { channel: next, port: 0 };
  });
}

export function exportMidi(comp: Composition): Uint8Array {
  const metaTrack = buildMetaTrack(comp);
  const routes = midiRoutes(comp);
  const tracks = comp.tracks.map((t, i) => buildTrackData(t, routes[i]!));
  return buildSmf([metaTrack, ...tracks], comp.ppq);
}

function buildSmf(tracks: number[][], ppq: number): Uint8Array {
  const trackBuffers = tracks.map((data) => {
    const chunk = new Uint8Array(8 + data.length);
    writeAscii(chunk, 0, 'MTrk');
    setU32(chunk, 4, data.length);
    chunk.set(data, 8);
    return chunk;
  });
  const header = new Uint8Array(14);
  writeAscii(header, 0, 'MThd');
  setU32(header, 4, 6);
  setU16(header, 8, 1); // format 1
  setU16(header, 10, tracks.length);
  setU16(header, 12, ppq); // PPQ
  const total = 14 + trackBuffers.reduce((a, b) => a + b.length, 0);
  const out = new Uint8Array(total);
  out.set(header, 0);
  let offset = 14;
  for (const tb of trackBuffers) {
    out.set(tb, offset);
    offset += tb.length;
  }
  return out;
}

function timedTrack(events: Array<{ tick: number; bytes: number[]; order?: number }>, end: number): number[] {
  events.sort((a, b) => a.tick - b.tick || (a.order ?? 0) - (b.order ?? 0));
  const out: number[] = [];
  let last = 0;
  for (const ev of events) {
    out.push(...encodeVlq(ev.tick - last), ...ev.bytes);
    last = ev.tick;
  }
  out.push(...encodeVlq(Math.max(0, end - last)), 0xff, 0x2f, 0);
  return out;
}

function buildMetaTrack(comp: Composition): number[] {
  const events: Array<{ tick: number; bytes: number[] }> = [];
  const add = (tick: number, ...bytes: number[]) => events.push({ tick, bytes });
  add(0, 0xff, 0x03, ...encodeText(`Motif Atlas - ${comp.title}`));
  const uspq = Math.round(60_000_000 / comp.meta.resolved.tempo);
  add(0, 0xff, 0x51, 3, (uspq >> 16) & 255, (uspq >> 8) & 255, uspq & 255);
  const { beats, beatUnit } = comp.meta.resolved.timeSignature;
  add(0, 0xff, 0x58, 4, beats, Math.log2(beatUnit), 24, 8);
  // A modal key signature uses its parent major/minor key, not a false accidental count.
  const key = comp.meta.resolved.key;
  const minor = SCALES[key.mode]?.family === 'minor';
  const modeOffsets: Record<string, number> = { dorian: -2, phrygian: -4, lydian: -5, mixolydian: -7 };
  const parent = (key.rootPc + (minor ? 3 : (modeOffsets[key.mode] ?? 0)) + 12) % 12;
  const fifths = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5][parent]!;
  add(0, 0xff, 0x59, 2, fifths & 255, minor ? 1 : 0);
  for (const section of comp.sections)
    add(section.startBar * barsTicks(comp), 0xff, 6, ...encodeText(`section:${section.label}`));
  add(comp.loop.startTick, 0xff, 6, ...encodeText('loop_start'));
  add(comp.loop.endTick, 0xff, 6, ...encodeText('loop_end'));
  return timedTrack(events, comp.totalTicks);
}

function buildTrackData(track: Track, { channel, port }: { channel: number; port: number }): number[] {
  const isPerc = channel === 9;
  const events: Array<{ tick: number; bytes: number[]; order?: number }> = [
    { tick: 0, bytes: [0xff, 3, ...encodeText(track.name)], order: -3 },
    { tick: 0, bytes: [0xb0 | channel, 7, Math.round(track.volume * 127)], order: -2 },
    { tick: 0, bytes: [0xb0 | channel, 10, Math.round((track.pan + 1) * 63.5)], order: -2 },
  ];
  if (port) events.push({ tick: 0, bytes: [0xff, 0x21, 1, port], order: -3 });
  if (!isPerc)
    events.push({ tick: 0, bytes: [0xc0 | channel, track.sampleProgram ?? INSTRUMENT_PROGRAMS[track.instrumentId] ?? 0], order: -2 });
  for (const ev of track.events) {
    const pitch = isPerc ? percPitch(ev.pitch) : ev.pitch;
    events.push({ tick: ev.start, bytes: [0x90 | channel, pitch, ev.velocity], order: 1 });
    events.push({ tick: ev.start + ev.duration, bytes: [0x80 | channel, pitch, 0], order: 0 });
  }
  return timedTrack(events, Math.max(0, ...track.events.map((e) => e.start + e.duration)));
}

/** The unassigned kit fallback in our synth is a soft, high tick. */
function percPitch(pitch: number): number {
  const values = Object.values(PERCUSSION_DRUM_IDS);
  if (values.includes(pitch)) return pitch;
  return 76; // General MIDI high wood block.
}

function barsTicks(comp: Composition): number {
  return (comp.ppq * comp.meta.resolved.timeSignature.beats * 4) / comp.meta.resolved.timeSignature.beatUnit;
}

function encodeVlq(value: number): number[] {
  let v = Math.max(0, Math.round(value));
  const bytes = [v & 0x7f];
  v >>= 7;
  while (v > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
    v >>= 7;
  }
  return bytes;
}

function encodeText(text: string): number[] {
  const chars = Array.from(new TextEncoder().encode(text));
  return [...encodeVlq(chars.length), ...chars];
}

function writeAscii(buf: Uint8Array, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) buf[offset + i] = text.charCodeAt(i);
}

function setU16(buf: Uint8Array, offset: number, value: number): void {
  buf[offset] = (value >> 8) & 0xff;
  buf[offset + 1] = value & 0xff;
}

function setU32(buf: Uint8Array, offset: number, value: number): void {
  buf[offset] = (value >> 24) & 0xff;
  buf[offset + 1] = (value >> 16) & 0xff;
  buf[offset + 2] = (value >> 8) & 0xff;
  buf[offset + 3] = value & 0xff;
}

/** Minimal MIDI parser for export verification (header + note extraction). */
export interface MidiParseResult {
  format: number;
  tracks: number;
  division: number;
  tempo: number;
  timeSignature: [number, number];
  noteCount: number;
  firstNotes: Array<{ track: number; pitch: number; startTick: number; durationTicks: number }>;
}

export function parseMidi(data: Uint8Array): MidiParseResult {
  if (data.length < 14) throw new Error('MIDI file too short');
  const ascii = (o: number, n: number) =>
    Array.from(data.slice(o, o + n))
      .map((b) => String.fromCharCode(b))
      .join('');
  if (ascii(0, 4) !== 'MThd') throw new Error('Bad MIDI header');
  const division = data[12]! * 256 + data[13]!;
  let offset = 14;
  const format = data[8]! * 256 + data[9]!;
  const trackCount = data[10]! * 256 + data[11]!;
  let tempo = 120;
  let timeSignature: [number, number] = [4, 4];
  let noteCount = 0;
  const firstNotes: MidiParseResult['firstNotes'] = [];
  for (let t = 0; t < trackCount && offset < data.length; t++) {
    if (ascii(offset, 4) !== 'MTrk') throw new Error(`Bad track chunk at ${offset}`);
    const len =
      (data[offset + 4]! << 24) | (data[offset + 5]! << 16) | (data[offset + 6]! << 8) | data[offset + 7]!;
    const end = offset + 8 + len;
    if (len < 0 || end > data.length) throw new Error('Truncated MIDI track');
    let pos = offset + 8;
    let runningStatus = 0;
    let tick = 0;
    const open = new Map<number, Array<{ start: number; captured?: MidiParseResult['firstNotes'][number] }>>();
    while (pos < end) {
      const delta = readVlq(data, pos);
      pos += delta.bytes;
      tick += delta.value;
      let status = data[pos]!;
      if (status < 0x80) {
        status = runningStatus;
      } else {
        runningStatus = status;
        pos++;
      }
      if (status < 0x80) throw new Error('Invalid running status');
      const type = status & 0xf0;
      const channel = status & 0x0f;
      if (status === 0xff) {
        const meta = data[pos]!;
        pos++;
        const len2 = readVlq(data, pos);
        pos += len2.bytes;
        if (meta === 0x51 && len2.value === 3) {
          tempo = Math.round(60_000_000 / ((data[pos]! << 16) | (data[pos + 1]! << 8) | data[pos + 2]!));
        }
        if (meta === 0x58 && len2.value >= 2) {
          timeSignature = [data[pos]!, 2 ** data[pos + 1]!];
        }
        pos += len2.value;
        if (pos > end) throw new Error('Truncated MIDI metadata');
        continue;
      }
      if (type === 0x90 || type === 0x80) {
        if (pos + 2 > end) throw new Error('Truncated MIDI note');
        const pitch = data[pos]!,
          vel = data[pos + 1]!;
        pos += 2;
        const key = channel * 128 + pitch;
        if (type === 0x90 && vel > 0) {
          if (channel !== 9) noteCount++;
          const captured =
            channel !== 9 && firstNotes.length < 8
              ? { track: t, pitch, startTick: tick, durationTicks: 0 }
              : undefined;
          if (captured) firstNotes.push(captured);
          const queue = open.get(key) ?? [];
          queue.push({ start: tick, captured });
          open.set(key, queue);
        } else {
          const note = open.get(key)?.shift();
          if (note?.captured) note.captured.durationTicks = tick - note.start;
        }
        continue;
      }
      // Other channel messages: skip known lengths.
      if (type === 0xc0 || type === 0xd0) pos += 1;
      else if (type >= 0x80) pos += 2;
    }
    offset = end;
  }
  return { format, tracks: trackCount, division, tempo, timeSignature, noteCount, firstNotes };
}

function readVlq(data: Uint8Array, pos: number): { value: number; bytes: number } {
  let value = 0;
  let bytes = 0;
  for (;;) {
    if (pos + bytes >= data.length || bytes >= 4) throw new Error('Invalid MIDI variable-length quantity');
    const b = data[pos + bytes]!;
    bytes++;
    value = (value << 7) | (b & 0x7f);
    if ((b & 0x80) === 0) break;
    if (bytes > 4) break;
  }
  return { value, bytes };
}
