import { it, expect } from 'vitest';
import { composeCue, cueSettings, parseProject, serializeComposition } from '../../src/engine';
import { performBattle } from '../../src/engine/composition/performance';
import type { Track } from '../../src/engine/core/types';

function score(beats = 4) {
  const c = composeCue({...cueSettings('battle',34),bars:32,form:'journey',timeSignature:{beats,beatUnit:4}});
  const part = (role: Track['role'], instrumentId: string): Track => ({
    ...c.tracks[0]!, id: role, role, layerId:role, instrumentId, volume:.8,
    events: Array.from({length:12},(_,i)=>({id:role+i,start:i*480,duration:480,
      pitch:role==='bass'?40:role==='percussion'?36:60+i, velocity:80, articulation:'normal'}))
  });
  c.tracks=[part('lead','wood-flute'),part('bass','picked-bass'),part('percussion','battle-kit')];
  return c;
}
it.each([3,4])('retains the tune, clocks and native project in %i/4',beats=>{
  const c=score(beats), original=structuredClone(c);
  const phases = (['explore','engage','critical'] as const).map(p=>performBattle(c,p));
  expect(c).toEqual(original);
  expect(phases.map(p=>p.tracks.reduce((n,t)=>n+t.events.length,0))).toEqual([24+12/beats,36,48]);
  for (const p of phases) {
    expect(p.loop).toEqual(c.loop);
    expect(p.totalTicks).toBe(c.totalTicks);
    const tune = (t: Track) => t.events.map(e=>[e.start,e.pitch,e.id]);
    expect(tune(p.tracks[0]!)).toEqual(tune(c.tracks[0]!));
    expect(parseProject(serializeComposition(p)).project?.composition).toEqual(p);
  }
  expect(performBattle(c,'critical')).toEqual(phases[2]);
});
it('preserves notes crossing into a lock, global and per-part locks and silent parts',()=>{
  const c=score();
  c.workshop={locks:[{first:2,last:2},{first:3,last:3,trackId:'bass'}],decisions:[]};
  c.tracks[1]!.events[3]!.duration=481;
  c.tracks[2]!.volume=0;
  for(const phase of ['explore','engage','critical'] as const){
    const p=performBattle(c,phase);
    expect(p.tracks[1]!.events.filter(e=>e.start>=1440)).toEqual(c.tracks[1]!.events.slice(3));
    expect(p.tracks[0]!.events.slice(4,8)).toEqual(c.tracks[0]!.events.slice(4,8));
    expect(p.tracks[2]).toEqual(c.tracks[2]);
  }
});
it('slurs flute steps, breathes at rests and gates repeated brass differently',()=>{
  const c=score();
  const flute=performBattle(c,'engage').tracks[0]!.events;
  expect(flute[0]!.articulation).toBe('legato');
  expect(flute[11]!.duration).toBeLessThan(flute[0]!.duration);
  c.tracks[0]!.instrumentId='battle-brass';
  c.tracks[0]!.events[1]!.pitch=60;
  const brass=performBattle(c,'engage').tracks[0]!.events;
  expect(brass[0]!.articulation).toBe('accent');
  expect(brass[0]!.duration).toBeLessThan(flute[0]!.duration);
});
it('doubles selected motor strokes in an expressive generated battle without quantizing the original',()=>{
  const c=composeCue({...cueSettings('battle',1),bars:32,form:'journey'});
  const p=performBattle(c,'critical');
  const all=p.tracks.flatMap(t=>t.events);
  expect(all.filter(e=>e.id.startsWith('battle-pulse-')).length).toBeGreaterThan(16);
  for(const t of c.tracks){
    const byId=new Map(p.tracks.find(x=>x.id===t.id)!.events.map(e=>[e.id,e]));
    for(const e of t.events) expect(byId.get(e.id)?.start).toBe(e.start);
  }
});
