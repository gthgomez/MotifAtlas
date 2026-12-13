import type { Composition, LayerId, TimeSignature } from '../core/types';
import { nextBoundaryTick, type TransitionBoundary, type TransitionPlan } from './transitions';

/**
 * Adaptive music director. Game events become transition plans that execute
 * at musical boundaries. The director is transport-agnostic: it emits plans
 * and state changes; a player adapter (studio UI or game runtime) executes
 * them against the transport. Vertical layering, horizontal cue switching,
 * and arrangement variations (palette/dynamics) are all supported without
 * restarting the whole soundtrack.
 */

export type GameEvent =
  | 'enter-location'
  | 'exit-location'
  | 'start-battle'
  | 'end-battle'
  | 'increase-intensity'
  | 'decrease-intensity'
  | 'change-time-of-day'
  | 'story-event';

export interface Cue {
  id: string;
  label: string;
  composition: Composition;
  /** Default layer plan for this cue. */
  layerPlan: Record<string, boolean>;
  paletteId?: string;
  /** Scene tag used by event routing (e.g. 'battle'). */
  sceneTag: string;
}

export interface DirectorEvent {
  tick: number;
  event: string;
  plans: TransitionPlan[];
  note: string;
}

export interface DirectorState {
  currentCueId: string | null;
  intensity: number;
  inBattle: boolean;
  location: string;
  timeOfDay: 'day' | 'night';
  enabledLayers: string[];
}

const ALL_LAYERS: LayerId[] = ['percussion', 'bass', 'harmony', 'pad', 'counter', 'lead', 'atmos'];

export class MusicDirector {
  private cues = new Map<string, Cue>();
  private _currentCueId: string | null = null;
  private intensity = 0.6;
  private inBattle = false;
  private location = '';
  private timeOfDay: 'day' | 'night' = 'day';
  private enabledLayers = new Set<string>();
  private log: DirectorEvent[] = [];
  private positionTick = 0;
  private meter: TimeSignature = { beats: 4, beatUnit: 4 };

  registerCue(cue: Cue): void {
    this.cues.set(cue.id, cue);
    if (this._currentCueId === null) this.activateCue(cue.id);
  }

  get currentCue(): Cue | null {
    return this._currentCueId ? this.cues.get(this._currentCueId) ?? null : null;
  }

  get currentCueId(): string | null {
    return this._currentCueId;
  }

  get state(): DirectorState {
    return {
      currentCueId: this._currentCueId,
      intensity: this.intensity,
      inBattle: this.inBattle,
      location: this.location,
      timeOfDay: this.timeOfDay,
      enabledLayers: [...this.enabledLayers],
    };
  }

  get eventLog(): readonly DirectorEvent[] {
    return this.log;
  }

  /** Keep the director's position/meter in sync with the transport. */
  syncTransport(positionTick: number, meter: TimeSignature): void {
    this.positionTick = positionTick;
    this.meter = meter;
  }

  handleEvent(event: GameEvent, payload?: Record<string, unknown>): TransitionPlan[] {
    const plans: TransitionPlan[] = [];
    let text = '';

    switch (event) {
      case 'start-battle': {
        this.inBattle = true;
        this.intensity = 0.95;
        const target = this.findCueByScene('battle') ?? this.findCueByTag('battle');
        if (target && target.id !== this._currentCueId) {
          plans.push(this.horizontalPlan(target, 'start-battle'));
          text = `Battle cue '${target.label}' at next measure`;
        } else {
          plans.push(this.verticalPlan({ percussion: true, bass: true, harmony: true, counter: true, pad: true, atmos: true }, 'start-battle'));
          text = 'Battle intensity: all layers enabled';
        }
        break;
      }
      case 'end-battle': {
        this.inBattle = false;
        this.intensity = 0.55;
        const target = this.findCueByScene('route') ?? this.findCueByScene('town') ?? this.findCueByTag('exploration');
        if (target && target.id !== this._currentCueId) {
          plans.push(this.horizontalPlan(target, 'end-battle'));
          text = `Return to '${target.label}' at next phrase`;
        } else {
          plans.push(this.verticalPlan({ counter: true, atmos: false, pad: true }, 'end-battle'));
          text = 'Battle over: restoring exploration layers';
        }
        break;
      }
      case 'enter-location': {
        const loc = String(payload?.location ?? 'unknown');
        this.location = loc;
        const target = this.cues.get(loc) ?? this.findCueByTag(loc);
        if (target && target.id !== this._currentCueId) {
          plans.push(this.horizontalPlan(target, 'enter-location'));
          text = `Entering ${loc}: cue '${target.label}'`;
        } else {
          text = `Entered ${loc}: no cue change needed`;
        }
        break;
      }
      case 'exit-location': {
        plans.push(this.verticalPlan({ atmos: false, counter: false }, 'exit-location'));
        text = 'Exiting location: stripping atmospheric layers';
        break;
      }
      case 'increase-intensity': {
        this.intensity = Math.min(1, this.intensity + 0.25);
        const changes: Record<string, boolean> = {};
        if (this.intensity > 0.5) changes.counter = true;
        if (this.intensity > 0.7) changes.pad = true;
        if (this.intensity > 0.85) changes.atmos = true;
        plans.push(this.verticalPlan(changes, 'increase-intensity'));
        text = `Intensity up to ${this.intensity.toFixed(2)}: layering ${Object.keys(changes).join(', ') || 'nothing new'}`;
        break;
      }
      case 'decrease-intensity': {
        this.intensity = Math.max(0.2, this.intensity - 0.25);
        const changes: Record<string, boolean> = {};
        if (this.intensity < 0.85) changes.atmos = false;
        if (this.intensity < 0.7) changes.pad = false;
        if (this.intensity < 0.5) changes.counter = false;
        plans.push(this.verticalPlan(changes, 'decrease-intensity'));
        text = `Intensity down to ${this.intensity.toFixed(2)}: stripping ${Object.keys(changes).join(', ') || 'nothing'}`;
        break;
      }
      case 'change-time-of-day': {
        this.timeOfDay = payload?.timeOfDay === 'night' ? 'night' : 'day';
        const paletteId = this.timeOfDay === 'night' ? 'music-box' : 'analog-ensemble';
        plans.push({
          type: 'arrangement',
          boundary: 'next-measure',
          boundaryTick: nextBoundaryTick(this.positionTick, this.meter, 'next-measure'),
          paletteId,
          crossfadeSec: 0.8,
          reason: 'change-time-of-day',
        });
        text = `Time of day → ${this.timeOfDay}: palette '${paletteId}' at next measure (same composition)`;
        break;
      }
      case 'story-event': {
        const targetCueId = payload?.cueId as string | undefined;
        const target = targetCueId ? this.cues.get(targetCueId) ?? null : this.findCueByTag('story');
        if (target && target.id !== this._currentCueId) {
          plans.push(this.horizontalPlan(target, 'story-event'));
          text = `Story event: cue '${target.label}'`;
        } else {
          plans.push(this.verticalPlan({ pad: true, atmos: true }, 'story-event'));
          text = 'Story event: atmospheric lift';
        }
        break;
      }
    }

    this.log.push({ tick: this.positionTick, event, plans, note: text });
    return plans;
  }

  /** Execute a plan's layer changes against director state (adapter applies audio). */
  commitPlan(plan: TransitionPlan): void {
    if (plan.type === 'horizontal' && plan.targetCueId) {
      const cue = this.cues.get(plan.targetCueId);
      if (cue) this.activateCue(cue.id);
    }
    if (plan.layerChanges) {
      for (const [layer, enabled] of Object.entries(plan.layerChanges)) {
        if (enabled) this.enabledLayers.add(layer);
        else this.enabledLayers.delete(layer);
      }
    }
  }

  private activateCue(cueId: string): void {
    this._currentCueId = cueId;
    const cue = this.cues.get(cueId);
    if (!cue) return;
    this.enabledLayers = new Set(ALL_LAYERS.filter((l) => cue.layerPlan[l] !== false));
    this.meter = cue.composition.meta.resolved.timeSignature;
  }

  private horizontalPlan(target: Cue, reason: string): TransitionPlan {
    const boundary = reason === 'start-battle' ? 'next-measure' : 'next-phrase';
    return {
      type: 'horizontal',
      boundary,
      boundaryTick: nextBoundaryTick(this.positionTick, this.meter, boundary),
      targetCueId: target.id,
      crossfadeSec: boundary === 'next-measure' ? 0.25 : 0.6,
      reason,
    };
  }

  private verticalPlan(changes: Record<string, boolean>, reason: string): TransitionPlan {
    const filtered: Record<string, boolean> = {};
    for (const [layer, enabled] of Object.entries(changes)) {
      if (this.enabledLayers.has(layer) !== enabled) filtered[layer] = enabled;
    }
    return {
      type: 'vertical',
      boundary: 'next-beat',
      boundaryTick: nextBoundaryTick(this.positionTick, this.meter, 'next-beat'),
      layerChanges: filtered,
      crossfadeSec: 0.15,
      reason,
    };
  }

  private findCueByScene(scene: string): Cue | null {
    for (const cue of this.cues.values()) {
      if (cue.composition.meta.resolved.sceneId === scene) return cue;
    }
    return null;
  }

  private findCueByTag(tag: string): Cue | null {
    for (const cue of this.cues.values()) {
      if (cue.sceneTag === tag) return cue;
    }
    return null;
  }
}
