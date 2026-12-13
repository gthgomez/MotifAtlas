import { describe, expect, it } from 'vitest';
import { generateComposition } from '../../src/engine/composition/composer';
import { harmonyAt } from '../../src/engine/composition/progression';
import { STYLES } from '../../src/engine/profiles/styles';
import { MOODS } from '../../src/engine/profiles/moods';
import { chordPitchClasses, diatonicChords } from '../../src/engine/theory/chords';
import { buildDiatonic } from '../../src/engine/composition/progression';
import { scalePitches } from '../../src/engine/theory/scales';
import { adaptPatternToMeter } from '../../src/engine/composition/rhythm';

const settings = { styleId:'brassbound-expedition', moodId:'mysterious', sceneId:'route', seed:3348680589,
  intensity:.6, complexity:.6, variation:.4, bars:32, form:'A-A2-B-A' };
describe('musical cohesion regressions', () => {
  it('preserves a final sixteenth-note cadence when there is no space for a breath', () => {
    const c=generateComposition({styleId:'ancient-monarch',moodId:'ominous',sceneId:'boss',seed:43324,
      intensity:.95,complexity:.55,variation:.4,bars:32});
    const lead=c.tracks.find(t=>t.role==='lead')!.events;
    expect(lead.find(n=>n.start===38280)?.duration).toBe(120);
    expect(lead.filter(n=>n.articulation==='tenuto').every(n=>n.duration>=120)).toBe(true);
  });
  it('keeps quarter-note pulses on quarter notes when adapting 4/4 to 3/4', () => {
    expect(adaptPatternToMeter([0,4,8,12],{beats:3,beatUnit:4})).toEqual([0,4,8]);
  });
  it('includes lower scale tones below the first root in a requested register', () => {
    expect(scalePitches(7,'major',60,72)).toEqual([60,62,64,66,67,69,71,72]);
  });
  it('transposes the motif chord-bias pitch classes into the actual key', () => {
    expect(diatonicChords(7,'major',[0,2,4,5,7,9,11])[0]!.pcs).toEqual([7,11,2,6]);
  });
  it('uses parent-scale harmony for pentatonic melodies', () => {
    expect(buildDiatonic(0,'pentatonicMinor')[0]!.triad).toBe('min');
    expect(buildDiatonic(0,'pentatonicMajor')[4]!.rootPc).toBe(7);
  });
  it('variation changes development while retaining the primary motif', () => {
    const a=generateComposition({...settings,variation:0}); const b=generateComposition({...settings,variation:1});
    expect(a.motifs[0]).toEqual(b.motifs[0]);
    expect(a.tracks.find(t=>t.role==='lead')!.events).not.toEqual(b.tracks.find(t=>t.role==='lead')!.events);
  });
  it('intensity controls section energy and rhythm activity', () => {
    const a=generateComposition({...settings,intensity:0}); const b=generateComposition({...settings,intensity:1});
    expect(a.sections.reduce((n,s)=>n+s.intensity,0)).toBeLessThan(b.sections.reduce((n,s)=>n+s.intensity,0));
    expect(a.tracks.find(t=>t.role==='bass')!.events.length).toBeLessThan(b.tracks.find(t=>t.role==='bass')!.events.length);
  });
  it('can give a bright brass style a minor melancholic tonal center', () => {
    const modes=Array.from({length:20},(_,seed)=>generateComposition({...settings,moodId:'melancholic',seed}).meta.resolved.key.mode);
    expect(modes.some(m=>['minor','aeolian','harmonicMinor'].includes(m))).toBe(true);
  });
  for(const style of STYLES) it(`${style.id}: harmonic accompaniment and bass coordinate in both meters`, () => {
    for(const beats of [3,4]) for(const seed of [3348680589,91871]) for(const mood of MOODS) {
      const c=generateComposition({...settings,styleId:style.id,moodId:mood.id,seed,timeSignature:{beats,beatUnit:4}});
      const hasPitch=(p:number,t:number)=>{const h=harmonyAt(c.harmony,t)!.chord;return chordPitchClasses(h.rootPc,h.quality).includes(p%12);};
      for(const t of c.tracks) {
        if(['harmony','pad'].includes(t.role)) for(const n of t.events) expect(hasPitch(n.pitch,n.start),`${t.role} ${n.label} ${n.pitch}@${n.start}`).toBe(true);
        if(t.role==='bass') {
          expect(new Set(t.events.map(n=>n.start)).size).toBe(t.events.length);
          for(const n of t.events.filter(n=>!n.label?.includes('walk'))) expect(hasPitch(n.pitch,n.start),`bass ${n.label} ${n.pitch}@${n.start}`).toBe(true);
        }
      }
      const lead=c.tracks.find(t=>t.role==='lead')!.events;
      for(const n of lead) for(const h of c.harmony) if(h.start>n.start && h.start<n.start+n.duration) expect(hasPitch(n.pitch,h.start),'sustained lead across incompatible harmony').toBe(true);
      const counter=c.tracks.find(t=>t.role==='counter')?.events??[];
      const onsets=new Set(lead.map(n=>n.start));
      expect(counter.some(n=>onsets.has(n.start))).toBe(false);
    }
  });
});
