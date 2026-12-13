import { describe, it, expect } from 'vitest';
import { ticksPerBar, ticksToSeconds, secondsToTicks, quantize } from '../../src/engine';
describe('integer musical clock', () => {
  it('converts ticks to seconds and back across tempos without cumulative drift', () => {
    for (const bpm of [60, 97, 132, 220]) for (const tick of [0, 120, 480, 61440, 122880]) {
      expect(secondsToTicks(ticksToSeconds(tick, bpm), bpm)).toBe(tick);
    }
  });
  it('represents 3/4 and 4/4 bars exactly and quantizes rhythmic positions', () => {
    expect(ticksPerBar({ beats: 3, beatUnit: 4 })).toBe(1440);
    expect(ticksPerBar({ beats: 4, beatUnit: 4 })).toBe(1920);
    expect(quantize(499, 4)).toBe(480);
  });
});
