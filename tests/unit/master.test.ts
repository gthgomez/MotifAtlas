import truepeak from '@audio/loudness-truepeak';
import { it, expect } from 'vitest';
import type { Track } from '../../src/engine/core/types';
import { master, profile } from '../../src/engine/audio/master';
const rate = 16000;
const tone = (hz: number) => Float32Array.from({length:rate}, (_,i) => Math.sin(i*2*Math.PI*hz/rate));
const track = (pan = 0, volume = 1): Track => ({
  pan, volume, channel: 0, name: 'Test', id: 'test', instrumentId: 'bell', events: [], role:'lead', layerId:'lead',
});
it('keeps timing, faders, placement and inputs intact', () => {
  const x = tone(400), y = x.map(v => v/50);
  const {left,right,gains} = master([x,y,x],[track(-1),track(1,.5),track(0,0)],rate);
  expect(left.length).toBe(rate);
  expect(gains[2]).toBe(0);
  expect(left[10]).toBeCloseTo(gains[0]!*Math.SQRT2);
  expect(right[10]).toBeCloseTo(left[10]!*.5);
  expect(x[10]).toBe(1);
});
it('limits transients with both channels linked', () => {
  const x = tone(250);
  x[4] = 1000;
  const {left,right} = master([x],[track(.6)],rate);
  expect(right[4]).toBeGreaterThan(.5);
  expect(truepeak([left,right],{fs:rate})).toBeCloseTo(-2,2);
  expect(right[4]).toBeCloseTo(left[4]!*2);
});
it('discriminates low vs high energy, mono vs opposed and sample peak vs RMS', () => {
  const x = tone(40), y = tone(6000);
  const bass = profile(x,x,rate), bright = profile(y,y.map(v=>-v),rate);
  expect(bass.below150HzPct).toBeGreaterThan(98);
  expect(bass.above3000HzPct).toBeLessThan(1);
  expect(bass.crestDb).toBeCloseTo(3.01);
  expect(bass.sideEnergyPct).toBe(0);
  expect(bright.sideEnergyPct).toBeCloseTo(100);
  expect(bright.above3000HzPct).toBeGreaterThan(98);
});
it('handles silence and rejects misalignment and bad PCM', () => {
  const x = new Float32Array(5);
  const {left,right} = master([x],[track()],rate);
  expect(profile(left,right,rate).rmsDbFS).toBe(-120);
  expect(()=>master([x,x.slice(1)],[track(),track()],rate)).toThrow();
  expect(()=>master([x],[],rate)).toThrow();
  expect(()=>profile(x,x.fill(NaN),rate)).toThrow();
});
