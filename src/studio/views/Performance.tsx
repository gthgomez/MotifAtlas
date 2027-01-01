import { useEffect, useRef, useState } from 'react';
import { encodeWav, encodeVorbis, exportMidi, profile, serializeComposition,
  type BattlePhase, type Composition, type SessionMix } from '../../engine';
import { bytesBlob, slug } from '../bridge';
import { errorText, sendBytes, sendText, useStudio } from '../context';
import './performance.css';

const phases:BattlePhase[]=['explore','engage','critical'];
const labels:Record<string,string>={rmsDbFS:'RMS · dBFS',peakDbFS:'Peak · dBFS',crestDb:'Crest · dB',
  dynamicRangeDb:'Level spread · dB',sideEnergyPct:'Side energy · %',below150HzPct:'Below 150 Hz · %',above3000HzPct:'Above 3 kHz · %'};
type Reference={name:string; stats:Record<string,number>; file:File};

function AudioFile({file,level}:{file:Blob;level:number}){
  const ref=useRef<HTMLAudioElement>(null);
  useEffect(()=>{
    const el=ref.current!,url=URL.createObjectURL(file);
    el.src=url;
    return ()=>{el.pause(); URL.revokeObjectURL(url)};
  },[file]);
  useEffect(()=>{if(ref.current)ref.current.volume=level},[level]);
  return <audio controls ref={ref} aria-label="Reference playback"/>;
}

function Meters({mix,player}:{mix:SessionMix;player:HTMLAudioElement|null}){
  const grid=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const rows=grid.current!.querySelectorAll('meter');
    const id=setInterval(()=>{
      const bin=Math.floor((player?.currentTime??0)*40);
      rows.forEach((row,i)=>{row.value=player?.paused?0:Math.min(1,mix.meters[i]![bin]??0)});
    },40);
    return ()=>clearInterval(id);
  },[mix,player]);
  return <div ref={grid} className="performance-grid">{mix.score.tracks.map((t,i)=>
    <label key={t.id}>{t.name}<meter aria-label={t.name+' peak'} min="0" max="1" value={0}/>
    <small>{t.pan===0?'Center':(t.pan<0?'L ':'R ')+Math.round(100*Math.abs(t.pan))} · {mix.gains[i]?'active':'silent'}</small></label>)}</div>;
}

export function Performance({score,active,playing,pause,volume}:{
  score:Composition;active:boolean;playing:boolean;pause:()=>void;volume:number
}){
  const {run,message}=useStudio();
  const [bank,setBank]=useState<File>();
  const [rate,setRate]=useState(44100);
  const [reference,setReference]=useState<Reference>();
  const [takes,setTakes]=useState<Partial<Record<BattlePhase,SessionMix>>>({});
  const [mix,setMix]=useState<SessionMix>();
  const [busy,setBusy]=useState<BattlePhase>();
  const [player,setPlayer]=useState<HTMLAudioElement|null>(null);
  const worker=useRef<Worker|null>(null);
  const panel=useRef<HTMLDetailsElement>(null);
  function cancel(){worker.current?.terminate();worker.current=null;setBusy(undefined)}
  useEffect(()=>{
    setTakes({});setMix(undefined);setBusy(undefined);
    return ()=>{worker.current?.terminate();worker.current=null};
  },[score,bank,rate]);
  useEffect(()=>{if(!active||playing)panel.current?.querySelectorAll('audio').forEach(a=>a.pause())},[active,playing]);
  // Monitor trims only. Never modify the reference or the exported signal.
  const [match,setMatch]=useState(true);
  const delta=match && reference && mix ? mix.stats.rmsDbFS!-reference.stats.rmsDbFS! : 0;
  const monitor=volume*Math.min(1,10**(-delta/20));
  useEffect(()=>{if(player)player.volume=monitor},[player,monitor]);
  useEffect(()=>{
    if(!player||!mix)return;
    const position=player.currentTime,live=!player.paused;
    const url=URL.createObjectURL(bytesBlob(encodeWav(mix.audio),'audio/wav'));
    player.src=url;
    player.currentTime=position;
    if(live)void player.play().catch(()=>{});
    return ()=>URL.revokeObjectURL(url);
  },[player,mix]);

  async function render(phase:BattlePhase){
    if(!bank||busy)return;
    const ready=takes[phase];
    if(ready){setMix(ready);return}
    try{
      const task=new Worker(new URL('./session.worker.ts',import.meta.url),{type:'module'});
      worker.current=task;setBusy(phase);
      task.onerror=e=>{cancel();message(e.message||'Rendering stopped.',true)};
      task.onmessage=({data}:{data:{mix?:SessionMix;error?:string}})=>{
        if(worker.current!==task)return;
        cancel();
        if(!data.mix){message(data.error||'Unable to render.',true);return}
        setTakes(old=>({...old,[phase]:data.mix}));setMix(data.mix);
      };
      const buffer=await bank.arrayBuffer();
      if(worker.current===task)task.postMessage({score,phase,rate,bank:buffer},[buffer]);
    }catch(e){cancel();message(errorText(e),true)}
  }

  function compare(file:File){
    run('Measuring local reference',async(_,signal)=>{
      if(file.size>64*1024*1024)throw new Error('Choose a reference under 64 MiB.');
      const context=new OfflineAudioContext(2,1,24000);
      const pcm=await context.decodeAudioData(await file.arrayBuffer());
      signal.throwIfAborted();
      const stats=profile(pcm.getChannelData(0),pcm.getChannelData(pcm.numberOfChannels>1?1:0),pcm.sampleRate);
      if(stats.peakDbFS! <= -100) throw new Error('The reference is silent.');
      setReference({name:file.name,stats,file});
    });
  }

  const base=slug(score.title)+'-'+mix?.phase;
  return <details ref={panel} className="panel performance"
    onToggle={e=>{if(!e.currentTarget.open)e.currentTarget.querySelectorAll('audio').forEach(a=>a.pause())}}
    onPlayCapture={e=>{pause();panel.current?.querySelectorAll('audio').forEach(a=>{if(a!==e.target)a.pause()})}}>
    <summary>Performance studio · 2.1</summary>
    <p>Choose a local General MIDI SoundFont, then render a battle phase. Switch prepared phases at the current position. A score or mix edit clears the takes.</p>
    <div className="performance-grid">
      <label>SoundFont · SF2<input type="file" accept=".sf2" onChange={e=>{
        const f=e.target.files?.[0];if(f&&f.size>128*1024*1024){e.target.value='';setBank(undefined);message('Choose a bank up to 128 MiB.',true);return}
        setBank(f);
      }}/></label>
      <label>Render rate<select value={rate} onChange={e=>setRate(+e.target.value)}>{[22050,32000,44100,48000].map(v=><option key={v} value={v}>{v} Hz</option>)}</select></label>
    </div>
    <div className="row wrap">{phases.map(p=><button key={p} disabled={!bank||!!busy}
      aria-pressed={mix?.phase===p} onClick={()=>render(p)}>{busy===p?'Rendering ':takes[p]?'Hear ':'Render '}{p}</button>)}
      {busy&&<button onClick={cancel}>Cancel render</button>}</div>
    <p>Explore pares back the rhythm. Engage shapes the original parts. Critical adds answering strokes. Use only banks you may use in your project.</p>
    {mix&&<>
      <strong>{mix.phase.toUpperCase()} · Mastered mix</strong>
      {mix.missing.length>0&&<p role="alert">Missing samples in {mix.missing.join(', ')}. Those notes were skipped.</p>}
      <audio controls ref={setPlayer} aria-label="Master playback" loop={mix.score.loop.startTick===0&&mix.score.loop.endTick===mix.score.totalTicks}/>
      <Meters mix={mix} player={player}/>
      <div className="row wrap">
        <button onClick={()=>sendBytes(base+'.wav',encodeWav(mix.audio,{start:Math.round(mix.score.loop.startTick/mix.score.totalTicks*mix.audio.channels[0]!.length),endExclusive:Math.round(mix.score.loop.endTick/mix.score.totalTicks*mix.audio.channels[0]!.length)}))}>Master WAV</button>
        <button onClick={()=>run('Encoding master',async()=>sendBytes(base+'.ogg',await encodeVorbis(mix.audio)))}>Master OGG</button>
        <button onClick={()=>sendBytes(base+'.mid',exportMidi(mix.score))}>Phase MIDI</button>
        <button onClick={()=>sendText(base+'.json',serializeComposition(mix.score))}>Phase score</button>
      </div>
    </>}
    <h3>Listening comparison</h3>
    <label>Local reference<input type="file" accept="audio/*,video/mp4" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)compare(f)}}/></label>
    {reference&&<><p>{reference.name}</p><AudioFile file={reference.file} level={volume*Math.min(1,10**(delta/20))}/>
      <label className="row"><input type="checkbox" style={{width:'auto'}} checked={match} onChange={e=>setMatch(e.target.checked)}/>Match RMS for listening</label><button onClick={()=>setReference(undefined)}>Clear reference</button></>}
    {(mix||reference)&&<><table><thead><tr><th>Measure</th><th>Mix</th><th>Reference</th></tr></thead>
      <tbody>{Object.entries(labels).map(([k,label])=><tr key={k}><td>{label}</td><td>{mix?.stats[k]?.toFixed(1)??'—'}</td><td>{reference?.stats[k]?.toFixed(1)??'—'}</td></tr>)}</tbody></table>
      <small>Whole-file estimates. Compare impact, clarity and contrast by ear. RMS matching reduces the louder file for comparison. Perceived loudness can still differ.</small></>}
  </details>;
}
