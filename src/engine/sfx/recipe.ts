import { presetRecipe, SFX_PRESETS } from './presets';
import type { SfxEvent, SfxLayer, SfxRecipe, SfxScatter, SfxSource } from './types';

function invalid(field: string): never {
  throw new Error(`Invalid sound effect ${field}`);
}

function fields(value: unknown, keys: string[], path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(path);
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) invalid(path);
  const data: Record<string, unknown> = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || !keys.includes(key) || !field || !('value' in field)) invalid(path);
    data[key] = field.value;
  }
  return data;
}

function list(value: unknown, max: number, path: string): unknown[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > max) invalid(path);
  const data: unknown[] = [];
  for (let i = 0; i < value.length; i++) {
    const field = Object.getOwnPropertyDescriptor(value, i);
    if (!field || !('value' in field)) invalid(path);
    data.push(field.value);
  }
  return data;
}

function number(value: unknown, min: number, max: number, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    invalid(`${path} (expected ${min} to ${max})`);
  }
  return value;
}

function seedValue(value: unknown): number {
  if (!Number.isInteger(value)) invalid('seed');
  return number(value, 0, 0xffffffff, 'seed');
}

function readScatter(input: unknown): SfxScatter {
  const s = fields(input, ['count', 'span', 'detune', 'width'], 'scatter');
  if (!Number.isInteger(s.count)) invalid('scatter count');
  return {
    count: number(s.count, 2, 128, 'scatter count'),
    span: number(s.span, 0, 1, 'scatter span'),
    detune: number(s.detune, 0, 24, 'scatter detune'),
    width: number(s.width, 0, 1, 'scatter width'),
  };
}

const sources: SfxSource[] = ['tone', 'chime', 'wood', 'metal', 'reed', 'noise'];

function readEvent(input: unknown): SfxEvent {
  const e = fields(
    input,
    [
      'source',
      'start',
      'length',
      'hz',
      'endHz',
      'gain',
      'attack',
      'decay',
      'bend',
      'rate',
      'vibrato',
      'endRate',
      'tremolo',
      'resonance',
      'scatter',
    ],
    'event'
  );
  if (!sources.includes(e.source as SfxSource)) invalid('source');
  const start = number(e.start, 0, 0.99, 'event start');
  const length = number(e.length, 0.01, 1, 'event length');
  const scatter = e.scatter === undefined ? undefined : readScatter(e.scatter);
  if (start + length + (scatter?.span ?? 0) > 1 + 1e-9) invalid('event timing');
  return {
    source: e.source as SfxSource,
    start,
    length,
    hz: number(e.hz, 24, 18000, 'frequency'),
    endHz: number(e.endHz, 24, 18000, 'end frequency'),
    gain: number(e.gain, 0, 1, 'event gain'),
    attack: number(e.attack, 0, 0.9, 'event attack'),
    decay: number(e.decay, 0, 14, 'decay'),
    bend: number(e.bend, -24, 24, 'bend'),
    rate: number(e.rate, 0, 90, 'modulation rate'),
    ...(e.endRate === undefined ? {} : { endRate: number(e.endRate, 0, 90, 'modulation end rate') }),
    vibrato: number(e.vibrato, 0, 12, 'vibrato'),
    tremolo: number(e.tremolo, 0, 1, 'tremolo'),
    resonance: number(e.resonance, 0.15, 24, 'resonance'),
    ...(scatter ? { scatter } : {}),
  };
}

function readLayer(input: unknown): SfxLayer {
  const l = fields(input, ['name', 'gain', 'pitch', 'pan', 'events'], 'layer');
  if (typeof l.name !== 'string' || l.name.length > 48 || !l.name.trim() || /[\x00-\x1f\x7f]/.test(l.name))
    invalid('layer name');
  return {
    name: l.name,
    gain: number(l.gain, 0, 1, 'layer gain'),
    pitch: number(l.pitch, -24, 24, 'layer pitch'),
    pan: number(l.pan, -1, 1, 'pan'),
    events: list(l.events, 16, 'events').map(readEvent),
  };
}

/** Rebuild a plain, editable copy. Reject unsafe render costs before allocating any audio. */
export function validateSfx(value: unknown): SfxRecipe {
  const r = fields(
    value,
    [
      'version',
      'presetId',
      'seed',
      'pitch',
      'duration',
      'attack',
      'release',
      'brightness',
      'variation',
      'loop',
      'layers',
    ],
    'recipe'
  );
  if (r.version !== 1) invalid('version');
  if (typeof r.presetId !== 'string' || !SFX_PRESETS.some((p) => p.id === r.presetId)) invalid('preset');
  if (typeof r.loop !== 'boolean') invalid('loop');
  const layers = list(r.layers, 8, 'layers').map(readLayer);
  let count = 0;
  let work = 0;
  for (const layer of layers) {
    for (const event of layer.events) {
      const repeats = event.scatter?.count ?? 1;
      count += repeats;
      work += repeats * event.length;
    }
  }
  if (count > 512 || work > 12) invalid('render budget');
  return {
    version: 1,
    presetId: r.presetId,
    seed: seedValue(r.seed),
    pitch: number(r.pitch, -24, 24, 'pitch'),
    duration: number(r.duration, 0.04, 12, 'duration'),
    attack: number(r.attack, 0, 12, 'attack'),
    release: number(r.release, 0, 12, 'release'),
    brightness: number(r.brightness, 0, 1, 'brightness'),
    variation: number(r.variation, 0, 1, 'variation'),
    loop: r.loop,
    layers,
  };
}

export function defaultSfx(presetId: string, seed: number): SfxRecipe {
  return validateSfx(presetRecipe(presetId, seed));
}

/** Vary the performance, preserving edits and avoiding cumulative random drift. */
export function varySfx(recipe: SfxRecipe, seed: number): SfxRecipe {
  const next = validateSfx(recipe);
  next.seed = seedValue(seed);
  return next;
}
