import { memo, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { ChevronLeft, ChevronRight, Minus, Plus, Redo2, Trash2, Undo2, Volume2, X } from 'lucide-react';
import { editNote, getInstrument, INSTRUMENT_IDS, type Composition, type Track, type NoteEvent } from '../engine';
import { soundingChord, suggestNote, useNoteVoice } from './noteTools';
import { NoteKeys, soundName, TimingFields } from './NoteControls';
import { errorText, useStudio } from './context';
export type Mix = Record<string, { volume: number; muted: boolean; solo: boolean; instrumentId?: string }>;
export function initMix(score: Composition): Mix {
  return Object.fromEntries(score.tracks.map((t) => [t.id, { volume: t.volume, muted: false, solo: false }]));
}
function bounds(t: Track) {
  let lo = 128,
    hi = 0;
  for (const note of t.events) {
    lo = Math.min(lo, note.pitch);
    hi = Math.max(hi, note.pitch);
  }
  return { lo, hi, scale: 34 / Math.max(12, hi - lo) };
}
const Roll = memo(function Roll({ track, ticks, index }: { track: Track; ticks: number; index?: number }) {
  const { hi, scale } = bounds(track);
  const path = track.events
    .map(
      (e) =>
        'M' +
        ((e.start / ticks) * 2000).toFixed(1) +
        ' ' +
        (10 + (hi - e.pitch) * scale).toFixed(1) +
        'h' +
        Math.max(2, (e.duration / ticks) * 2000 - 1).toFixed(1)
    )
    .join('');
  const selected = index === undefined ? undefined : track.events[index];
  return (
    <svg viewBox="0 0 2000 56" aria-hidden="true" preserveAspectRatio="none">
      <path stroke="currentColor" strokeWidth="4" strokeLinecap="round" d={path} />
      {selected && (
        <path
          stroke="var(--ink)"
          strokeLinecap="round"
          strokeWidth="6"
          vectorEffect="non-scaling-stroke"
          d={
            'M' +
            (selected.start / ticks) * 2000 +
            ' ' +
            (10 + (hi - selected.pitch) * scale) +
            'h' +
            Math.max(2, (selected.duration / ticks) * 2000 - 1)
          }
        />
      )}
    </svg>
  );
});
function canHear(note: NoteEvent) {
  return (
    [note.pitch, note.velocity, note.duration].every(Number.isInteger) &&
    note.pitch >= 0 &&
    note.pitch <= 127 &&
    note.velocity >= 1 &&
    note.velocity <= 127 &&
    note.duration > 0
  );
}

type Selection = [trackId: string, index: number, suggestion?: NoteEvent];
function NoteEditor({
  score,
  chosen,
  choose,
  change,
  instrument,
  active,
}: {
  score: Composition;
  chosen: Selection;
  choose: (v?: Selection) => void;
  change: (next: Composition) => void;
  instrument: string;
  active: boolean;
}) {
  const { message } = useStudio();
  const track = score.tracks.find((t) => t.id === chosen[0])!;
  const index = Math.min(chosen[1], track.events.length);
  const note = track.events[index];
  const [current, setCurrent] = useState<NoteEvent>(note ?? chosen[2] ?? suggestNote(score, track)!);
  const { play: listen } = useNoteVoice(active, instrument, score);
  const beats = score.meta.resolved.timeSignature.beats;
  const beat = current.start / score.ppq;
  const valid = canHear(current);
  const add = () => {
    const suggestion = suggestNote(score, track, index);
    if (!suggestion) {
      message('There is no room on this line. Shorten a note or remove one first.', true);
      return;
    }
    choose([track.id, track.events.length, suggestion]);
  };
  const form = useRef<HTMLFormElement>(null);
  useLayoutEffect(() => {
    form.current?.focus();
  }, []);
  const submit = (remove = false) => {
    try {
      const { start, duration, pitch, velocity, articulation } = current;
      const next = editNote(
        score,
        track.id,
        index,
        remove ? null : { start, duration, pitch, velocity, articulation }
      );
      change(next);
      choose();
      message(remove ? 'Note removed' : 'Note saved');
    } catch (e) {
      message(errorText(e), true);
    }
  };
  return (
    <form
      ref={form}
      className="note-editor"
      tabIndex={-1}
      aria-labelledby="note-title"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          choose();
        }
      }}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="row wrap">
        <h3 id="note-title" className="grow">
          {track.name} ·{' '}
          {note
            ? (valid ? soundName(instrument, current.pitch) : 'Pitch') +
              ' · ' +
              (index + 1) +
              ' / ' +
              track.events.length
            : 'New note' + (valid ? ' · ' + soundName(instrument, current.pitch) : '')}
        </h3>
        <button
          type="button"
          onClick={() => void listen(current)}
          disabled={!valid}
          title={'Audition ' + getInstrument(instrument).name + ' for up to two seconds'}
        >
          <Volume2 />
          Hear note
        </button>
        <div className="row tight">
          <button
            type="button"
            className="icon"
            disabled={!index}
            aria-label="Previous note"
            onClick={() => choose([track.id, index - 1])}
          >
            <ChevronLeft />
          </button>
          <button
            type="button"
            className="icon"
            disabled={index >= track.events.length - 1}
            aria-label="Next note"
            onClick={() => choose([track.id, index + 1])}
          >
            <ChevronRight />
          </button>
        </div>
        <button type="button" disabled={!note} onClick={add}>
          <Plus />
          Add note
        </button>
        <button type="button" className="icon" aria-label="Close note editor" onClick={() => choose()}>
          <X />
        </button>
      </div>
      <NoteKeys
        note={current}
        score={score}
        instrument={instrument}
        set={(next) => {
          setCurrent(next);
          if (canHear(next)) void listen(next);
        }}
      />
      <TimingFields note={current} score={score} index={index} track={track} set={setCurrent} />
      <div className="row wrap">
        <small className="grow">
          Bar {Math.floor(beat / beats) + 1} · Beat {Number(((beat % beats) + 1).toFixed(2))} · {score.ppq} ticks
          per beat
        </small>
        <select
          className="inline-select"
          aria-label="Articulation"
          value={current.articulation}
          onChange={(e) => setCurrent({ ...current, articulation: e.target.value as NoteEvent['articulation'] })}
        >
          {['normal', 'accent', 'legato', 'staccato', 'tenuto'].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        {note && (
          <button
            type="button"
            className="icon"
            title="Delete note"
            aria-label="Delete note"
            onClick={() => submit(true)}
          >
            <Trash2 />
          </button>
        )}
        <button className="primary">Apply note</button>
      </div>
    </form>
  );
}
export function PianoRoll({
  score,
  sound,
  mix,
  tick,
  update,
  seek,
  change,
  undo,
  redo,
  active,
}: {
  active: boolean;
  score: Composition;
  sound: Composition;
  mix: Mix;
  tick: number;
  update: (mix: Mix) => void;
  seek: (tick: number) => void;
  change: (s: Composition) => void;
  undo?: (() => void) | undefined;
  redo?: (() => void) | undefined;
}) {
  const [chosen, setChosen] = useState<Selection>();
  const returnTo = useRef<HTMLElement | null>(null);
  const choose = (value?: Selection) => {
    const active = document.activeElement;
    if (value && active instanceof HTMLElement && active.closest('.roll-wrap')) returnTo.current = active;
    if (!value && active?.closest('.note-editor')) returnTo.current?.focus();
    setChosen(value);
  };
  const [zoom, setZoom] = useState(1);
  const beats = score.meta.resolved.timeSignature.beats;
  const bars = score.totalTicks / score.ppq / beats;
  const set = (t: Track, patch: Partial<Mix[string]>) => update({ ...mix, [t.id]: { ...mix[t.id]!, ...patch } });
  const hit = (e: MouseEvent<HTMLButtonElement>, t: Track) => {
    if (!e.detail) {
      choose([t.id, 0]);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect(),
      at = ((e.clientX - rect.x) / rect.width) * score.totalTicks;
    const { hi, scale } = bounds(t);
    const pitch = hi - (((e.clientY - rect.y) * 56) / rect.height - 10) / scale;
    let best = Infinity,
      index = 0;
    t.events.forEach((n, i) => {
      const delta =
        (Math.max(0, n.start - at, at - n.start - n.duration) * rect.width) / score.totalTicks +
        Math.abs(n.pitch - pitch) * scale;
      if (delta < best) {
        best = delta;
        index = i;
      }
    });
    choose([t.id, index]);
  };
  const step = Math.max(1, Math.ceil(bars / 12 / zoom));
  const chord = soundingChord(score, tick)?.label;
  return (
    <>
      <div className="row timeline-heading wrap">
        <h2>Composition</h2>
        <small className="grow">
          {score.tracks.length} tracks · {bars} bars{chord ? ' · Chord ' + chord : ''}
        </small>
        <div className="row tight">
          <button
            className="plain icon"
            disabled={!undo}
            title="Undo note edit"
            aria-label="Undo note edit"
            onClick={() => {
              choose(undefined);
              undo?.();
            }}
          >
            <Undo2 />
          </button>
          <button
            className="plain icon"
            disabled={!redo}
            title="Redo note edit"
            aria-label="Redo note edit"
            onClick={() => {
              choose(undefined);
              redo?.();
            }}
          >
            <Redo2 />
          </button>
          <span className="divider" />
          <button
            className="plain icon"
            title="Zoom out"
            aria-label="Zoom out"
            disabled={zoom === 1}
            onClick={() => setZoom(zoom / 2)}
          >
            <Minus />
          </button>
          <small>{zoom}×</small>
          <button
            className="plain icon"
            title="Zoom in"
            aria-label="Zoom in"
            disabled={zoom === 8}
            onClick={() => setZoom(zoom * 2)}
          >
            <Plus />
          </button>
        </div>
      </div>
      <div className="roll-wrap" role="region" tabIndex={0} aria-label="Sequencer and mixer">
        <div className="roll" style={{ '--zoom': zoom, '--bar': 100 / bars + '%' } as CSSProperties}>
          <div className="track-label label-top">Track &amp; instrument</div>
          <div className="ruler">
            <button
              aria-label="Jump to bar"
              className="bar-line"
              onClick={(e) => {
                const box = e.currentTarget.getBoundingClientRect();
                seek(e.detail ? ((e.clientX - box.x) / box.width) * score.totalTicks : 0);
              }}
            >
              {Array.from({ length: Math.ceil(bars / step) }, (_, i) => (
                <span style={{ left: (100 * i * step) / bars + '%' }} key={i}>
                  {1 + i * step}
                </span>
              ))}
            </button>
            <div className="sections">
              {score.sections.map((s) => (
                <button
                  key={s.id}
                  className={'section sec-' + s.kind}
                  title={s.label + ' · ' + s.barCount + ' bars'}
                  style={{ width: (100 * s.barCount) / bars + '%' }}
                  onClick={() => seek(s.startBar * beats * score.ppq)}
                >
                  {s.kind === 'A2' ? 'A′' : s.kind}
                </button>
              ))}
            </div>
          </div>
          {score.tracks.map((track, i) => {
            const m = mix[track.id]!,
              audible = sound.tracks[i]!,
              selected = chosen?.[0] === track.id;
            return (
              <div className={'lane role-' + track.role + (selected ? ' selected' : '')} key={track.id}>
                <div className="track-label">
                  <div className="row tight">
                    <button
                      className="plain track-name"
                      aria-pressed={selected}
                      onClick={() => choose(selected ? undefined : [track.id, 0])}
                    >
                      <i />
                      {track.name}
                    </button>
                    <input
                      aria-label={track.name + ' volume'}
                      type="range"
                      min="0"
                      max="1"
                      step=".01"
                      value={m.volume}
                      onChange={(e) => set(track, { volume: +e.target.value })}
                    />
                    <button
                      aria-label={'Mute ' + track.name}
                      aria-pressed={m.muted}
                      onClick={() => set(track, { muted: !m.muted })}
                    >
                      M
                    </button>
                    <button
                      aria-label={'Solo ' + track.name}
                      aria-pressed={m.solo}
                      onClick={() => set(track, { solo: !m.solo })}
                    >
                      S
                    </button>
                  </div>
                  <select
                    aria-label={'Instrument for ' + track.name}
                    value={audible.instrumentId}
                    onChange={(e) => set(track, { instrumentId: e.target.value })}
                  >
                    {INSTRUMENT_IDS.map((id) => (
                      <option key={id} value={id}>
                        {getInstrument(id).name}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  className="notes"
                  aria-label={'Edit ' + track.name + ' notes'}
                  onClick={(e) => hit(e, track)}
                  style={{ opacity: audible.volume > 0 ? 1 : 0.25 }}
                >
                  <Roll track={track} ticks={score.totalTicks} index={selected ? chosen[1] : undefined} />
                </button>
              </div>
            );
          })}
          <div className="cursor-container">
            <div className="needle" style={{ left: (100 * tick) / score.totalTicks + '%' }} />
          </div>
        </div>
      </div>
      {chosen ? (
        <NoteEditor
          key={chosen.slice(0, 2).join('-')}
          active={active}
          instrument={sound.tracks.find((t) => t.id === chosen[0])!.instrumentId}
          score={score}
          chosen={chosen}
          choose={choose}
          change={change}
        />
      ) : (
        <div className="hint">Select a note to edit it. Use M to mute a track or S to hear it alone.</div>
      )}
    </>
  );
}
