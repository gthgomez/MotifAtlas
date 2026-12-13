import type { GenerationSettings } from '../core/types';
import type { StyleProfile, ProgressionTemplate, DrumPattern } from './types';

const progression = (id:string, degrees:number[], weight=1):ProgressionTemplate => ({
  id, label:'Eight-bar tonal journey', weight, slots:degrees.map(degree=>({degree})),
});
const groove = (id:string, kick:number[], snare:number[], hat:number[], extras:Partial<DrumPattern>={}):DrumPattern => ({
  id,label:id,steps:16,kick,snare,hat,openHat:[],clap:[],tom:[],crash:[],ride:[],shaker:[],...extras,
});

/** Original musical vocabulary; no reference melodies or sampled assets. */
export function createReferenceStyles(base:StyleProfile[]):StyleProfile[] {
  const find=(id:string)=>base.find(s=>s.id===id)!;
  const brass=find('brassbound-expedition'), dark=find('ancient-monarch'), town=find('pastoral-hearth');
  return [
    {
      ...brass,id:'sovereign-circuit',name:'Sovereign Circuit',era:'Orchestral electronic battle',
      tagline:'Low brass, close tension, relentless pursuit',
      description:'A severe minor-key duel: compact descending calls, low string motion and withheld resolution.',
      tempo:[160,188],tempoDefault:174,preferredForms:['A-A2-B-A','A-B-A-C'],
      scalePreferences:[{mode:'minor',weight:6},{mode:'harmonicMinor',weight:4},{mode:'dorian',weight:1},{mode:'major',weight:.1}],
      register:{lead:[53,70],counter:[48,63],harmony:[43,62],pad:[40,60],bass:[28,52]},
      melodic:{...brass.melodic,phraseDesign:'sentence',phraseLengthBars:[8,8],syncopation:.12,
        ornamentDensity:.04,repeatedNoteBias:.45,stepWeight:5,leapWeight:.5,
        leadRhythms:[{steps:[0,3,4,8,11,12],weight:3},{steps:[0,2,6,8,12],weight:2},{steps:[0,4,7,8,12,14],weight:1}]},
      harmonic:{...brass.harmonic,phraseCadences:true,harmonicRhythmBars:1,richness:.22,surprise:.08,
        progressionTemplates:[progression('circuit-rise',[1,1,4,5,6,3,2,5],3),progression('circuit-return',[1,6,4,5,3,6,4,5],2),
          progression('circuit-arc',[1,4,2,5,6,4,2,5]),progression('circuit-answer',[6,3,4,5,1,6,2,5])]},
      bass:{archetypes:['driving','syncopated'],activity:.85,range:[28,52]},
      accompaniment:{patterns:['ostinato','arpeggio','stabs'],density:.6},
      percussion:{...brass.percussion,fillDensity:.3,patterns:[
        groove('circuit-standard',[0,3,6,8,10,14],[4,12],[0,2,4,6,8,10,12,14],{crash:[0]}),
        groove('circuit-intense',[0,3,6,8,10,14],[4,12],[0,2,4,6,8,10,12,14],{openHat:[14],crash:[0],tom:[15]}),
        groove('circuit-calm',[0,8],[4,12],[0,4,8,12])]},
      arrangement:{...brass.arrangement,density:.8,battleMotion:'pursuit'},
      articulation:{leadLegato:.08,staccatoBias:.08,dynamicsRange:.4},
      instruments:{lead:['low-brass'],counter:['piano'],harmony:['cello-motor'],bass:['picked-bass'],pad:['string-pad'],percussion:'battle-kit',timpani:true},
      moodWeights:{adventurous:1,triumphant:1,tense:5,joyful:.3,melancholic:1,mysterious:2,peaceful:.2,ominous:4},
    },
    {
      ...dark,id:'obsidian-tribunal',name:'Obsidian Tribunal',era:'Dramatic synthetic orchestra',
      tagline:'Baritone brass, low strings, approaching danger',
      description:'An imposing siege with weighty descending calls, low bowed motion, flat-second tension and dominant turnarounds.',
      tempo:[144,174],tempoDefault:160,meters:[{beats:4,beatUnit:4}],preferredForms:['A-B-A-C','A-A2-B-A'],
      scalePreferences:[{mode:'harmonicMinor',weight:5},{mode:'minor',weight:5},{mode:'phrygian',weight:1.5}],
      register:{lead:[50,67],counter:[46,61],harmony:[40,59],pad:[36,57],bass:[28,48]},
      melodic:{...dark.melodic,phraseDesign:'sentence',phraseLengthBars:[8,8],ornamentDensity:.02,syncopation:.05,
        leadRhythms:[{steps:[0,4,6,8,12],weight:3},{steps:[0,3,4,8,12],weight:2},{steps:[0,2,6,8,10,12],weight:1}]},
      harmonic:{...dark.harmonic,phraseCadences:true,harmonicRhythmBars:1,richness:.18,surprise:.08,
        progressionTemplates:[progression('tribunal-pedal',[1,1,6,5,4,6,2,5],3),progression('tribunal-rise',[1,6,4,5,1,4,2,5],2),
          progression('tribunal-shadow',[1,4,6,5,3,6,4,5]),progression('tribunal-return',[6,4,1,5,4,6,2,5])]},
      bass:{archetypes:['ostinato','driving'],activity:.8,range:[28,48]},
      accompaniment:{patterns:['ostinato','stabs'],density:.65},
      arrangement:{...dark.arrangement,density:.78,battleMotion:'siege'},
      articulation:{leadLegato:.12,staccatoBias:.06,dynamicsRange:.45},
      percussion:{...dark.percussion,patterns:[
        groove('tribunal-standard',[0,2,6,8,10,14],[4,12],[0,2,4,6,8,10,12,14],{tom:[6,14],crash:[0]}),
        groove('tribunal-intense',[0,2,6,8,10,14],[4,12],[0,2,4,6,8,10,12,14],{tom:[6,14],ride:[0,8],crash:[0]}),
        groove('tribunal-calm',[0,8],[4,12],[0,4,8,12])]},
      instruments:{lead:['low-brass'],counter:['french-horn'],harmony:['cello-motor'],bass:['picked-bass'],pad:['string-pad'],percussion:'battle-kit',atmos:['analog-pad'],timpani:true},
    },
    {
      ...town,id:'lantern-borough',name:'Lantern Borough',era:'Warm acoustic electronic town',
      tagline:'Reed melody, piano replies, a gentle walking pulse',
      description:'Balanced four-bar phrases with a warm reed lead and clear space between melodic answers.',
      tempo:[96,120],tempoDefault:108,meters:[{beats:4,beatUnit:4}],preferredForms:['A-A2-B-A','Intro-A-B-A2'],
      melodic:{...town.melodic,phraseDesign:'period',phraseLengthBars:[4,4],syncopation:.08,ornamentDensity:.08,
        leadRhythms:[{steps:[0,4,6,8,12],weight:3},{steps:[0,3,4,8,10,12],weight:2},{steps:[0,6,8],weight:1}]},
      harmonic:{...town.harmonic,phraseCadences:true,harmonicRhythmBars:1,richness:.15,surprise:.04,
        progressionTemplates:[progression('borough-walk',[1,6,2,5,1,4,5,1],3),progression('borough-answer',[1,3,4,5,6,2,5,1],2),
          progression('borough-home',[1,4,2,5,1,6,5,1]),progression('borough-daylight',[1,6,4,5,3,2,5,1])]},
      accompaniment:{patterns:['block-chords','arpeggio'],density:.35},
      arrangement:{...town.arrangement,density:.5,texture:'homophonic'},
      instruments:{lead:['festival-reed'],counter:['piano'],harmony:['electric-piano'],bass:['picked-bass'],pad:['analog-pad'],percussion:'perc-kit'},
    },
  ];
}

export const DIRECTION_PRESETS: {id:string;name:string;description:string;settings:Omit<GenerationSettings,'seed'>}[] = [
  {id:'sovereign-circuit',name:'Sovereign Circuit · champion battle',description:'Low brass challenges, descending tension and relentless lower strings.',
    settings:{styleId:'sovereign-circuit',moodId:'tense',sceneId:'boss',tempo:176,bars:32,intensity:.95,complexity:.7,variation:.3,form:'A-A2-B-A',timeSignature:{beats:4,beatUnit:4}}},
  {id:'obsidian-tribunal',name:'Obsidian Tribunal · ominous boss',description:'Baritone brass, heavy lower voices and a tightening siege pulse.',
    settings:{styleId:'obsidian-tribunal',moodId:'ominous',sceneId:'boss',tempo:160,bars:32,intensity:.95,complexity:.7,variation:.3,form:'A-B-A-C',timeSignature:{beats:4,beatUnit:4}}},
  {id:'lantern-borough',name:'Lantern Borough · welcoming town',description:'Warm reed melody, light keys and breathing room.',
    settings:{styleId:'lantern-borough',moodId:'joyful',sceneId:'town',tempo:112,bars:32,intensity:.35,complexity:.45,variation:.25,form:'A-A2-B-A',timeSignature:{beats:4,beatUnit:4}}},
];
