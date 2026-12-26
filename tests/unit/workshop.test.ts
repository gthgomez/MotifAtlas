import { describe, expect, it } from 'vitest';
import { parseMidi } from 'midi-file';
import { artisticReview, composeCue, createVariation, cueSettings, exportMidi, parseProject, proposePassages,
  revisePassage, Rng, SCENE_IDS, serializeComposition, STYLE_IDS, ticksPerBar, togglePassageLock,
  type Composition, type GenerationSettings } from '../../src/engine';

const settings: GenerationSettings = { ...cueSettings('route',334121), styleId:'clockwork-waltz',
  moodId:'adventurous', form:'journey', bars:40, tempo:114, timeSignature:{beats:3,beatUnit:4},
  arc:'resolve', key:{mode:'major', rootPc:2} };
const chords = (s: Composition) => s.harmony.map(h => [h.start,h.duration,h.chord.rootPc,h.chord.quality]);
const reopen = (s: Composition) => parseProject(serializeComposition(s)).project?.composition;

describe('Journey', () => {
  it('keeps the parent seed through forks and varies plans under the same musical direction', () => {
    expect(new Rng(1).fork('a').next()).not.toEqual(new Rng(2).fork('a').next());
    const scores = Array.from({length:16},(_,i) => composeCue({...settings,seed:i+1}));
    const count = (part:(s:Composition)=>unknown) => new Set(scores.map(s=>JSON.stringify(part(s)))).size;
    expect(count(chords)).toBeGreaterThan(10);
    expect(count(s=>s.sections.map(a=>a.barCount))).toBeGreaterThan(8);
    expect(count(s=>s.tracks.find(t=>t.role==='bass')!.events.map(e=>e.start))).toBeGreaterThan(8);
    const s = scores[0]!;
    expect(s.tracks).toEqual(composeCue({...settings, seed:1}).tracks);
    expect(s.tracks).not.toEqual(composeCue({...settings,seed:1,expressive:false}).tracks);
    const copy = createVariation(s,{seed:2048,strength:0});
    expect(chords(copy)).toEqual(chords(s));
    expect(copy.sections.map(e=>e.startBar)).toEqual(s.sections.map(e=>e.startBar));
    expect(scores.some(c=>c.tracks.some(t=>t.events.some(e=>e.label==='delayed contrary motion')))).toBe(true);
  });

  it('covers styles, scenes, both meters, short and long odd phrases, MIDI and native scores', () => {
    for (const [i,styleId] of STYLE_IDS.entries()) for (const [j,sceneId] of SCENE_IDS.entries()) {
      const bars = 32+4*((i*10+j)%17);
      const score = composeCue({...settings,styleId,sceneId,bars,seed:110*i+j,
        timeSignature:{beats:(i+j)%2 ? 3 : 4,beatUnit:4}, expressive:i%2===0,
        key:{rootPc:i%12,mode:j%2?'major':'minor'}, arc:j%2?'surge':'resolve'});
      const bar = ticksPerBar(score.meta.resolved.timeSignature);
      expect(score.totalTicks).toBe(bars*bar);
      expect(score.harmony.reduce((sum,h)=>sum+h.duration,0)).toBe(score.totalTicks);
      expect(score.tracks.every(t=>t.events.every(e=>e.start>=0 && e.duration>0 &&
        e.start+e.duration<=score.totalTicks && (e.start>=score.loop.endTick || e.start+e.duration<=score.loop.endTick)))).toBe(true);
      expect(reopen(score),styleId+' '+sceneId).toBeTruthy();
      expect(parseMidi(exportMidi(score)).tracks.flat().filter(e=>e.type==='noteOn').length)
        .toBe(score.tracks.reduce((n,t)=>n+t.events.length,0));
    }
  },45000);

  it('resolves constrained form before timing checks and preserves the effective form on reload', async()=>{
    const {generateComposition} = await import('../../src/engine');
    const options = {...cueSettings('route',1),bars:80};
    expect(reopen(generateComposition(options,{form:'journey'}))?.meta.settings.form).toBe('journey');
    expect(()=>generateComposition(options,{form:'journey',journeySeed:-1})).toThrow(/seed/);
  });

  it('reads older custom grids without a conventional return',()=>{
    const short = composeCue({...settings,bars:16,form:'A-B-A-C'});
    short.sections = short.sections.slice(0,2).map((s,i)=>({...s,startBar:i*8,barCount:8}));
    expect(artisticReview(reopen(short)!).returnBar).toBe(9);
  });

  it('bounds the long form and rejects forged timing, missing plan seeds and bad locks', () => {
    expect(()=>composeCue({...settings,bars:100})).toThrow();
    expect(()=>composeCue({...settings,bars:28})).toThrow();
    expect(()=>composeCue({...settings,bars:80,form:'concert'})).toThrow();
    const c = composeCue({...settings,bars:96,tempo:40,timeSignature:{beats:4,beatUnit:4}});
    expect(c.durationSec).toBe(576);
    expect(reopen(c)).toBeTruthy();
    expect(reopen({...c, workshop:{locks:[{first:9,last:5}], decisions:[]}})).toBeUndefined();
    expect(reopen({...c, workshop:{locks:[{first:1,last:2,trackId:'bogus'}], decisions:[]}})).toBeUndefined();
    delete c.meta.resolved.seeds.journey;
    expect(reopen(c)).toBeUndefined();
  });
});

describe('Passage editing',()=>{
  const c = composeCue(settings);
  const b = ticksPerBar(settings.timeSignature!);
  const range = {first:6,last:13};
  const lead = c.tracks.find(t=>t.role==='lead')!;
  const locked = togglePassageLock(c,{...range,trackId:lead.id});
  it('preserves manual work, locked and out-of-range events through all proposals',()=>{
    const copy = structuredClone(locked);
    const variants = proposePassages(locked,{...range,idea:'surprise'});
    expect(variants.length).toBe(3);
    for(const s of variants){
      expect(s.tracks.find(t=>t.role==='lead')).toEqual(lead);
      for(const [i,t] of s.tracks.entries()){
        const outside = (p:typeof t)=>p.events.filter(e=>e.start<5*b || e.start+e.duration>13*b);
        expect(outside(t)).toEqual(outside(c.tracks[i]!));
      }
      expect(reopen(s)?.workshop).toEqual(s.workshop);
    }
    expect(copy).toEqual(locked);
    expect(togglePassageLock(locked,{...range,trackId:lead.id}).workshop?.locks).toEqual([]);
    expect(proposePassages(locked,{...range,idea:'develop'})).toHaveLength(0);
  });
  it('respects notes crossing the selection and whole-passage locks',()=>{
    const s=structuredClone(c);
    const bass=s.tracks.find(t=>t.role==='bass')!;
    const held={...bass.events[0]!,start:5*b-1,duration:500};
    bass.events=[held,...bass.events.filter(e=>e.start>6*b)];
    const protectedScore=togglePassageLock(s,{first:7,last:8});
    const result=revisePassage(protectedScore,{...range,idea:'rest',trackId:bass.id});
    expect(result.tracks.find(t=>t.id===bass.id)?.events).toEqual(bass.events.filter(e=>
      e.start<8*b || e.start+e.duration>13*b));
    expect(()=>revisePassage(protectedScore,{...range,idea:'chord',chord:{rootPc:2,quality:'maj'}})).toThrow(/Unlock/);
  });
  it('revoices backing, writes curves, offers endings and rejects invalid parameters',()=>{
    const s = revisePassage(locked,{...range,idea:'chord',chord:{rootPc:6,quality:'min7'}});
    expect(s.harmony.filter(h=>h.start>=5*b && h.start<13*b).every(h=>h.chord.rootPc===6)).toBe(true);
    expect(s.tracks.find(t=>t.role==='lead')).toEqual(lead);
    expect(reopen(s)?.tracks).toEqual(s.tracks);
    const v = revisePassage(c,{...range,idea:'intensity',curve:[.6,1.2,.7]});
    expect(v.tracks).not.toEqual(c.tracks);
    expect(proposePassages(c,{first:37,last:40,idea:'ending'})).toHaveLength(3);
    expect(()=>revisePassage(c,{...range,idea:'intensity',curve:[NaN,1,1]})).toThrow();
    expect(()=>revisePassage(c,{first:-1,last:33,idea:'thin'})).toThrow();
  });
  it('preserves imported event order, unisons and muted parts and accepts unordered chords',()=>{
    const s=structuredClone(c);
    s.harmony.reverse();
    const t=s.tracks.find(t=>t.role==='lead')!;
    const e=t.events.find(e=>e.start>=5*b && e.start+e.duration<=13*b)!;
    t.events.reverse().push({...e,id:'double'});
    expect(revisePassage(s,{...range,idea:'intensity',curve:[1,1,1]})).toBe(s);
    const copy=revisePassage(s,{...range,idea:'intensity',curve:[.5,.5,.5]});
    expect(copy.tracks.find(p=>p.id===t.id)!.events.map(n=>n.id)).toEqual(t.events.map(n=>n.id));
    expect(()=>revisePassage(s,{...range,idea:'develop'})).not.toThrow();
    for (const track of s.tracks) if (track.role !== 'lead') track.volume = 0;
    expect(proposePassages(s,{...range,idea:'accompaniment'})).toEqual([]);
  });

  it('hears repeated phrases even with a changed cadence and small timing offsets',()=>{
    const sample=structuredClone(c);
    const voice=sample.tracks.find(t=>t.role==='lead')!;
    voice.events=Array.from({length:16},(_,i)=>({...voice.events[0]!,pitch:i===15?69:60+i%8,
      start:i*b/2+(i%3)*7,duration:160}));
    expect(artisticReview(sample).notes.find(n=>n.why.includes('previous 4 bars'))?.first).toBe(5);
  });

  it('finds repeated bass attacks despite small offsets and disregards muted ones',()=>{
    const s=structuredClone(c), bass=s.tracks.find(t=>t.role==='bass')!;
    bass.events=Array.from({length:8},(_,i)=>({...bass.events[0]!,start:b*i+i,duration:200}));
    const issue=()=>artisticReview(s).notes.some(n=>n.why.startsWith(bass.name));
    expect(issue()).toBe(true);
    bass.volume=0;
    expect(issue()).toBe(false);
  });
});
