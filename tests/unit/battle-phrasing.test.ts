import { expect,it } from 'vitest';
import {composeCue,cueSettings,parseProject,serializeComposition,proposePassages,revisePassage,togglePassageLock} from '../../src/engine';

const notes = (role:'lead'|'harmony'|'percussion', pitch:number) => {
  const c=composeCue({...cueSettings('battle',34),bars:32,form:'journey',timeSignature:{beats:4,beatUnit:4}});
  const t=c.tracks[0]!;
  Object.assign(t,{role,layerId:role,volume:.8,instrumentId:role==='percussion'?'battle-kit':'piano'});
  t.events=[0,480,960,1440].map((start,i)=>({id:'a'+i,pitch,start,duration:480,velocity:80,articulation:'normal'}));
  c.tracks=[t];
  return c;
};
it('ducks backing only during audible lead activity and counts overlapping voices once',()=>{
  const c=notes('harmony',60),lead=notes('lead',72).tracks[0]!;
  lead.id='other';lead.events=lead.events.slice(0,1);
  c.tracks.push(lead,{...lead,id:'third'});
  const rev={first:1,last:1,idea:'space'} as const;
  expect(revisePassage(c,rev,0).tracks[0]!.events.map(e=>e.velocity)).toEqual([66,80,80,80]);
  c.tracks[1]!.volume=c.tracks[2]!.volume=0;
  expect(revisePassage(c,rev)).toBe(c);
});
it('leaves cymbals, locks and muted parts untouched',()=>{
  const rev={first:1,last:1,idea:'fill'} as const;
  const c=notes('percussion',49);
  expect(revisePassage(c,rev)).toBe(c);
  const l=togglePassageLock(notes('percussion',38),rev);
  expect(revisePassage(l,rev)).toBe(l);
  const m=notes('percussion',38);m.tracks[0]!.volume=0;
  expect(revisePassage(m,rev)).toBe(m);
});
it('keeps the drum fill inside the last beat and offers three native takes',()=>{
  const c=notes('percussion',38);
  const takes=proposePassages(c,{first:1,last:1,idea:'fill'});
  expect(takes.map(t=>t.tracks[0]!.events.length)).toEqual([5,6,7]);
  for(const take of takes){
    expect(parseProject(serializeComposition(take)).valid).toBe(true);
    expect(take.tracks[0]!.events.every(e=>e.start+e.duration<=1920)).toBe(true);
  }
});
it('shapes the phrase without moving notes or changing pitches',()=>{
  const c=notes('lead',65);
  const t=revisePassage(c,{first:1,last:1,idea:'phrasing'},1);
  expect(t.tracks[0]!.events.map(e=>[e.start,e.pitch])).toEqual(c.tracks[0]!.events.map(e=>[e.start,e.pitch]));
  expect(t.tracks[0]!.events[2]!.articulation).toBe('accent');
});
