import { ticksPerBar } from '../core/time';
import type { ChordQuality, KeySignature, NoteEvent } from '../core/types';
import type { ArrangedParts } from '../arrangement/arranger';
import type { ProgressionSlot } from '../profiles/types';
import { noteName, pitchClass, scalePitchClasses, scalePitches } from '../theory/scales';
import type { GenContext } from './context';
import { buildDiatonic, harmonyAt } from './progression';
import { isSting } from './scoring';

const titles = ['Prelude', 'Theme', 'Answer', 'Departure', 'Climb', 'Suspension', 'Reprise', 'Coda'];

/** One harmonic map for every desk. The new tonic is established by its
 * own dominant. In the sixth section V goes to VI before the real return. */
export function planConcert(ctx: GenContext) {
  const minor = ctx.scalePcs.has(pitchClass(ctx.key.rootPc + 3));
  const away: KeySignature = { rootPc: pitchClass(ctx.key.rootPc + (minor ? 3 : 7)), mode: 'major' };
  const local: GenContext = {
    ...ctx, key: away, scalePcs: scalePitchClasses(away.rootPc, away.mode),
    scaleAbs: scalePitches(away.rootPc, away.mode, 24, 108), diatonic: buildDiatonic(away.rootPc, away.mode),
  };
  const slots: Record<string, ProgressionSlot[]> = {};
  const home = ctx.key.rootPc;
  const chord = (pc: number, quality: ChordQuality): ProgressionSlot =>
    ({ rootPc: pitchClass(pc), quality, degree: 1, bars: 1 });
  const tonic = chord(home, minor ? 'min' : 'maj');
  const sub = chord(home + 5, minor && !ctx.scalePcs.has(pitchClass(home + 9)) ? 'min' : 'maj');
  const dominant = chord(home + 7, 'dom7');
  const sixth = chord(home + (minor ? 8 : 9), minor ? 'maj7' : 'min7');
  const second = chord(home + 2, minor ? 'min7b5' : 'min7');
  const bright = chord(away.rootPc, 'maj');
  const pivot = chord(away.rootPc + 7, 'dom7');
  const relative = chord(away.rootPc + 9, 'min7');
  const middle = chord(away.rootPc + 5, 'maj7');
  const color = ctx.rng.harmony.chance(.5) ? sub : sixth;
  const routes = [
    [tonic, tonic, color, sub, sixth, sub, chord(home + 7, 'sus4'), dominant],
    [tonic, color, sub, dominant, tonic, sixth, second, dominant],
    [tonic, sixth, sub, dominant, color, middle, chord(away.rootPc + 2, 'min7'), pivot],
    [bright, relative, middle, pivot, bright, middle, pivot, bright],
    [relative, middle, bright, pivot, relative, bright, middle, pivot],
    [bright, middle, sub, second, dominant, sixth, chord(home + 7, 'sus4'), dominant],
    [tonic, color, sub, dominant, sixth, second, dominant, tonic],
    [tonic, sub, sixth, color, chord(home + 5, 'min'), chord(home + 7, 'sus4'), dominant, tonic],
  ];
  const contexts = ctx.sections.map((s, i) => {
    const active = i === 3 || i === 4 ? local : ctx;
    s.label = titles[i]! + ' · ' + noteName(active.key.rootPc);
    const route = routes[i]!;
    // Keep the opening and the cadence when fitting four- or six-bar sections.
    const tail = i === 5 ? 4 : 2;
    slots[s.id] = [...route.slice(0, s.barCount - tail), ...route.slice(-tail)];
    return active;
  });
  return { slots, contexts };
}

// Short contrast cells sometimes collapse onto a single pitch when fitted
// to a different register. Give the second player a new direction at each
// harmonic change. Keep the rhythm, and reserve the high point for the climb.
function shapeMiddle(ctx: GenContext, notes: NoteEvent[], start: number[], bar: number, center: number) {
  let previous = center;
  const peak = notes.filter(e => e.start >= start[4]! && e.start < start[5]!);
  const lift = peak.length > 0 && Math.max(...peak.map(e => e.pitch)) + 12 <= ctx.style.register.lead[1]
    && peak.reduce((sum, e) => sum + e.pitch, 0) / peak.length < center - 4;
  for (const e of notes) {
    if (e.start < start[3]! || e.start >= start[6]!) continue;
    const climb = e.start >= start[4]! && e.start < start[5]!;
    if (climb) {
      if (lift) e.pitch += 12;
      previous = e.pitch;
      continue;
    }
    const i = e.start < start[4]! ? 3 : 5;
    const phase = (e.start - start[i]!) / (start[i + 1]! - start[i]!);
    const line = i === 3 ? -5 + 8 * Math.sin(phase * Math.PI) : 3 - 9 * phase;
    const strong = e.start % bar === 0 || e.duration >= ctx.ppq;
    if (strong || e.pitch === previous || Math.abs(e.pitch - previous) > 6) {
      const tones = harmonyAt(ctx.harmony, e.start)!.chord.tones;
      const target = center + line + (strong ? 0 : -3);
      const cost = (p: number) => Math.abs(p - target) + .42 * Math.abs(p - previous) +
        Math.max(0, Math.abs(p - previous) - 6) * 2 + (p === previous ? 5 : 0);
      const choices = tones.flatMap(p => [p - 12, p, p + 12, p + 24])
        .filter(p => p >= center - 10 && p <= center + 8);
      e.pitch = choices.reduce((best, p) => cost(p) < cost(best) ? p : best, choices[0] ?? e.pitch);
    }
    previous = e.pitch;
  }
}

/** Transfer whole phrases, including rests. Never stack a new solo on top
 * of an unrelated counter part. The returning first call stays identifiable. */
export function orchestrateConcert(ctx: GenContext, parts: ArrangedParts) {
  const bar = ticksPerBar(ctx.meter);
  const start = ctx.sections.map(s => s.startBar * bar);
  const statement = start[1]!;
  const reprise = start[6]!;
  const coda = start[7]!;
  const first = parts.lead.filter(e => e.start >= statement && e.start < statement + 2 * bar);
  if (first.length) {
    const center = Math.round(first.reduce((sum, e) => sum + e.pitch, 0) / first.length);
    shapeMiddle(ctx, parts.lead, start, bar, center);
    for (const i of [2, 6]) {
      const at = start[i]!;
      parts.lead = parts.lead.filter(e => e.start < at || e.start >= at + 2 * bar);
      parts.lead.push(...first.map(e => ({
        ...e, id: 'return-' + i + '-' + e.id, start: at + e.start - statement,
        duration: Math.min(e.duration, statement + 2 * bar - e.start),
      })));
    }
  }
  const solo = (tick: number) =>
    (tick >= start[2]! && tick < start[2]! + 2 * bar) ||
    (tick >= start[3]! && tick < start[4]!) ||
    (tick >= reprise + 2 * bar && tick < reprise + 4 * bar) ||
    (tick >= coda && tick < coda + 2 * bar);
  const stop = ctx.totalTicks - 2 * bar;
  // The scene's victory or defeat cadence always has the last word.
  const ending = isSting(ctx.scene.id);
  const handoffs = [start[2]!, start[2]! + 2 * bar, start[3]!, start[4]!, reprise, reprise + 2 * bar,
    reprise + 4 * bar, coda, coda + 2 * bar];
  const volume = (e: NoteEvent, factor: number) => Math.max(1, Math.min(124, Math.round(e.velocity * factor)));
  parts.counter = parts.counter.filter(e => (ending && e.start >= stop) ||
    (!solo(e.start) && e.start >= statement + 2 * bar && e.start < coda));
  parts.lead = parts.lead.filter(e => {
    if (ending && e.start >= stop) return true;
    if (e.start < statement && e.start % (2 * bar) >= bar) return false;
    if (!solo(e.start)) return true;
    parts.counter.push({ ...e, id: 'answer-' + e.id, velocity: volume(e, 1.1), articulation: 'legato' });
    return false;
  });
  for (const [role, events] of Object.entries(parts) as [keyof ArrangedParts, NoteEvent[]][]) {
    const melody = role === 'lead' || role === 'counter';
    const drum = role === 'percussion' || role === 'timpani';
    parts[role] = events.filter(e => {
      if (e.start >= stop) return ending;
      const tick = e.start;
      const section = start.reduce((n, at, i) => at <= tick ? i : n, 0);
      if (drum && (section === 0 || section === 3 || section === 7 || tick < statement + 2 * bar)) return false;
      if (role === 'timpani') e.pitch = 36 + harmonyAt(ctx.harmony, tick)!.chord.rootPc;
      if (!melody && (tick < bar || tick >= reprise - ctx.ppq && tick < reprise)) return false;
      if (tick >= reprise - ctx.ppq / 2 && tick < reprise) return false;
      let end = tick < reprise ? reprise - (melody ? ctx.ppq / 2 : ctx.ppq) : stop;
      if (melody) {
        for (const at of handoffs) if (at > tick) end = Math.min(end, at);
        end = Math.min(end, tick + Math.round(bar * 1.4));
      }
      e.duration = Math.min(e.duration, end - tick);
      const shape = [.75, .94, 1, .89, 1.08, .9, 1.05, .73][section]!;
      e.velocity = volume(e, shape * (role === 'counter' && !solo(tick) ? .68 : 1));
      return true;
    });
  }

  if (!ending) {
    // Resolve the suspension only on the last downbeat. No kit fill over the decay.
    for (const [i, h] of ctx.harmony.filter(h => h.start >= stop).entries()) {
      const root = h.chord.rootPc;
      const note = (pitch: number, velocity: number, id: string): NoteEvent => ({
        id: 'cadence-' + i + '-' + id, pitch, velocity, start: h.start,
        duration: h.duration - (i ? ctx.ppq / 4 : ctx.ppq / 2), articulation: 'tenuto',
      });
      parts.bass.push(note(36 + root, i ? 53 : 59, 'bass'));
      const target = 60 + ctx.key.rootPc;
      parts.lead.push(note(i ? target : target - 1, i ? 59 : 65, 'lead'));
      h.chord.tones.forEach((pitch, j) => parts.harmony.push(note(pitch, i ? 39 : 45, 'h' + j)));
    }
  }
}
