import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {DIRECTION_PRESETS,generateComposition,parseProject,createVariation,validateStyleProfile,getStyle} from '../../src/engine';
import {chordPitchClasses} from '../../src/engine/theory/chords';
import {harmonyAt} from '../../src/engine/composition/progression';

describe('boss urgency and preserved town identity',()=>{
  it('preserves the approved Lantern Borough seed 9137 score and arrangement exactly',()=>{
    const old=parseProject(readFileSync('tests/fixtures/directions/lantern-borough-9137.motif.json','utf8')).project!.composition;
    const current=generateComposition(old.meta.settings);
    const canonical=(x:unknown):unknown=>Array.isArray(x)?x.map(canonical):x&&typeof x==='object'
      ?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>[k,canonical(v)])):x;
    expect(createHash('sha256').update(JSON.stringify(canonical({tracks:current.tracks,harmony:current.harmony,motifs:current.motifs}))).digest('hex'))
      .toBe('fa7e2e1aac2cb974dce5d925ce67d0be8a2867ce22851e2b44bfbfb2b9fe7e8e');
    expect(current.tracks).toEqual(old.tracks);
    expect(current.harmony).toEqual(old.harmony);
    expect(current.motifs).toEqual(old.motifs);
  });
  for(const preset of DIRECTION_PRESETS.slice(0,2)) for(const beats of [3,4]) it(preset.id+' prepares an unresolved battle loop in '+beats+'/4',()=>{
    for(const seed of [9137,497873,12239]){
      const c=generateComposition({...preset.settings,seed,timeSignature:{beats,beatUnit:4}});
      const root=c.meta.resolved.key.rootPc,bar=c.ppq*beats;
      expect(c.harmony[0]!.chord.rootPc).toBe(root);
      const finalChord=c.harmony[c.harmony.length-1]!;
      expect(finalChord.chord.rootPc).toBe((root+7)%12);
      expect(finalChord.chord.quality).toBe('dom7');
      expect(finalChord.start+finalChord.duration).toBe(c.loop.endTick);
      const lead=c.tracks.find(t=>t.role==='lead')!;
      expect(lead.instrumentId).toBe('low-brass');
      const drums=c.tracks.find(t=>t.instrumentId==='battle-kit')!.events;
      expect(new Set(drums.map(n=>n.start+':'+n.pitch)).size).toBe(drums.length);
      expect(c.motifs[0]!.transformations).toContain('battle-hook');
      // The continuation repeats its shortened cell in BOTH halves of
      // each bar. Fragmenting must not accidentally halve the lead pulse.
      for(const b of [4,5,6])for(const half of [0,1])
        expect(lead.events.some(n=>n.start>=b*bar+half*bar/2 && n.start<b*bar+(half+1)*bar/2)).toBe(true);
      const bass=c.tracks.find(t=>t.role==='bass')!;
      for(const n of bass.events) expect(chordPitchClasses(harmonyAt(c.harmony,n.start)!.chord.rootPc,harmonyAt(c.harmony,n.start)!.chord.quality)).toContain(n.pitch%12);
      // The main statement carries an unbroken eighth-note motor, even
      // though the middle contrast deliberately thins the orchestration.
      for(let t=0;t<bar*2;t+=c.ppq/2)expect(bass.events.some(n=>n.start===t)).toBe(true);
      expect(c.sections[c.sections.length-1]!.intensity).toBeGreaterThan(c.sections.find(s=>s.kind==='B')!.intensity);
      const skeleton=(score:typeof c)=>score.harmony.map(h=>[h.start,h.duration,h.chord.rootPc,h.chord.quality]);
      expect(skeleton(createVariation(c,{seed:38,strength:0}))).toEqual(skeleton(c));
    }
  });
  it('rejects an undefined battle motion vocabulary',()=>{
    const style=structuredClone(getStyle('sovereign-circuit'));
    Object.assign(style.arrangement,{battleMotion:'random-noise'});
    expect(validateStyleProfile(style).valid).toBe(false);
  });
  it('keeps every battle part valid through mood, meter, form and length changes (512 scores)',()=>{
    let count=0;
    for(const p of DIRECTION_PRESETS.slice(0,2))
    for(const moodId of ['joyful','peaceful','adventurous','mysterious','melancholic','tense','triumphant','ominous'])
    for(const beats of [3,4])for(const bars of [8,20,32,64])
    for(const form of ['A-A2-B-A','A-B-A-C','Intro-A-B-A2','A-B-C-B']) {
      const c=generateComposition({...p.settings,moodId,bars,form,timeSignature:{beats,beatUnit:4},seed:count++});
      const lead=c.tracks.find(t=>t.role==='lead')!.events;
      expect(c.harmony[0]!.chord.rootPc).toBe(c.meta.resolved.key.rootPc);
      for(const track of c.tracks)for(const n of track.events) {
        expect(Number.isInteger(n.start)&&Number.isInteger(n.duration)&&n.duration>0).toBe(true);
        expect(n.start+n.duration).toBeLessThanOrEqual(c.totalTicks);
        if(['harmony','bass'].includes(track.role)){
          const h=harmonyAt(c.harmony,n.start)!.chord;
          expect(chordPitchClasses(h.rootPc,h.quality)).toContain(n.pitch%12);
        }
      }
      for(let i=1;i<lead.length;i++)expect(lead[i-1]!.start+lead[i-1]!.duration).toBeLessThanOrEqual(lead[i]!.start);
      const final=c.harmony[c.harmony.length-1]!;
      expect(final.start+final.duration).toBe(c.totalTicks);
    }
    expect(count).toBe(512);
  },30000);
});
