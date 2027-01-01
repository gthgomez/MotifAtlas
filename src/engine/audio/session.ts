import { ENGINE_VERSION, type Composition, type Track } from '../core/types';
import { performBattle } from '../composition/performance';
import { INSTRUMENT_PROGRAMS } from '../export/midi';
import { getInstrument } from '../profiles/instruments';
import { sampleVoice, type SoundFontBank } from './sampler';
import { master, profile } from './master';

export type BattlePhase = Parameters<typeof performBattle>[1];
export function programFor(t: Track) {
  if (getInstrument(t.instrumentId).family === 'percussion' && t.instrumentId !== 'timpani') return -1;
  return t.sampleProgram ?? INSTRUMENT_PROGRAMS[t.instrumentId] ?? 0;
}

/** Render the complete timeline. Sustain tails wrap only for whole-piece loops. */
export function renderSession(input: Composition, phase: BattlePhase, bank: SoundFontBank, rate = 44100) {
  const score = performBattle(input,phase);
  score.meta.engineVersion = ENGINE_VERSION;
  const seconds = 60 / (score.meta.resolved.tempo * score.ppq);
  const frames = Math.round(score.totalTicks * seconds * rate);
  if (!Number.isInteger(rate) || rate<8000 || rate>48000 || !Number.isSafeInteger(frames) ||
      frames<1 || frames*(score.tracks.length+2)>88_000_000)
    throw new Error('This render exceeds the channel memory budget. Choose a shorter passage or lower rate.');
  const wrap = score.loop.startTick===0 && score.loop.endTick===score.totalTicks;
  const missing = new Set<string>();
  let played=0;
  const stems = score.tracks.map(t=>{
    const output = new Float32Array(frames);
    const gm = programFor(t);
    if (!t.volume) return output;
    const bow = gm>=40 && gm<=52 && gm!==45 && gm!==46 && gm!==47;
    const wind = gm>=56 && gm<80;
    const struck = gm<16 || gm===45 || gm===46 || gm===47;
    for(const e of t.events) {
      const v=sampleVoice(bank,gm,e.pitch,e.velocity);
      if (!v) { missing.add(t.name+' ('+gm+')'); continue; }
      played++;
      const onset=Math.round(seconds*e.start*rate);
      const gate=seconds*e.duration*(e.articulation==='staccato'?.74:e.articulation==='legato'?1.07:1);
      const attack=rate*Math.min(gate*.26,bow?.041:wind?.012:.0014);
      const release=gm<0?.38:bow?.26:struck?.32:wind?.084:.061;
      const length=Math.ceil((gate+release)*rate);
      const amp=Math.pow(e.velocity/112,1.42)*(e.articulation==='accent'?1.08:1);
      const loopA=Math.round((v.loopStart??0)*v.rate),loopB=Math.round((v.loopEnd??0)*v.rate);
      const step=v.speed*v.rate/rate;
      let pos=0;
      for(let j=0;j<length;j++) {
        if(loopB>loopA && pos>=loopB) pos=loopA+(pos-loopA)%(loopB-loopA);
        const a=Math.floor(pos);
        if(a+1>=v.pcm.length || (!wrap && onset+j>=frames))break;
        const time=j/rate;
        const fade=Math.max(0,(time-gate)/release);
        const swell=bow?1+.15*Math.sin(Math.PI*Math.min(1,time/gate)):1;
        const envelope=Math.min(1,j/attack)*(1-fade)**3*swell;
        const sample=v.pcm[a]!+(v.pcm[a+1]!-v.pcm[a]!)*(pos-a);
        const index=(onset+j)%frames;
        output[index]!+=amp*envelope*sample*v.gain;
        pos+=step*((wind||bow)&&time>.14?1+.0028*Math.min(1,(time-.14)*5)*Math.sin(33*time):1);
      }
    }
    // Parallel drive adds upper harmonics to guitar and synth bass without
    // crushing the original attack. Scale the drive to the patch's peak.
    if(gm===30 || gm===38){
      let peak=0;
      for(const v of output)peak=Math.max(peak,Math.abs(v));
      if(peak>0)for(let i=0;i<frames;i++)
        output[i]=.45*output[i]!+.55*peak*Math.tanh((gm===30?7:3.5)*output[i]!/peak);
    }
    // Short stereo-positioned reflections follow the track pan and leave the bass dry.
    if(t.role!=='bass' && gm>=0) {
      const lag=Math.round((.062+.023*t.pan)*rate);
      const send=bow || wind || gm===8 || gm===10 ? .24 : .115;
      for(let j=frames-1;j>=lag;j--)output[j]!+=send*output[j-lag]!;
      if (send>.2) {
        const echo=Math.round(60/score.meta.resolved.tempo*.75*rate);
        for(let j=frames-1;j>=echo;j--)output[j]!+=.12*output[j-echo]!;
      }
    }
    return output;
  });
  if(!played)throw new Error('No playable notes. Check the bank and mute settings.');
  const {left,right,gains}=master(stems,score.tracks,rate);
  if(!gains.some(g=>g>0))throw new Error("The selected samples are silent. Check the sound bank.");
  const meters=stems.map((samples,i)=>{
    const levels=new Float32Array(Math.ceil(frames*40/rate));
    for(let j=0;j<frames;j++){
      const bin=Math.floor(j*40/rate);
      levels[bin]=Math.max(levels[bin]!,Math.abs(samples[j]!*gains[i]!));
    }
    return levels;
  });
  return {score,phase,meters,gains,missing:[...missing],stats:profile(left,right,rate),
    audio:{channels:[left,right],sampleRate:rate}};
}
export type SessionMix=ReturnType<typeof renderSession>;
