import {describe,it,expect} from 'vitest';
import {readFileSync,readdirSync} from 'node:fs';
import {DIRECTION_PRESETS,generateComposition,createVariation,parseProject,serializeComposition,exportMidi,validateStyleProfile,getStyle,INSTRUMENTS} from '../../src/engine';

describe('reference-inspired original directions',()=>{
  for(const mode of ['wholeTone','octatonic']) it('prepares a true dominant in '+mode+' and preserves it in a related variation',()=>{
    const c=generateComposition({...DIRECTION_PRESETS[0]!.settings,key:{rootPc:0,mode},seed:497873});
    for(const score of [c,createVariation(c,{seed:9137,strength:0})]){
      expect(score.harmony.find(h=>h.start===3*1920)!.chord.rootPc).toBe(7);
      expect(score.harmony.find(h=>h.start===6*1920)!.chord.rootPc).toBe(7);
    }
  });
  it('fits a longer thematic return and closes its remaining two-bar phrase',()=>{
    const c=generateComposition({...DIRECTION_PRESETS[2]!.settings,form:'Intro-A-B-A2',seed:497873});
    const last=c.sections[c.sections.length-1]!;
    expect(last.barCount).toBe(10);
    const hs=c.harmony.filter(h=>h.sectionId===last.id);
    expect(hs[hs.length-2]!.chord.rootPc).toBe((c.meta.resolved.key.rootPc+7)%12);
    expect(hs[hs.length-1]!.chord.rootPc).toBe(c.meta.resolved.key.rootPc);
    const phrases=new Set(c.tracks.find(t=>t.role==='lead')!.events.filter(n=>n.start>=last.startBar*1920).map(n=>n.label?.split('|').pop()));
    expect(phrases.size).toBe(3); // 4 + 4 + 2, never a shifted five-bar grid.
  });
  it('preserves the version 1.1 symbolic scores of the existing explicit-style examples',()=>{
    const fixtures = readdirSync('tests/fixtures/samples').filter(f=>f.endsWith('.motif.json'));
    expect(fixtures).toHaveLength(10);
    for(const file of fixtures){
      const project=parseProject(readFileSync('tests/fixtures/samples/'+file,'utf8')).project!;
      const c=project.composition;
      if(c.meta.settings.styleId==='random')continue; // Expanding random's registry intentionally changes selection.
      const rebuilt=generateComposition(c.meta.settings);
      expect(rebuilt.tracks,file).toEqual(c.tracks);
      expect(rebuilt.harmony,file).toEqual(c.harmony);
    }
  });
  for(const preset of DIRECTION_PRESETS) it(preset.id+' retains seed identity, phrase development and portable notes',()=>{
    const a=generateComposition({...preset.settings,seed:497873});
    const b=generateComposition({...preset.settings,seed:497873});
    const c=generateComposition({...preset.settings,seed:9137});
    expect(a.tracks).toEqual(b.tracks);
    expect(a.tracks).not.toEqual(c.tracks);
    expect(validateStyleProfile(getStyle(preset.id)).valid).toBe(true);
    const lead=a.tracks.find(t=>t.role==='lead')!;
    const labels=lead.events.map(n=>n.label).join(' ');
    expect(labels).toContain(preset.id==='lantern-borough'?'period-answer':'sentence-continuation');
    for(const t of a.tracks) {
      expect(INSTRUMENTS[t.instrumentId]).toBeDefined();
      expect(t.events.every(n=>n.duration>=1 && Number.isInteger(n.pitch))).toBe(true);
    }
    const parsed=parseProject(serializeComposition(a));
    expect(parsed.valid).toBe(true);
    expect(parsed.project!.composition.tracks).toEqual(a.tracks);
    expect(new TextDecoder().decode(exportMidi(a).slice(0,4))).toBe('MThd');
    const bar=a.ppq*a.meta.resolved.timeSignature.beats;
    expect(a.harmony.find(h=>h.start===3*bar)!.chord.quality).toBe('dom7');
    // Town answers close; combat holds the dominant into the next entrance.
    const expected=preset.id==='lantern-borough'?a.meta.resolved.key.rootPc:(a.meta.resolved.key.rootPc+7)%12;
    expect(a.harmony.find(h=>h.start===7*bar)!.chord.rootPc).toBe(expected);
  });
  it('keeps the A-section harmonic identity on its return',()=>{
    const c=generateComposition({...DIRECTION_PRESETS[0]!.settings,seed:497873});
    const sections=c.sections.filter(s=>s.kind==='A');
    expect(sections.length).toBe(2);
    const chords=(id:string)=>c.harmony.filter(h=>h.sectionId===id).map(h=>[h.chord.rootPc,h.chord.quality]);
    expect(chords(sections[0]!.id)).toEqual(chords(sections[1]!.id));
  });
  it('validates the optional phrase grammar',()=>{
    const p=structuredClone(getStyle('sovereign-circuit'));
    (p.melodic as {phraseDesign:string}).phraseDesign='unplanned';
    expect(validateStyleProfile(p).valid).toBe(false);
  });
});
