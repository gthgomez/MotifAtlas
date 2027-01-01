import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Headphones, LockKeyhole, Play, Sparkles, Square, Unlock } from 'lucide-react';
import { artisticReview, CHORD_QUALITY_NAMES, comparePassages, noteName, randomSeed, revisionIdeas,
  ticksPerBar, togglePassageLock, type ChordQuality, type Composition, type PassageLock,
  type RevisionIdea } from '../../engine';
import { bytesBlob } from '../bridge';
import { Field, Slider } from '../components';
import { errorText, useStudio } from '../context';
import './workshop.css';

type Comparison = Awaited<ReturnType<typeof comparePassages>>;
type Props = {
  score: Composition; sound: Composition; active: boolean; playing: boolean; volume: number;
  pause: () => void; seek: (seconds: number) => void; commit: (score: Composition) => void;
};

export function Workshop({score,sound,active,playing,volume,pause,seek,commit}: Props) {
  const { message, run } = useStudio();
  const bar = ticksPerBar(score.meta.resolved.timeSignature);
  const count = score.totalTicks / bar;
  const review = useMemo(() => artisticReview(sound),[sound]);
  const [first,setFirst] = useState(1);
  const [last,setLast] = useState(4);
  const [track,setTrack] = useState('');
  const [idea,setIdea] = useState<RevisionIdea>('surprise');
  const [curve,setCurve] = useState<[number,number,number]>([.75,1.2,.85]);
  const [root,setRoot] = useState(score.meta.resolved.key.rootPc);
  const [quality,setQuality] = useState<ChordQuality>('min7');
  const [result,setResult] = useState<{base:Composition; key:string; comparison:Comparison}>();
  const [audible,setAudible] = useState(-1);
  const audio = useRef<HTMLAudioElement>(null);
  const key = [first,last,idea,track,...curve,root,quality].join('/');
  const comparison = result?.base === sound && result.key === key ? result.comparison : undefined;
  const lock = { first,last,trackId:track || undefined };
  const locked = score.workshop?.locks.some(l => l.trackId === lock.trackId && l.first === first && l.last === last);
  const valid = first >= 1 && last >= first && last <= count && Number.isInteger(first) && Number.isInteger(last);
  const chosen = score.harmony.filter(h => h.start < last*bar && h.start+h.duration > (first-1)*bar);
  function stop() {
    audio.current?.pause();
    setAudible(-1);
  }
  useEffect(() => {
    const player = audio.current!;
    stop();
    return () => {
      player.pause();
      if (player.src.startsWith('blob:')) URL.revokeObjectURL(player.src);
      player.removeAttribute('src');
    };
  }, [comparison]);
  useEffect(() => { if (!active || playing) stop(); }, [active,playing]);
  useEffect(() => { if (audio.current) audio.current.volume = volume; }, [volume]);
  function choose(a:number,b:number,goal:RevisionIdea = 'surprise') {
    setFirst(a); setLast(Math.min(count,b)); setTrack(''); setIdea(goal);
    seek((a-1)*score.durationSec/count);
  }
  function changeLock(selection: PassageLock) {
    try { commit(togglePassageLock(score,selection)); }
    catch (error) { message(errorText(error),true); }
  }
  function listen() {
    stop();
    pause();
    run('Preparing passage', async (progress,signal) => {
      const comparison = await comparePassages(sound,{...lock,idea,seed:randomSeed(),curve,
        chord:{rootPc:root,quality}}, {progress,signal});
      setResult({base:sound,key,comparison});
    });
  }
  function play(i:number) {
    const player = audio.current!;
    stop();
    if (i===audible || !comparison) return;
    pause();
    if (player.src.startsWith('blob:')) URL.revokeObjectURL(player.src);
    player.src = URL.createObjectURL(bytesBlob(comparison.takes[i]!.wav,'audio/wav'));
    setAudible(i);
    void player.play().catch(e => {
      if (e.name !== 'AbortError') { stop(); message(errorText(e),true); }
    });
  }
  function accept(edited:Composition) {
    // A preview includes the monitor mix. Only copy back the edited notes,
    // harmony and decision record, leaving solo/mute, palette and rights alone.
    stop();
    commit({ ...score, workshop:edited.workshop, harmony:edited.harmony,
      tracks:score.tracks.map((t,i) => ({ ...t,events:edited.tracks[i]!.events })) });
    setResult(undefined);
    message('Passage updated. Undo in the piano roll to restore the previous version.');
  }
  return <details className="panel workshop" onToggle={e => { if (!e.currentTarget.open) stop(); }}>
    <summary>Composition workshop · {count} bars</summary>
    <audio ref={audio} onEnded={stop} />
    <div className="workshop-content">
      <div>
        <div className="eyebrow">Section map</div>
        <div className="workshop-map">
          {score.sections.map(s => <button key={s.id}
            aria-pressed={first===s.startBar+1 && last===s.startBar+s.barCount}
            onClick={() => choose(s.startBar+1,s.startBar+s.barCount)}>
            <strong>{s.label}</strong><span>Bars {s.startBar+1}–{s.startBar+s.barCount}</span>
          </button>)}
        </div>
      </div>
      <div className="workshop-prompt">
        <strong>Listening notes</strong>
        <p>{review.peakBar ? 'Densest section at bar '+review.peakBar+'. ' : ''}
          {review.contourMatch !== null && 'The return at bar '+ review.returnBar +
            ' shares '+Math.round(100*review.contourMatch)+'% of the opening lead’s directions. '}
          Listen for whether the change feels right.</p>
        {review.notes.map((n,i) => <div key={i} className="workshop-advice">
          <button onClick={() => choose(n.first,n.last,n.idea)}>Bars {n.first}–{n.last}</button>
          <span>{n.why}</span></div>)}
      </div>
      <div className="workshop-fields">
        <Field label="From bar"><input type="number" min={1} max={count} value={first || ''}
          onChange={e => setFirst(+e.target.value)} /></Field>
        <Field label="Through bar"><input type="number" min={first} max={count} value={last || ''}
          onChange={e => setLast(+e.target.value)} /></Field>
        <Field label="Part to edit or lock"><select aria-label="Part to edit or lock" value={track} onChange={e => setTrack(e.target.value)}>
          <option value="">All eligible parts</option>
          {score.tracks.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select></Field>
        <button disabled={!valid} onClick={() => changeLock(lock)}>{locked ? <Unlock/> : <LockKeyhole/>}
          {locked ? 'Unlock' : 'Lock passage'}</button>
      </div>
      <div className="workshop-strip">
        <div className="eyebrow">Harmony · select a chord to edit its bar</div>
        <div className="row wrap">{chosen.map((h,i) => {
          const start = Math.max(first,Math.floor(h.start/bar)+1);
          return <button key={i} onClick={() => {
            choose(start,start,'chord'); setRoot(h.chord.rootPc); setQuality(h.chord.quality);
          }}><span>{start}</span> {h.chord.label}</button>;
        })}</div>
      </div>
      <details>
        <summary>Entrances and exits · {score.workshop?.locks.length ?? 0} locks</summary>
        <p>Select a part and range to introduce a rest or shape its dynamics. Locks protect workshop edits.
          A new generation or whole-score variation starts a separate take.</p>
        {score.tracks.map(t => <button className="workshop-lane" key={t.id} aria-pressed={track===t.id}
          onClick={() => {setTrack(t.id);setIdea('rest');}}>
          {t.name}<span aria-hidden="true">
            {Array.from({length:count},(_,b) => <i key={b} className={
              t.events.some(e => e.start<(b+1)*bar && e.start+e.duration>b*bar) ? 'on' : ''} />)}
          </span>
        </button>)}
        <div className="row wrap">{score.workshop?.locks.map((l,i) =>
          <button key={i} onClick={() => changeLock(l)}><Unlock/>Unlock {score.tracks.find(t=>t.id===l.trackId)?.name ?? 'all'} · {l.first}–{l.last}</button>)}</div>
      </details>
      <div className="workshop-actions">
        <Field label="Revision"><select aria-label="Revision" value={idea} onChange={e => {
          setIdea(e.target.value as RevisionIdea);
          if (e.target.value==='chord') setTrack('');
          if (e.target.value==='ending') {setFirst(count-3);setLast(count);setTrack('');}
        }}>{Object.entries(revisionIdeas).map(([id,text])=><option key={id} value={id}>{text}</option>)}</select></Field>
        <button className="primary" disabled={!valid || last-first>=16 || (idea==='chord' && !!track)} onClick={listen}>
          {idea==='surprise'?<Sparkles/>:<Headphones/>}Compare takes
        </button>
      </div>
      {idea==='chord' && <div className="grid two">
        <Field label="Chord root"><select value={root} onChange={e=>setRoot(+e.target.value)}>
          {Array.from({length:12},(_,i)=><option key={i} value={i}>{noteName(i)}</option>)}</select></Field>
        <Field label="Chord quality"><select value={quality} onChange={e=>setQuality(e.target.value as ChordQuality)}>
          {CHORD_QUALITY_NAMES.map(q=><option key={q}>{q}</option>)}</select></Field>
      </div>}
      {idea==='intensity' && <div className="workshop-curve">
        <svg aria-label="Dynamic curve" viewBox="0 0 170 58">
          <polyline points={curve.map((n,i)=>(5+i*80)+','+(56-n*26)).join(' ')} fill="none" stroke="currentColor" strokeWidth="3" />
        </svg>
        {['Start','Middle','End'].map((label,i)=><Slider key={i} label={label+' level'} value={curve[i]!}
          min={.1} max={2} on={n=>{const next=curve.slice() as typeof curve;next[i]=n;setCurve(next);}}/>)}
      </div>}
      <p>{!valid || last-first>=16 ? 'Choose 1–16 bars within the score to compare.' :
        idea==='space' ? 'Soften backing notes in proportion to their overlap with audible leads and responses.' :
        idea==='fill' ? 'Choose a kit with a non-cymbal hit in the last beat. Compare two, three or four rising strokes.' :
        idea==='phrasing' ? 'Move the strongest accent earlier or later in each bar. Lead and counter parts keep their pitches and attack times.' :
        idea==='chord' ? 'Choose all eligible parts. Replace harmony across the selected bars, keeping both melodies and held notes.' :
        'Hear the original and up to three variations. Muted parts and notes crossing the selection stay intact.'}</p>
      {comparison && <div className="workshop-results">
        <strong>Audition bars {comparison.region.first}–{comparison.region.last} · {comparison.target.toFixed(1)} LUFS</strong>
        <p>Includes neighboring bars where available. Each preview starts fresh and fades at the cut.</p>
        {comparison.takes.map((t,i)=><div className="workshop-take" key={i}>
          <button onClick={()=>play(i)}>{audible===i?<Square/>:<Play/>}{i?'Take '+i:'Original'}</button>
          <div>{i?t.score.workshop!.decisions.slice(-1)[0]!.split(' · ')[0]:'Current passage'}
            {i>0 && comparison.suggested===i && <strong> · Fewer prompts</strong>}
            <small>{t.matched?'':'Unmatched level · '}{t.ideas.length} writing prompts · {t.flags.map(f=>f.kind+' at bar '+f.bar).join(', ') || 'No audio warnings'}</small>
          </div>
          {i>0 && <button aria-label={'Keep take '+i} onClick={()=>accept(t.score)}>Keep <ArrowRight/></button>}
        </div>)}
        <button onClick={()=>setResult(undefined)}>Keep original</button>
      </div>}
      {!!score.workshop?.decisions.length && <details><summary>Decision history</summary>
        <ol>{score.workshop.decisions.map((d,i)=><li key={i}>{d}</li>)}</ol></details>}
    </div>
  </details>;
}
