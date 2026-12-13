import { describe, expect, it } from 'vitest';
import { defaultSfx, renderSfx, SFX_PRESETS, validateSfx, varySfx } from '../../src/engine/sfx';
import type { SfxRecipe } from '../../src/engine/sfx';
import { encodeWav } from '../../src/engine/export/wav';

function rms(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / samples.length);
}

function stepRms(samples: Float32Array): number {
  let sum = 0;
  for (let i = 1; i < samples.length; i++) sum += (samples[i]! - samples[i - 1]!) ** 2;
  return Math.sqrt(sum / (samples.length - 1));
}

function zeroCrossings(samples: Float32Array): number {
  let count = 0;
  for (let i = 1; i < samples.length; i++) if (samples[i - 1]! < 0 && samples[i]! >= 0) count++;
  return count;
}

function testTone(): SfxRecipe {
  const recipe = defaultSfx('ui-click', 11);
  recipe.duration = 0.5;
  recipe.variation = 0;
  recipe.attack = 0;
  recipe.release = 0;
  const first = recipe.layers[0]!;
  recipe.layers = [first];
  first.events = [{ ...first.events[0]!, source: 'tone', hz: 440, endHz: 440, length: 1, decay: 0 }];
  return recipe;
}

describe('sound effect library', () => {
  it('provides distinct IDs for each supported event family', () => {
    const ids = SFX_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(
      expect.arrayContaining([
        'ui-confirm',
        'notification',
        'step-stone',
        'step-grass',
        'step-water',
        'jump',
        'impact',
        'clang',
        'swoosh',
        'projectile',
        'fire',
        'frost',
        'lightning',
        'heal',
        'poison',
        'chirp',
        'growl',
        'wind',
        'rain',
        'coin',
        'level-up',
        'door',
        'latch',
        'gears',
      ])
    );
  });

  for (const preset of SFX_PRESETS) {
    it(`renders ${preset.id} as reproducible, non-clipping stereo with working layers`, () => {
      const recipe = defaultSfx(preset.id, 9137);
      const backup = JSON.stringify(recipe);
      const restored = validateSfx(JSON.parse(backup));
      expect(restored).toEqual(recipe);
      expect(recipe.loop).toBe(preset.loop);
      expect(recipe.duration).toBe(preset.duration);
      const audio = renderSfx(recipe, 16000);
      const copy = renderSfx(restored, 16000);
      const variation = renderSfx(varySfx(recipe, 9138), 16000);
      expect(audio.sampleRate).toBe(16000);
      expect(audio.channels).toHaveLength(2);
      audio.channels.forEach((samples, index) => {
        expect(samples.length).toBe(Math.round(recipe.duration * audio.sampleRate));
        expect(samples.every((v) => Number.isFinite(v) && Math.abs(v) <= 0.861)).toBe(true);
        expect(rms(samples)).toBeGreaterThan(0.01);
        expect(samples.every((v, i) => v === copy.channels[index]![i])).toBe(true);
        expect(samples.some((v, i) => v !== variation.channels[index]![i])).toBe(true);
        if (!preset.loop) {
          expect(samples[0]).toBe(0);
          expect(samples[samples.length - 1]).toBe(0);
        }
      });
      expect(recipe.layers.length).toBeGreaterThan(1);
      recipe.layers.forEach((_, solo) => {
        const mix = validateSfx(recipe);
        mix.layers.forEach((layer, i) => {
          if (i !== solo) layer.gain = 0;
        });
        const [left, right] = renderSfx(mix, 8000).channels;
        expect(rms(left!) + rms(right!)).toBeGreaterThan(0.002);
      });
      expect(JSON.stringify(recipe)).toBe(backup);
    });
  }

  it('keeps both edges of ambience active without an exceptional wrap step', () => {
    for (const id of ['wind', 'rain']) {
      const recipe = defaultSfx(id, 9137);
      expect(recipe.loop).toBe(true);
      for (const channel of renderSfx(recipe, 22050).channels) {
        expect(channel.buffer.byteLength).toBe(channel.byteLength);
        const n = Math.floor(channel.length / 32);
        expect(rms(channel.subarray(0, n))).toBeGreaterThan(rms(channel) * 0.15);
        expect(rms(channel.subarray(-n))).toBeGreaterThan(rms(channel) * 0.15);
        // A noisy signal has nonzero consecutive differences even at a good seam.
        expect(Math.abs(channel[0]! - channel[channel.length - 1]!)).toBeLessThan(5 * stepRms(channel));
      }
    }
  });
});

describe('sound design edits', () => {
  it('stores editable events, preserves edits across variations and isolates factory copies', () => {
    const recipe = defaultSfx('step-grass', 1234);
    const saved = validateSfx(recipe);
    recipe.layers[2]!.events[0]!.scatter!.count = 8;
    recipe.brightness = 0.81;
    const changed = varySfx(recipe, 0xffffffff);
    expect(changed).toEqual({ ...recipe, seed: 0xffffffff });
    expect(defaultSfx('step-grass', 1234)).toEqual(saved);
    expect(changed.layers[2]!.events[0]!.scatter).not.toBe(recipe.layers[2]!.events[0]!.scatter);
    expect(varySfx(changed, 1234)).toEqual(recipe);
    recipe.variation = 0;
    const a = encodeWav(renderSfx(recipe));
    const b = encodeWav(renderSfx(varySfx(recipe, 0)));
    expect(a.every((v, i) => v === b[i])).toBe(true);
    expect(a.byteLength).toBe(44 + Math.round(recipe.duration * 44100) * 4);
  });

  it('transposes global and layer pitches in semitones without changing duration', () => {
    const recipe = testTone();
    const count = () => zeroCrossings(renderSfx(recipe, 16000).channels[0]!.subarray(800, 7200));
    expect(Math.abs(count() - 176)).toBeLessThanOrEqual(1);
    recipe.pitch = 12;
    expect(Math.abs(count() - 352)).toBeLessThanOrEqual(1);
    recipe.layers[0]!.pitch = -12;
    expect(Math.abs(count() - 176)).toBeLessThanOrEqual(1);
  });

  it('honors attack, release, hard panning, relative gain and complete mute', () => {
    const recipe = testTone();
    const layer = recipe.layers[0]!;
    layer.pan = -1;
    recipe.attack = 0.15;
    recipe.release = 0.18;
    const [left, right] = renderSfx(recipe, 16000).channels;
    const mid = rms(left!.subarray(3000, 5000));
    expect(mid).toBeGreaterThan(0.1);
    expect(rms(left!.subarray(0, 500))).toBeLessThan(mid * 0.2);
    expect(rms(left!.subarray(-500))).toBeLessThan(mid * 0.2);
    expect(rms(right!)).toBe(0);
    layer.gain *= 0.5;
    expect(rms(renderSfx(recipe, 16000).channels[0]!)).toBeCloseTo(rms(left!) * 0.5, 6);
    layer.gain = 0;
    expect(renderSfx(recipe).channels.every((ch) => ch.every((s) => s === 0))).toBe(true);
  });

  it('changes the spectral balance of noise when brightness changes', () => {
    const recipe = testTone();
    recipe.layers[0]!.events[0]!.source = 'noise';
    recipe.brightness = 0;
    const dark = renderSfx(recipe).channels[0]!;
    recipe.brightness = 1;
    const bright = renderSfx(recipe).channels[0]!;
    expect(stepRms(bright) / rms(bright)).toBeGreaterThan((2 * stepRms(dark)) / rms(dark));
  });

  it('fits long envelope edits to short sounds and keeps high resonances bounded', () => {
    const recipe = defaultSfx('wind', 0);
    Object.assign(recipe, { attack: 12, release: 12, duration: 0.04, pitch: 24, variation: 1 });
    recipe.layers.forEach((layer) => {
      layer.pitch = 24;
      layer.events[0]!.resonance = 24;
    });
    for (const sampleRate of [8000, 44100, 48000, 96000]) {
      for (const channel of renderSfx(recipe, sampleRate).channels) {
        expect(channel).toHaveLength(Math.round(0.04 * sampleRate));
        expect(channel.every((v) => Number.isFinite(v) && Math.abs(v) < 0.87)).toBe(true);
      }
    }
  });
});

describe('sound effect import boundaries', () => {
  it('rejects unsupported data without invoking imported accessors', () => {
    let accessed = false;
    const recipe = defaultSfx('chirp', 18);
    Object.defineProperty(recipe.layers[0]!, 'pitch', {
      enumerable: false,
      get: () => {
        accessed = true;
        return 0;
      },
    });
    expect(() => validateSfx(recipe)).toThrow();
    expect(accessed).toBe(false);
  });

  it('rejects invalid seeds, rates, timing, types and unsupported versions before rendering', () => {
    const recipe = defaultSfx('impact', 1);
    expect(() => defaultSfx('constructor', 3)).toThrow();
    for (const seed of [-1, 1.3, NaN, Infinity, 0x100000000]) {
      expect(() => defaultSfx('impact', seed)).toThrow();
      expect(() => varySfx(recipe, seed)).toThrow();
    }
    for (const rate of [0, 7999, 96001, NaN, Infinity, 44100.1]) {
      expect(() => renderSfx(recipe, rate)).toThrow();
    }
    for (const value of [
      null,
      [],
      undefined,
      'impact',
      { ...recipe, version: 2 },
      { ...recipe, loop: 1 },
      { ...recipe, presetId: 'bad' },
      { ...recipe, pitch: -25 },
      { ...recipe, duration: '1' },
      { ...recipe, duration: 0.039 },
      { ...recipe, duration: 12.01 },
      { ...recipe, release: -1 },
      { ...recipe, attack: Infinity },
      { ...recipe, variation: 1.2 },
      { ...recipe, brightness: NaN },
      { ...recipe, layers: [] },
      { ...recipe, layers: Array(2) },
      { ...recipe, layers: Array(9).fill(recipe.layers[0]) },
      { ...recipe, externalSample: 'file.wav' },
    ]) {
      expect(() => validateSfx(value)).toThrow();
    }
  });

  it('rejects invalid nested events, layers and excessive work from compact input', () => {
    const recipe = defaultSfx('step-stone', 42);
    const layer = recipe.layers[2]!;
    const event = layer.events[0]!;
    for (const invalid of [
      { name: '' },
      { events: [] },
      { events: Array(17).fill(event) },
      { gain: 1.1 },
      { pitch: NaN },
      { pan: 3 },
      { name: 'Layer\n1' },
    ]) {
      expect(() => validateSfx({ ...recipe, layers: [{ ...layer, ...invalid }] })).toThrow();
    }
    for (const invalid of [
      { length: 0 },
      { start: 0.999 },
      { source: 'sample' },
      { endHz: Infinity },
      { resonance: 0 },
      { tremolo: NaN },
      { scatter: { ...event.scatter, count: 1.5 } },
      { scatter: { ...event.scatter, span: 1 } },
      { scatter: { ...event.scatter, count: 129 } },
    ]) {
      expect(() =>
        validateSfx({ ...recipe, layers: [{ ...layer, events: [{ ...event, ...invalid }] }] })
      ).toThrow();
    }
    event.scatter!.count = 128;
    expect(() => renderSfx(recipe)).toThrow(/budget/);
  });
});
