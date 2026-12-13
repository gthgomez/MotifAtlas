import type { TrackRole } from '../core/types';
import { mulberry32 } from '../core/random';

/**
 * Audio engine: context lifecycle, shared mix graph (per-track gain/pan,
 * reverb + tempo-synced delay sends, master limiter), and mixer state
 * (volume, mute, solo). Realtime playback and offline rendering build the
 * same graph so exports match what you hear.
 */

export interface TrackChannel {
  input: GainNode;
  gain: GainNode;
  pan: StereoPannerNode;
  reverbSend: GainNode;
  delaySend: GainNode;
  volume: number;
  muted: boolean;
  solo: boolean;
  layerDisabled: boolean;
  role: TrackRole;
  apply(): void;
  silence(): void;
}

export interface MixGraph {
  master: GainNode;
  limiter: DynamicsCompressorNode;
  createTrackChannel(role: TrackRole): TrackChannel;
  setTempo(tempoBpm: number): void;
}

/** Role-based effect send levels (reverb, delay). */
const SEND_LEVELS: Record<TrackRole, { reverb: number; delay: number }> = {
  lead: { reverb: 0.22, delay: 0.1 },
  counter: { reverb: 0.3, delay: 0.16 },
  harmony: { reverb: 0.25, delay: 0.1 },
  bass: { reverb: 0.08, delay: 0 },
  pad: { reverb: 0.55, delay: 0.08 },
  atmos: { reverb: 0.6, delay: 0.1 },
  percussion: { reverb: 0.12, delay: 0.05 },
};

/** Synthetic stereo reverb impulse: seeded decaying noise (no assets). */
function makeImpulse(ctx: BaseAudioContext, seconds = 1.9, decay = 2.6): AudioBuffer {
  const len = Math.ceil(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  const rng = mulberry32(0x51ed270b);
  for (let c = 0; c < 2; c++) {
    const data = buf.getChannelData(c);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      data[i] = (rng() * 2 - 1) * Math.pow(1 - t, decay) * (1 - Math.exp(-t * 40));
    }
  }
  return buf;
}

export function createMixGraph(ctx: BaseAudioContext, opts: { tempoBpm: number; masterVolume?: number; linearBus?: boolean }): MixGraph {
  const master = ctx.createGain();
  master.gain.setValueAtTime(opts.masterVolume ?? 0.9, ctx.currentTime);

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.setValueAtTime(-10, ctx.currentTime);
  limiter.knee.setValueAtTime(4, ctx.currentTime);
  limiter.ratio.setValueAtTime(6, ctx.currentTime);
  limiter.attack.setValueAtTime(0.002, ctx.currentTime);
  limiter.release.setValueAtTime(0.18, ctx.currentTime);

  const convolver = ctx.createConvolver();
  convolver.buffer = makeImpulse(ctx);
  const reverbWet = ctx.createGain();
  reverbWet.gain.setValueAtTime(0.9, ctx.currentTime);
  convolver.connect(reverbWet);
  reverbWet.connect(master);

  const delay = ctx.createDelay(2.0);
  const delayFb = ctx.createGain();
  delayFb.gain.setValueAtTime(0.28, ctx.currentTime);
  const delayWet = ctx.createGain();
  delayWet.gain.setValueAtTime(0.5, ctx.currentTime);
  delay.connect(delayFb);
  delayFb.connect(delay);
  delay.connect(delayWet);
  delayWet.connect(master);
  setDelayTime(delay, opts.tempoBpm);

  // A pack needs additive layers. Compression is nonlinear, so its stem
  // renders use a single common gain calculation after the linear sum.
  if (opts.linearBus) master.connect(ctx.destination);
  else {
    master.connect(limiter);
    limiter.connect(ctx.destination);
  }

  const graph: MixGraph = {
    master,
    limiter,
    createTrackChannel(role: TrackRole): TrackChannel {
      const input = ctx.createGain();
      const gain = ctx.createGain();
      const pan = ctx.createStereoPanner();
      const sends = SEND_LEVELS[role] ?? { reverb: 0.15, delay: 0.05 };
      const reverbSend = ctx.createGain();
      reverbSend.gain.setValueAtTime(sends.reverb, ctx.currentTime);
      const delaySend = ctx.createGain();
      delaySend.gain.setValueAtTime(sends.delay, ctx.currentTime);

      input.gain.value = .15;
      input.connect(gain);
      gain.connect(pan);
      pan.connect(master);
      gain.connect(reverbSend);
      reverbSend.connect(convolver);
      gain.connect(delaySend);
      delaySend.connect(delay);

      const channel: TrackChannel = {
        input,
        gain,
        pan,
        reverbSend,
        delaySend,
        volume: 1,
        muted: false,
        solo: false,
        layerDisabled: false,
        role,
        apply(): void {
          gain.gain.setTargetAtTime(channel.volume, ctx.currentTime, 0.03);
        },
        silence(): void {
          const old = channel.input;
          old.gain.setTargetAtTime(0, ctx.currentTime, .003);
          setTimeout(() => old.disconnect(), 25);
          const fresh = ctx.createGain();
          fresh.gain.value = .15;
          fresh.connect(gain);
          channel.input = fresh;
        },
      };
      return channel;
    },
    setTempo(tempoBpm: number): void {
      setDelayTime(delay, tempoBpm);
    },
  };
  return graph;
}

function setDelayTime(delay: DelayNode, tempoBpm: number): void {
  // Dotted-eighth feedback delay, tempo-synced.
  delay.delayTime.setValueAtTime(Math.min(1.8, (60 / tempoBpm) * 0.75), delay.context.currentTime);
}

/**
 * Realtime audio engine. Owns the AudioContext (created on first user
 * gesture to satisfy autoplay policies), the mix graph, and per-track
 * channel state.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private graph: MixGraph | null = null;
  private channels = new Map<string, TrackChannel>();
  private soloActive = false;
  private pending = new Map<string, { volume?: number; muted?: boolean; solo?: boolean; layerDisabled?: boolean }>();
  private _masterVolume = 0.9;

  get context(): AudioContext | null {
    return this.ctx;
  }

  get graphReady(): boolean {
    return this.graph !== null;
  }

  /** Create/resume the context. Must be called from a user gesture first. */
  ensureContext(): AudioContext {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
      this.graph = createMixGraph(this.ctx, { tempoBpm: 120, masterVolume: this._masterVolume });
    }
    return this.ctx;
  }

  requireGraph(): MixGraph {
    if (!this.graph) throw new Error('AudioEngine: context not created — call ensureContext() from a user gesture first');
    return this.graph;
  }

  getChannel(trackId: string): TrackChannel | null {
    return this.channels.get(trackId) ?? null;
  }

  getOrCreateChannel(trackId: string, role: TrackRole): TrackChannel {
    let ch = this.channels.get(trackId);
    if (!ch) {
      ch = this.requireGraph().createTrackChannel(role);
      Object.assign(ch, this.pending.get(trackId));
      this.channels.set(trackId, ch);
      this.recomputeSolo();
    }
    return ch;
  }

  removeChannel(trackId: string): void {
    const ch = this.channels.get(trackId);
    if (ch) {
      try {
        ch.input.disconnect();
        ch.gain.disconnect();
        ch.pan.disconnect();
        ch.reverbSend.disconnect();
        ch.delaySend.disconnect();
      } catch {
        /* already disconnected */
      }
      this.channels.delete(trackId);
    }
  }

  clearChannels(): void {
    for (const id of [...this.channels.keys()]) this.removeChannel(id);
    this.pending.clear();
    this.soloActive = false;
  }

  private remember(trackId: string, patch: { volume?: number; muted?: boolean; solo?: boolean; layerDisabled?: boolean }): void {
    this.pending.set(trackId, { ...this.pending.get(trackId), ...patch });
  }

  setTrackVolume(trackId: string, volume: number): void {
    this.remember(trackId, { volume: Math.max(0, Math.min(1, volume)) });
    const ch = this.channels.get(trackId);
    if (!ch) return;
    ch.volume = Math.max(0, Math.min(1, volume));
    this.applyMixerState(ch);
  }

  setTrackMuted(trackId: string, muted: boolean): void {
    this.remember(trackId, { muted });
    const ch = this.channels.get(trackId);
    if (!ch) return;
    ch.muted = muted;
    this.applyMixerState(ch);
  }

  setTrackSolo(trackId: string, solo: boolean): void {
    this.remember(trackId, { solo });
    const ch = this.channels.get(trackId);
    if (!ch) return;
    ch.solo = solo;
    this.recomputeSolo();
  }

  private recomputeSolo(): void {
    this.soloActive = [...this.channels.values()].some((c) => c.solo);
    for (const ch of this.channels.values()) this.applyMixerState(ch);
  }

  /** Vertical layering: disable a whole adaptive layer at the mixer. */
  setChannelLayerDisabled(trackId: string, disabled: boolean): void {
    this.remember(trackId, { layerDisabled: disabled });
    const ch = this.channels.get(trackId);
    if (!ch) return;
    ch.layerDisabled = disabled;
    this.applyMixerState(ch);
  }

  /** Apply pre-playback solos and mutes before any source can contribute,
   * including the first attack. Live changes still ramp to prevent clicks. */
  primeMixer(): void {
    const now = this.ctx?.currentTime ?? 0;
    for (const ch of this.channels.values()) {
      const target = this.effectiveVolume(ch);
      ch.gain.gain.cancelScheduledValues(now);
      ch.gain.gain.setValueAtTime(target, now);
    }
  }

  private effectiveVolume(ch: TrackChannel) {
    return ch.layerDisabled || ch.muted || (this.soloActive && !ch.solo) ? 0 : ch.volume;
  }

  private applyMixerState(ch: TrackChannel): void {
    const effective = this.effectiveVolume(ch);
    ch.gain.gain.setTargetAtTime(effective, this.ctx?.currentTime ?? 0, 0.03);
  }

  setMasterVolume(v: number): void {
    this._masterVolume = Math.max(0, Math.min(1, v));
    if (this.graph) this.graph.master.gain.setTargetAtTime(this._masterVolume, this.ctx?.currentTime ?? 0, 0.03);
  }

  get masterVolume(): number {
    return this._masterVolume;
  }

  setTempo(tempoBpm: number): void {
    this.graph?.setTempo(tempoBpm);
  }

  async suspend(): Promise<void> {
    if (this.ctx && this.ctx.state === 'running') await this.ctx.suspend();
  }

  async resume(): Promise<void> {
    if (this.ctx && this.ctx.state === 'suspended') await this.ctx.resume();
  }

  async close(): Promise<void> {
    this.clearChannels();
    if (this.ctx) {
      await this.ctx.close().catch(() => undefined);
      this.ctx = null;
      this.graph = null;
    }
  }
}
