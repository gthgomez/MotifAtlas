import { repeatedPhrases } from '../composition/phrases';
import { returnIndex } from '../arrangement/direction';
import { ticksPerBar } from '../core/time';
import type { BarRange, Composition, NoteEvent } from '../core/types';
import { reviewScore } from './review';

export interface ListeningNote extends BarRange {
  kind: 'rhythm' | 'contrast' | 'recognition' | 'development' | 'climax' | 'space' | 'resolution';
  why: string;
  idea: 'accompaniment' | 'develop' | 'hesitate' | 'thin' | 'dialogue' | 'ending';
}

/** Editorial prompts. A repeated rhythm may be the entire point of a dance. */
export function artisticReview(c: Composition) {
  const bar = ticksPerBar(c.meta.resolved.timeSignature);
  const n = c.totalTicks / bar;
  const audible = c.tracks.filter(t => t.volume > 0);
  const notes: ListeningNote[] = [];
  const sections = reviewScore(c).sections;
  const activity = sections.map(s => s.activity);
  const peak = Math.max(...activity);
  const top = activity.indexOf(peak);
  const reprise = returnIndex(c);
  const primary = c.meta.resolved.form === 'A-B-C-B' ? 'B' : 'A';
  const first = c.sections.find(s => s.kind === primary);
  const opening = first?.startBar ?? 0;
  const back = c.sections[reprise]!.startBar;
  const pulse = (tick: number) => Math.round(tick * 4 / c.ppq);
  const voice = audible.find(t => t.role === 'lead');
  const events = (from: number) => voice?.events.filter(e => e.start >= from * bar && e.start < (from+2) * bar)
    .sort((a,b) => a.start - b.start) ?? [];
  const call = events(opening), reply = events(back);
  const contour = (line: NoteEvent[]) => line.slice(1).map((e,i) => Math.sign(e.pitch-line[i]!.pitch));
  const a = contour(call), b = contour(reply);
  const likeness = a.length && b.length ? a.filter((d,i) => b[i] === d).length / Math.max(a.length,b.length) : null;
  if (back > opening && a.length >= 3 && likeness !== null) {
    const same = likeness === 1 && call.every((e,i) => reply[i]?.pitch === e.pitch &&
      pulse(reply[i]!.start - back * bar) === pulse(e.start - opening * bar));
    if (same) notes.push({ kind:'development', first:back+1, last:back+2, idea:'develop',
      why:'The first two bars return with the same pitches and rhythm. Try a different destination for the last few notes.' });
    else if (likeness < .35) notes.push({ kind:'recognition', first:back+1, last:back+2, idea:'dialogue',
      why:'The returning lead has little of the opening contour. Let a second voice recall the theme.' });
  }
  if (voice) {
    const repeat = repeatedPhrases(voice.events,bar,n,c.ppq)[0];
    if (repeat) notes.push({kind:'development',first:repeat.start+1,last:repeat.start+repeat.length,idea:'develop',
      why:'Most pitches and attacks repeat the previous '+repeat.length+' bars. Try turning the second phrase in another direction.'});
  }
  // Detect repeated attacks even after humanization and rolled chords.
  for (const t of audible.filter(t => ['bass','harmony','percussion'].includes(t.role))) {
    const patterns = Array.from({length:n}, () => new Set<number>());
    for (const e of t.events) patterns[Math.floor(e.start/bar)]?.add(pulse(e.start % bar));
    const ids = patterns.map(p => [...p].sort((x,y) => x-y).join(','));
    for (let i = 0; i+8 <= n; i++) {
      if (ids[i] && ids.slice(i,i+8).filter(p => p === ids[i]).length >= 7) {
        notes.push({kind:'rhythm', first:i+1, last:i+8, idea:'accompaniment',
          why:t.name + ' repeats one attack pattern in at least seven of eight bars. Would a pickup or a missing beat help?'});
        break;
      }
    }
  }
  if (peak > 0 && Math.min(...activity) > peak * .72)
    notes.push({kind:'contrast',first:Math.max(1,back-3),last:Math.max(1,back),idea:'thin',
      why:'The sections carry similar weight. Try withdrawing a layer before the theme returns.'});
  if (top > 0 && activity[top-1]! >= peak * .85 && peak > 0) {
    const end = c.sections[top]!.startBar;
    notes.push({kind:'climax', first:Math.max(1,end-1),last:end,idea:'thin',
      why:'The previous section is almost as dense as the peak. Try clearing the final beat.'});
  }
  if (peak > 0 && sections[top]!.parts >= 5 && sections.every(s => s.parts >= 4))
    notes.push({kind:'space',first:1,last:Math.min(4,n),idea:'hesitate',
      why:'At least four instruments enter every section. Hear the opening with more space between phrases.'});
  const last = voice?.events.reduce<NoteEvent | undefined>((p,e) => !p || e.start > p.start ? e : p, undefined);
  if (last && last.start >= c.totalTicks - 2 * bar && last.pitch % 12 !== c.meta.resolved.key.rootPc)
    notes.push({kind:'resolution',first:n-1,last:n,idea:'ending',
      why:'The melody ends away from home. Audition a closed ending alongside this open one.'});
  return { notes, peakBar: peak ? sections[top]!.bar : null, contourMatch: back > opening ? likeness : null,
    returnBar: back+1, returnWeight: peak ? activity[reprise]! / peak : null };
}
