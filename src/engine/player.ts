import type { Composition, LayerId, TrackRole } from './core/types';
import { AudioEngine } from './audio/engine';
import { Transport } from './audio/transport';
import { getPalette } from './profiles/palettes';

/**
 * MusicPlayer — studio-facing wrapper combining the audio engine and
 * transport with runtime intensity, layering, and palette control.
 * This is the reusable game-integration surface: load a composition,
 * play/pause/seek/loop, respond to intensity changes, swap palettes.
 */

export class MusicPlayer {
  readonly engine: AudioEngine;
  readonly transport: Transport;
  private baseVolumes = new Map<string, number>();
  private roleOf = new Map<string, TrackRole>();
  private _intensity = 0.6;
  private onVisibility = () => { if (typeof document !== 'undefined' && document.hidden) this.pause(); };
  private _paletteId = 'style-default';

  constructor() {
    this.engine = new AudioEngine();
    this.transport = new Transport(this.engine);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisibility);
  }

  get composition(): Composition | null {
    return this.transport.composition;
  }

  get state() {
    return this.transport.transportState;
  }

  get positionTick(): number {
    return this.transport.positionTick;
  }

  get positionSec(): number {
    return this.transport.positionSec;
  }

  get durationTick(): number {
    return this.transport.durationTick;
  }

  get intensity(): number {
    return this._intensity;
  }

  get paletteId(): string {
    return this._paletteId;
  }

  get loopEnabled(): boolean {
    return this.transport.loop;
  }

  /** Load (or reload) a composition. Safe to call mid-playback. */
  async load(comp: Composition, opts?: { paletteId?: string }): Promise<void> {
    this.transport.load(comp);
    this._intensity = comp.meta.settings.intensity;
    this.baseVolumes.clear();
    this.roleOf.clear();
    for (const t of comp.tracks) {
      this.baseVolumes.set(t.id, t.volume);
      this.roleOf.set(t.id, t.role);
    }
    this._paletteId = opts?.paletteId ?? comp.meta.settings.soundPalette ?? 'style-default';
    if (this._paletteId !== 'style-default') this.applyPalette(this._paletteId);
  }

  /** Start/resume playback. Must be called from a user gesture the first time. */
  async play(): Promise<void> {
    this.engine.ensureContext();
    await this.transport.play();
  }

  pause(): void {
    this.transport.pause();
  }

  stop(): void {
    this.transport.stop();
  }

  restart(): void {
    this.transport.restart();
  }

  seekTick(tick: number): void {
    this.transport.seekTick(tick);
  }

  seekFraction(fraction: number): void {
    this.transport.seekTick(Math.round(Math.max(0, Math.min(1, fraction)) * this.transport.durationTick));
  }

  setLoopEnabled(enabled: boolean): void {
    this.transport.setLoopEnabled(enabled);
  }

  toggleLoop(): boolean {
    return this.transport.toggleLoop();
  }

  setTrackVolume(trackId: string, volume: number): void {
    this.baseVolumes.set(trackId, Math.max(0, Math.min(1, volume)));
    this.engine.setTrackVolume(trackId, volume);
  }

  setTrackMuted(trackId: string, muted: boolean): void {
    this.transport.setTrackMuted(trackId, muted);
  }

  setTrackSolo(trackId: string, solo: boolean): void {
    this.transport.setTrackSolo(trackId, solo);
  }

  setLayerEnabled(layer: LayerId, enabled: boolean): void {
    this.transport.setLayerEnabled(layer, enabled);
  }

  isLayerEnabled(layer: LayerId): boolean {
    return this.transport.isLayerEnabled(layer);
  }

  /** Runtime intensity 0..1: gates layers and scales role gains. */
  setIntensity(v: number): void {
    this._intensity = Math.max(0, Math.min(1, v));
    this.applyIntensity();
  }

  /** Switch sound palette at runtime; composition notes untouched. */
  setPalette(paletteId: string): void {
    this._paletteId = paletteId;
    this.applyPalette(paletteId);
  }

  /** Per-track instrument override (mixer), independent of the palette. */
  setInstrumentOverride(trackId: string, instrumentId: string): void {
    this.transport.setInstrumentOverride(trackId, instrumentId);
  }

  clearInstrumentOverrides(): void {
    this.transport.clearInstrumentOverrides();
  }

  onPosition(cb: (tick: number) => void): () => void {
    return this.transport.onPosition(cb);
  }

  onEnded(cb: () => void): () => void {
    return this.transport.onEnded(cb);
  }

  get masterVolume(): number {
    return this.engine.masterVolume;
  }

  setMasterVolume(v: number): void {
    this.engine.setMasterVolume(v);
  }

  async dispose(): Promise<void> {
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility);
    this.transport.dispose();
    await this.engine.close();
  }

  private applyPalette(paletteId: string): void {
    if (paletteId === 'style-default') {
      this.transport.clearInstrumentOverrides();
      return;
    }
    const palette = getPalette(paletteId);
    this.transport.applyPalette((role, defaultInstrument) => palette.mapping[role as TrackRole] ?? defaultInstrument);
  }

  private applyIntensity(): void {
    // Vertical layering gates by intensity.
    this.transport.setLayerEnabled('counter', this._intensity >= 0.45);
    this.transport.setLayerEnabled('pad', this._intensity >= 0.3);
    this.transport.setLayerEnabled('atmos', this._intensity >= 0.7);
    // Role gain scaling.
    if (!this.composition) return;
    for (const [trackId, base] of this.baseVolumes) {
      const role = this.roleOf.get(trackId);
      if (!role) continue;
      this.engine.setTrackVolume(trackId, base * roleIntensityFactor(role, this._intensity));
    }
  }
}

function roleIntensityFactor(role: TrackRole, intensity: number): number {
  switch (role) {
    case 'percussion':
      return 0.75 + 0.5 * intensity;
    case 'lead':
      return 0.85 + 0.25 * intensity;
    case 'pad':
      return 0.55 + 0.6 * intensity;
    case 'atmos':
      return 0.5 + 0.7 * intensity;
    case 'counter':
      return 0.7 + 0.4 * intensity;
    default:
      return 1;
  }
}
