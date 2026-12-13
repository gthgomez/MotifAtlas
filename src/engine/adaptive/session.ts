import { MusicPlayer } from '../player';
import { MusicDirector, type Cue, type GameEvent } from './director';
import type { TransitionBoundary, TransitionPlan } from './transitions';
import { nextBoundaryTick } from './transitions';
import type { LayerId } from '../core/types';

/** Executing game adapter. Transition countdowns follow the audio transport,
 * so pause freezes them and loops don't strand a boundary beyond track end.
 * Horizontal changes use short envelopes and the existing audio context.
 * Cue changes are within one scheduler callback (25ms) of the boundary. */
export class AdaptiveSession {
  readonly director = new MusicDirector();
  private pending: Array<{ plan: TransitionPlan; remaining: number }> = [];
  private lastTick = 0;
  private off: () => void;
  private observers = new Set<(message: string) => void>();
  private cues: Cue[];
  private applying = false;
  private epoch = 0;
  private disposed = false;
  constructor(
    readonly player: MusicPlayer,
    cues: Cue[]
  ) {
    this.cues = cues;
    cues.forEach((c) => this.director.registerCue(c));
    this.off = player.onPosition((t) => this.advance(t));
  }
  onChange(cb: (message: string) => void) {
    this.observers.add(cb);
    return () => {
      this.observers.delete(cb);
    };
  }
  /** Load the director's cue and layer plan without opening the audio device.
   * A manual play gesture can then resume it without restarting the score. */
  async prepare(): Promise<void> {
    if (this.disposed) return;
    const epoch = ++this.epoch;
    const cue = this.director.currentCue;
    if (cue) await this.load(cue, epoch);
  }
  async start(): Promise<void> {
    if (this.disposed) return;
    const cue = this.director.currentCue;
    const loading = this.prepare();
    const epoch = this.epoch;
    await loading;
    if (cue && epoch === this.epoch && !this.disposed && this.player.composition === cue.composition)
      await this.player.play();
  }
  handleEvent(event: GameEvent, payload?: Record<string, unknown>, boundary?: TransitionBoundary) {
    if (this.disposed) return;
    const comp = this.player.composition ?? this.director.currentCue?.composition;
    if (!comp) return;
    this.lastTick = this.player.positionTick;
    this.director.syncTransport(this.lastTick, comp.meta.resolved.timeSignature);
    const plans = this.director.handleEvent(event, payload);
    if (['start-battle', 'end-battle', 'enter-location', 'exit-location', 'story-event'].includes(event))
      this.pending = this.pending.filter((p) => p.plan.type !== 'horizontal');
    for (const plan of plans) {
      if (boundary) {
        plan.boundary = boundary;
        plan.boundaryTick = nextBoundaryTick(this.lastTick, comp.meta.resolved.timeSignature, boundary);
      }
      // A new horizontal intention supersedes any queued cue switch.
      if (plan.type === 'horizontal') this.pending = this.pending.filter((p) => p.plan.type !== 'horizontal');
      this.pending.push({ plan, remaining: plan.boundaryTick - this.lastTick });
    }
    this.emit(`${event}: queued ${plans.length} transition(s)`);
    return plans;
  }
  stop() {
    this.epoch++;
    this.pending = [];
    this.player.stop();
  }
  dispose() {
    this.disposed = true;
    this.stop();
    this.off();
    this.observers.clear();
  }
  private advance(tick: number) {
    if (this.applying || this.player.state !== 'playing') {
      this.lastTick = tick;
      return;
    }
    const comp = this.player.composition;
    let delta = tick - this.lastTick;
    if (delta < 0 && comp && this.player.loopEnabled) delta += comp.loop.endTick - comp.loop.startTick;
    this.lastTick = tick;
    if (delta < 0) return;
    for (const p of this.pending) p.remaining -= delta;
    const due = this.pending.filter((p) => p.remaining <= 0);
    this.pending = this.pending.filter((p) => p.remaining > 0);
    if (due.length)
      void this.apply(due.map((d) => d.plan)).catch((err) => this.emit(`Transition failed: ${String(err)}`));
  }
  private async load(cue: Cue, epoch: number): Promise<boolean> {
    this.applying = true;
    try {
      await this.player.load(cue.composition, { paletteId: cue.paletteId });
      if (epoch !== this.epoch || this.disposed || this.player.composition !== cue.composition) return false;
      this.player.setIntensity(this.director.state.intensity);
      for (const [l, enabled] of Object.entries(cue.layerPlan)) this.player.setLayerEnabled(l as LayerId, enabled);
      this.lastTick = 0;
      return true;
    } finally {
      this.applying = false;
    }
  }
  private async apply(plans: TransitionPlan[]) {
    const epoch = this.epoch;
    for (const plan of plans) {
      if (this.disposed || epoch !== this.epoch) return;
      this.director.commitPlan(plan);
      if (plan.type === 'horizontal') {
        const cue = this.cues.find((c) => c.id === plan.targetCueId);
        if (cue) {
          if (
            !(await this.load(cue, epoch)) ||
            epoch !== this.epoch ||
            this.disposed ||
            this.player.composition !== cue.composition
          )
            return;
          await this.player.play();
        }
      } else if (plan.type === 'arrangement' && plan.paletteId) this.player.setPalette(plan.paletteId);
      else {
        this.player.setIntensity(this.director.state.intensity);
        for (const [l, e] of Object.entries(plan.layerChanges ?? {})) this.player.setLayerEnabled(l as LayerId, e);
      }
      this.emit(`Applied ${plan.type}: ${plan.reason} (${plan.boundary})`);
    }
  }
  private emit(message: string) {
    for (const cb of this.observers) cb(message);
  }
}
