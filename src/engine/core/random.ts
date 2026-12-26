/**
 * Deterministic seeded randomness.
 *
 * A single master seed derives independent streams per musical subsystem so
 * that changing percussion behavior does not perturb melody generation.
 * Stream derivation is a pure hash of (seed, streamName): reproducible and
 * debuggable from composition metadata.
 */

export function hashString(input: string): number {
  let h = 2166136261 >>> 0; // FNV-1a 32-bit
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32 — small, fast, deterministic PRNG with good distribution. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Rng {
  private nextFloat: () => number;

  constructor(seed: number | string) {
    const s = typeof seed === 'string' ? hashString(seed) : seed >>> 0;
    this.streamId = String(seed);
    this.nextFloat = mulberry32(s);
  }

  /** Uniform float in [0, 1). */
  next(): number {
    return this.nextFloat();
  }

  /** Uniform float in [min, max). */
  range(min: number, max: number): number {
    return min + this.nextFloat() * (max - min);
  }

  /** Uniform integer in [min, max] inclusive. */
  int(min: number, max: number): number {
    return min + Math.floor(this.nextFloat() * (max - min + 1));
  }

  chance(p: number): boolean {
    return this.nextFloat() < p;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('Rng.pick: empty items');
    return items[Math.floor(this.nextFloat() * items.length)] as T;
  }

  weightedPick<T>(items: readonly T[], weights: readonly number[]): T {
    if (items.length === 0) throw new Error('Rng.weightedPick: empty items');
    if (items.length !== weights.length) {
      throw new Error('Rng.weightedPick: items/weights length mismatch');
    }
    const total = weights.reduce((a, b) => a + b, 0);
    if (total <= 0) return this.pick(items);
    let r = this.nextFloat() * total;
    for (let i = 0; i < items.length; i++) {
      r -= weights[i] ?? 0;
      if (r <= 0) return items[i] as T;
    }
    return items[items.length - 1] as T;
  }

  /** Fisher–Yates shuffle on a copy. */
  shuffle<T>(items: readonly T[]): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(this.nextFloat() * (i + 1));
      [out[i], out[j]] = [out[j] as T, out[i] as T];
    }
    return out;
  }

  /**
   * Derive a child stream. Stream identity is part of reproducibility:
   * composition metadata records every derived seed.
   */
  fork(streamName: string): Rng {
    return new Rng(`${this.streamId}:${streamName}`);
  }

  private streamId = '';

  /** Tag this stream so forks can be traced (called by the composer). */
  tag(id: string): this {
    this.streamId = id;
    return this;
  }
}

/** Create the master stream for a generation request. */
export function createMasterRng(seed: number): Rng {
  return new Rng(seed).tag(`master:${seed}`);
}

/** Derive the seed value recorded in metadata for a named stream. */
export function deriveSeed(masterSeed: number, streamName: string): number {
  return hashString(`${masterSeed}:${streamName}`);
}

/** Non-deterministic seed for interactive "random seed" flows. */
export function randomSeed(): number {
  return (Math.floor(Math.random() * 0xffffffff) >>> 0) % 2147483647;
}
