import { ticksToSeconds } from '../core/time';
import type { Composition, LayerId, Track } from '../core/types';
import { getInstrumentBuilder, type VoiceFn } from './instruments';
import { AudioEngine } from './engine';

export type TransportState = 'idle' | 'playing' | 'paused';
const LOOKAHEAD = .3;
interface Runtime { track: Track; ptr: number; cycle: number; voice: VoiceFn | null }

/** Absolute AudioContext scheduling. Loop events are queued BEFORE the seam,
 * with an unbounded virtual tick clock; UI positions alone are wrapped.
 * Loading is symbolic and never creates/unlocks audio. */
export class Transport {
  readonly engine: AudioEngine;
  private comp: Composition | null = null;
  private runtimes = new Map<string, Runtime>();
  private state: TransportState = 'idle';
  private timer: ReturnType<typeof setInterval> | null = null;
  private baseTime = 0;
  private baseTick = 0;
  private secPerTick = 1 / 480;
  private loopEnabled = true;
  private position = 0;
  private overrides = new Map<string, string>();
  private disabled = new Set<LayerId>();
  private listeners = new Set<(tick: number) => void>();
  private ended = new Set<() => void>();
  private generation = 0;
  constructor(engine: AudioEngine) { this.engine = engine; }
  get composition() { return this.comp; }
  get transportState() { return this.state; }
  get playing() { return this.state === 'playing'; }
  get loop() { return this.loopEnabled; }
  get durationTick() { return this.comp?.totalTicks ?? 0; }
  get loopStartTick() { return this.comp?.loop.startTick ?? 0; }
  get loopEndTick() { return this.comp?.loop.endTick ?? 0; }
  get activeLayers(): LayerId[] { return [...new Set([...this.runtimes.values()].map(r => r.track.layerId))].filter(l => !this.disabled.has(l)); }
  get positionTick(): number {
    if (!this.playing || !this.engine.context) return this.position;
    const raw = Math.max(0, this.baseTick + (this.engine.context.currentTime - this.baseTime) / this.secPerTick);
    const l = this.comp?.loop;
    if (this.loopEnabled && l && raw >= l.endTick) return l.startTick + (raw - l.endTick) % (l.endTick - l.startTick);
    return Math.min(this.durationTick, raw);
  }
  get positionSec() { return ticksToSeconds(this.positionTick, this.comp?.meta.resolved.tempo ?? 120, this.comp?.ppq ?? 480); }
  onPosition(cb: (tick: number) => void): () => void { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  onEnded(cb: () => void): () => void { this.ended.add(cb); return () => { this.ended.delete(cb); }; }

  load(comp: Composition): void {
    this.stop();
    this.comp = comp;
    this.secPerTick = 60 / (comp.meta.resolved.tempo * comp.ppq);
    this.overrides.clear();
    this.disabled.clear();
    this.runtimes.clear();
    this.engine.clearChannels();
    for (const track of comp.tracks) {
      this.runtimes.set(track.id, { track: { ...track, events: [...track.events].sort((a,b) => a.start-b.start) }, ptr: 0, cycle: 0, voice: null });
      this.engine.setTrackVolume(track.id, track.volume);
    }
  }
  async play(): Promise<void> {
    if (!this.comp || this.playing) return;
    const epoch = this.generation;
    const ctx = this.engine.ensureContext();
    await this.engine.resume();
    // Another start may have completed while resume was pending.
    if (epoch !== this.generation || this.playing) return;
    if (ctx.state !== 'running') throw new Error('Audio is suspended. Press Play to unlock browser audio.');
    if (this.position >= this.durationTick) this.position = 0;
    this.baseTime = ctx.currentTime + .04;
    this.baseTick = this.position;
    this.prepare();
    this.engine.primeMixer();
    this.state = 'playing';
    this.schedule();
    this.timer = setInterval(() => this.schedule(), 25);
  }
  pause(): void {
    if (!this.playing) return;
    this.position = this.positionTick;
    this.cut();
    this.state = 'paused';
  }
  stop(): void { this.cut(); this.state = 'idle'; this.position = 0; this.broadcast(); }
  restart(): void { const wasPlaying = this.playing; this.seekTick(0); if (!wasPlaying) void this.play(); }
  seekTick(tick: number): void {
    if (!this.comp || !Number.isFinite(tick)) return;
    const wasPlaying = this.playing;
    this.cut();
    this.position = Math.max(0, Math.min(Math.round(tick), this.durationTick));
    this.state = wasPlaying ? 'idle' : this.state;
    if (wasPlaying) void this.play();
    this.broadcast();
  }
  setLoopEnabled(enabled: boolean): void {
    if (this.loopEnabled === enabled) return;
    const pos = this.positionTick;
    this.loopEnabled = enabled;
    this.seekTick(pos);
  }
  toggleLoop(): boolean { this.setLoopEnabled(!this.loopEnabled); return this.loopEnabled; }
  setTrackVolume(id: string, volume: number) { this.engine.setTrackVolume(id, volume); }
  setTrackMuted(id: string, muted: boolean) { this.engine.setTrackMuted(id, muted); }
  setTrackSolo(id: string, solo: boolean) { this.engine.setTrackSolo(id, solo); }
  setLayerEnabled(layer: LayerId, enabled: boolean) {
    if (enabled) this.disabled.delete(layer); else this.disabled.add(layer);
    for (const r of this.runtimes.values()) if (r.track.layerId === layer) this.engine.setChannelLayerDisabled(r.track.id, !enabled);
  }
  isLayerEnabled(layer: LayerId) { return !this.disabled.has(layer); }
  applyPalette(mapping: (role: string, defaultId: string) => string) {
    for (const r of this.runtimes.values()) this.overrides.set(r.track.id, r.track.instrumentId === 'timpani' ? 'timpani' : mapping(r.track.role, r.track.instrumentId));
    this.revoice();
  }
  setInstrumentOverride(id: string, instrumentId: string) { if (this.overrides.get(id) === instrumentId) return; getInstrumentBuilder(instrumentId); this.overrides.set(id, instrumentId); this.revoice(); }
  clearInstrumentOverrides() { this.overrides.clear(); this.revoice(); }
  private revoice() { if (this.playing) this.seekTick(this.positionTick); }
  private prepare() {
    const ctx = this.engine.context!;
    this.engine.setTempo(this.comp!.meta.resolved.tempo);
    for (const r of this.runtimes.values()) {
      const ch = this.engine.getOrCreateChannel(r.track.id, r.track.role);
      ch.pan.pan.value = r.track.pan;
      r.voice = getInstrumentBuilder(this.overrides.get(r.track.id) ?? r.track.instrumentId)(ctx, ch.input, this.comp!.meta.resolved.tempo);
      r.ptr = r.track.events.findIndex(e => e.start >= this.baseTick);
      if (r.ptr < 0) r.ptr = r.track.events.length;
      r.cycle = 0;
      // Restore sustained harmonic notes when seeking into their middle.
      for (const e of r.track.events) if (e.start < this.baseTick && e.start + e.duration > this.baseTick && r.track.role !== 'percussion') {
        r.voice(this.baseTime, e.pitch, e.velocity, (e.start + e.duration - this.baseTick) * this.secPerTick, e.articulation);
      }
    }
  }
  private schedule() {
    if (!this.comp || !this.playing || !this.engine.context) return;
    const ctx = this.engine.context;
    const now = ctx.currentTime;
    const horizon = now + LOOKAHEAD;
    const l = this.comp.loop;
    const len = l.endTick - l.startTick;
    for (const r of this.runtimes.values()) {
      const events = r.track.events;
      if (!events.length || !r.voice) continue;
      let guard = 0;
      while (guard++ < 10000) {
        let e = events[r.ptr];
        if (!e || (this.loopEnabled && e.start >= l.endTick)) {
          if (!this.loopEnabled) break;
          r.cycle += len;
          r.ptr = events.findIndex(n => n.start >= l.startTick);
          if (r.ptr < 0 || events[r.ptr]!.start >= l.endTick) break;
          e = events[r.ptr]!;
        }
        const when = this.baseTime + (e.start + r.cycle - this.baseTick) * this.secPerTick;
        if (when >= horizon) break;
        if (when >= now - .03 && !this.disabled.has(r.track.layerId)) r.voice(Math.max(now + .001, when), e.pitch, e.velocity, e.duration * this.secPerTick, e.articulation);
        r.ptr++;
      }
    }
    if (!this.loopEnabled && now >= this.baseTime + (this.comp.totalTicks - this.baseTick) * this.secPerTick + 3) {
      this.stop();
      for (const cb of this.ended) cb();
    }
    this.broadcast();
  }
  private broadcast() { for (const cb of this.listeners) cb(Math.max(0, Math.floor(this.positionTick))); }
  private cut() {
    this.generation++;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    for (const r of this.runtimes.values()) { r.voice?.dispose?.(); r.voice = null; this.engine.getChannel(r.track.id)?.silence(); }
  }
  dispose() { this.stop(); this.runtimes.clear(); this.listeners.clear(); this.ended.clear(); }
}
