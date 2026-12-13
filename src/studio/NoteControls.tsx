import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  chordPitchClasses,
  getInstrument,
  midiName,
  PERCUSSION_DRUM_IDS,
  type Composition,
  type NoteEvent,
  type Track,
} from '../engine';
import { Field } from './components';
import { soundingChord } from './noteTools';

const drums = Object.entries(PERCUSSION_DRUM_IDS).map(([name, pitch]) => ({
  pitch,
  label: name[0]!.toUpperCase() + name.slice(1).replace('-', ' '),
}));
const drumPitches = drums.map(({ pitch }) => pitch);
const column = [1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13];

export const isKit = (instrument: string) =>
  instrument !== 'timpani' && getInstrument(instrument).family === 'percussion';

export const soundName = (instrument: string, pitch: number) =>
  isKit(instrument) ? (drums.find((d) => d.pitch === pitch)?.label ?? 'Tick') : midiName(pitch);

type Controls = {
  note: NoteEvent;
  score: Composition;
  set: (note: NoteEvent) => void;
};

export function NoteKeys({ note, score, instrument, set }: Controls & { instrument: string }) {
  const kit = isKit(instrument);
  const focusAfter = useRef<number>();
  const group = useRef<HTMLDivElement>(null);
  const pitch = Number.isInteger(note.pitch) && note.pitch >= 0 && note.pitch <= 127 ? note.pitch : 60;
  const first = Math.floor(pitch / 12) * 12;
  const pitches = kit ? drumPitches : Array.from({ length: Math.min(12, 128 - first) }, (_, i) => first + i);
  const selected = pitches.includes(note.pitch) ? note.pitch : pitches[0]!;
  const chord = soundingChord(score, note.start);
  const tones = chord ? chordPitchClasses(chord.rootPc, chord.quality) : [];
  useLayoutEffect(() => {
    if (focusAfter.current === undefined) return;
    group.current?.querySelector<HTMLButtonElement>('[data-pitch="' + focusAfter.current + '"]')?.focus();
    focusAfter.current = undefined;
  }, [note]);
  const play = (pitch: number) => set({ ...note, pitch });
  const move = (event: KeyboardEvent) => {
    const step = ['ArrowRight', 'ArrowUp'].includes(event.key)
      ? 1
      : ['ArrowLeft', 'ArrowDown'].includes(event.key)
        ? -1
        : 0;
    if (!step) return;
    event.preventDefault();
    const next = kit ? pitches[pitches.indexOf(selected) + step] : selected + step;
    if (next === undefined || next < 0 || next > 127) return;
    focusAfter.current = next;
    play(next);
  };
  return (
    <div className="play-keys">
      <div className="row wrap tight">
        <small className="grow">
          {kit ? (
            'Play a drum to choose a hit'
          ) : (
            <>
              Play a key to change pitch
              {chord && (
                <>
                  {' '}
                  · <span className="chord-dot">●</span> {chord.label} chord tones
                </>
              )}
            </>
          )}
        </small>
        {!kit && (
          <div className="row tight octaves">
            <button
              type="button"
              className="icon"
              aria-label="One octave lower"
              disabled={pitch < 12}
              onClick={() => play(pitch - 12)}
            >
              <ChevronLeft />
            </button>
            <small>Octave {Math.floor(pitch / 12) - 1}</small>
            <button
              type="button"
              className="icon"
              aria-label="One octave higher"
              disabled={pitch > 115}
              onClick={() => play(pitch + 12)}
            >
              <ChevronRight />
            </button>
          </div>
        )}
      </div>
      <div
        ref={group}
        role="radiogroup"
        aria-label={kit ? 'Drum pads' : 'Pitch keys'}
        onKeyDown={move}
        className={kit ? 'drum-pads' : 'piano-keys'}
      >
        {pitches.map((p) => {
          const label = soundName(instrument, p);
          const inChord = !kit && tones.includes(p % 12);
          return (
            <button
              type="button"
              role="radio"
              key={p}
              data-pitch={p}
              aria-label={label + (inChord ? ' · chord tone' : '')}
              tabIndex={selected === p ? 0 : -1}
              aria-checked={note.pitch === p}
              className={kit ? 'pad' : label.includes('#') ? 'sharp' : 'natural'}
              style={kit ? undefined : { gridColumn: column[p % 12] + ' / span 2' }}
              onClick={() => play(p)}
            >
              {inChord && <span aria-hidden="true">●</span>}
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Keep a custom value verbatim until the user asks to move it. Rounding
// a generated onset or sustain to the nearest grid point can change a fill
// or create an overlap on an edit that only changes the pitch.
const fractions = ['', '¼', '½', '¾'];
const durations = [
  [0.25, '¼ beat'],
  [1 / 3, '⅓ beat'],
  [0.5, '½ beat'],
  [2 / 3, '⅔ beat'],
  [0.75, '¾ beat'],
  [1, '1 beat'],
  [1.5, '1½ beats'],
  [2, '2 beats'],
  [3, '3 beats'],
  [4, '4 beats'],
  [6, '6 beats'],
  [8, '8 beats'],
] as const;

export function TimingFields({ score, track, note, index, set }: Controls & { track: Track; index: number }) {
  const width = score.meta.resolved.timeSignature.beats * score.ppq;
  const nBars = Math.ceil(score.totalTicks / width);
  const bar = Math.max(0, Math.min(nBars - 1, Math.floor(note.start / width)));
  const position = note.start - bar * width;
  const unit = score.ppq / 4;
  const mono = ['lead', 'counter', 'bass'].includes(track.role);
  // Minimize over musical time without reordering imported events. Index
  // still identifies the original event for edit, undo and native export.
  const boundary = note.start < score.loop.endTick ? score.loop.endTick : score.totalTicks;
  const room =
    track.events.reduce((limit, n, i) => {
      if (i === index || n.start + n.duration <= note.start || (!mono && n.pitch !== note.pitch)) return limit;
      return Math.min(limit, n.start);
    }, boundary) - note.start;
  const common = durations.some(([beats]) => note.duration === Math.round(beats * score.ppq));
  const decimal = (n: number) => Number((n / score.ppq).toFixed(3));
  return (
    <>
      <div className="grid four">
        <Field label="Bar">
          <select
            aria-label="Bar"
            value={bar}
            onChange={(e) => set({ ...note, start: Number(e.target.value) * width + position })}
          >
            {Array.from({ length: nBars }, (_, i) => (
              <option key={i} value={i}>
                {i + 1}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Beat in bar">
          <select
            aria-label="Beat in bar"
            value={position}
            onChange={(e) => set({ ...note, start: bar * width + Number(e.target.value) })}
          >
            {(position % unit !== 0 || position < 0 || position >= width) && (
              <option value={position}>{decimal(position + score.ppq)} · custom</option>
            )}
            {Array.from({ length: width / unit }, (_, i) => (
              <option key={i} value={i * unit}>
                {Math.floor(i / 4) + 1}
                {fractions[i % 4]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Note duration">
          <select
            aria-label="Note duration"
            value={note.duration}
            onChange={(e) => set({ ...note, duration: e.target.value === 'fit' ? room : Number(e.target.value) })}
          >
            {!common && <option value={note.duration}>{decimal(note.duration)} beats</option>}
            {room > 0 && <option value="fit">Fill available gap</option>}
            {durations.map(([beats, name]) => (
              <option key={name} value={Math.round(beats * score.ppq)}>
                {name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Velocity">
          <input
            type="number"
            aria-label="Velocity"
            title="1 is soft and 127 is loud"
            min={1}
            max={127}
            required
            value={note.velocity}
            onChange={(e) => set({ ...note, velocity: Number(e.target.value) })}
          />
        </Field>
      </div>
      <details className="exact-note">
        <summary>Exact MIDI values</summary>
        <div className="grid three">
          {(
            [
              ['pitch', 'Pitch (MIDI)'],
              ['start', 'Start tick'],
              ['duration', 'Length in ticks'],
            ] as const
          ).map(([key, label]) => (
            <Field label={label} key={key}>
              <input
                aria-label={label}
                type="number"
                required
                min={key === 'duration' ? 1 : 0}
                max={key === 'pitch' ? 127 : key === 'start' ? score.totalTicks - 1 : score.totalTicks}
                value={note[key]}
                onChange={(e) => set({ ...note, [key]: Number(e.target.value) })}
              />
            </Field>
          ))}
        </div>
      </details>
    </>
  );
}
