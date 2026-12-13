import {describe,it,expect} from 'vitest';
import {generateSectionAccompaniment} from '../../src/engine/composition/accompaniment';
import {deriveStreams,type GenContext,type PlannedSection} from '../../src/engine/composition/context';
import {getStyle,getMood,getScene} from '../../src/engine/profiles';
import {buildDiatonic} from '../../src/engine/composition/progression';
import {scalePitchClasses,scalePitches} from '../../src/engine/theory/scales';
import {PPQ} from '../../src/engine/core/types';

function foldedChordContext(sceneId:string):[GenContext,PlannedSection] {
  const section:PlannedSection={id:'fold',kind:'A',label:'A',startBar:0,barCount:1,
    intensity:.9,variant:'statement',formRole:'main'};
  const key={rootPc:3,mode:'minor'};
  return [{style:getStyle('sovereign-circuit'),mood:getMood('tense'),scene:getScene(sceneId),key,
    scalePcs:scalePitchClasses(key.rootPc,key.mode),scaleAbs:scalePitches(key.rootPc,key.mode,24,108),
    meter:{beats:4,beatUnit:4},tempo:176,bars:1,intensity:.9,complexity:.8,variation:.4,
    density:.8,energy:.9,rng:deriveStreams(9137),sections:[section],
    harmony:[{start:0,duration:PPQ*4,sectionId:section.id,
      chord:{rootPc:3,quality:'maj',label:'E♭',bassPc:3,tones:[55,63,70,75]}}],
    loop:{startTick:0,endTick:PPQ*4},totalTicks:PPQ*4,diatonic:buildDiatonic(key.rootPc,key.mode),ppq:PPQ},section];
}

describe('folded accompaniment voices',()=>{
  for(const kind of ['pad','stabs','block-chords'] as const)it(kind+' emits each folded voice once per attack',()=>{
    const [ctx,section]=foldedChordContext('route');
    const events=generateSectionAccompaniment(ctx,section,kind);
    expect(new Set(events.map(n=>`${n.start}:${n.pitch}`)).size).toBe(events.length);
    const first=events.filter(n=>n.start===events[0]!.start);
    expect(first.map(n=>n.pitch).sort((a,b)=>a-b)).toEqual([51,55,58]);
  });
  it('retains the longer gate and stronger accent when a doubling meets the motor',()=>{
    const [ctx,section]=foldedChordContext('boss');
    const events=generateSectionAccompaniment(ctx,section,'ostinato');
    const first=events.filter(n=>n.start===0&&n.pitch===51);
    expect(first).toHaveLength(1);
    expect(first[0]!.duration).toBe(PPQ*.7);
    expect(first[0]!.velocity).toBe(Math.round((65+12*section.intensity)*ctx.mood.dynamics.pad));
    expect(first[0]!.articulation).toBe('accent');
  });
});
