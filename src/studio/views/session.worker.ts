import { renderSession, type BattlePhase } from '../../engine/audio/session';
import { parseSoundFont } from '../../engine/audio/sampler';
import type { Composition } from '../../engine/core/types';

self.onmessage=({data}:{data:{score:Composition;phase:BattlePhase;bank:ArrayBuffer;rate:number}})=>{
  try {
    const mix=renderSession(data.score,data.phase,parseSoundFont(data.bank),data.rate);
    self.postMessage({mix},{transfer:[...mix.audio.channels,...mix.meters].map(a=>a.buffer)});
  } catch(e) { self.postMessage({error:String(e)}); }
};
