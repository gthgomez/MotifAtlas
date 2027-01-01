/**
 * Browser-side SF2 reader for a single mono layer per voice. The GM bank
 * (0) and standard drum kit (128:0) are local data, never fetched. This is a
 * sample source, not an emulator of SoundFont envelopes, filters or modulators.
 */
type Zone = Map<number, number>;
interface Sample {
  start: number; end: number; loopStart: number; loopEnd: number;
  rate: number; key: number; correction: number;
}
export interface SoundFontBank {
  readonly presets: Map<number, Zone[]>;
  readonly instruments: Zone[][];
  readonly samples: Sample[];
  readonly pcm: Float32Array;
  readonly views: Map<string, Float32Array>;
}
export interface SampleVoice {
  /** Shared mono data. Do not modify. */
  pcm: Float32Array;
  rate: number;
  speed: number;
  gain: number;
  /** Seconds in source audio, before playbackRate. */
  loopStart?: number;
  loopEnd?: number;
}

function check(valid: boolean, message: string): asserts valid {
  if (!valid) throw new Error('Invalid or unsupported SoundFont: ' + message);
}

export function parseSoundFont(buffer: ArrayBuffer): SoundFontBank {
  const data = new DataView(buffer);
  const tag = (at: number) => String.fromCharCode(...new Uint8Array(buffer, at, 4));
  const u16 = (at: number) => data.getUint16(at, true);
  const u32 = (at: number) => data.getUint32(at, true);
  check(buffer.byteLength >= 12 && tag(0) === 'RIFF' && tag(8) === 'sfbk', 'expected SF2 RIFF');
  const limit = u32(4) + 8;
  check(limit >= 12 && limit <= data.byteLength, 'truncated RIFF');
  const blocks = new Map<string, [number, number]>();
  function readChunks(begin: number, end: number, group = '') {
    for (let i = begin; i < end;) {
      check(i + 8 <= end, 'chunk header');
      const id = tag(i), size = u32(i + 4), pos = i + 8;
      i = pos + size + (size & 1);
      check(i <= end, 'chunk bounds');
      if (!group && id === 'LIST') {
        check(size >= 4, 'LIST');
        const name = tag(pos);
        if (name === 'pdta' || name === 'sdta') readChunks(pos + 4, pos + size, name);
      } else if ((group === 'pdta' && ['phdr','pbag','pgen','inst','ibag','igen','shdr'].includes(id)) ||
                 (group === 'sdta' && id === 'smpl')) {
        check(!blocks.has(id), 'duplicate ' + id);
        blocks.set(id, [pos, size]);
      }
    }
  }
  readChunks(12, limit);
  function table(id: string, stride: number) {
    const chunk = blocks.get(id);
    check(!!chunk && chunk[1] >= stride && chunk[1] % stride === 0, id);
    const count = chunk[1] / stride;
    check(id === 'smpl' || count <= 65536, id + ' size');
    return { count, at: (i: number) => chunk[0] + i * stride };
  }
  const smpl = table('smpl', 2), shdr = table('shdr', 46);
  check(smpl.count >= 2 && smpl.count <= 64 * 1024 * 1024 && tag(smpl.at(0)) !== 'OggS', 'requires 16-bit PCM up to 128 MiB');
  const samples: Sample[] = [];
  for (let i = 0; i < shdr.count - 1; i++) {
    const p = shdr.at(i) + 20, start = u32(p), end = u32(p + 4), rate = u32(p + 16);
    check([1,2,4,8].includes(u16(p + 24)), 'embedded samples only');
    check(start < end && end <= smpl.count && rate >= 3000 && rate <= 384000, 'sample bounds or rate');
    samples.push({ start, end, loopStart:u32(p+8), loopEnd:u32(p+12), rate,
      key:data.getUint8(p+20), correction:data.getInt8(p+21) });
  }
  // Header and bag indices are half-open ranges terminated by the sentinel row.
  // Local generators override their own global zone before combining levels.
  function zones(preset: boolean, targets: number) {
    const headers = preset ? table('phdr',38) : table('inst',22);
    const bags = table(preset ? 'pbag' : 'ibag',4);
    const gens = table(preset ? 'pgen' : 'igen',4);
    const link = preset ? 41 : 53;
    const first = (i: number) => u16(headers.at(i) + (preset ? 24 : 20));
    const sets: Zone[][] = [];
    for (let i = 0; i < headers.count - 1; i++) {
      const from = first(i), to = first(i+1);
      check(from <= to && to < bags.count, 'bag index');
      const local: Zone[] = [];
      let global: Zone | undefined;
      for (let j = from; j < to; j++) {
        const start = u16(bags.at(j)), end = u16(bags.at(j+1));
        check(start <= end && end <= gens.count, 'generator index');
        const z: Zone = new Map(global);
        for (let k = start; k < end; k++) {
          const p = gens.at(k), op = u16(p);
          if (op <= 60) z.set(op, op === link ? u16(p+2) : data.getInt16(p+2,true));
        }
        const target = z.get(link);
        if (target === undefined && j === from) global = z;
        else {
          check(target !== undefined && target < targets, 'zone reference');
          local.push(z);
        }
      }
      sets.push(local);
    }
    return sets;
  }
  const instruments = zones(false, samples.length);
  const presets = new Map<number, Zone[]>(), phdr = table('phdr',38);
  zones(true, instruments.length).forEach((set,i) => {
    const p = phdr.at(i), program = u16(p+20), bank = u16(p+22);
    if (bank === 0 && program < 128) presets.set(program,set);
    if (bank === 128 && program === 0) presets.set(-1,set);
  });
  check(presets.size > 0 && samples.length > 0, 'no GM patches');
  const pcm = new Float32Array(smpl.count);
  for (let i=0; i<pcm.length; i++) pcm[i] = data.getInt16(smpl.at(i),true) / 32768;
  return {presets,instruments,samples,pcm,views:new Map()};
}

function contains(range: number | undefined, x: number) {
  return range === undefined || ((range & 255) <= x && x <= (range >>> 8));
}

/** GM 0..127, or -1 for percussion. Velocity is MIDI 1..127. */
export function sampleVoice(bank: SoundFontBank, program: number, pitch: number, velocity: number): SampleVoice | undefined {
  if (!Number.isInteger(pitch) || pitch < 0 || pitch > 127 || !(velocity > 0 && velocity <= 127)) return;
  const matches = (zone: Zone) => contains(zone.get(43),pitch) && contains(zone.get(44),velocity);
  for (const preset of bank.presets.get(program) ?? []) {
    if (!matches(preset)) continue;
    for (const z of bank.instruments[preset.get(41)!]!) {
      if (!matches(z)) continue;
      const sample = bank.samples[z.get(53)!]!;
      const offset = (fine:number, coarse:number) => (z.get(fine) ?? 0) + 32768*(z.get(coarse) ?? 0);
      const start = sample.start + offset(0,4), end = sample.end + offset(1,12);
      if (start < 0 || start >= end || end > bank.pcm.length) continue;
      const sum = (op:number, fallback=0) => (z.get(op) ?? fallback) + (preset.get(op) ?? 0);
      const root = z.get(58) ?? sample.key;
      const key = z.get(46) ?? pitch;
      const cents = (root >= 0 && root <= 127 ? (key-root)*sum(56,100) : 0)
        + 100*sum(51) + sum(52) + sample.correction;
      const speed = 2 ** (cents / 1200);
      if (!Number.isFinite(speed) || speed <= 0) continue;
      const id = start + ':' + end;
      let pcm = bank.views.get(id);
      if (!pcm) {
        pcm = bank.pcm.subarray(start,end);
        bank.views.set(id,pcm);
      }
      const rate = sample.rate;
      const result: SampleVoice = {pcm,rate,speed,gain:10 ** (-Math.max(0,sum(48))/200)};
      const lo = sample.loopStart + offset(2,45), hi = sample.loopEnd + offset(3,50);
      if (((z.get(54) ?? 0) & 1) && start <= lo && lo < hi && hi <= end) {
        result.loopStart = (lo-start)/rate;
        result.loopEnd = (hi-start)/rate;
      }
      return result;
    }
  }
  return undefined;
}
