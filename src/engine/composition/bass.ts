import { ticksPerBar } from '../core/time';
import { PPQ, type NoteEvent, type PitchClass } from '../core/types';
import { pitchClass, scaleIndex } from '../theory/scales';
import { chordPitchClasses } from '../theory/chords';
import type { GenContext, PlannedSection } from './context';
import { harmonyAt } from './progression';
import { adaptPatternToMeter } from './rhythm';
import type { BassArchetype } from '../profiles/types';
import {battleMotion,battleWithdrawal} from './battle';

const STEP = PPQ / 4;

/** Bass shares the harmony clock, with one voice and a stable metric pulse. */
export function generateSectionBass(ctx: GenContext, section: PlannedSection): NoteEvent[] {
  const archetype = chooseArchetype(ctx, section);
  const barTicks = ticksPerBar(ctx.meter), start=section.startBar*barTicks, end=start+section.barCount*barTicks;
  const [lo,hi] = ctx.style.bass.range;
  const events:NoteEvent[]=[];
  const pitchFor = (pc:number) => {
    let p=24+pc; while(p<lo)p+=12; while(p>hi)p-=12; return p;
  };
  const emit = (tick:number, duration:number, degree:'root'|'fifth'|'octave'|'third'|'approach', accent:boolean) => {
    if(tick>=end)return;
    const h=harmonyAt(ctx.harmony,tick)!;
    const pcs=chordPitchClasses(h.chord.rootPc,h.chord.quality);
    const root=pitchFor(battleMotion(ctx)?h.chord.rootPc:h.chord.bassPc);
    let pitch=root;
    if(degree==='fifth') pitch=pitchFor(pcs.includes(pitchClass(h.chord.rootPc+7))?pitchClass(h.chord.rootPc+7):pcs[2 % pcs.length]!);
    if(degree==='third') pitch=pitchFor(pcs[1 % pcs.length]!);
    if(degree==='octave') pitch=root+12<=hi?root+12:root;
    if(degree==='approach') {
      const next=harmonyAt(ctx.harmony,h.start+h.duration)?.chord;
      const target=pitchFor(next?.bassPc??h.chord.bassPc);
      const candidates=ctx.scaleAbs.filter(p=>p>=lo && p<=hi && p!==target);
      pitch=candidates.reduce((a,p)=>Math.abs(p-target)<Math.abs(a-target)?p:a,root);
    }
    events.push({id:'',pitch,start:tick,duration:Math.max(1,Math.min(duration,h.start+h.duration-tick,end-tick)),
      velocity:Math.max(35,Math.min(115,Math.round((64+24*section.intensity+(accent?8:0))*ctx.mood.dynamics.bass))),
      articulation:archetype==='sustained'?'legato':'normal', label:`bass-${archetype==='walking'?'walk':archetype}`});
  };
  if(battleMotion(ctx)) {
    for(let b=0;b<section.barCount;b++) {
      const withdrawn=battleWithdrawal(section,b);
      const pulse=withdrawn?PPQ:PPQ/2;
      for(let t=0,i=0;t<barTicks;t+=pulse,i++) {
        const degree=i%4===3?'octave':i%4===2?'fifth':'root';
        emit(start+b*barTicks+t,Math.round(pulse*.76),degree,t%PPQ===0);
      }
    }
  } else if(archetype==='sustained') {
    for(const h of ctx.harmony.filter(h=>h.start>=start && h.start<end)) emit(h.start,h.duration,'root',true);
  } else for(let b=0;b<section.barCount;b++) {
    const barStart=start+b*barTicks;
    if(archetype==='root-fifth') {
      emit(barStart,PPQ*.8,'root',true);
      emit(barStart+PPQ*2,PPQ*.7,'fifth',false);
      if(section.intensity>.7 && ctx.meter.beats===4) emit(barStart+PPQ*3,PPQ*.6,'octave',false);
    } else if(archetype==='walking') {
      for(let beat=0;beat<ctx.meter.beats;beat++) emit(barStart+beat*PPQ,PPQ*.9,
        beat===0?'root':beat===ctx.meter.beats-1?'approach':beat===1?'third':'fifth',beat===0);
    } else {
      const steps=archetype==='syncopated'?adaptPatternToMeter([0,3,6,8,11,14],ctx.meter)
        :Array.from({length:ctx.meter.beats*2},(_,i)=>i*2);
      for(let i=0;i<steps.length;i++) {
        const degree=archetype==='arpeggio'?(['root','third','fifth','octave'] as const)[i%4]!
          :archetype==='driving'?(i>=steps.length-2?'fifth':'root')
          :(['root','root','fifth','root','octave','fifth'] as const)[i%6]!;
        emit(barStart+steps[i]!*STEP,((steps[i+1]??ctx.meter.beats*4)-steps[i]!)*STEP*.85,degree,i===0);
      }
    }
  }
  // Establish changes even when a syncopated vocabulary has no attack there.
  for(const h of ctx.harmony.filter(h=>h.start>=start && h.start<end)) if(!events.some(n=>n.start===h.start)) emit(h.start,PPQ*.7,'root',true);
  events.sort((a,b)=>a.start-b.start);
  events.forEach((n,i)=>{n.id=`bass-${section.id}-${i}`; if(events[i+1])n.duration=Math.min(n.duration,events[i+1]!.start-n.start);});
  return events;
}
function chooseArchetype(ctx:GenContext,section:PlannedSection):BassArchetype {
  if(battleMotion(ctx))return 'driving';
  const pool=ctx.style.bass.archetypes;
  if(section.intensity<.48) return pool.includes('sustained')?'sustained':'root-fifth';
  const active=pool.filter(a=>a!=='sustained' && (a!=='walking'||ctx.complexity>.3));
  if(section.intensity>.7) {
    const driving=active.filter(a=>['driving','syncopated','ostinato','arpeggio'].includes(a));
    if(driving.length)return ctx.rng.bass.pick(driving);
  }
  return ctx.rng.bass.pick(active.length?active:['root-fifth']);
}
export function bassDegree(ctx:GenContext,pc:PitchClass):number {
  return scaleIndex(ctx.key.rootPc,ctx.key.mode,pc);
}
