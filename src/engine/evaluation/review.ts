import type { Composition, Section } from '../core/types';
import { returnIndex } from '../arrangement/direction';
import { ticksPerBar } from '../core/time';

/** Written gates, not rendered loudness. Ignore muted parts and count held notes across bars. */
export function reviewScore(score: Composition) {
  const bar = ticksPerBar(score.meta.resolved.timeSignature);
  const tracks = score.tracks.filter(t => t.volume > 0);
  const lead = tracks.find(t => t.role === 'lead');
  const counter = tracks.find(t => t.role === 'counter');
  const tips: string[] = [];
  const sections = score.sections.map(s => {
    const start = s.startBar * bar;
    const end = start + s.barCount * bar;
    let weight = 0;
    const parts = new Set<string>();
    for (const t of tracks) {
      for (const e of t.events) {
        const overlap = Math.min(end, e.start + e.duration) - Math.max(start, e.start);
        if (overlap <= 0) continue;
        parts.add(t.id);
        weight += overlap * e.velocity / 127 * t.volume;
      }
    }
    return { label: s.label, bar: s.startBar + 1, parts: parts.size, activity: weight / (end - start) };
  });
  const levels = sections.map(s => s.activity);
  const high = Math.max(0, ...levels);
  if (!high) tips.push('No active parts. Check the mix and note events.');
  else if (levels.length > 1 && Math.min(...levels) > 0.85 * high) {
    tips.push('Sections have similar activity. Try dropping a layer before the return.');
  }
  if (sections.length > 1 && sections.every(s => s.parts === sections[0]!.parts && s.parts >= 4)) {
    tips.push('Every section uses the same number of parts. Try a solo entrance.');
  }

  const theme = score.meta.resolved.form === 'A-B-C-B' ? 'B' : 'A';
  // Long written gates and repeated loud backbeats can hide inside a varied arrangement.
  if (lead) {
    const sustained = lead.events.find(e => e.duration >= 2 * bar &&
      e.duration * 60 >= 6 * score.ppq * score.meta.resolved.tempo);
    if (sustained) tips.push('Bar ' + (1 + Math.floor(sustained.start / bar)) +
      ' holds the lead for at least six seconds. Listen for a static tone or pass it to another player.');
  }
  for (const track of tracks) {
    if (track.role !== 'percussion' || track.instrumentId === 'timpani') continue;
    const hits = new Set(track.events.filter(e => e.pitch === 38 && e.velocity >= 96).map(e => e.start));
    const run = [...hits].find(tick => !hits.has(tick - bar) &&
      Array.from({ length: 7 }, (_, i) => hits.has(tick + (i + 1) * bar)).every(Boolean));
    if (run !== undefined) tips.push('Bar ' + (1 + Math.floor(run / bar)) +
      ' starts eight bars of strong snare hits in the same spot. Try a lighter backbeat.');
  }
  for (const voice of [lead, counter]) {
    if (!voice) continue;
    const notes = [...voice.events].sort((a, b) => a.start - b.start);
    let run = 1;
    for (let i = 1; i < notes.length; i++) {
      const a = notes[i - 1]!, b = notes[i]!;
      const gap = b.start - (a.start + a.duration);
      run = a.pitch === b.pitch && gap >= 0 && gap <= score.ppq ? run + 1 : 1;
      if (run === 5) {
        tips.push('Bar ' + (1 + Math.floor(notes[i - 4]!.start / bar)) + ' starts five repeats of one ' +
          voice.role + ' pitch. Check whether a pause or a pitch change would help.');
        break;
      }
    }
  }
  const first = score.sections.find(s => s.kind === theme);
  if (first && lead) {
    const phrase = (s: Section) => lead.events.filter(e => e.start >= s.startBar * bar &&
      e.start < (s.startBar + s.barCount) * bar).map(e =>
        [e.start - s.startBar * bar, e.pitch, e.duration].join('/'));
    const original = new Set(phrase(first));
    for (const s of score.sections) {
      if (s === first || (s.kind !== 'A2' && s.kind !== theme) || first.barCount !== s.barCount || !original.size) continue;
      const answer = phrase(s);
      const common = answer.filter(n => original.has(n)).length;
      if (common >= 0.9 * Math.max(original.size, answer.length)) {
        tips.push('Bar ' + (s.startBar + 1) + ' repeats nearly all of ' + theme + '. Try changing the answer or raising Variation.');
      }
    }
  }

  if (lead && counter && lead.instrumentId === counter.instrumentId) {
    const notes = [lead, counter].flatMap((track, voice) => track.events.map(e => ({ e, voice })));
    const releases = [new Map<number, number>(), new Map<number, number>()];
    for (const { e, voice } of notes.sort((a, b) => a.e.start - b.e.start)) {
      const own = releases[voice]!;
      own.set(e.pitch, Math.max(own.get(e.pitch) ?? 0, e.start + e.duration));
      const other = releases[1 - voice]!;
      if ([-2, -1, 0, 1, 2].some(d => (other.get(e.pitch + d) ?? 0) > e.start)) {
        tips.push('Bar ' + (1 + Math.floor(e.start / bar)) + ' has close voices on the same instrument. Try a different counter sound.');
        break;
      }
    }
  }
  if (score.meta.settings.arc === 'surge' && high && (sections[returnIndex(score)]?.activity ?? high) < high * 0.8) {
    tips.push('The return is lighter than the peak. Does the contrast carry the theme, or would a stronger answer help?');
  }
  if (lead && ['victory', 'defeat'].includes(score.meta.resolved.sceneId)) {
    const last = lead.events.reduce<null | { start: number; pitch: number }>(
      (a, b) => !a || a.start < b.start ? b : a, null);
    if (last && last.pitch % 12 !== score.meta.resolved.key.rootPc) {
      tips.push('The final lead note leaves the tonic open. Try landing on the key’s root for a stronger ending.');
    }
  }
  return { sections, tips };
}
