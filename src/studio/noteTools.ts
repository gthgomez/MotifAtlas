import { useCallback, useEffect, useRef, useState } from 'react';
import { getInstrumentBuilder, type Composition, type NoteEvent, type Track, type VoiceFn } from '../engine';
import { getPlayer } from './bridge';
import { errorText, useStudio } from './context';

/** Imported chord rows can be unordered, with intentional gaps. */
export function soundingChord(score: Composition, tick: number) {
  return score.harmony.find((h) => tick >= h.start && tick < h.start + h.duration)?.chord;
}

/** Search from the selection, then wrap. Prefer a playable gap to tiny
 * articulation gaps. Imported scores may store events out of time order. */
export function suggestNote(score: Composition, track: Track, after = 0): NoteEvent | undefined {
  const from = track.events[after];
  const pitch = from?.pitch ?? 60;
  const origin = from ? from.start + from.duration : 0;
  const mono = ['lead', 'counter', 'bass'].includes(track.role);
  const events = track.events.filter((e) => mono || e.pitch === pitch).sort((a, b) => a.start - b.start);
  const gaps: { start: number; length: number }[] = [];
  const add = (start: number, end: number) => {
    if (start < score.loop.endTick && end > score.loop.endTick) {
      add(start, score.loop.endTick);
      add(score.loop.endTick, end);
    } else if (end > start) gaps.push({ start, length: end - start });
  };
  let start = 0;
  for (const e of events) {
    add(start, e.start);
    start = Math.max(start, e.start + e.duration);
  }
  add(start, score.totalTicks);
  if (!gaps.length) return undefined;
  const playable = gaps.filter((g) => g.length >= score.ppq / 4);
  const gap =
    playable.find((g) => g.start >= origin) ??
    playable[0] ??
    gaps.reduce((a, b) => (a.length >= b.length ? a : b));
  return {
    id: '',
    pitch,
    velocity: from?.velocity ?? 85,
    start: gap.start,
    duration: Math.min(score.ppq / 2, gap.length),
    articulation: 'normal',
  };
}

type Audition = Pick<NoteEvent, 'start' | 'pitch' | 'duration' | 'velocity' | 'articulation'>;
/** One note or a short monophonic phrase. Use the same instrument,
 * monitor, audio clock and cleanup for both previews. */
export function useNoteVoice(active: boolean, instrument: string, score: Composition) {
  const { message } = useStudio();
  const [playing, setPlaying] = useState(false);
  const ticket = useRef(0);
  const live = useRef<{ node: GainNode; voice: VoiceFn; timer: number }>();
  const stop = useCallback(() => {
    ticket.current++;
    setPlaying(false);
    const previous = live.current;
    if (!previous) return;
    live.current = undefined;
    clearTimeout(previous.timer);
    const t = previous.node.context.currentTime;
    previous.node.gain.setTargetAtTime(0, t, 0.004);
    window.setTimeout(() => {
      previous.voice.dispose?.();
      previous.node.disconnect();
    }, 32);
  }, []);
  useEffect(() => {
    const pause = () => {
      if (document.hidden) stop();
    };
    document.addEventListener('visibilitychange', pause);
    return () => {
      document.removeEventListener('visibilitychange', pause);
      stop();
    };
  }, [stop, active, instrument, score]);
  const play = async (selection: Audition | Audition[]) => {
    try {
      stop();
      const id = ticket.current;
      const engine = getPlayer().engine;
      const ctx = engine.ensureContext();
      await engine.resume();
      if (ticket.current !== id || document.hidden || !active) return;
      const tempo = score.meta.resolved.tempo;
      const phrase = Array.isArray(selection);
      const notes = phrase ? selection : [selection];
      const tick = 60 / (score.ppq * tempo);
      const node = ctx.createGain();
      node.gain.value = 0.42;
      const voice = getInstrumentBuilder(instrument)(ctx, node, tempo);
      node.connect(engine.requireGraph().master);
      const at = ctx.currentTime + 0.01;
      const preview = { node, voice, timer: 0 };
      live.current = preview;
      let end = 0;
      for (const note of notes) {
        const offset = phrase ? note.start * tick : 0;
        const seconds = phrase ? note.duration * tick : Math.max(0.055, Math.min(2, note.duration * tick));
        voice(at + offset, note.pitch, note.velocity, seconds, note.articulation);
        end = Math.max(end, offset + seconds);
      }
      setPlaying(true);
      preview.timer = window.setTimeout(stop, (end + 0.75) * 1000);
    } catch (error) {
      stop();
      message(errorText(error), true);
    }
  };
  return { play, stop, playing };
}
