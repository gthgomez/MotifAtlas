import type { Articulation } from '../core/types';
import { mulberry32 } from '../core/random';

/**
 * Original retro-inspired instrument patches. Every sound is synthesized
 * from oscillators, filters, and envelopes — no samples, no soundfonts.
 * Patches accept any BaseAudioContext so realtime playback and offline
 * rendering share one code path.
 *
 * Envelope convention: `durationSec` is the symbolic note length (sustain
 * point); the release phase runs after it. Staccato shortens sustain,
 * accents raise the peak. Noise buffers are seeded (fixed PRNG) so renders
 * are reproducible. Voice limiting is per track instance.
 */

export type VoiceFn = ((
  time: number,
  pitch: number,
  velocity: number,
  durationSec: number,
  articulation: Articulation,
) => void) & { dispose?: () => void };

const midiToFreq = (midi: number): number => 440 * Math.pow(2, (midi - 69) / 12);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

function getNoise(ctx: BaseAudioContext, seconds = 2): AudioBuffer {
  let buf = noiseCache.get(ctx);
  if (!buf) {
    buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
    const data = buf.getChannelData(0);
    const rng = mulberry32(0x9e3779b9); // fixed seed → reproducible noise timbre
    for (let i = 0; i < data.length; i++) data[i] = rng() * 2 - 1;
    noiseCache.set(ctx, buf);
  }
  return buf;
}

/** Per-track voice bank with oldest-voice stealing. */
class VoiceBank {
  private handles: Array<{ start: number; end: number; output: GainNode; nodes: AudioNode[]; sentinel: OscillatorNode }> = [];
  constructor(private readonly polyphony: number) {}
  add(nodes: AudioNode[], time: number, end: number): void {
    const output = nodes[0] as GainNode;
    const ctx = output.context;
    // Limit voices overlapping in AUDIO time, never notes merely scheduled
    // ahead. In offline rendering currentTime stays at zero during enqueue.
    const active = this.handles.filter(h => h.start <= time && h.end > time);
    if (active.length >= this.polyphony) {
      const oldest = active[0]!;
      oldest.output.gain.setTargetAtTime(0, time, .003);
      oldest.end = time + .02;
      oldest.sentinel.stop(oldest.end);
    }
    const sentinel = ctx.createOscillator(); // unconnected lifecycle clock
    const h = { start: time, end, output, nodes, sentinel };
    this.handles.push(h);
    sentinel.onended = () => {
      for (const n of nodes) {
        if ('stop' in n) { try { (n as AudioScheduledSourceNode).stop(); } catch { /* ended */ } }
        n.disconnect();
      }
      sentinel.disconnect();
      const i = this.handles.indexOf(h);
      if (i >= 0) this.handles.splice(i, 1);
    };
    sentinel.start(time);
    sentinel.stop(end);
  }
  dispose(): void {
    for (const h of this.handles) {
      const now = h.output.context.currentTime;
      h.output.gain.setTargetAtTime(0, now, .003);
      h.sentinel.stop(now + .02);
      for (const n of h.nodes) if ('stop' in n) { try { (n as AudioScheduledSourceNode).stop(now + .02); } catch { /* ended */ } }
    }
  }
}

interface EnvParams {
  attack: number;
  decay: number;
  sustain: number;
  sustainDecaySec?: number;
  release: number;
  peak: number;
}

function applyAdsr(gain: GainNode, time: number, duration: number, env: EnvParams): void {
  const g = gain.gain;
  const peak = Math.max(0.001, env.peak);
  const sus = Math.max(0.0001, peak * env.sustain);
  const attack = Math.min(Math.max(.002, env.attack), duration * .3);
  // Clamp once on the absolute clock. For a short gate, (time + attack)
  // + (duration - attack) can round later than time + duration. That puts
  // the sustain step before the decay ramp, producing a click at note-off.
  const releaseAt = time + duration;
  const decayEnd = Math.min(releaseAt, time + attack + Math.max(.001, env.decay));
  g.setValueAtTime(0.0001, time);
  g.exponentialRampToValueAtTime(peak, time + attack);
  g.exponentialRampToValueAtTime(sus, decayEnd);
  if (decayEnd < releaseAt) {
    if (env.sustainDecaySec) {
      const tail = sus * Math.exp(-(releaseAt - decayEnd) / env.sustainDecaySec);
      g.exponentialRampToValueAtTime(Math.max(.0001, tail), releaseAt);
    } else g.setValueAtTime(sus, releaseAt);
  }
  g.exponentialRampToValueAtTime(0.0001, releaseAt + Math.max(.002, env.release));
}

function velocityPeak(velocity: number, base = 0.32, span = 0.62): number {
  // Preserve each patch's loudest level while letting pianissimo be quiet.
  // The previous additive floor made a velocity-24 note >50% as loud as 96.
  return (base + span) * Math.pow(Math.max(0, Math.min(127, velocity)) / 127, 1.35);
}

function articulationAdjust(durationSec: number, articulation: Articulation): { duration: number; peakMul: number } {
  switch (articulation) {
    case 'staccato':
      return { duration: Math.max(0.05, durationSec * 0.5), peakMul: 0.95 };
    case 'accent':
      return { duration: durationSec, peakMul: 1.18 };
    case 'tenuto':
      return { duration: durationSec, peakMul: 1.05 };
    case 'legato':
      return { duration: durationSec, peakMul: 0.98 };
    default:
      return { duration: durationSec, peakMul: 1 };
  }
}

/** Simple multi-oscillator tone with optional filter sweep. */
function toneVoice(
  ctx: BaseAudioContext,
  destination: AudioNode,
  bank: VoiceBank,
  time: number,
  pitch: number,
  velocity: number,
  durationSec: number,
  articulation: Articulation,
  partials: Array<{ type: OscillatorType; detune: number; gain: number }>,
  env: EnvParams,
  filterEnv?: { from: number; to: number; time: number; q?: number },
): void {
  const adj = articulationAdjust(durationSec, articulation);
  const peak = velocityPeak(velocity) * adj.peakMul;
  const out = ctx.createGain();
  out.connect(destination);
  const master = ctx.createGain();
  master.connect(out);
  applyAdsr(master, time, adj.duration, { ...env, peak });

  const nodes: AudioNode[] = [out, master];
  const stoppers: Array<() => void> = [];
  let filter: BiquadFilterNode | null = null;
  if (filterEnv) {
    filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterEnv.from, time);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, filterEnv.to), time + filterEnv.time);
    if (filterEnv.q) filter.Q.setValueAtTime(filterEnv.q, time);
    filter.connect(master);
    nodes.push(filter);
  }
  const head: AudioNode = filter ?? master;
  let firstOsc: OscillatorNode | null = null;
  for (const p of partials) {
    const osc = ctx.createOscillator();
    osc.type = p.type;
    osc.frequency.setValueAtTime(midiToFreq(pitch), time);
    if (p.detune) osc.detune.setValueAtTime(p.detune, time);
    const g = ctx.createGain();
    g.gain.setValueAtTime(p.gain, time);
    osc.connect(g);
    g.connect(head);
    osc.start(time);
    osc.stop(time + adj.duration + env.release + 0.1);
    stoppers.push(() => {
      try {
        osc.stop();
      } catch {
        /* noop */
      }
    });
    nodes.push(osc, g);
    if (!firstOsc) firstOsc = osc;
  }
  bank.add(nodes, time, time + adj.duration + env.release + .1);
}

// ---------------------------------------------------------------------------
// Melodic patches
// ---------------------------------------------------------------------------

function buildBrass(ctx: BaseAudioContext, destination: AudioNode, bank: VoiceBank): VoiceFn {
  return (time, pitch, velocity, durationSec, articulation) => {
    const adj = articulationAdjust(durationSec, articulation);
    const peak = velocityPeak(velocity, 0.3, 0.6) * adj.peakMul;
    const out = ctx.createGain();
    out.connect(destination);
    const master = ctx.createGain();
    master.connect(out);
    applyAdsr(master, time, adj.duration, { attack: 0.05, decay: 0.18, sustain: 0.78, release: 0.28, peak });
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(900, time);
    filter.frequency.exponentialRampToValueAtTime(3200, time + 0.09);
    filter.frequency.exponentialRampToValueAtTime(1300, time + Math.max(0.2, adj.duration * 0.6));
    filter.Q.setValueAtTime(1.2, time);
    filter.connect(master);

    const nodes: AudioNode[] = [out, master, filter];
    const stoppers: Array<() => void> = [];
    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.setValueAtTime(midiToFreq(pitch), time);
    const oscB = ctx.createOscillator();
    oscB.type = 'square';
    oscB.frequency.setValueAtTime(midiToFreq(pitch), time);
    oscB.detune.setValueAtTime(7, time);
    const gB = ctx.createGain();
    gB.gain.setValueAtTime(0.35, time);
    oscA.connect(filter);
    oscB.connect(gB);
    gB.connect(filter);

    const lfo = ctx.createOscillator();
    lfo.frequency.setValueAtTime(5.4, time);
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(0, time);
    lfoGain.gain.setValueAtTime(0, time + 0.18);
    lfoGain.gain.linearRampToValueAtTime(5, time + 0.35);
    lfo.connect(lfoGain);
    lfoGain.connect(oscA.detune);
    lfoGain.connect(oscB.detune);

    for (const o of [oscA, oscB, lfo]) {
      o.start(time);
      o.stop(time + adj.duration + 0.4);
      stoppers.push(() => {
        try {
          o.stop();
        } catch {
          /* noop */
        }
      });
      nodes.push(o);
    }
    nodes.push(gB, lfoGain);
    bank.add(nodes, time, time + adj.duration + .4);
  };
}

function buildFrenchHorn(ctx: BaseAudioContext, destination: AudioNode, bank: VoiceBank): VoiceFn {
  return (time, pitch, velocity, durationSec, articulation) => {
    const adj = articulationAdjust(durationSec, articulation);
    const peak = velocityPeak(velocity, 0.28, 0.55) * adj.peakMul;
    const out = ctx.createGain();
    out.connect(destination);
    const master = ctx.createGain();
    master.connect(out);
    applyAdsr(master, time, adj.duration, { attack: 0.14, decay: 0.3, sustain: 0.8, release: 0.45, peak });
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1600, time);
    filter.Q.setValueAtTime(0.7, time);
    filter.connect(master);

    const nodes: AudioNode[] = [out, master, filter];
    const stoppers: Array<() => void> = [];
    const partials: Array<[OscillatorType, number, number]> = [
      ['sine', 0, 1],
      ['triangle', 0, 0.5],
      ['sawtooth', -12, 0.16],
    ];
    let firstOsc: OscillatorNode | null = null;
    for (const [type, detune, gain] of partials) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(midiToFreq(pitch), time);
      osc.detune.setValueAtTime(detune, time);
      const g = ctx.createGain();
      g.gain.setValueAtTime(gain, time);
      osc.connect(g);
      g.connect(filter);
      osc.start(time);
      osc.stop(time + adj.duration + 0.6);
      stoppers.push(() => {
        try {
          osc.stop();
        } catch {
          /* noop */
        }
      });
      nodes.push(osc, g);
      if (!firstOsc) firstOsc = osc;
    }
    bank.add(nodes, time, time + adj.duration + .6);
  };
}

function buildPiano(ctx: BaseAudioContext, destination: AudioNode, bank: VoiceBank): VoiceFn {
  return (time, pitch, velocity, durationSec, articulation) => {
    const adj = articulationAdjust(durationSec, articulation);
    const peak = velocityPeak(velocity, 0.3, 0.6) * adj.peakMul;
    const out = ctx.createGain();
    out.connect(destination);
    const master = ctx.createGain();
    master.connect(out);
    // Let tenuto and connected notes ring under a half-pedal. The paired
    // strings go slightly out of phase as their upper partials die away.
    const pedal = articulation === 'tenuto' || articulation === 'legato';
    const release = pedal ? .62 : .14;
    applyAdsr(master, time, adj.duration, { attack: .003, decay: .58, sustain: .17, release, peak });
    const nodes: AudioNode[] = [out, master];
    const stoppers: Array<() => void> = [];
    const partials: Array<[number, number, number]> = [
      [1, .82, 2.6],
      [1.0011, .195, 2.1],
      [2.002, .14 + .29 * velocity / 127, 1.45],
      [3.008, .045 + .14 * (velocity / 127) ** 2, .73],
      [1.5, pedal ? .049 : .009, 2.35],
    ];
    let firstOsc: OscillatorNode | null = null;
    for (const [ratio, gain, decay] of partials) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(midiToFreq(pitch) * ratio, time);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, time);
      g.gain.exponentialRampToValueAtTime(gain, time + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, time + decay);
      osc.connect(g);
      g.connect(master);
      osc.start(time);
      osc.stop(time + Math.max(decay, adj.duration) + release);
      stoppers.push(() => {
        try {
          osc.stop();
        } catch {
          /* noop */
        }
      });
      nodes.push(osc, g);
      if (!firstOsc) firstOsc = osc;
    }
    bank.add(nodes, time, time + Math.max(2.6, adj.duration) + release);
  };
}

function buildElectricPiano(ctx: BaseAudioContext, destination: AudioNode, bank: VoiceBank): VoiceFn {
  return (time, pitch, velocity, durationSec, articulation) => {
    const adj = articulationAdjust(durationSec, articulation);
    const peak = velocityPeak(velocity, 0.3, 0.55) * adj.peakMul;
    const out = ctx.createGain();
    out.connect(destination);
    const master = ctx.createGain();
    master.connect(out);
    // Tines lose energy even with a key held down. Keep the short-note envelope.
    applyAdsr(master, time, adj.duration, {
      attack: .005, decay: .8, sustain: .3, sustainDecaySec: 1.6, release: .35, peak,
    });
    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(midiToFreq(pitch), time);
    const mod = ctx.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(midiToFreq(pitch), time);
    const modGain = ctx.createGain();
    // A light strike should not have the same metallic attack as a hard one.
    modGain.gain.setValueAtTime(midiToFreq(pitch) * (.49 + 1.57 * (velocity / 127) ** 2), time);
    modGain.gain.exponentialRampToValueAtTime(Math.max(20, midiToFreq(pitch) * 0.5), time + 0.5);
    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(master);
    const nodes: AudioNode[] = [out, master, carrier, mod, modGain];
    const stoppers = [
      () => {
        try {
          carrier.stop();
        } catch {
          /* noop */
        }
      },
      () => {
        try {
          mod.stop();
        } catch {
          /* noop */
        }
      },
    ];
    carrier.start(time);
    mod.start(time);
    carrier.stop(time + adj.duration + 0.5);
    mod.stop(time + adj.duration + 0.5);
    bank.add(nodes, time, time + adj.duration + .5);
  };
}

function buildMusicBox(ctx: BaseAudioContext, destination: AudioNode, bank: VoiceBank): VoiceFn {
  return (time, pitch, velocity, durationSec, articulation) => {
    const adj = articulationAdjust(durationSec, articulation);
    const peak = velocityPeak(velocity, 0.3, 0.55) * adj.peakMul;
    const out = ctx.createGain();
    out.connect(destination);
    const master = ctx.createGain();
    master.connect(out);
    applyAdsr(master, time, adj.duration, { attack: 0.002, decay: 2.0, sustain: 0.04, release: 0.1, peak });
    const nodes: AudioNode[] = [out, master];
    const stoppers: Array<() => void> = [];
    const partials: Array<[number, number, number]> = [
      [1, 1, 2.4],
      [3.98, 0.22, 1.4],
      [9.2, 0.06, 0.7],
    ];
    let firstOsc: OscillatorNode | null = null;
    for (const [ratio, gain, decay] of partials) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(midiToFreq(pitch) * ratio, time);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, time);
      g.gain.exponentialRampToValueAtTime(gain, time + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, time + decay);
      osc.connect(g);
      g.connect(master);
      osc.start(time);
      osc.stop(time + decay + 0.1);
      stoppers.push(() => {
        try {
          osc.stop();
        } catch {
          /* noop */
        }
      });
      nodes.push(osc, g);
      if (!firstOsc) firstOsc = osc;
    }
    bank.add(nodes, time, time + 2.5);
  };
}

function buildPluckBass(ctx: BaseAudioContext, destination: AudioNode, bank: VoiceBank): VoiceFn {
  return (time, pitch, velocity, durationSec, articulation) => {
    const adj = articulationAdjust(durationSec, articulation);
    const peak = velocityPeak(velocity, 0.34, 0.55) * adj.peakMul;
    const out = ctx.createGain();
    out.connect(destination);
    const master = ctx.createGain();
    master.connect(out);
    applyAdsr(master, time, adj.duration, { attack: 0.004, decay: 0.22, sustain: 0.28, release: 0.09, peak });
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1500, time);
    filter.frequency.exponentialRampToValueAtTime(280, time + 0.14);
    filter.Q.setValueAtTime(3.5, time);
    filter.connect(master);
    const nodes: AudioNode[] = [out, master, filter];
    const stoppers: Array<() => void> = [];
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(midiToFreq(pitch), time);
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(midiToFreq(pitch) / 2, time);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.3, time);
    osc.connect(filter);
    sub.connect(subGain);
    subGain.connect(filter);
    for (const o of [osc, sub]) {
      o.start(time);
      o.stop(time + adj.duration + 0.2);
      stoppers.push(() => {
        try {
          o.stop();
        } catch {
          /* noop */
        }
      });
      nodes.push(o);
    }
    nodes.push(subGain);
    bank.add(nodes, time, time + adj.duration + .2);
  };
}

function buildStringPad(ctx: BaseAudioContext, destination: AudioNode, bank: VoiceBank): VoiceFn {
  return (time, pitch, velocity, durationSec, articulation) => {
    const adj = articulationAdjust(durationSec, articulation);
    const peak = velocityPeak(velocity, 0.16, 0.3) * adj.peakMul;
    const out = ctx.createGain();
    out.connect(destination);
    const master = ctx.createGain();
    master.connect(out);
    applyAdsr(master, time, adj.duration, { attack: 0.45, decay: 0.6, sustain: 0.85, release: 0.9, peak });
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1700, time);
    filter.Q.setValueAtTime(0.6, time);
    filter.connect(master);
    const lfo = ctx.createOscillator();
    lfo.frequency.setValueAtTime(0.13, time);
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(320, time);
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start(time);
    lfo.stop(time + adj.duration + 1.0);

    const nodes: AudioNode[] = [out, master, filter, lfo, lfoGain];
    const stoppers: Array<() => void> = [];
    let firstOsc: OscillatorNode | null = null;
    for (const detune of [-7, 0, 7]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(midiToFreq(pitch), time);
      osc.detune.setValueAtTime(detune, time);
      osc.connect(filter);
      osc.start(time);
      osc.stop(time + adj.duration + 1.0);
      stoppers.push(() => {
        try {
          osc.stop();
        } catch {
          /* noop */
        }
      });
      nodes.push(osc);
      if (!firstOsc) firstOsc = osc;
    }
    bank.add(nodes, time, time + adj.duration + 1.05);
  };
}

function buildAnalogPad(ctx: BaseAudioContext, destination: AudioNode, bank: VoiceBank): VoiceFn {
  return (time, pitch, velocity, durationSec, articulation) => {
    const adj = articulationAdjust(durationSec, articulation);
    const peak = velocityPeak(velocity, 0.15, 0.3) * adj.peakMul;
    const out = ctx.createGain();
    out.connect(destination);
    const master = ctx.createGain();
    master.connect(out);
    applyAdsr(master, time, adj.duration, { attack: 0.55, decay: 0.7, sustain: 0.8, release: 1.1, peak });
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1150, time);
    filter.Q.setValueAtTime(0.8, time);
    filter.connect(master);
    const lfo = ctx.createOscillator();
    lfo.frequency.setValueAtTime(0.09, time);
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(200, time);
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start(time);
    lfo.stop(time + adj.duration + 1.2);
    const nodes: AudioNode[] = [out, master, filter, lfo, lfoGain];
    const stoppers: Array<() => void> = [];
    let firstOsc: OscillatorNode | null = null;
    const voices: Array<[OscillatorType, number, number]> = [
      ['sawtooth', -5, 0.7],
      ['sawtooth', 5, 0.7],
      ['triangle', 0, 0.5],
    ];
    for (const [type, detune, gain] of voices) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(midiToFreq(pitch), time);
      osc.detune.setValueAtTime(detune, time);
      const g = ctx.createGain();
      g.gain.setValueAtTime(gain, time);
      osc.connect(g);
      g.connect(filter);
      osc.start(time);
      osc.stop(time + adj.duration + 1.2);
      stoppers.push(() => {
        try {
          osc.stop();
        } catch {
          /* noop */
        }
      });
      nodes.push(osc, g);
      if (!firstOsc) firstOsc = osc;
    }
    bank.add(nodes, time, time + adj.duration + 1.25);
  };
}

// ---------------------------------------------------------------------------
// Percussion
// ---------------------------------------------------------------------------

function buildPercKit(ctx: BaseAudioContext, destination: AudioNode, bank: VoiceBank, impact=false): VoiceFn {
  const hands = new Map<number, number>();
  return (time, pitch, velocity) => {
    const side = -(hands.get(pitch) ?? 1);
    hands.set(pitch, side);
    const vel = impact ? Math.pow(Math.max(0,velocity/127),1.15) : Math.max(0.25, velocity / 127);
    const nodes: AudioNode[] = [];
    const stoppers: Array<() => void> = [];
    const out = ctx.createGain();
    out.connect(destination);
    nodes.push(out);

    const noise = (): AudioBufferSourceNode => {
      const src = ctx.createBufferSource();
      src.buffer = getNoise(ctx);
      return src;
    };
    const env = (g: GainNode, peak: number, decay: number, attack = 0.002): void => {
      g.gain.setValueAtTime(0.0001, time);
      g.gain.exponentialRampToValueAtTime(Math.max(0.001, peak), time + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, time + attack + decay);
    };
    let firstOsc: OscillatorNode | null = null;
    const trackOsc = (o: OscillatorNode) => {
      if (!firstOsc) firstOsc = o;
    };

    switch (pitch) {
      case 36: {
        // Kick: sine pitch drop + click.
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(impact?180:150, time);
        osc.frequency.exponentialRampToValueAtTime(46, time + 0.11);
        const g = ctx.createGain();
        env(g, (impact?1.25:1.05) * vel, impact?.24:.3, 0.002);
        osc.connect(g);
        g.connect(out);
        osc.start(time);
        osc.stop(time + 0.35);
        nodes.push(osc, g);
        stoppers.push(() => {
          try {
            osc.stop();
          } catch {
            /* noop */
          }
        });
        trackOsc(osc);
        const click = noise();
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(1200, time);
        const cg = ctx.createGain();
        env(cg, (impact?.38:.25) * vel, 0.02);
        click.connect(hp);
        hp.connect(cg);
        cg.connect(out);
        click.start(time);
        click.stop(time + 0.03);
        nodes.push(click, hp, cg);
        break;
      }
      case 38: {
        // Snare: bandpassed noise + body tone.
        const n = noise();
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime((impact?2400:1800) + side * 140, time);
        bp.Q.setValueAtTime(impact?.65:.9, time);
        const ng = ctx.createGain();
        env(ng, (impact?.95:.8) * vel, impact?.18:.16);
        n.connect(bp);
        bp.connect(ng);
        ng.connect(out);
        n.start(time, side > 0 ? .21 : .036);
        n.stop(time + 0.2);
        const body = ctx.createOscillator();
        body.type = 'triangle';
        body.frequency.setValueAtTime((impact?168:190) + 4 * side, time);
        const bg = ctx.createGain();
        env(bg, (impact?.65:.4) * vel, impact?.12:.08);
        body.connect(bg);
        bg.connect(out);
        body.start(time);
        body.stop(time + (impact?.16:.12));
        nodes.push(n, bp, ng, body, bg);
        stoppers.push(() => {
          try {
            n.stop();
          } catch {
            /* noop */
          }
        });
        trackOsc(body);
        break;
      }
      case 39: {
        // Clap: three noise bursts then decay.
        const n = noise();
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1100, time);
        bp.Q.setValueAtTime(1.4, time);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, time);
        for (let i = 0; i < 3; i++) {
          g.gain.exponentialRampToValueAtTime(0.55 * vel, time + 0.004 + i * 0.013);
          g.gain.exponentialRampToValueAtTime(0.08, time + 0.011 + i * 0.013);
        }
        g.gain.exponentialRampToValueAtTime(0.5 * vel, time + 0.045);
        g.gain.exponentialRampToValueAtTime(0.0001, time + 0.24);
        n.connect(bp);
        bp.connect(g);
        g.connect(out);
        n.start(time);
        n.stop(time + 0.3);
        nodes.push(n, bp, g);
        break;
      }
      case 42:
      case 46: {
        // Hats: closed 42, open 46.
        const n = noise();
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(7600, time);
        const g = ctx.createGain();
        env(g, (pitch === 42 ? 0.4 : 0.5) * vel, pitch === 42 ? 0.045 : 0.3);
        n.connect(hp);
        hp.connect(g);
        g.connect(out);
        n.start(time);
        n.stop(time + (pitch === 42 ? 0.08 : 0.35));
        nodes.push(n, hp, g);
        stoppers.push(() => {
          try {
            n.stop();
          } catch {
            /* noop */
          }
        });
        break;
      }
      case 45:
      case 47:
      case 48: {
        // Toms: low 45, mid 47, high 48.
        const base = pitch === 45 ? 120 : pitch === 47 ? 180 : 250;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(base * 1.6, time);
        osc.frequency.exponentialRampToValueAtTime(base, time + 0.16);
        const g = ctx.createGain();
        env(g, 0.85 * vel, 0.26);
        osc.connect(g);
        g.connect(out);
        osc.start(time);
        osc.stop(time + 0.32);
        nodes.push(osc, g);
        stoppers.push(() => {
          try {
            osc.stop();
          } catch {
            /* noop */
          }
        });
        trackOsc(osc);
        break;
      }
      case 49: {
        // Crash: bright noise wash.
        const n = noise();
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(4200, time);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(8500, time);
        bp.Q.setValueAtTime(0.6, time);
        const g = ctx.createGain();
        env(g, 0.75 * vel, 1.5, 0.001);
        n.connect(hp);
        hp.connect(bp);
        bp.connect(g);
        g.connect(out);
        n.start(time);
        n.stop(time + 1.6);
        nodes.push(n, hp, bp, g);
        stoppers.push(() => {
          try {
            n.stop();
          } catch {
            /* noop */
          }
        });
        break;
      }
      case 51: {
        // Ride: metallic partials + washy noise.
        const n = noise();
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(6800, time);
        const ng = ctx.createGain();
        env(ng, 0.3 * vel, 0.9);
        n.connect(hp);
        hp.connect(ng);
        ng.connect(out);
        n.start(time);
        n.stop(time + 1.0);
        nodes.push(n, hp, ng);
        for (const [freq, gain] of [[586, 0.16], [880, 0.12], [1174, 0.08]] as const) {
          const osc = ctx.createOscillator();
          osc.type = 'square';
          osc.frequency.setValueAtTime(freq, time);
          const g = ctx.createGain();
          env(g, gain * vel, 0.5);
          osc.connect(g);
          g.connect(out);
          osc.start(time);
          osc.stop(time + 0.6);
          nodes.push(osc, g);
          trackOsc(osc);
        }
        break;
      }
      case 70: {
        // Shaker: short bandpassed noise, fast attack.
        const n = noise();
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(5200, time);
        bp.Q.setValueAtTime(1.8, time);
        const g = ctx.createGain();
        env(g, 0.5 * vel, 0.08, 0.012);
        n.connect(bp);
        bp.connect(g);
        g.connect(out);
        n.start(time);
        n.stop(time + 0.12);
        nodes.push(n, bp, g);
        stoppers.push(() => {
          try {
            n.stop();
          } catch {
            /* noop */
          }
        });
        break;
      }
      case 53: {
        // Ride bell.
        for (const [freq, gain] of [[1150, 0.2], [1560, 0.12]] as const) {
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, time);
          const g = ctx.createGain();
          env(g, gain * vel, 0.55);
          osc.connect(g);
          g.connect(out);
          osc.start(time);
          osc.stop(time + 0.7);
          nodes.push(osc, g);
          trackOsc(osc);
        }
        break;
      }
      default: {
        // Unknown drum id: soft tick so nothing fails silently.
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(800, time);
        const g = ctx.createGain();
        env(g, 0.2 * vel, 0.05);
        osc.connect(g);
        g.connect(out);
        osc.start(time);
        osc.stop(time + 0.08);
        nodes.push(osc, g);
        trackOsc(osc);
      }
    }

    bank.add(nodes, time, time + 2.0);
  };
}

function buildTimpani(ctx: BaseAudioContext, destination: AudioNode, bank: VoiceBank): VoiceFn {
  return (time, pitch, velocity) => {
    const vel = Math.max(0.3, velocity / 127);
    const freq = midiToFreq(pitch);
    const out = ctx.createGain();
    out.connect(destination);
    const master = ctx.createGain();
    master.connect(out);
    applyAdsr(master, time, 0.5, { attack: 0.004, decay: 1.1, sustain: 0.06, release: 0.5, peak: 0.95 * vel });
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, time);
    filter.connect(master);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 1.18, time);
    osc.frequency.exponentialRampToValueAtTime(freq, time + 0.16);
    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 1.5, time);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.22, time);
    osc.connect(filter);
    osc2.connect(g2);
    g2.connect(filter);
    const n = ctx.createBufferSource();
    n.buffer = getNoise(ctx);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900, time);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.3 * vel, time);
    ng.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);
    n.connect(lp);
    lp.connect(ng);
    ng.connect(filter);
    for (const o of [osc, osc2, n]) {
      o.start(time);
      o.stop(time + 1.8);
    }
    const nodes: AudioNode[] = [out, master, filter, osc, osc2, g2, n, lp, ng];
    const stoppers = [
      () => {
        try {
          osc.stop();
        } catch {
          /* noop */
        }
      },
      () => {
        try {
          osc2.stop();
        } catch {
          /* noop */
        }
      },
      () => {
        try {
          n.stop();
        } catch {
          /* noop */
        }
      },
    ];
    bank.add(nodes, time, time + 1.8);
  };
}

// ---------------------------------------------------------------------------
// Registry — one builder call per track creates a private voice bank.
// ---------------------------------------------------------------------------

// Build a band-limited table once per track. The two desks share a
// spectrum but approach the target pitch from different starting points.
function ensemble(ctx:BaseAudioContext,destination:AudioNode,strings:boolean):VoiceFn {
  const bank=new VoiceBank(strings?10:6);
  let endOfStroke = -1, direction = 1, lastPitch = 60;
  const harmonics=strings
    ? [0,.92,.43,.29,.19,.17,.095,.12,.074,.063,.052,.067,.03,.033,.02,.015]
    : [0,.66,.89,.77,.54,.29,.3,.18,.09,.068,.026,.015];
  const real=harmonics.map((amp,i)=>amp*Math.cos(i*i*1.72));
  const imag=harmonics.map((amp,i)=>amp*Math.sin(i*i*1.72));
  const wave=ctx.createPeriodicWave(new Float32Array(real),new Float32Array(imag));
  const voice:VoiceFn=(time,pitch,velocity,gate,articulation)=>{
    const adj=articulationAdjust(gate,articulation);
    const length=Math.max(.024,adj.duration);
    const freq=midiToFreq(pitch);
    const forte=velocity/127;
    const release=strings?.20:.108;
    const end=time+length+release+.024;
    const output=ctx.createGain();
    const env=ctx.createGain();
    const filter=ctx.createBiquadFilter();
    filter.type='lowpass';
    filter.Q.value=-3;
    const cutoff = Math.min(ctx.sampleRate * .43, strings ? 1250 + forte * 1960 : 1740 + forte * 1620);
    const open=Math.min(length*.4,strings?.112:.032);
    filter.frequency.setValueAtTime(Math.min(cutoff,Math.max(710,3.6*freq)),time);
    filter.frequency.exponentialRampToValueAtTime(cutoff,time+open);
    filter.frequency.exponentialRampToValueAtTime(cutoff * (strings ? .75 : .63),
      time + Math.min(length * .51, open + .10));
    filter.connect(env);env.connect(output);output.connect(destination);
    const rolloff=Math.pow(2,-Math.max(0,pitch-68)/42);
    const peak=velocityPeak(velocity)*adj.peakMul*rolloff*(strings?1.06:1.18);
    const gap = time - endOfStroke;
    const legato = articulation === 'legato' && gap >= -.025 && gap < .086;
    const bend = legato ? Math.max(-24,Math.min(24,(lastPitch-pitch)*4)) : strings ? -5 : -14;
    if (!legato) direction *= -1;
    endOfStroke = time + length;
    lastPitch = pitch;
    const rise = Math.min(length * .36, strings ? (legato ? .036 : .086 - .035 * forte) : .019);
    env.gain.setValueAtTime(0,time);
    env.gain.linearRampToValueAtTime(peak,time+rise);
    const sustained=peak*(strings ? .85 + direction*.045 : .72 + .1*forte);
    env.gain.exponentialRampToValueAtTime(sustained,time+Math.min(length,rise+.10));
    // Change bow pressure without retriggering the note. Longer strokes
    // taper before the bow turns. The two desks drift at different rates.
    if (length > .38) {
      const swell = articulation === 'tenuto' ? 1.09 : .99;
      env.gain.linearRampToValueAtTime(sustained * swell, time + length * .56);
      env.gain.linearRampToValueAtTime(sustained * (legato ? .89 : .64), time + length);
      filter.frequency.linearRampToValueAtTime(cutoff * .9, time + length * .56);
      filter.frequency.linearRampToValueAtTime(cutoff * .55, time + length);
    } else env.gain.setValueAtTime(sustained,time+length);
    env.gain.exponentialRampToValueAtTime(.0001,time+length+release);
    const nodes:AudioNode[]=[output,env,filter];
    if (strings) {
      const hair = ctx.createBufferSource(), body = ctx.createBiquadFilter(), friction = ctx.createGain();
      hair.buffer = getNoise(ctx);
      hair.loop = true;
      body.type = 'bandpass';
      body.frequency.value = Math.min(ctx.sampleRate * .42, 1450 + freq);
      body.Q.value = .82;
      friction.gain.setValueAtTime(legato ? .036 : .13 + direction * .03, time);
      friction.gain.setTargetAtTime(.024 + forte * .018, time + rise * .55, .046);
      hair.connect(body); body.connect(friction); friction.connect(filter);
      hair.start(time, (pitch * .073 + velocity * .017) % 1.8);
      hair.stop(end);
      nodes.push(hair, body, friction);
    }
    for(const sign of [-1,1]){
      const osc=ctx.createOscillator();
      osc.setPeriodicWave(wave);
      osc.frequency.value=freq;
      const tuning=sign*(strings?3.8:3.5);
      osc.detune.setValueAtTime(tuning+bend,time);
      osc.detune.linearRampToValueAtTime(tuning,time+Math.min(length*.6,.035));
      const trim=ctx.createGain();trim.gain.value=sign===1?.46:.54;
      osc.connect(trim);trim.connect(filter);
      if(length>.3){
        const lfo=ctx.createOscillator(),depth=ctx.createGain();
        lfo.frequency.setValueAtTime((strings ? 4.68 + forte * .62 : 4.68) + sign * .193, time);
        if (strings) lfo.frequency.linearRampToValueAtTime(5.26 + sign * .29, time + length);
        depth.gain.setValueAtTime(0,time);
        depth.gain.setTargetAtTime(strings ? 4 + 7 * forte : 5,time + (legato ? .055 : .18),.115);
        lfo.connect(depth);depth.connect(osc.detune);
        lfo.start(time);lfo.stop(end);nodes.push(lfo,depth);
      }
      osc.start(time);osc.stop(end);nodes.push(osc,trim);
    }
    bank.add(nodes,time,end);
  };
  voice.dispose=()=>bank.dispose();
  return voice;
}

function hallKit(ctx:BaseAudioContext,dest:AudioNode):VoiceFn {
  const bank=new VoiceBank(20);
  const metal=buildPercKit(ctx,dest,bank,true);
  const voice:VoiceFn=(time,pitch,velocity,length,articulation)=>{
    if(pitch!==36&&pitch!==38){
      metal(time,pitch,Math.round(velocity*(pitch===49?.92:.84)),length,articulation);
      return;
    }
    const kick=pitch===36;
    const gain=Math.pow(velocity/127,1.1);
    const out=ctx.createGain();out.connect(dest);
    const nodes:AudioNode[]=[out];
    function hit(amp:number,decay:number,attack=.0018){
      const g=ctx.createGain();
      g.gain.setValueAtTime(0,time);
      g.gain.linearRampToValueAtTime(Math.max(.0001,gain*amp),time+attack);
      g.gain.exponentialRampToValueAtTime(Math.max(.0001,gain*amp*.18),time+decay*.34);
      g.gain.exponentialRampToValueAtTime(.0001,time+decay);
      g.connect(out);nodes.push(g);
      return g;
    }
    const modes=kick?[[155,56,.88,.24],[338,114,.18,.096]] as const
      :[[259,189,.52,.142],[367,313,.24,.156],[524,468,.11,.085]] as const;
    for(const [start,freq,peak,decay] of modes){
      const osc=ctx.createOscillator();
      osc.frequency.setValueAtTime(start,time);
      osc.frequency.exponentialRampToValueAtTime(freq,time+(kick?.036:.019));
      osc.connect(hit(peak,decay));
      osc.start(time);osc.stop(time+decay+.008);nodes.push(osc);
    }
    const noise=ctx.createBufferSource(),bp=ctx.createBiquadFilter();
    noise.buffer=getNoise(ctx);
    bp.type='bandpass';bp.frequency.value=kick?1510:3260;bp.Q.value=kick?.9:.58;
    noise.connect(bp);bp.connect(hit(kick?.44:1.06,kick?.04:.23));
    // Small deterministic sample offsets keep quieter strokes from
    // replaying the same noise transient. Independent of wall time.
    noise.start(time,((velocity*37+pitch*19)%283)/1000);noise.stop(time+.25);nodes.push(noise,bp);
    bank.add(nodes,time,time+.27);
  };
  voice.dispose=()=>bank.dispose();
  return voice;
}

// Air noise belongs to the flute's breath, and the harp's upper partials
// decay before the fundamental. Both respond to gate length and velocity.
function chamber(ctx:BaseAudioContext,dest:AudioNode,wind:boolean):VoiceFn{
  const bank=new VoiceBank(wind?6:12);
  let breath = 0, previous = -1, previousPitch = 60;
  const voice:VoiceFn=(t,p,v,d,a)=>{
    const adj=articulationAdjust(d,a);
    const length=Math.max(.035,adj.duration);
    const f=midiToFreq(p);
    const stop=t+length+(wind?.12:.35);
    const out=ctx.createGain();
    out.connect(dest);
    const env=ctx.createGain();env.connect(out);
    const amp=velocityPeak(v)*adj.peakMul*(wind?.79:1.08)*Math.pow(2,-Math.max(p-72,0)/32);
    const gap = t - previous;
    const joined = a === 'legato' && gap >= -.02 && gap < .09;
    const inflection = joined ? Math.max(-19,Math.min(19,(previousPitch-p)*5)) : -12;
    breath = gap >= .09 || gap < -.02 ? 0 : Math.min(1, breath + d * .18);
    previous = t + length;
    previousPitch = p;
    const attack = Math.min(length * .36, wind ? (joined ? .034 : .072 - v * .00023) : .008);
    env.gain.setValueAtTime(0,t);
    env.gain.linearRampToValueAtTime(amp,t+attack);
    if (wind && length > .32) {
      // The jet steadies, swells, then runs out of air at the end of a breath.
      env.gain.linearRampToValueAtTime(amp * .82, t + length * .28);
      env.gain.linearRampToValueAtTime(amp * (.98 - .15 * breath), t + length * .67);
      env.gain.linearRampToValueAtTime(amp * (joined ? .71 : .48), t + length);
    } else {
      env.gain.exponentialRampToValueAtTime(Math.max(.0001,amp*(wind?.85:Math.max(.03,Math.exp(-2.6*length)))),t+length);
    }
    env.gain.exponentialRampToValueAtTime(.0001,stop-.008);
    const nodes:AudioNode[]=[out,env];
    const partials=wind?[[1,.91],[2,.23],[3,.135],[5,.049]] as const
      :[[1,.91],[2.002,.46],[3.006,.17],[4.014,.09],[5.018,.051]] as const;
    let mod:GainNode|undefined;
    if(wind){
      const air=ctx.createBufferSource(),band=ctx.createBiquadFilter(),trim=ctx.createGain();
      air.buffer=getNoise(ctx);
      air.loop=true;band.type='bandpass';band.frequency.value=Math.min(3500,f*4);
      band.Q.value=1.6;
      trim.gain.setValueAtTime(joined ? .15 : .31,t);
      trim.gain.setTargetAtTime(.05 + v * .00024 + breath * .06,t+.028,.048);
      if (length > .32) trim.gain.setTargetAtTime(.12, t + length * .85, .075);
      air.connect(band);band.connect(trim);trim.connect(env);
      air.start(t, (p * .137 + v * .019) % 1.8);air.stop(stop);nodes.push(air,band,trim);
      if(length>.26){
        const lfo=ctx.createOscillator();
        lfo.frequency.setValueAtTime(4.65 + v / 190,t);
        lfo.frequency.linearRampToValueAtTime(5.3 + p / 230, t + length);
        mod=ctx.createGain();
        mod.gain.setValueAtTime(0,t);
        mod.gain.setTargetAtTime(6 + 4 * breath,t + (joined ? .07 : .155),.147);
        lfo.connect(mod);lfo.start(t);lfo.stop(stop);
        nodes.push(mod,lfo);
      }
    }
    for(const [ratio,gain] of partials){
      if(f*ratio>=.47*ctx.sampleRate)continue;
      const osc=ctx.createOscillator(),part=ctx.createGain();
      osc.frequency.value=f*ratio;
      osc.detune.setValueAtTime(wind ? inflection : 4,t);
      osc.detune.linearRampToValueAtTime(0,t+attack+.01);
      mod?.connect(osc.detune);
      part.gain.setValueAtTime(gain,t);
      if (wind && ratio > 1) {
        part.gain.setValueAtTime(gain * (.65 + v / 225), t);
        part.gain.linearRampToValueAtTime(gain * .57, t + length);
      }
      if(!wind&&ratio>1)part.gain.setTargetAtTime(.0001,t+.013,(.21 + .19 * v / 127) / ratio);
      osc.connect(part);part.connect(env);
      osc.start(t);osc.stop(stop);nodes.push(osc,part);
    }
    bank.add(nodes,t,stop);
  };
  voice.dispose=()=>bank.dispose();
  return voice;
}

export const INSTRUMENT_BUILDERS: Record<string, (ctx: BaseAudioContext, destination: AudioNode, tempoBpm: number) => VoiceFn> = {
  'wood-flute': (ctx,dest)=>chamber(ctx,dest,true),
  'felt-harp': (ctx,dest)=>chamber(ctx,dest,false),
  'march-horns': (ctx,dest)=>ensemble(ctx,dest,false),
  'viola-section': (ctx,dest)=>ensemble(ctx,dest,true),
  'hall-kit': hallKit,
  'brass-lead': (ctx, dest) => {
    const bank = new VoiceBank(8);
    const voice: VoiceFn = (t, p, v, d, a) => buildBrass(ctx, dest, bank)(t, p, v, d, a);
    voice.dispose = () => bank.dispose();
    return voice;
  },
  'french-horn': (ctx, dest) => {
    const bank = new VoiceBank(8);
    const voice: VoiceFn = (t, p, v, d, a) => buildFrenchHorn(ctx, dest, bank)(t, p, v, d, a);
    voice.dispose = () => bank.dispose();
    return voice;
  },
  'pulse-lead': (ctx, dest) => {
    const bank = new VoiceBank(6);
    const voice: VoiceFn = (t, p, v, d, a) =>
      toneVoice(
        ctx,
        dest,
        bank,
        t,
        p,
        v,
        d,
        a,
        [
          { type: 'square', detune: 0, gain: 1 },
          { type: 'square', detune: -6, gain: 0.22 },
        ],
        { attack: 0.004, decay: 0.14, sustain: 0.55, release: 0.07, peak: 1 },
        { from: 3600, to: 2400, time: 0.1 },
      );
    voice.dispose = () => bank.dispose();
    return voice;
  },
  'triangle-lead': (ctx, dest) => {
    const bank = new VoiceBank(6);
    const voice: VoiceFn = (t, p, v, d, a) =>
      toneVoice(
        ctx,
        dest,
        bank,
        t,
        p,
        v,
        d,
        a,
        [{ type: 'triangle', detune: 0, gain: 1 }],
        { attack: 0.012, decay: 0.22, sustain: 0.7, release: 0.16, peak: 1 },
        { from: 2800, to: 2200, time: 0.15 },
      );
    voice.dispose = () => bank.dispose();
    return voice;
  },
  piano: (ctx, dest) => {
    const bank = new VoiceBank(10);
    const voice: VoiceFn = (t, p, v, d, a) => buildPiano(ctx, dest, bank)(t, p, v, d, a);
    voice.dispose = () => bank.dispose();
    return voice;
  },
  'electric-piano': (ctx, dest) => {
    const bank = new VoiceBank(10);
    const voice: VoiceFn = (t, p, v, d, a) => buildElectricPiano(ctx, dest, bank)(t, p, v, d, a);
    voice.dispose = () => bank.dispose();
    return voice;
  },
  'music-box': (ctx, dest) => {
    const bank = new VoiceBank(8);
    const voice: VoiceFn = (t, p, v, d, a) => buildMusicBox(ctx, dest, bank)(t, p, v, d, a);
    voice.dispose = () => bank.dispose();
    return voice;
  },
  'pluck-bass': (ctx, dest) => {
    const bank = new VoiceBank(6);
    const voice: VoiceFn = (t, p, v, d, a) => buildPluckBass(ctx, dest, bank)(t, p, v, d, a);
    voice.dispose = () => bank.dispose();
    return voice;
  },
  'string-pad': (ctx, dest) => {
    const bank = new VoiceBank(16);
    const voice: VoiceFn = (t, p, v, d, a) => buildStringPad(ctx, dest, bank)(t, p, v, d, a);
    voice.dispose = () => bank.dispose();
    return voice;
  },
  'analog-pad': (ctx, dest) => {
    const bank = new VoiceBank(16);
    const voice: VoiceFn = (t, p, v, d, a) => buildAnalogPad(ctx, dest, bank)(t, p, v, d, a);
    voice.dispose = () => bank.dispose();
    return voice;
  },
  'perc-kit': (ctx, dest) => {
    const bank = new VoiceBank(12);
    const voice: VoiceFn = buildPercKit(ctx, dest, bank);
    voice.dispose = () => bank.dispose();
    return voice;
  },
  timpani: (ctx, dest) => {
    const bank = new VoiceBank(4);
    const voice: VoiceFn = (t, p, v, d, a) => buildTimpani(ctx, dest, bank)(t, p, v, d, a);
    voice.dispose = () => bank.dispose();
    return voice;
  },
};

// Original articulated variants share envelopes, velocity response, cleanup
// and scheduling with the rest of the bank. They do not use sampled assets.
for (const id of ['concert-brass','bowed-ostinato','picked-bass','festival-reed','battle-brass','battle-strings','low-brass','cello-motor']) {
  INSTRUMENT_BUILDERS[id]=(ctx,dest)=>{
    const bank=new VoiceBank(['bowed-ostinato','battle-strings','cello-motor'].includes(id)?10:id==='picked-bass'?4:6);
    const voice:VoiceFn=(t,p,v,d,a)=>{
      if(id==='low-brass') toneVoice(ctx,dest,bank,t,p,v,d,a,
        [{type:'triangle',detune:0,gain:.48},{type:'sawtooth',detune:0,gain:.34},{type:'sawtooth',detune:-4,gain:.14}],
        {attack:.01,decay:.085,sustain:.82,release:.065,peak:1},{from:1400+v*8,to:650+v*4,time:.08,q:.65});
      else if(id==='cello-motor') toneVoice(ctx,dest,bank,t,p,v,d,a,
        [{type:'sawtooth',detune:-4,gain:.3},{type:'sawtooth',detune:4,gain:.3},{type:'triangle',detune:0,gain:.3}],
        {attack:.007,decay:.075,sustain:.58,release:.05,peak:1},{from:2100,to:950,time:.055,q:.6});
      else if(id==='battle-brass') toneVoice(ctx,dest,bank,t,p,v,d,a,
        [{type:'sawtooth',detune:0,gain:.65},{type:'sawtooth',detune:-6,gain:.28},{type:'square',detune:1200,gain:.08}],
        {attack:.008,decay:.08,sustain:.86,release:.055,peak:1},{from:3500+v*22,to:2200+v*12,time:.065,q:.8});
      else if(id==='battle-strings') toneVoice(ctx,dest,bank,t,p,v,d,a,
        [{type:'sawtooth',detune:-9,gain:.34},{type:'sawtooth',detune:9,gain:.34},{type:'triangle',detune:0,gain:.15}],
        {attack:.004,decay:.065,sustain:.62,release:.045,peak:1},{from:6000,to:3400,time:.05,q:.6});
      else if(id==='concert-brass') toneVoice(ctx,dest,bank,t,p,v,d,a,
        [{type:'sawtooth',detune:0,gain:.48},{type:'square',detune:0,gain:.15},{type:'sawtooth',detune:7,gain:.11}],
        {attack:.006,decay:.1,sustain:.72,release:.09,peak:1},{from:2200+v*28,to:1300+v*16,time:.08,q:.7});
      else if(id==='bowed-ostinato') toneVoice(ctx,dest,bank,t,p,v,d,a,
        [{type:'sawtooth',detune:-5,gain:.24},{type:'sawtooth',detune:5,gain:.24},{type:'triangle',detune:0,gain:.25}],
        {attack:.008,decay:.09,sustain:.55,release:.08,peak:1},{from:4200,to:2300,time:.06,q:.5});
      else if(id==='picked-bass') toneVoice(ctx,dest,bank,t,p,v,d,a,
        [{type:'triangle',detune:0,gain:.7},{type:'sawtooth',detune:0,gain:.24},{type:'square',detune:0,gain:.06}],
        {attack:.003,decay:.12,sustain:.24,release:.07,peak:1},{from:2600,to:450,time:.08,q:.7});
      else toneVoice(ctx,dest,bank,t,p,v,d,a,
        [{type:'triangle',detune:0,gain:.62},{type:'square',detune:0,gain:.1},{type:'sine',detune:0,gain:.2}],
        {attack:.014,decay:.1,sustain:.62,release:.12,peak:1},{from:2400,to:1800,time:.1,q:.4});
    };
    voice.dispose=()=>bank.dispose();
    return voice;
  };
}

INSTRUMENT_BUILDERS['battle-kit']=(ctx,dest)=>{
  const bank=new VoiceBank(16);
  const voice=buildPercKit(ctx,dest,bank,true);
  voice.dispose=()=>bank.dispose();
  return voice;
};

export function getInstrumentBuilder(id: string): (ctx: BaseAudioContext, destination: AudioNode, tempoBpm: number) => VoiceFn {
  const builder = INSTRUMENT_BUILDERS[id];
  if (!builder) throw new Error(`No synth patch for instrument: ${id}`);
  return builder;
}
