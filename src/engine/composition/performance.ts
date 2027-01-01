import { ticksPerBar } from '../core/time';
import type { Articulation, Composition, NoteEvent, Track } from '../core/types';
import { getInstrument } from '../profiles/instruments';
import { validateProjectFile } from '../export/project';

export type BattlePhase = 'explore' | 'engage' | 'critical';
const velocity = (v: number) => Math.max(1, Math.min(127, Math.round(v)));

/** Realize expression in MIDI gates and velocities as well as patch articulations.
 * Never lengthen a gate: edited rests, locked spans and loop boundaries are safe. */
function shape(t: Track, e: NoteEvent, next: NoteEvent | undefined, phase: BattlePhase,
               beat: number, bar: number): NoteEvent {
  const id = t.instrumentId;
  const family = getInstrument(id).family;
  // Read expressive offsets against their nearest grid point without snapping.
  const grid = Math.round(e.start / beat) * beat;
  const onBeat = Math.abs(grid - e.start) <= beat / 8;
  const down = onBeat && grid % bar === 0;
  const short = e.duration <= beat / 2;
  const phrase = (e.start % (4 * bar)) / (4 * bar);
  const breath = !next || next.start - e.start - e.duration >= beat / 2;
  let gate = 1;
  let accent = down ? 6 : onBeat ? 2 : -3;
  let mark: Articulation = 'normal';

  if (id === 'wood-flute' || id === 'festival-reed' || family === 'brass') {
    // Tongue repeated pitches, slur steps and release air before a rest.
    const step = next && Math.abs(next.pitch - e.pitch);
    if (breath) {
      mark = 'tenuto';
      gate = .88;
      accent -= 5;
    } else if (step && step <= 2) {
      mark = 'legato';
      gate = .99;
    } else {
      mark = down ? 'accent' : 'staccato';
      gate = family === 'brass' ? .77 : .87;
    }
    if (family === 'brass' && down) accent += 4;
  } else if (family === 'pad') {
    // Light up-bow between stronger down-bows, connected sustained strings.
    mark = short ? 'staccato' : 'legato';
    if (short) {
      const up = Math.floor(e.start / (beat / 4)) % 2;
      gate = up ? .68 : .84;
      accent += up ? -6 : 3;
    }
  } else if (family === 'percussion') {
    const metal = id !== 'timpani' && [42,46,49,51,53,70].includes(e.pitch);
    accent += metal ? (onBeat ? -4 : -11) : down ? 5 : 0;
    mark = metal ? 'normal' : onBeat ? 'accent' : 'staccato';
  } else if (family === 'pluck' || family === 'synth') {
    mark = short ? 'staccato' : 'tenuto';
    gate = t.role === 'bass' ? (phase === 'critical' ? .72 : .89) : short ? .8 : .96;
  } else {
    // Keep ringing keys and bells, temper bright upper partials.
    mark = down ? 'accent' : 'tenuto';
    if (family === 'bell' && e.pitch > 79) accent -= 8;
  }
  const level = phase === 'explore' ? (t.role === 'lead' ? .86 : .68)
    : phase === 'critical' ? (t.role === 'pad' || t.role === 'atmos' ? .84 : 1.08) : 1;
  const swell = 9 * Math.sin(Math.PI * phrase) - 4;
  return { ...e, duration: Math.max(1, Math.round(e.duration * gate)),
    velocity: velocity((e.velocity + accent + swell) * level),
    articulation: e.articulation === 'normal' ? mark : e.articulation };
}

/** Derive every synchronized phase from the SAME source, never the previous take.
 * Retains the complete lead, chords, meter, section and loop clocks. Explore
 * leaves air between accompaniment gestures. Critical divides held backing
 * notes into a strong attack and a lighter answering stroke on the offbeat. */
export function performBattle(c: Composition, phase: BattlePhase): Composition {
  const result = structuredClone(c);
  const bar = ticksPerBar(c.meta.resolved.timeSignature);
  const beat = c.ppq;
  const ids = new Set(c.tracks.flatMap(t => t.events.map(e => e.id)));
  let serial = 0;
  for (const t of result.tracks) {
    if (t.volume === 0) continue;
    const locks = (c.workshop?.locks ?? []).filter(l => !l.trackId || l.trackId === t.id);
    const first = new Map<number, number>();
    for (const e of t.events) {
      const b = Math.floor(e.start / bar);
      first.set(b, Math.min(first.get(b) ?? Infinity, e.start));
    }
    const events: NoteEvent[] = [];
    t.events.forEach((e, i) => {
      const end = e.start + e.duration;
      if (locks.some(l => e.start < l.last * bar && end > (l.first - 1) * bar)) {
        events.push(e);
        return;
      }
      const b = Math.floor(e.start / bar);
      const grid = Math.round(e.start / beat) * beat;
      const onBeat = Math.abs(grid - e.start) <= beat / 8;
      if (phase === 'explore' && t.role !== 'lead' && e.start !== first.get(b)) {
        if (t.role === 'percussion' || (t.role === 'counter' && b % 2 === 0)) return;
        if ((t.role === 'bass' || t.role === 'harmony') && !onBeat) return;
      }
      const played = shape(t, e, t.events[i + 1], phase, beat, bar);
      // The battle motor often already plays detached eighths. Double
      // selected strokes in the second half of a bar, alternating parts.
      const motor = e.duration >= beat / 4 && e.duration <= beat / 2 &&
        grid % bar >= bar / 2 && (b % 2 === 0 ? t.role === 'bass' : t.role === 'harmony');
      const held = e.duration >= beat * .85 && e.duration <= beat * 2;
      const stroke = motor ? Math.round(e.duration / 2) : beat / 2;
      const split = e.start + stroke;
      if (phase === 'critical' && (t.role === 'bass' || t.role === 'harmony') &&
          onBeat && (held || motor) &&
          end <= (b + 1) * bar && e.articulation !== 'legato') {
        let id: string;
        do { id = 'battle-pulse-' + (++serial); } while (ids.has(id));
        events.push({ ...played, duration: Math.round(stroke * .82), articulation: 'accent' },
          { ...played, id, start: split, duration: Math.round((end - split) * .86),
            velocity: velocity(played.velocity * .8), articulation: 'staccato' });
      } else events.push(played);
    });
    t.events = events.sort((a,b) => a.start - b.start);
  }
  const check = validateProjectFile({app:'motif-atlas', schemaVersion:c.meta.schemaVersion, composition:result});
  if (!check.valid) throw new Error(check.issues[0]);
  return result;
}
