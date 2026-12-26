import { ticksPerBar } from '../core/time';
import type { Composition, Track } from '../core/types';
import { INSTRUMENT_RANGES } from '../core/validation';
import { harmonyAt } from '../composition/progression';
import { isSting } from '../composition/scoring';

/** Resolve the actual reprise, including a coda after the return. */
export function returnIndex(score: Composition) {
  const last = score.sections.length - 1;
  if (score.sections[last]?.kind === 'outro') return Math.max(0, last - 1);
  return score.meta.resolved.form === 'A-B-A-C' ? Math.min(2,last) : last;
}

// Leave the first call and the cadence intact. Reflect a fragment of the
// opening around its first pitch, then voice it against the current chord.
function developAnswer(score: Composition, lead: Track, bar: number, stop: number) {
  const theme = score.meta.resolved.form === 'A-B-C-B' ? 'B' : 'A';
  const first = score.sections.find(s => s.kind === theme);
  if (!first || !score.meta.settings.variation) return;
  const call = lead.events.filter(e => e.start >= first.startBar * bar &&
    e.start < (first.startBar + first.barCount) * bar);
  if (call.length < 3) return;
  const [lo, hi] = INSTRUMENT_RANGES[lead.instrumentId] ?? [48, 92];
  const direction = score.meta.settings.arc === 'surge' ? 1 : -1;
  for (const s of score.sections) {
    if (s === first || (s.kind !== 'A2' && s.kind !== theme)) continue;
    const from = (s.startBar + Math.floor(s.barCount / 2)) * bar;
    const until = Math.min(stop, (s.startBar + s.barCount) * bar);
    const answer = lead.events.filter(e => e.start >= from && e.start < until);
    const count = Math.min(answer.length - 1, call.length, 2 + Math.round(score.meta.settings.variation * 6));
    for (let i = 0; i < count; i++) {
      const e = answer[i]!;
      const chord = harmonyAt(score.harmony, e.start)?.chord;
      if (!chord) continue;
      const target = call[0]!.pitch + direction * 4 - (call[i]!.pitch - call[0]!.pitch);
      const previous = answer[i - 1]?.pitch ?? e.pitch;
      let best = Infinity;
      let pitch = e.pitch;
      for (let p = Math.max(lo, previous - 7); p <= Math.min(hi, previous + 7); p++) {
        if (!chord.tones.some(t => t % 12 === p % 12)) continue;
        const cost = Math.abs(p - target) + (p === previous ? 2 : 0);
        if (cost < best) { best = cost; pitch = p; }
      }
      e.pitch = pitch;
    }
  }
}

/** Operates only on newly generated tracks, before final gate clamping. */
export function directScore(score: Composition) {
  const { arc } = score.meta.settings;
  if (!arc) return;
  const bar = ticksPerBar(score.meta.resolved.timeSignature);
  const q = score.ppq;
  const surge = arc === 'surge';
  const stop = score.totalTicks - (isSting(score.meta.resolved.sceneId) ? 2 * bar : 0);
  const sections = score.sections;
  const destination = surge || sections[sections.length - 1]!.kind === 'outro' ? returnIndex(score) : sections.length - 1;
  const release = sections[destination]!.startBar * bar;
  const bridge = sections[destination - 1]!.startBar * bar;
  const coda = sections[destination + 1]?.startBar ?? Infinity;
  const breath = release - (surge ? q : 2 * q);
  const lead = score.tracks.find(t => t.role === 'lead');
  if (lead) developAnswer(score, lead, bar, stop);
  for (const t of score.tracks) {
    const rhythm = t.role === 'percussion';
    const backing = t.role !== 'lead' && t.role !== 'bass';
    t.events = t.events.filter(e => {
      const at = e.start;
      if (at >= stop) return true;
      // Leave space even when a pad or a sustained note crosses the cut.
      if (at < breath) e.duration = Math.min(e.duration, breath - at);
      else if (at < release) return false;
      if (backing && at < bar) return false;
      const support = rhythm || (t.role === 'counter' && !e.id.startsWith('answer-'));
      if (surge && at >= bridge && at < (bridge + release) / 2 && support) return false;
      if (!surge && at >= release && (support || t.role === 'pad')) return false;
      const phase = at / Math.max(1, release);
      const gain = surge
        ? at >= coda * bar ? 0.91 : at >= release ? 1.13 : at >= bridge ? 0.78 : 0.78 + 0.4 * phase
        : at >= release ? 0.74 : 0.74 + 0.37 * Math.sin(Math.PI * phase);
      const pulse = (at % (2 * bar)) / (2 * bar);
      const swell = rhythm ? 1 : 0.92 + 0.16 * Math.sin(Math.PI * pulse);
      const blend = t.role === 'counter' && lead?.instrumentId === t.instrumentId ? 0.76 : 1;
      e.velocity = Math.max(1, Math.min(127, Math.round(e.velocity * gain * swell * blend)));
      if (t.role === 'lead') {
        if (surge && at === release) e.articulation = 'accent';
        else if (e.duration >= q) e.articulation = surge ? 'tenuto' : 'legato';
        else if (pulse >= 0.75) e.duration = Math.max(1, Math.round(e.duration * 0.85));
      }
      // Place the entire backing chord slightly behind the beat. Preserve
      // its note-offs, harmonic boundaries, grid-aligned lead and bass.
      if (t.role === 'harmony' && at % bar !== 0 && e.duration > 60) {
        const delay = surge ? 6 : 12;
        e.start += delay;
        e.duration -= delay;
      }
      return true;
    });
    t.events.sort((a, b) => a.start - b.start);
  }
  score.tracks = score.tracks.filter(t => t.events.length);
}
