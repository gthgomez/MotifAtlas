import { createMasterRng } from '../core/random';
import { ticksPerBar } from '../core/time';
import type { Composition } from '../core/types';
import { isSting } from '../composition/scoring';

/** A shared speed curve borrows time inside each two-bar phrase. Pin section,
 * chord and loop boundaries, so timeline, live playback, stems and MIDI agree. */
export function phrasePerformance(score: Composition) {
  const { tempo, timeSignature, sceneId } = score.meta.resolved;
  const bar = ticksPerBar(timeSignature);
  const stop = score.totalTicks - (isSting(sceneId) ? 2 * bar : 0);
  const anchors = [...new Set([0, stop, score.totalTicks, score.loop.startTick, score.loop.endTick,
    ...score.sections.map(s => s.startBar * bar), ...score.harmony.map(h => h.start)])].sort((a, b) => a - b);
  const journey = score.meta.resolved.form === 'journey';
  const ensemble = createMasterRng(score.meta.settings.seed).fork('performance');
  const amplitude = Math.min(score.ppq * .115, score.ppq * tempo / 60 * .062);
  // Store the time of each tick once, including note-offs shared by different parts.
  const clock = new Int32Array(score.totalTicks + 1);
  for (let j = 1; j < anchors.length; j++) {
    const a = anchors[j - 1]!, b = anchors[j]!;
    const span = b - a;
    const arrival = score.sections.some(s => s.startBar * bar === b);
    const push = journey ? (arrival ? 1.22 : ensemble.range(-.48, .93)) : (a % (2 * bar) === 0 ? .58 : 1);
    const weight = Math.min(amplitude, span * .038) * push;
    for (let t = a; t <= b; t++) {
      const phase = (t - a) / span;
      clock[t] = t - Math.round(weight * Math.sin(Math.PI * phase));
    }
  }
  for (const track of score.tracks) {
    const flute = track.instrumentId === 'wood-flute';
    const bowed = ['viola-section', 'battle-strings', 'bowed-ostinato'].includes(track.instrumentId);
    const pitched = track.role !== 'percussion';
    const voice = track.role === 'lead' || track.role === 'counter';
    const plucked = ['piano', 'electric-piano', 'felt-harp', 'music-box'].includes(track.instrumentId);
    const player = ensemble.fork(track.id);
    const ticksPerMs = score.ppq * tempo / 60000;
    const lean = bowed ? 14 : flute ? -8 : track.role === 'bass' ? -11 : voice ? -4 : 5;
    let previousStart = -1, finger = 0;
    let lastBreath = 0;
    let previousEnd = 0;
    for (const e of track.events) {
      if (e.start >= stop) continue;
      const start = e.start;
      const end = Math.min(start + e.duration, stop);
      const position = (start % (bar * 2)) / (2 * bar);
      const arc = journey ? (.81 + .24 * Math.sin(position * Math.PI) +
        .08 * Math.sin(Math.PI * start / (bar * 4)) + player.range(-.024, .024)) :
        .89 + .18 * Math.sin(position * Math.PI);
      const shape = pitched ? arc : .96;
      const accent = start % bar === 0 ? 1.045 : 1;
      const snare = !pitched && e.pitch === 38 && Math.floor(start / bar) % 4 === 2;
      e.velocity = Math.max(1, Math.min(127, Math.round(e.velocity * shape * accent * (snare ? .72 : 1))));
      let off = end;
      if (voice && flute) {
        const air = Math.round(.095 * tempo / 60 * score.ppq);
        if (start - previousEnd > air) lastBreath = start;
        const limit = Math.round(5 * tempo / 60 * score.ppq);
        if (end - lastBreath >= limit || end % (2 * bar) === 0) {
          off = Math.max(start + 1, Math.min(end - Math.min(air, Math.floor(e.duration * .3)), start + limit));
          lastBreath = end;
        }
        previousEnd = off;
        if (e.duration >= score.ppq / 2) e.articulation = 'legato';
      } else if (bowed) {
        if (e.duration >= score.ppq) e.articulation = position < .5 ? 'tenuto' : 'legato';
        else off -= Math.floor(e.duration * .09);
      } else if (plucked && voice && e.duration > 2 * score.ppq) {
        off = Math.min(off, start + 2 * score.ppq);
      }
      e.start = clock[start]!;
      if (journey && pitched) {
        finger = start === previousStart ? finger + 1 : 0;
        previousStart = start;
        // Keep the conductor on harmonic and loop boundaries. A chord may
        // roll forward, but no player can anticipate a change of harmony.
        const pinned = anchors.includes(start);
        const spread = plucked ? Math.min(5, finger) * (track.instrumentId === 'felt-harp' ? 13 : 7) : 0;
        const delta = Math.round(ticksPerMs * ((pinned ? 0 : lean + player.range(-4,4)) + spread));
        const index = anchors.findIndex(t => t > start);
        const prev = anchors[index - 1] ?? 0;
        const next = anchors[index] ?? stop;
        e.start = Math.min(next - 1, clock[off]! - 1, Math.max(prev, e.start + delta));
        if (plucked && finger) e.velocity = Math.max(1, e.velocity - 3 * finger);
      }
      e.duration = Math.max(1, clock[off]! - e.start);
    }
    if (journey) {
      track.events.sort((a,b) => a.start - b.start);
      if (voice || track.role === 'bass') {
        for (let i = 1; i < track.events.length; i++) {
          const prev = track.events[i-1]!, at = track.events[i]!.start;
          if (at > prev.start) prev.duration = Math.min(prev.duration, at - prev.start);
        }
      }
    }
  }
}
