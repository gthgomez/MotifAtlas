import { INSTRUMENTS } from '../profiles/instruments';
import type { LoopInfo, NoteEvent, Track, TrackRole } from '../core/types';
import { LAYER_BY_ROLE, ROLE_CHANNELS } from '../core/types';
import { getPalette } from '../profiles/palettes';
import type { GenContext } from '../composition/context';
import {battleMotion} from '../composition/battle';

/**
 * Arranger: turns generated per-role note streams into orchestrated tracks.
 * Instrument assignment comes from the sound palette (or style defaults), so
 * the symbolic composition stays independent of timbre. Also enforces
 * loop-boundary safety: no sustain crosses the loop end.
 */

export interface ArrangedParts {
  lead: NoteEvent[];
  counter: NoteEvent[];
  harmony: NoteEvent[];
  bass: NoteEvent[];
  pad: NoteEvent[];
  percussion: NoteEvent[];
  timpani: NoteEvent[];
  atmos: NoteEvent[];
}

export function emptyParts(): ArrangedParts {
  return { lead: [], counter: [], harmony: [], bass: [], pad: [], percussion: [], timpani: [], atmos: [] };
}

interface TrackSpec {
  role: TrackRole;
  name: string;
  part: keyof ArrangedParts;
  volume: number;
  pan: number;
  layerId: string;
}

const TRACK_SPECS: TrackSpec[] = [
  { role: 'lead', name: 'Lead', part: 'lead', volume: 0.9, pan: 0.06, layerId: 'lead' },
  { role: 'counter', name: 'Counter', part: 'counter', volume: 0.7, pan: -0.26, layerId: 'counter' },
  { role: 'harmony', name: 'Harmony', part: 'harmony', volume: 0.62, pan: 0.2, layerId: 'harmony' },
  { role: 'pad', name: 'Pad', part: 'pad', volume: 0.55, pan: -0.16, layerId: 'pad' },
  { role: 'atmos', name: 'Atmos', part: 'atmos', volume: 0.45, pan: -0.1, layerId: 'atmos' },
  { role: 'bass', name: 'Bass', part: 'bass', volume: 0.85, pan: 0, layerId: 'bass' },
  { role: 'percussion', name: 'Percussion', part: 'percussion', volume: 0.8, pan: 0.04, layerId: 'percussion' },
  { role: 'percussion', name: 'Timpani', part: 'timpani', volume: 0.95, pan: 0, layerId: 'percussion' },
];

export function buildTracks(ctx: GenContext, parts: ArrangedParts, paletteId?: string): Track[] {
  const palette = paletteId ? getPalette(paletteId) : null;
  const tracks: Track[] = [];
  let idx = 0;
  for (const spec of TRACK_SPECS) {
    const events = parts[spec.part];
    if (events.length === 0) continue;
    const isTimpani = spec.part === 'timpani';
    const instrument = resolveInstrument(ctx, spec.role, isTimpani, palette);
    tracks.push({
      id: `t${idx++}`,
      name: spec.name,
      role: spec.role,
      instrumentId: instrument,
      channel: isTimpani ? 9 : ROLE_CHANNELS[spec.role],
      events: events.map(e => {
        if (spec.role === 'percussion') return { ...e };
        const [lo, hi] = INSTRUMENTS[instrument]!.range;
        let pitch = e.pitch;
        while (pitch < lo) pitch += 12;
        while (pitch > hi) pitch -= 12;
        return { ...e, pitch };
      }).sort((a, b) => a.start - b.start),
      volume: battleMotion(ctx)
        ? ({lead:1,counter:.68,harmony:.8,bass:.98,pad:.32,atmos:.25,percussion:.96}[spec.role]) : spec.volume,
      pan: spec.pan,
      layerId: (isTimpani ? 'percussion' : LAYER_BY_ROLE[spec.role]) as Track['layerId'],
    });
  }
  return tracks;
}

function resolveInstrument(ctx: GenContext, role: TrackRole, isTimpani: boolean, palette: ReturnType<typeof getPalette> | null): string {
  if (isTimpani) return 'timpani';
  const paletteInstrument = palette?.mapping[role];
  if (paletteInstrument) return paletteInstrument;
  const inv = ctx.style.instruments;
  const choose = (pool: string[], fallback: string): string => {
    const hinted = pool.find(id => ctx.mood.instrumentHints.includes(id));
    return hinted ?? (ctx.mood.energy < .4 && pool.length > 1 ? pool[1] : pool[0]) ?? fallback;
  };
  switch (role) {
    case 'lead':
      return choose(inv.lead, 'brass-lead');
    case 'counter':
      return choose(inv.counter, 'triangle-lead');
    case 'harmony':
      return choose(inv.harmony, 'electric-piano');
    case 'bass':
      return inv.bass[0] ?? 'pluck-bass';
    case 'pad':
      return choose(inv.pad, 'analog-pad');
    case 'atmos':
      return inv.atmos?.[0] ?? 'analog-pad';
    case 'percussion':
      return inv.percussion;
    default:
      return 'analog-pad';
  }
}

/**
 * Loop safety: no note may sustain past the loop boundary (click-free wrap),
 * and nothing may exceed the composition end.
 */
export function clampLoopBounds(tracks: Track[], loop: LoopInfo, totalTicks: number): void {
  for (const track of tracks) {
    // MIDI receivers cannot identify two simultaneous voices of the same
    // pitch on one channel. Retriggers therefore end the previous gate.
    const nextPitchStart = new Map<number, number>();
    for (const ev of [...track.events].sort((a, b) => b.start - a.start)) {
      const next = nextPitchStart.get(ev.pitch);
      if (next !== undefined && next > ev.start) ev.duration = Math.min(ev.duration, next - ev.start);
      nextPitchStart.set(ev.pitch, ev.start);
    }
    for (const ev of track.events) {
      const hardEnd = loop.endTick > 0 ? Math.min(loop.endTick, totalTicks) : totalTicks;
      if (ev.start < hardEnd && ev.start + ev.duration > hardEnd) {
        ev.duration = Math.max(1, hardEnd - ev.start);
      }
      if (ev.start + ev.duration > totalTicks) {
        ev.duration = Math.max(1, totalTicks - ev.start);
      }
    }
  }
}

/** Optional layers disabled by arrangement density (adaptive vertical layering). */
export function layerActivity(ctx: GenContext, parts: ArrangedParts): Record<string, boolean> {
  const active: Record<string, boolean> = {
    lead: parts.lead.length > 0,
    counter: parts.counter.length > 0,
    harmony: parts.harmony.length > 0,
    pad: parts.pad.length > 0,
    bass: parts.bass.length > 0,
    percussion: parts.percussion.length > 0,
    atmos: parts.atmos.length > 0,
  };
  void ctx;
  return active;
}
