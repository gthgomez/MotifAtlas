import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {DIRECTION_PRESETS,generateComposition,createVariation,getStyle,getMood,parseProject,validateStyleProfile,exportMidi} from '../../src/engine';
import {parseMidi} from 'midi-file';

describe('lower boss orchestration',()=>{
  for(const preset of DIRECTION_PRESETS.slice(0,2)) it(preset.id+' keeps low voices through keys, returns and variations',()=>{
    const style=getStyle(preset.id),delta=getMood(preset.settings.moodId).registerDelta;
    for(const seed of [1,9137,497873,42819])for(const rootPc of [0,3,6,9]) {
      const base=generateComposition({...preset.settings,seed,key:{rootPc,mode:'harmonicMinor'}});
      for(const c of [base,createVariation(base,{seed:seed+1,strength:1})]) {
        const lead=c.tracks.find(t=>t.role==='lead')!;
        expect(lead.instrumentId).toBe('low-brass');
        for(const n of lead.events) {
          expect(n.pitch).toBeGreaterThanOrEqual(style.register.lead[0]+delta);
          expect(n.pitch).toBeLessThanOrEqual(style.register.lead[1]+delta);
        }
        const harmony=c.tracks.find(t=>t.role==='harmony')!;
        expect(harmony.instrumentId).toBe('cello-motor');
        for(const n of harmony.events) {
          expect(n.pitch).toBeGreaterThanOrEqual(style.register.harmony![0]);
          expect(n.pitch).toBeLessThanOrEqual(style.register.harmony![1]);
        }
        for(const n of c.tracks.find(t=>t.role==='counter')?.events??[])
          expect(n.pitch).toBeLessThanOrEqual(style.register.counter[1]+Math.round(delta/2));
        expect(c.meta.resolved.tempo).toBe(preset.settings.tempo);
      }
      const hook=base.motifs[0]!;
      expect(hook.transformations).toContain('low-challenge');
      expect(hook.notes.filter(n=>n.pitchOffset<0).length).toBeGreaterThan(hook.notes.filter(n=>n.pitchOffset>0).length);
      // New default phrasing leaves more room than the continuous old lead,
      // while the bass and harmony keep the eighth-note subdivision.
      expect(base.tracks.find(t=>t.role==='bass')!.events.length).toBeGreaterThan(base.tracks.find(t=>t.role==='lead')!.events.length);
    }
  });
  it('fits an inherited high hook by octaves instead of collapsing it to a ceiling note',()=>{
    const archived=parseProject(readFileSync('tests/fixtures/battle/sovereign-circuit-9137-after.motif.json','utf8')).project!.composition;
    // Make the input explicitly high independent of which gallery is current.
    for(const m of archived.motifs)m.anchorPitch+=24;
    const c=createVariation(archived,{seed:10,strength:0});
    const lead=c.tracks.find(t=>t.role==='lead')!.events;
    expect(lead.some(n=>n.label?.includes('register-fit'))).toBe(true);
    expect(new Set(lead.slice(0,12).map(n=>n.pitch)).size).toBeGreaterThan(2);
    expect(Math.max(...lead.map(n=>n.pitch))).toBeLessThanOrEqual(71);
  });
  it('validates the optional harmony range before octave voicing',()=>{
    for(const range of [[60,65],[NaN,72],null]) {
      const style=structuredClone(getStyle('sovereign-circuit'));
      Object.assign(style.register,{harmony:range});
      expect(validateStyleProfile(style).valid).toBe(false);
    }
  });
  it('exports the lower pitches and appropriate GM voices',()=>{
    const c=generateComposition({...DIRECTION_PRESETS[0]!.settings,seed:9137});
    const midi=parseMidi(exportMidi(c));
    for(const [i,t] of c.tracks.entries()) {
      const notes=midi.tracks[i+1]!.filter(n=>n.type==='noteOn');
      expect(notes.map(n=>'noteNumber' in n?n.noteNumber:undefined)).toEqual(t.events.map(n=>n.pitch));
    }
    const programs=midi.tracks.flat().filter(n=>n.type==='programChange').map(n=>'programNumber' in n?n.programNumber:undefined);
    expect(programs).toContain(57);expect(programs).toContain(42);
  });
  it('keeps folded harmony single-voiced per pitch/onset in scores and MIDI across scenes',()=>{
    for(const preset of DIRECTION_PRESETS.slice(0,2))for(const seed of [9137,497873])
    for(const sceneId of ['boss','battle','route','town','dungeon']) {
      const c=generateComposition({...preset.settings,seed,sceneId});
      const midi=parseMidi(exportMidi(c));
      for(const [i,track] of c.tracks.entries())if(['harmony','pad'].includes(track.role)) {
        expect(new Set(track.events.map(n=>`${n.start}:${n.pitch}`)).size).toBe(track.events.length);
        const active=new Map<number,number>();
        const gates:Array<[number,number,number]>=[];
        let tick=0;
        for(const event of midi.tracks[i+1]!) {
          tick+=event.deltaTime;
          if(event.type==='noteOn') {
            expect(active.has(event.noteNumber)).toBe(false);
            active.set(event.noteNumber,tick);
          } else if(event.type==='noteOff') {
            expect(active.has(event.noteNumber)).toBe(true);
            gates.push([active.get(event.noteNumber)!,event.noteNumber,tick-active.get(event.noteNumber)!]);
            active.delete(event.noteNumber);
          }
        }
        expect(active.size).toBe(0);
        const order=(a:number[],b:number[])=>a[0]!-b[0]!||a[1]!-b[1]!;
        expect(gates.sort(order)).toEqual(track.events.map(n=>[n.start,n.pitch,n.duration]).sort(order));
      }
    }
  });
});
