import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parseSoundFont, sampleVoice } from '../../src/engine/audio/sampler';

function chunk(name: string, ...payload: Buffer[]) {
  const bytes = Buffer.concat(payload), header = Buffer.alloc(8);
  header.write(name);
  header.writeUInt32LE(bytes.length, 4);
  return Buffer.concat([header, bytes, Buffer.alloc(bytes.length % 2)]);
}

function words(...values: number[]) {
  const b = Buffer.alloc(2 * values.length);
  values.forEach((v,i) => b.writeUInt16LE(v & 65535, i * 2));
  return b;
}

// Two velocity layers. The first bag of each level sets shared generators.
function fixture(target = 0) {
  const phdr = Buffer.alloc(76), inst = Buffer.alloc(44), shdr = Buffer.alloc(92);
  phdr.writeUInt16LE(2, 38+24);
  inst.writeUInt16LE(3, 22+20);
  shdr.writeUInt32LE(64,24);
  shdr.writeUInt32LE(8,28);
  shdr.writeUInt32LE(48,32);
  shdr.writeUInt32LE(16000,36);
  shdr[40] = 60;
  shdr.writeUInt16LE(1,44);
  const samples = Buffer.alloc(220);
  samples.writeInt16LE(-32768);
  samples.writeInt16LE(16384,2);
  for(let i=2;i<64;i++)samples.writeInt16LE(Math.round(14000*Math.sin(i*Math.PI/10)),2*i);
  const data = chunk('RIFF',Buffer.from('sfbk'),
    chunk('LIST',Buffer.from('sdta'),chunk('smpl',samples)),
    chunk('LIST',Buffer.from('pdta'),
      chunk('phdr',phdr),chunk('pbag',words(0,0,1,0,3,0)),
      chunk('pgen',words(51,1,43,48+72*256,41,0,0,0)),
      chunk('inst',inst),chunk('ibag',words(0,0,2,0,4,0,8,0)),
      chunk('igen',words(52,-100,48,200,44,63*256,53,target,44,64+127*256,48,0,54,1,53,0,0,0)),
      chunk('shdr',shdr)));
  return new Uint8Array(data).buffer;
}

test('combines global and local SF2 zones, with cached PCM, per-layer gain and loop seconds', () => {
  const bank = parseSoundFont(fixture());
  const soft = sampleVoice(bank,0,60,63)!;
  const strong = sampleVoice(bank,0,72,64)!;
  expect(soft.pcm).toBe(strong.pcm);
  expect(soft.pcm.length).toBe(64);
  expect(soft.pcm.slice(0,2)).toEqual(new Float32Array([-1,.5]));
  expect(soft.gain).toBeCloseTo(.1);
  expect(strong.gain).toBe(1);
  expect(soft.speed).toBe(1);
  expect(strong.speed).toBe(2);
  expect(soft.loopStart).toBeUndefined();
  expect(strong.loopStart).toBe(8/16000);
  expect(strong.loopEnd).toBe(48/16000);
  expect(sampleVoice(bank,0,73,64)).toBeUndefined();
  expect(sampleVoice(bank,0,60,0)).toBeUndefined();
  expect(sampleVoice(bank,-1,60,64)).toBeUndefined();
});

test('rejects broken RIFF boundaries and dangling sample references', () => {
  expect(() => parseSoundFont(new ArrayBuffer(5))).toThrow(/SoundFont/);
  expect(() => parseSoundFont(fixture().slice(0,-2))).toThrow(/truncated/);
  expect(() => parseSoundFont(fixture(1))).toThrow(/reference/);
  const b = fixture();
  new DataView(b).setUint32(16, 0xffffffff, true);
  expect(() => parseSoundFont(b)).toThrow(/chunk bounds/);
});

const tim = '/usr/share/sounds/sf2/TimGM6mb.sf2';
test.skipIf(!existsSync(tim))('resolves TimGM6mb melodic banks and distinct percussion notes', () => {
  const bank = parseSoundFont(new Uint8Array(readFileSync(tim)).buffer);
  for (let p=0;p<128;p++) {
    const voice = sampleVoice(bank,p,60,96)!;
    expect(voice.pcm.some(x => Math.abs(x)>.001), 'program ' + p).toBe(true);
    expect(voice.speed).toBeGreaterThan(0);
    expect(voice.speed).toBeLessThan(32);
    if (voice.loopStart !== undefined) {
      expect(voice.loopEnd).toBeGreaterThan(voice.loopStart);
      expect(voice.loopEnd).toBeLessThanOrEqual(voice.pcm.length/voice.rate);
    }
  }
  const drum = (pitch:number) => sampleVoice(bank,-1,pitch,96)!.pcm;
  expect(drum(36)).not.toBe(drum(38));
  const flute = sampleVoice(bank,73,60,96)!;
  expect(flute.rate).toBe(22500);
  expect(flute.speed).toBeCloseTo(2**((-200+49)/1200),6);
});

import { composeCue, cueSettings, parseProject, renderSession, serializeComposition } from '../../src/engine';

test('renders three aligned masters and rejects invalid custom programs and silent kits',()=>{
  const c=composeCue({...cueSettings('battle',493),bars:8,form:'A-A2-B-A'});
  const bank=parseSoundFont(fixture());
  const t=c.tracks[0]!;
  t.instrumentId='piano';
  t.sampleProgram=0;
  t.events.forEach(e=>{e.pitch=60;e.velocity=96});
  c.tracks=[t];
  const before=JSON.stringify(c);
  const mixes=(['explore','engage','critical'] as const).map(phase=>renderSession(c,phase,bank,8000));
  expect(JSON.stringify(c)).toBe(before);
  for(const m of mixes){
    expect(m.audio.channels[0]!.length).toBe(mixes[0]!.audio.channels[0]!.length);
    expect(m.meters[0]!.some(x=>x>0)).toBe(true);
    expect(m.stats.peakDbFS).toBeLessThan(0);
    expect(m.missing).toEqual([]);
    expect(parseProject(serializeComposition(m.score)).valid).toBe(true);
  }
  bank.pcm.fill(0);
  expect(()=>renderSession(c,"engage",bank)).toThrow(/silent/);
  t.sampleProgram=7;
  expect(()=>renderSession(c,'engage',bank)).toThrow('No playable notes');
  t.sampleProgram=128;
  expect(parseProject(serializeComposition(c)).valid).toBe(false);
});
