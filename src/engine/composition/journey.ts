import { Rng } from '../core/random';
import { repeatedPhrases } from './phrases';
import { ticksPerBar } from '../core/time';
import type { ChordQuality, KeySignature } from '../core/types';
import type { ArrangedParts } from '../arrangement/arranger';
import type { ProgressionSlot } from '../profiles/types';
import { noteName, pitchClass, scalePitchClasses, scalePitches } from '../theory/scales';
import type { GenContext } from './context';
import { buildDiatonic, harmonyAt } from './progression';

export const JOURNEY = 'journey';

// Keep enough space for the two-bar handoffs and the cadence in every section.
// Distribute the remaining bars in phrases, sometimes stretching one by a beat group.
export function journeyLengths(bars: number, seed: number) {
  const rng = new Rng(seed).fork('lengths');
  const counts = Array<number>(8).fill(4);
  for (let left = bars - 32; left > 0;) {
    const n = Math.min(left, rng.pick([1, 2, 2, 3, 4]));
    const i = rng.weightedPick([0,1,2,3,4,5,6,7], [1,3,2,4,3,2,3,1].map((w,i) => w / counts[i]!));
    counts[i]! += n;
    left -= n;
  }
  return counts;
}

function region(ctx: GenContext, root: number, minor: boolean) {
  const rootPc = pitchClass(root);
  const key: KeySignature = { rootPc, mode: minor ? 'minor' : 'major' };
  return { ...ctx, key, scalePcs: scalePitchClasses(rootPc, key.mode),
    scaleAbs: scalePitches(rootPc, key.mode, 24, 108), diatonic: buildDiatonic(rootPc, key.mode) };
}

const chord = (root: number, quality: ChordQuality, bars = 1): ProgressionSlot =>
  ({ degree: 1, rootPc: pitchClass(root), quality, bars });
function family(ctx: GenContext) {
  const k = ctx.key.rootPc;
  const minor = ctx.scalePcs.has(pitchClass(k + 3));
  return {
    tonic: chord(k, minor ? 'min' : 'maj'), sub: chord(k + 5, minor ? 'min' : 'maj'),
    borrowed: minor ? chord(k + 5, 'maj') : chord(k + 5, 'min'),
    six: chord(k + (minor ? 8 : 9), minor ? 'maj7' : 'min7'),
    two: chord(k + 2, minor ? 'min7b5' : 'min7'), five: chord(k + 7, 'dom7'),
    secondary: chord(k + 2, 'dom7'), sus: chord(k + 7, 'sus4'),
    flatSix: chord(k + 8, 'maj7'), naples: chord(k + 1, 'maj'),
  };
}

export function planJourney(ctx: GenContext, seed: number) {
  const rng = new Rng(seed).fork('itinerary');
  const home = ctx.key.rootPc;
  const minor = ctx.scalePcs.has(pitchClass(home + 3));
  const away = region(ctx, home + rng.pick(minor ? [3, 8, 4, 10] : [7, 3, 8, 5]), false);
  const far = region(ctx, away.key.rootPc + rng.pick([9, 2, 5].filter(delta =>
    pitchClass(away.key.rootPc + delta) !== home)), true);
  const contexts = [ctx, ctx, ctx, away, far, ctx, ctx, ctx];
  const labels = ['Glimpse','Theme','Imitation','Departure','Second wind','False return','Reprise','Coda'];
  const slots: Record<string, ProgressionSlot[]> = {};
  const h = family(ctx), d = family(away), f = family(far);
  // Separate approach from arrival. At the false return, deny V its tonic,
  // then resolve a suspension before the actual theme comes back.
  const tails = [
    [rng.pick([h.sus,h.two,h.secondary]),h.five], [rng.pick([h.two,h.sub]),h.five],
    [d.two,d.five], [f.two,f.five], [h.secondary,h.five],
    [h.five,h.six,h.sus,h.five], [h.five,h.tonic], [h.five,h.tonic],
  ];
  ctx.sections.forEach((section, i) => {
    const local = contexts[i]!;
    const a = family(local);
    section.label = labels[i] + ' · ' + noteName(local.key.rootPc) +
      (local.scalePcs.has(pitchClass(local.key.rootPc + 3)) ? ' minor' : ' major');
    const tail = tails[i]!;
    const count = section.barCount - tail.length;
    const start = i === 5 ? a.six : i === 6 ? rng.pick([a.tonic,a.six,a.sub]) : a.tonic;
    const route: ProgressionSlot[] = count ? [start] : [];
    let left = count - route.length;
    while (left > 0) {
      const cell = rng.pick([
        [a.six, a.two, a.five, a.tonic],
        [a.sub, a.borrowed, a.tonic],
        [a.flatSix, a.secondary, a.five],
        [a.two, a.five, a.six],
        [a.sub, a.naples, a.five, a.tonic],
      ]);
      for (const step of cell) {
        if (!left) break;
        if (left >= 2 && rng.chance(.18)) {
          route.push({ ...step, bars: 2 });
          left -= 2;
        } else {
          route.push(step);
          left--;
        }
      }
    }
    if (count && i !== 7 && rng.chance(.62)) {
      const last = route.pop()!;
      const next = tail[0]!.rootPc!;
      route.push({ ...last, bars: last.bars! - .5 }, chord(next + 7, 'dom7', .5));
    }
    slots[section.id] = [...route, ...tail];
  });
  return { slots, contexts };
}

/** Fit an imitated interval to the local harmony, favoring motion over unison. */
export function answerPitch(tones: number[], target: number, before: number, avoid?: number, low = 48, high = 81) {
  const pcs = new Set(tones.map(p => p % 12));
  let best = before, cost = Infinity;
  for (let p = low; p <= high; p++) {
    if (!pcs.has(p % 12)) continue;
    const distance = Math.abs(before - p);
    const clash = avoid !== undefined && Math.abs(p - avoid) < 3;
    const weight = Math.abs(target - p) + .33 * distance + Math.max(0, distance - 7) +
      (p === before ? 3 : 0) + (clash ? 10 : 0);
    if (weight < cost) { best = p; cost = weight; }
  }
  return best;
}

// Work on the parts before instrument range folding. The original two-bar
// call is audible even if a style supplied very little counter material.
export function developJourney(ctx: GenContext, parts: ArrangedParts, seed: number) {
  const rng = new Rng(seed).fork('players');
  const bar = ticksPerBar(ctx.meter), q = ctx.ppq;
  const at = (i: number) => ctx.sections[i]!.startBar * bar;
  const pitches = (t: number) => harmonyAt(ctx.harmony, t)!.chord.tones;
  const call = parts.lead.filter(e => e.start >= at(1) && e.start < at(1) + 2 * bar);
  const turn = rng.pick([-1, 1]);
  const delay = rng.pick([q/2, q, q*1.5]);
  let last = (call[0]?.pitch ?? 67) - 7;
  // The second player keeps the call's rhythm, reversing or sequencing its contour.
  const answer = parts.counter.filter(e => e.start >= at(2) && e.start < at(2) + bar * 2);
  for (const [i, e] of answer.entries()) {
    const delta = i ? e.pitch - (call[i-1]?.pitch ?? e.pitch) : 0;
    e.pitch = last = answerPitch(pitches(e.start), last + turn * delta, last, undefined, 48, 74);
    e.label = 'imitated answer';
  }
  // Stagger a shortened, lower echo across the climb. Keep the last beat
  // clear before its high point, which can arrive on either side of center.
  const peak = at(4) + Math.max(1, Math.floor(ctx.sections[4]!.barCount * rng.range(.4,.8))) * bar;
  const from = Math.max(at(4), peak - 2 * bar);
  parts.counter = parts.counter.filter(e => e.start < from || e.start >= peak);
  const line = parts.lead.filter(e => e.start >= from && e.start < peak);
  let previous = 58;
  for (const [i, e] of line.entries()) {
    const t = e.start + delay;
    if (t >= peak - q || (i % 3 === 2 && e.duration < q)) continue;
    const solo = line.find(n => n.start <= t && n.start + n.duration > t);
    const interval = i ? e.pitch - line[i-1]!.pitch : 0;
    const pitch = answerPitch(pitches(t), previous - interval, previous, solo?.pitch, 47, 68);
    parts.counter.push({ ...e, pitch, start: t, id: 'canon-' + e.id, label: 'delayed contrary motion',
      duration: Math.min(peak - q - t, e.duration), velocity: Math.max(28, Math.round(.73 * e.velocity)) });
    previous = pitch;
  }
  // Change the meaning of the returning gesture. Retain its first interval,
  // then stretch the response or turn it down over the new chords.
  const lean = rng.pick([-5, -3, 3, 5]);
  const returning = parts.lead.filter(e => e.start >= at(6) && e.start < at(6) + 2 * bar);
  const onset = returning[0]?.start ?? at(6);
  for (const [i, e] of returning.entries()) {
    const end = at(6) + 2 * bar;
    const distance = e.start - onset;
    const space = Math.max(0, end - onset);
    const start = onset + Math.round(distance * .865) + Math.min(q / 4, Math.floor(space * .1));
    e.start = Math.min(start, end - 1);
    e.duration = Math.min(end - e.start, Math.max(1, Math.round(e.duration * .86)));
    if (i >= 2 || i === returning.length - 1) {
      e.pitch = answerPitch(pitches(e.start), e.pitch + lean, returning[i-1]?.pitch ?? e.pitch);
    }
    e.label = 'transformed reprise';
  }
  // Trade the expected downbeat for an offbeat pickup. The bass still
  // outlines the current chord, and leaves the next downbeat to the soloist.
  const pickups = new Set<number>();
  for (const s of ctx.sections.slice(1,7)) {
    for (let b = s.startBar + rng.int(1, 2); b < s.startBar + s.barCount - 1; b += rng.int(2,4))
      pickups.add(b * bar);
  }
  for (const key of Object.keys(parts) as (keyof ArrangedParts)[]) {
    const cut = peak - (key === 'lead' ? q / 2 : q);
    parts[key] = parts[key].filter(e => {
      if (e.start < cut) e.duration = Math.min(e.duration, cut - e.start);
      else if (e.start < peak) return false;
      if (e.start < at(1) || e.start >= at(7)) return true;
      const b = Math.floor(e.start / bar) * bar;
      if (key === 'bass' && pickups.has(e.start)) {
        const shift = rng.pick([q / 2, q]);
        e.start += shift;
        e.pitch = answerPitch(pitches(e.start), e.pitch, e.pitch, undefined, 32, 56);
        e.duration = Math.max(q / 4, e.duration - shift);
        e.label = 'delayed bass';
      }
      if ((key === 'harmony' || key === 'percussion') && pickups.has(b) && e.start >= b + bar - q) return false;
      if (key === 'lead' && e.start >= peak && e.start < peak + q) {
        e.velocity = Math.min(116, e.velocity + 8);
        e.articulation = 'accent';
      }
      return true;
    }).sort((a,b) => a.start - b.start);
  }
  // Let a repeat breathe. Keep the entrance, then answer the contour
  // in contrary motion and release early for the other player.
  for (const s of ctx.sections.slice(1,7)) {
    const start = s.startBar*bar;
    const phrase = parts.lead.filter(e => e.start>=start && e.start<start+s.barCount*bar);
    const repeated = repeatedPhrases(phrase.map(e => ({...e,start:e.start-start})), bar,s.barCount,q);
    for (const match of repeated) {
      const begin = start + match.start*bar;
      const turn = phrase.filter(e => e.start>=begin && e.start<begin+match.length*bar);
      let last = turn[0]!.pitch;
      const center = last;
      for (const [i,e] of turn.entries()) {
        if (!i) continue;
        e.pitch = last = answerPitch(pitches(e.start), center*2-e.pitch,last,undefined,center-8,center+9);
        e.label = 'varied repetition';
        if (i%3 === 1) {
          const pause = Math.min(q/2,Math.floor(e.duration*.4));
          e.start += pause;
          e.duration -= pause;
          e.velocity = Math.max(1,Math.round(e.velocity*.79));
        }
      }
    }
  }
  for (const key of ['lead','counter','bass'] as const) {
    let next = ctx.totalTicks;
    parts[key] = parts[key].slice().reverse().filter(e => {
      if (e.start >= next) return false;
      e.duration = Math.min(e.duration, next - e.start);
      next = e.start;
      return true;
    }).reverse();
  }
}
