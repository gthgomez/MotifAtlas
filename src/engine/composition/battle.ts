import type { GenContext, PlannedSection } from './context';
import type { NoteEvent } from '../core/types';
import { ticksPerBar } from '../core/time';
import { PERCUSSION_DRUM_IDS as kit } from '../profiles/instruments';

/** Shared score direction, not a separate style composer. Keep the pulse
 * while changing texture. Only profiles opting in use these decisions. */
export function battleMotion(ctx: GenContext) {
  return ['battle', 'boss'].includes(ctx.scene.id) ? ctx.style.arrangement.battleMotion : undefined;
}

export function battleWithdrawal(section: PlannedSection, localBar: number): boolean {
  // A short, deliberate thinning makes the next entrance carry weight.
  return section.kind === 'B' && localBar < Math.min(2, section.barCount - 1);
}

/** Phrase-scale dynamics and a shared half-beat space before each handoff.
 * Kick/bass retain the clock. Leads, strings and snares hand over together. */
export function shapeBattlePart(
  ctx: GenContext,
  section: PlannedSection,
  events: NoteEvent[],
  role: 'lead' | 'harmony' | 'percussion'
): NoteEvent[] {
  if (!battleMotion(ctx)) return events;
  const bar = ticksPerBar(ctx.meter),
    start = section.startBar * bar,
    end = start + section.barCount * bar;
  return events
    .filter((n) => {
      const localBar = Math.floor((n.start - start) / bar);
      if (role === 'lead' && battleWithdrawal(section, localBar)) return n.start % bar < ctx.ppq * 2;
      if (role === 'percussion' && battleWithdrawal(section, localBar)) return [36, 42, 49].includes(n.pitch);
      // A short breath then a pickup; never a silent measure or tempo change.
      if (n.start >= end - ctx.ppq && n.start < end - ctx.ppq / 2 && role !== 'percussion') return false;
      return true;
    })
    .map((n) => {
      const local = (n.start - start) / bar;
      const wave = 6 * Math.sin((Math.PI * (local % 8)) / 8);
      const withdrawn = battleWithdrawal(section, Math.floor(local));
      const velocity = Math.max(
        28,
        Math.min(124, Math.round(n.velocity + wave + (role === 'lead' ? 7 : 0) - (withdrawn ? 16 : 0)))
      );
      const gapStart = end - ctx.ppq;
      const stop = role !== 'percussion' && n.start < gapStart ? gapStart : end;
      return { ...n, velocity, duration: Math.min(n.duration, stop - n.start) };
    })
    .filter((n) => n.duration > 0);
}

/** A two-bar question and answer. Sixteenth positions are relative to a
 * real three- or four-beat measure. Leave the final half beat unfilled at
 * the loop point and return to the same clock as the other score parts. */
export function battleGroove(
  ctx: GenContext,
  section: PlannedSection,
  loopFinalBar: number,
  drumRolls = false
): NoteEvent[] {
  const siege = battleMotion(ctx) === 'siege';
  const challenge = !siege && ctx.scene.id === 'boss';
  const triple = ctx.meter.beats === 3;
  const count = ctx.meter.beats * 4,
    step = ctx.ppq / 4;
  const hits = new Map<string, NoteEvent>();
  const scale = ctx.mood.dynamics.percussion * (0.78 + section.intensity * 0.22);
  const { startBar, barCount, kind } = section;
  const counter = kind === 'B';
  const charge = kind === 'C' || kind === 'A2';
  const ornament = ctx.rng.perc.chance(0.3 + ctx.complexity * 0.55);
  for (let i = 0; i < barCount; i++) {
    const n = startBar + i,
      down = n * count * step;
    const finish = i === barCount - 1;
    const odd = i % 2 === 1;
    const pickup = i % 4 === 3 && !finish;
    const final = n === loopFinalBar;
    const rest = battleWithdrawal(section, i);
    const hit = (part: string, pos: number, velocity: number, label = 'drum') => {
      if (pos < 0 || pos >= count || (final && pos >= count - 2)) return;
      const pitch = kit[part]!;
      const start = down + pos * step;
      const key = start + '-' + pitch;
      const strength = Math.min(124, Math.max(26, Math.round(velocity * scale)));
      if ((hits.get(key)?.velocity ?? 0) >= strength) return;
      hits.set(key, {
        id: 'groove-' + key,
        label,
        pitch,
        start,
        duration: step,
        velocity: strength,
        articulation: strength > 90 ? 'accent' : 'staccato',
      });
    };
    hit('kick', 0, 115);
    if (i === 0 && !counter && section.intensity > 0.48) hit('crash', 0, 99);
    const back = triple ? 6 : 8;
    for (let pos = 0; pos < count; pos += 2) {
      const beat = pos % 4 === 0;
      if ((rest && !beat) || (finish && pos >= count - 4)) continue;
      if (!beat && odd && (counter || siege) && pos % 8 === 2) continue;
      const open = pos === count - 2 && i % 4 === 2;
      hit(open ? 'open-hat' : 'closed-hat', pos, beat ? (odd ? 49 : 55) : pos % 8 === 2 ? 66 : 58);
    }
    if (rest) {
      // Just enough pulse to support the answering string line.
      hit('kick', odd ? back + 2 : back, odd ? 78 : 92);
      continue;
    }
    if (challenge) {
      hit('snare', back, 103);
      if (odd) hit('kick', back - 3, 82);
      if (charge && i % 4 === 2) hit('snare', back - 2, 55);
      if (counter || pickup) hit(odd ? 'low-tom' : 'mid-tom', back + 2, 83);
      if (!finish) hit(pickup ? 'mid-tom' : 'kick', count - 2, odd ? 82 : 69);
    } else if (siege) {
      // A weighty march. Shift to a slower response in the bridge.
      if (counter || i % 4 === 2) hit('snare', back, 101);
      else {
        hit('snare', 4, 96);
        if (!triple && !finish) hit('snare', odd ? 11 : 12, odd ? 82 : 95);
      }
      hit('kick', odd ? 3 : 2, odd ? 78 : 86);
      hit('kick', back + (odd ? 1 : 0), 103);
      if (i % 4 === 0 || charge) hit('low-tom', back - 2, odd ? 71 : 85);
      if (!finish) hit(odd ? 'mid-tom' : 'kick', count - 2, 85);
      if (ornament && i % 4 === 2) hit('snare', back - 1, 48);
    } else {
      // The duel anticipates the next beat and leaves the bass exposed
      // just before the return of the downbeat.
      hit('snare', 4, 98);
      if (!triple && !finish && !pickup) hit('snare', 12, odd ? 84 : 101);
      hit('kick', odd ? 2 : 3, 77);
      hit('kick', back, 107);
      if (!odd || charge) hit('kick', back - 2, 88);
      if (odd && !finish) hit('kick', count - 3, 86);
      if (ornament && !odd && !finish) hit('snare', count - 1, 48);
    }
    if (pickup) {
      hit('snare', count - 4, 83);
      hit('low-tom', count - 1, 77, 'fill');
    }
    if (finish && !final && section.formRole !== 'outro') {
      const roll = drumRolls
        ? ['snare', 'snare', 'snare', 'snare']
        : counter || charge
          ? ['snare', 'snare', 'mid-tom', 'low-tom']
          : ['snare', 'mid-tom', '', 'low-tom'];
      roll.forEach((drum, j) => {
        if (drum) hit(drum, count - 4 + j, 68 + 9 * j, 'fill');
      });
      if (drumRolls) hit('mid-tom', count - 2, 90, 'fill');
    }
  }
  return [...hits.values()].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
}
