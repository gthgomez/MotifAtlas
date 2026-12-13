import { ticksPerBar } from '../core/time';
import { PPQ, type NoteEvent } from '../core/types';
import { pitchClass } from '../theory/scales';
import { chordPitchClasses } from '../theory/chords';
import type { GenContext, PlannedSection } from './context';
import type { AccompanimentKind } from '../profiles/types';
import { harmonyAt } from './progression';
import { adaptPatternToMeter } from './rhythm';
import {battleMotion,battleWithdrawal,shapeBattlePart} from './battle';

const STEP = PPQ / 4;

/** Look up harmony at EVERY attack. Inversions never invent new chord tones. */
export function generateSectionAccompaniment(ctx: GenContext, section: PlannedSection, kind: AccompanimentKind): NoteEvent[] {
  if (kind === 'none') return [];
  const [harmonyLo,harmonyHi]=ctx.style.register.harmony??[48,79];
  const barTicks = ticksPerBar(ctx.meter);
  const start = section.startBar * barTicks, end = start + section.barCount * barTicks;
  const events: NoteEvent[] = [];
  const attacks = new Map<string, NoteEvent>();
  const emit = (pitch: number, tick: number, duration: number, velocity: number, articulation: NoteEvent['articulation']) => {
    const h = harmonyAt(ctx.harmony, tick)!;
    const event: NoteEvent = { id: `acc-${section.id}-${events.length}`, pitch, start: tick,
      duration: Math.min(duration, h.start + h.duration - tick, end - tick),
      velocity: Math.round(velocity * ctx.mood.dynamics.pad), articulation, label: `accomp-${kind}` };
    // Octave folding can merge chord voices or a structural doubling with
    // the motor. One MIDI pitch/onset needs one gate, retaining its accent.
    const key = `${tick}:${pitch}`, existing = attacks.get(key);
    if (existing) {
      existing.duration = Math.max(existing.duration, event.duration);
      existing.velocity = Math.max(existing.velocity, event.velocity);
      if (articulation === 'accent') existing.articulation = 'accent';
    } else {
      attacks.set(key, event);
      events.push(event);
    }
  };
  if(battleMotion(ctx)) {
    // Repeating bowed cells carry the subdivision. Contrast sections open
    // the texture without deleting the bass/drum clock.
    for(let b=0;b<section.barCount;b++) {
      const withdrawn=battleWithdrawal(section,b);
      const steps=withdrawn?[0,ctx.meter.beats*2]:Array.from({length:ctx.meter.beats*2},(_,i)=>i*2);
      for(let i=0;i<steps.length;i++) {
        const tick=start+b*barTicks+steps[i]!*STEP;
        const h=harmonyAt(ctx.harmony,tick)!;
        const [lo,hi]=ctx.style.register.harmony??[55,79];
        const tones=h.chord.tones.map(p=>octaveFit(p,lo,hi)).sort((a,b)=>a-b);
        const figure=battleMotion(ctx)==='siege'?[0,0,2,0,1,0,2,1]:[0,2,1,2,0,2,1,3];
        const pitch=tones[figure[i%figure.length]!%tones.length]!;
        emit(pitch,tick,withdrawn?PPQ:Math.round(PPQ*.36),withdrawn?48:65+12*section.intensity,i%2===0?'accent':'normal');
        // Only structural accents double a lower chord voice; avoid a
        // continuously dense block-chord wall under the lead.
        if(!withdrawn && i===0 && (b===0 || section.kind==='C'||section.kind==='A2')) {
          const [accentLo,accentHi]=ctx.style.register.harmony??[43,65];
          emit(octaveFit(tones[(figure[0]!+1)%tones.length]!-12,accentLo,accentHi),tick,PPQ*.7,70,'accent');
        }
      }
    }
    return shapeBattlePart(ctx,section,events,'harmony');
  }
  if (kind === 'pad' || kind === 'arpeggio') {
    for (const h of ctx.harmony.filter(h => h.start >= start && h.start < end)) {
      const tones = h.chord.tones.map(p => octaveFit(p, harmonyLo, harmonyHi));
      if (kind === 'pad') {
        for (const pitch of tones) emit(pitch, h.start, h.duration, 44 + 12 * section.intensity, 'legato');
      } else {
        // A stable eighth-note pulse avoids sudden accompaniment double time.
        const grid = PPQ / 2;
        const figure = [...tones, ...tones.slice(1, -1).reverse()];
        for (let tick = h.start, i = 0; tick < h.start + h.duration; tick += grid, i++) {
          const retain = .35 + .45 * section.intensity + .2 * ctx.style.accompaniment.density;
          if (i > 0 && !ctx.rng.accomp.chance(retain)) continue;
          emit(figure[i % figure.length]!, tick, grid * .8, 48 + 12 * section.intensity + (i % 4 === 0 ? 6 : 0), 'normal');
        }
      }
    }
    return events;
  }
  const steps = kind === 'stabs' ? adaptPatternToMeter([2, 7, 10, 15], ctx.meter)
    : kind === 'ostinato' ? adaptPatternToMeter([0, 3, 6, 8, 11, 14], ctx.meter) : [0, 8];
  for (let b = 0; b < section.barCount; b++) {
    for (let i = 0; i < steps.length; i++) {
      const tick = start + b * barTicks + steps[i]! * STEP;
      const h = harmonyAt(ctx.harmony, tick)!;
      const tones = h.chord.tones.map(p => octaveFit(p, harmonyLo, harmonyHi));
      if (kind === 'ostinato') {
        const figure = [0, 2, 0, 1, 2, 1];
        emit(tones[figure[i % figure.length]! % tones.length]!, tick, STEP * 1.8, 50 + 12 * section.intensity, 'normal');
      } else {
        if (i > 0 && section.intensity < .45 && !ctx.rng.accomp.chance(ctx.style.accompaniment.density)) continue;
        for (const pitch of tones) emit(pitch, tick, kind === 'stabs' ? STEP * 2 : PPQ * 1.4,
          50 + 14 * section.intensity, kind === 'stabs' ? 'staccato' : 'legato');
      }
    }
  }
  return events;
}

/** Answers leave room for lead attacks. Recompute avoidance in EVERY bar. */
export function generateCounterMelody(ctx: GenContext, section: PlannedSection, leadEvents: NoteEvent[],
  contrast: { anchorPitch: number; notes: { pitchOffset: number; start: number; duration: number }[]; barCount: number }): NoteEvent[] {
  if (section.intensity <= .5 || ctx.complexity <= .3 || ctx.density < .45 || ctx.style.arrangement.texture === 'sparse' || !ctx.rng.accomp.chance(.8)) return [];
  const tpBar = ticksPerBar(ctx.meter), start = section.startBar * tpBar, end = start + section.barCount * tpBar;
  const delta = Math.round(ctx.mood.registerDelta / 2);
  const [lo, hi] = ctx.style.register.counter.map(p => p + delta) as [number, number];
  const events: NoteEvent[] = [];
  const steps = adaptPatternToMeter([2, 6, 10, 14], ctx.meter);
  for (let b = 0; b < section.barCount; b++) for (const s of steps) {
    const tick = start + b * tpBar + s * STEP;
    if (leadEvents.some(n => Math.abs(n.start - tick) < STEP * 2)) continue;
    if (events.filter(n => n.start >= start + b * tpBar).length >= (section.intensity > .8 ? 2 : 1)) continue;
    const h = harmonyAt(ctx.harmony, tick)!;
    const pcs = chordPitchClasses(h.chord.rootPc, h.chord.quality);
    const target = (lo + hi) / 2 + contrast.notes[(b + events.length) % contrast.notes.length]!.pitchOffset / 2;
    const pitch = nearestChordPitch(target, pcs, lo, hi);
    const nextLead = leadEvents.find(n => n.start > tick)?.start ?? end;
    events.push({ id:`ctr-${section.id}-${events.length}`, pitch, start:tick,
      duration:Math.min(PPQ, nextLead-tick, h.start+h.duration-tick, end-tick),
      velocity:Math.round(46+12*section.intensity), articulation:'normal', label:'counter-answer' });
  }
  return events;
}

/** Keep a tonic pedal only where it belongs to the sounding harmony. */
export function generateAtmosDrone(ctx: GenContext, section: PlannedSection): NoteEvent[] {
  if (!(ctx.scene.id === 'dungeon' || ctx.scene.id === 'boss' || ['mysterious','ominous','tense'].includes(ctx.mood.id)) || !ctx.rng.accomp.chance(.65)) return [];
  const tpBar=ticksPerBar(ctx.meter), start=section.startBar*tpBar, end=start+section.barCount*tpBar;
  const events: NoteEvent[]=[];
  for(const h of ctx.harmony.filter(h=>h.start>=start && h.start<end)) {
    const pcs=chordPitchClasses(h.chord.rootPc,h.chord.quality);
    const pc=pcs.includes(ctx.key.rootPc)?ctx.key.rootPc:h.chord.rootPc;
    const pitch=36+pc;
    const last=events[events.length-1];
    if(last?.pitch===pitch && last.start+last.duration===h.start) last.duration+=h.duration;
    else events.push({id:`atm-${section.id}-${events.length}`,pitch,start:h.start,duration:h.duration,velocity:30,articulation:'legato',label:'atmos-drone'});
  }
  return events;
}

function octaveFit(pitch:number,lo:number,hi:number):number {
  while(pitch<lo) pitch+=12;
  while(pitch>hi) pitch-=12;
  return pitch;
}
function nearestChordPitch(target:number,pcs:number[],lo:number,hi:number):number {
  let best=lo, distance=Infinity;
  for(let p=lo;p<=hi;p++) if(pcs.includes(pitchClass(p)) && Math.abs(p-target)<distance) {best=p;distance=Math.abs(p-target);}
  return best;
}
