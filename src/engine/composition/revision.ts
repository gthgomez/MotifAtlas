import { createMasterRng, deriveSeed } from '../core/random';
import { ticksPerBar } from '../core/time';
import type { BarRange, ChordQuality, Composition, NoteEvent, PassageLock, Track } from '../core/types';
import { INSTRUMENT_RANGES } from '../core/validation';
import { CHORD_QUALITIES, chordLabel } from '../theory/chords';
import { makeChord, voiceLeadChord } from '../theory/harmony';
import { validateProjectFile } from '../export/project';
import { artisticReview } from '../evaluation/artistry';
import { answerPitch } from './journey';

export const revisionIdeas = {
  space:'Make room for the melody', fill:'Build a drum fill', phrasing:'Shape a lead phrase',
  surprise:'Surprise me', develop:'Develop the melody', hesitate:'Leave room to breathe',
  accompaniment:'Vary the accompaniment', dialogue:'Answer in another voice',
  thin:'Make space before the peak', ending:'Write a new ending',
  intensity:'Draw a dynamic curve', rest:'Rest this part', chord:'Change the chord',
} as const;
export type RevisionIdea = keyof typeof revisionIdeas;
export interface Revision extends BarRange {
  idea: RevisionIdea;
  /** Limit the operation to one track. */
  trackId?: string;
  seed?: number;
  /** Start, midpoint and end velocity multipliers. */
  curve?: [number, number, number];
  chord?: { rootPc: number; quality: ChordQuality };
}

export function passageBounds(score: Composition, range: BarRange) {
  const bar = ticksPerBar(score.meta.resolved.timeSignature);
  if (!Number.isInteger(range.first) || !Number.isInteger(range.last) ||
      range.last < range.first || range.first < 1 || range.last * bar > score.totalTicks)
    throw new Error('Choose a whole bar range inside this score.');
  return { bar, from:(range.first-1)*bar, to:range.last*bar };
}

function remember(score: Composition, description: string, locks = score.workshop?.locks ?? []): Composition {
  const decisions = [...(score.workshop?.decisions ?? []), description].slice(-100);
  return { ...score, workshop:{ locks, decisions } };
}

export function togglePassageLock(c: Composition, lock: PassageLock) {
  passageBounds(c, lock);
  const track = c.tracks.find(t => t.id === lock.trackId);
  if (lock.trackId !== undefined && !track) throw new Error('Choose an existing part.');
  const locks = c.workshop?.locks ?? [];
  const index = locks.findIndex(l => l.first === lock.first && l.last === lock.last && l.trackId === lock.trackId);
  if (index < 0 && locks.length >= 64) throw new Error('Unlock a passage before adding another lock.');
  const next = index < 0 ? [...locks, { first:lock.first, last:lock.last, trackId:lock.trackId }]
    : locks.filter((_,i) => i !== index);
  return remember(c, (index < 0 ? 'Locked ' : 'Unlocked ') + (track?.name ?? 'all parts') +
    ' · bars ' + lock.first + '–' + lock.last, next);
}

const velocity = (v: number) => Math.max(1, Math.min(127, Math.round(v)));
const voice = (t: Track) => t.role === 'lead' || t.role === 'counter';
function selected(idea: RevisionIdea, t: Track) {
  switch (idea) {
    case 'space': return ['pad','harmony','atmos'].includes(t.role);
    case 'fill': return t.role === 'percussion' && t.instrumentId !== 'timpani';
    case 'phrasing': return voice(t);
    case 'develop': case 'hesitate': case 'ending': return t.role === 'lead';
    case 'dialogue': return t.role === 'counter';
    case 'accompaniment': case 'thin': return !voice(t);
    case 'chord': return !voice(t) && (t.role !== 'percussion' || t.instrumentId === 'timpani');
    default: return true;
  }
}

/** Revisions edit the sounding events, including hand edits. Never regenerate
 * the whole score or alter a note extending beyond the selected passage. */
export function revisePassage(c: Composition, change: Revision, take = 0): Composition {
  const { bar, from, to } = passageBounds(c, change);
  const { idea, trackId, curve, chord } = change;
  if (!Object.prototype.hasOwnProperty.call(revisionIdeas, idea) || idea === 'surprise') throw new Error('Choose a specific revision.');
  if (!Number.isInteger(take) || take < 0 || take > 2) throw new Error('Choose take 0, 1 or 2.');
  if (trackId !== undefined && !c.tracks.some(t => t.id === trackId)) throw new Error('Unknown part.');
  const seed = change.seed ?? c.meta.settings.seed;
  if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295) throw new Error('Invalid revision seed.');
  const rng = createMasterRng(deriveSeed(seed, [idea,from,to,take].join('/')));
  const q = c.ppq;
  const result = structuredClone(c);
  const locks = c.workshop?.locks ?? [];
  const protectedAt = (id: string | undefined, start: number, end: number) => locks.some(l =>
    (!l.trackId || l.trackId === id) && start < l.last*bar && end > (l.first-1)*bar);
  const inside = (id: string, e: NoteEvent) => e.start >= from && e.start+e.duration <= to &&
    !protectedAt(id,e.start,e.start+e.duration);
  const harmony = (t: number) => {
    // Imported harmony may have gaps or be out of order.
    const h = result.harmony.find(h => h.start <= t && h.start+h.duration > t);
    if (!h) throw new Error('The passage needs a continuous chord timeline.');
    return h;
  };
  let detail = '';
  if (idea === 'intensity') {
    if (!curve || curve.length !== 3 || !curve.every(x => Number.isFinite(x) && x >= .1 && x <= 2))
      throw new Error('Use three dynamic levels from 10 to 200 percent.');
    detail = ' · ' + curve.map(n => Math.round(n*100)+'%').join(' → ');
  }
  if (idea === 'chord') {
    if (result.tracks.some(t => t.volume === 0 && selected(idea,t) && t.events.some(e => inside(t.id,e))))
      throw new Error('Unmute the backing parts before changing the chord.');
    if (!chord || !Object.prototype.hasOwnProperty.call(CHORD_QUALITIES, chord.quality) || !Number.isInteger(chord.rootPc) ||
        chord.rootPc < 0 || chord.rootPc > 11 || trackId !== undefined) throw new Error('Choose a valid chord for all backing parts.');
    if (protectedAt(undefined,from,to)) throw new Error('Unlock the harmony in these bars first.');
    const pieces: Composition['harmony'] = [];
    for (const h of result.harmony) {
      const start = Math.max(from,h.start), end = Math.min(to,h.start+h.duration);
      if (end <= start) { pieces.push(h); continue; }
      if (h.start < start) pieces.push({ ...h, duration:start-h.start });
      const tones = voiceLeadChord(h.chord.tones, chord.rootPc, chord.quality,
        CHORD_QUALITIES[chord.quality].intervals.length, 48, 79, rng);
      pieces.push({ ...h, start, duration:end-start, chord:makeChord(chord.rootPc,chord.quality,tones) });
      if (end < h.start+h.duration) pieces.push({ ...h, start:end, duration:h.start+h.duration-end });
    }
    result.harmony = pieces;
    detail = ' · ' + chordLabel(chord.rootPc,chord.quality);
  }
  const lead = c.tracks.find(t => t.role === 'lead');
  // Build the union of audible phrases once, including held notes entering the range.
  const phrases: Array<{start:number,end:number}> = [];
  if (idea === 'space') {
    const lines = c.tracks.filter(t => voice(t) && t.volume > 0)
      .flatMap(t => t.events).sort((a,b) => a.start-b.start);
    for (const e of lines) {
      const last = phrases[phrases.length-1];
      if (last && e.start <= last.end) last.end = Math.max(last.end,e.start+e.duration);
      else phrases.push({start:e.start,end:e.start+e.duration});
    }
  }
  if (idea === 'dialogue' && !lead) return c;
  for (const t of result.tracks) {
    if (t.volume === 0 || !selected(idea,t) || (trackId !== undefined && trackId !== t.id)) continue;
    const [lo,hi] = INSTRUMENT_RANGES[t.instrumentId] ?? [24,100];
    const available = t.events.filter(e => inside(t.id,e)).sort((a,b) => a.start-b.start);
    if (!available.length && idea !== 'dialogue') continue;
    // These two operations preserve imported order, unisons and overlapping gates.
    if (idea === 'rest') {
      t.events = t.events.filter(e => !inside(t.id,e));
      continue;
    }
    if (idea === 'intensity') {
      for (const e of available) {
        const position = (e.start-from)/(to-from);
        const half = position < .5 ? 0 : 1;
        const p = position*2-half;
        e.velocity = velocity(e.velocity * (curve![half]!*(1-p)+curve![half+1]!*p));
      }
      continue;
    }
    if (idea === 'space') {
      let i = 0;
      for (const e of available) {
        while (i < phrases.length && phrases[i]!.end <= e.start) i++;
        let overlap = 0;
        for (let j=i; j<phrases.length && phrases[j]!.start<e.start+e.duration; j++) {
          const p = phrases[j]!;
          overlap += Math.min(e.start+e.duration,p.end)-Math.max(e.start,p.start);
        }
        e.velocity = velocity(e.velocity * (1 - [.18,.32,.46][take]! * overlap/e.duration));
      }
      continue;
    }
    if (idea === 'phrasing') {
      // Keep attack times and chord members together. Only shorten, never extend a gate.
      for (const e of available) {
        const phase = (e.start % bar)/bar;
        const crest = [.25,.5,.75][take]!;
        const strength = phase <= crest ? phase/crest : (1-phase)/(1-crest);
        e.velocity = velocity(e.velocity*(.8+.34*strength));
        e.articulation = strength >= .8 ? 'accent' : phase > crest ? 'tenuto' : 'normal';
        if (phase > crest) e.duration = Math.max(1,Math.round(e.duration*(.97-.29*(1-strength))));
      }
      continue;
    }
    if (idea === 'fill') {
      // Split the last beat's longest non-cymbal hit in place. Preserve kit mappings.
      const hit = available.filter(e => e.start >= to-q && e.duration >= 3 &&
        ![42,44,46,49,51,52,53,55,57,59].includes(e.pitch))
        .sort((a,b) => b.duration-a.duration)[0];
      if (!hit) continue;
      const count = Math.min(take+2,hit.duration);
      const end = Math.min(to,hit.start+Math.max(hit.duration,q/2),
        available.find(e=>e.pitch===hit.pitch && e.start>hit.start)?.start ?? to);
      if (end-hit.start < count || protectedAt(t.id,hit.start,end) ||
        t.events.some(e=>e!==hit && e.pitch===hit.pitch && e.start<end && e.start+e.duration>hit.start)) continue;
      const ids = new Set(t.events.map(e=>e.id));
      const hits = Array.from({length:count},(_,i)=>{
        const tick = (n:number) => hit.start+Math.floor(n*(end-hit.start)/count);
        let id = hit.id;
        if (i) {
          let suffix = 0;
          do { id = 'roll-'+tick(i)+'-'+suffix++; } while (ids.has(id));
          ids.add(id);
        }
        return {...hit,id,start:tick(i),duration:tick(i+1)-tick(i),
          velocity:velocity(hit.velocity*(.62+.52*i/(count-1)))};
      });
      t.events.splice(t.events.indexOf(hit),1,...hits);
      continue;
    }
    const held = t.events.filter(e => !inside(t.id,e));
    const crossing = held.filter(e => e.start < to && e.start+e.duration > from &&
      (e.start < from || e.start+e.duration > to || e.start%bar+e.duration > bar));
    const changed: NoteEvent[] = [];
    const move = (e: NoteEvent, delta: number) => {
      const shift = Math.min(delta, Math.floor(e.duration*.65));
      e.start += shift;
      e.duration -= shift;
    };
    if (idea === 'dialogue' && lead) {
      const anchor = c.sections.find(s => s.kind === 'A')?.startBar ?? 0;
      const begin = take === 2 ? anchor*bar : from;
      const delay = [q/2,q,0][take]!;
      const line = lead.events.filter(e => e.start >= begin && e.start < begin + to - from)
        .sort((a,b) => a.start-b.start);
      let previous = Math.min(hi, Math.max(lo, (line[0]?.pitch ?? 67) - 9));
      for (const [i,e] of line.entries()) {
        if (i % 3 === 2 && take !== 2) continue;
        const start = e.start - begin + from + delay;
        if (start >= to) break;
        const duration = Math.min(e.duration, to-start, (line[i+1]?.start ?? Infinity)-e.start,
          start < c.loop.endTick ? c.loop.endTick-start : Infinity);
        if (duration < 1 || protectedAt(t.id,start,start+duration) ||
            crossing.some(n => n.start < start+duration && n.start+n.duration > start)) continue;
        const step = i ? e.pitch-line[i-1]!.pitch : 0;
        const pitch = answerPitch(harmony(start).chord.tones, previous + (take === 1 ? -step : step),
          previous, e.pitch, lo, hi);
        changed.push({ ...e, id:'echo-'+t.id+'-'+start, start,duration,pitch,
          articulation:'legato', velocity:velocity(.73*e.velocity), label:'echo' });
        previous = pitch;
      }
      if (!changed.length) continue;
    } else {
      let previous = available[0]?.pitch ?? 60;
      const attacks = new Set<string>();
      for (const [i,e] of available.entries()) {
        const original = e.start;
        const position = (original-from)/(to-from);
        const onBar = Math.floor((original-from)/bar);
        switch (idea) {
          case 'thin': {
            const cut = to - [q, 2*q, Math.floor(bar*.75)][take]!;
            if (original >= cut) continue;
            e.duration = Math.min(e.duration, cut-original);
            e.velocity = velocity(e.velocity*(.88-.35*position));
            break;
          }
          case 'hesitate':
            if (i%3 === take) move(e, q/[4,2,3][take]!);
            else e.duration = Math.max(1,Math.round(e.duration*(.79-.08*take)));
            e.velocity = velocity(e.velocity*(.96-.25*position));
            break;
          case 'accompaniment': {
            const phase = (onBar + take) % 3;
            if (phase === 0 && original%bar >= bar-q && t.role !== 'bass') continue;
            if (phase !== 1) move(e,phase === 0 ? q/2 : q/4);
            e.velocity = velocity(e.velocity * (phase === 1 ? 1.06 : .79));
            if (t.role !== 'percussion' && harmony(original) !== harmony(e.start))
              e.pitch = answerPitch(harmony(e.start).chord.tones, e.pitch, previous, undefined,lo,hi);
            break;
          }
          case 'develop': case 'ending': {
            if (idea === 'develop' && !i && available.length > 1) break;
            const root = harmony(e.start).chord;
            const final = i === available.length-1;
            const direction = (take === 0 ? -1 : 1);
            const target = idea === 'ending' ? previous + (take === 2 ? 4 : -3) :
              take === 2 ? 2*available[0]!.pitch - e.pitch : e.pitch + direction*rng.int(2,5);
            const tones = idea === 'ending' && final ?
              [take === 2 ? root.tones[1] ?? root.rootPc : root.rootPc] : root.tones;
            e.pitch = answerPitch(tones, target, previous, undefined, lo,hi);
            if (idea === 'ending') {
              e.velocity = velocity(e.velocity * (.93 - position * .29));
              if (take === 1 && !final) move(e,q/4);
              if (final) e.articulation = 'tenuto';
            } else if (i%3 === take) move(e,q/4);
            break;
          }
          case 'chord': {
            const h = harmony(original).chord;
            const pcs = t.role === 'bass' || t.instrumentId === 'timpani' ? [h.rootPc] : h.tones;
            e.pitch = answerPitch(pcs, e.pitch, e.pitch+1, undefined, lo,hi);
            break;
          }
        }
        const key = e.start+'/'+e.pitch;
        if (attacks.has(key) && idea === 'chord') continue;
        attacks.add(key);
        previous = e.pitch;
        changed.push(e);
      }
    }
    // Only trim retriggers we own. Never shorten a sustained or locked note.
    changed.sort((a,b) => a.start-b.start);
    const next = new Map<number,number>();
    for (let i=changed.length-1; i>=0; i--) {
      const e = changed[i]!;
      e.duration = Math.min(e.duration,(next.get(e.pitch) ?? to)-e.start);
      next.set(e.pitch,e.start);
    }
    t.events = [...held,...changed.filter(e => e.duration>0 && !crossing.some(h =>
      h.pitch === e.pitch && h.start < e.start+e.duration && h.start+h.duration > e.start))]
      .sort((a,b) => a.start-b.start);
  }
  if (JSON.stringify(c.tracks) === JSON.stringify(result.tracks) && JSON.stringify(c.harmony) === JSON.stringify(result.harmony))
    return c;
  const saved = remember(result, revisionIdeas[idea] + ' · bars ' + change.first + '–' + change.last +
    (trackId ? ' · ' + trackId : '') + detail + ' · take ' + (take+1) + ' · seed ' + seed);
  const valid = validateProjectFile({ app:'motif-atlas',schemaVersion:c.meta.schemaVersion,composition:saved });
  if (!valid.valid) throw new Error(valid.issues[0]);
  return saved;
}

export function proposePassages(c: Composition, change: Revision) {
  passageBounds(c,change);
  const notes = artisticReview(c).notes;
  const prompt = notes.find(n => n.first <= change.last && n.last >= change.first);
  const draw = createMasterRng(change.seed ?? c.meta.settings.seed).fork('alternatives');
  const ideas = draw.shuffle<RevisionIdea>(['dialogue','accompaniment','hesitate','thin','develop']);
  if (prompt) ideas.unshift(prompt.idea);
  const options = change.idea === 'surprise' ? [...new Set(ideas)] : [change.idea];
  const candidates: Composition[] = [];
  const signatures = new Set<string>();
  const direct = ['chord','intensity','rest'].includes(change.idea);
  for (let i=0; i<(direct ? 1 : 3); i++) {
    for (let j=0; j<options.length; j++) {
      const idea = options[(i+j)%options.length]!;
      const candidate = revisePassage(c,{...change,idea},i);
      if (candidate === c) continue;
      const id = JSON.stringify([candidate.tracks,candidate.harmony]);
      if (signatures.has(id)) continue;
      candidates.push(candidate);
      signatures.add(id);
      break;
    }
  }
  return candidates;
}
