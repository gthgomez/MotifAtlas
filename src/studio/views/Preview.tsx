import { memo, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { Download, Pause, Play, Repeat2, Square, Volume2 } from 'lucide-react';
import { type AudioStats, type RenderedAudio } from '../../engine';
import { slug } from '../bridge';
import { SelectTarget } from '../components';
import { errorText, sendBytes, useStudio, type Draft } from '../context';
import { checkDelivery, encodeDelivery, frames, type Target } from '../library/render';
import { cleared } from '../library/model';

function peaks(channel: Float32Array, columns: number) {
  const step = channel.length / columns;
  let lines = '';
  for (let i = 0; i < columns; i++) {
    let min = 0,
      max = 0;
    for (let j = Math.floor(i * step); j < Math.ceil((i + 1) * step) && j < channel.length; j++) {
      const x = channel[j]!;
      min = Math.min(min, x);
      max = Math.max(max, x);
    }
    lines += 'M' + i + ' ' + (50 - max * 48).toFixed(2) + 'V' + (50 - min * 48).toFixed(2);
  }
  return lines;
}
const Plot = memo(function Plot({ channel }: { channel: Float32Array }) {
  const path = useMemo(() => peaks(channel, 1200), [channel]);
  return (
    <svg aria-hidden="true" viewBox="0 0 1200 100" preserveAspectRatio="none">
      <path stroke="currentColor" strokeOpacity=".4" d="M0 50H1200" />
      <path stroke="currentColor" strokeWidth="1.2" d={path} />
    </svg>
  );
});
export function Waveform({
  pcm,
  start,
  end,
  position = 0,
  select,
}: {
  pcm: RenderedAudio;
  start?: number;
  end?: number;
  position?: number;
  select?: (a: number, b: number) => void;
}) {
  const length = frames(pcm);
  const anchor = useRef<number>();
  const [drag, setDrag] = useState<[number, number]>();
  const locate = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return Math.round(length * Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)));
  };
  const left = drag?.[0] ?? start ?? 0,
    right = drag?.[1] ?? end ?? length;
  return (
    <div
      className={'waveform' + (select ? ' interactive' : '')}
      role="img"
      aria-label={'Waveform · ' + length + ' frames · ' + pcm.channels.length + ' channels'}
      onPointerDown={(e) => {
        if (!select) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        anchor.current = locate(e);
      }}
      onPointerMove={(e) => {
        if (anchor.current !== undefined)
          setDrag([Math.min(anchor.current, locate(e)), Math.max(anchor.current, locate(e))]);
      }}
      onPointerUp={(e) => {
        if (select && anchor.current !== undefined && locate(e) !== anchor.current)
          select(Math.min(anchor.current, locate(e)), Math.max(anchor.current, locate(e)));
        anchor.current = undefined;
        setDrag(undefined);
      }}
      onPointerCancel={() => {
        anchor.current = undefined;
        setDrag(undefined);
      }}
    >
      {pcm.channels.map((channel, i) => (
        <Plot key={i} channel={channel} />
      ))}
      {select ? (
        <>
          <div className="cut" style={{ width: (left / length) * 100 + '%' }} />
          <div className="cut right" style={{ width: (1 - right / length) * 100 + '%' }} />
        </>
      ) : (
        <div className="needle" style={{ left: position * 100 + '%' }} />
      )}
    </div>
  );
}
type Playing = { node: AudioBufferSourceNode; gain: GainNode; ctx: AudioContext; start: number };
export function Preview({
  pcm,
  active,
  loop = false,
  label = 'Preview',
  autoPlayIn,
}: {
  pcm: RenderedAudio;
  active: boolean;
  loop?: boolean;
  label?: string;
  autoPlayIn?: AudioContext;
}) {
  const { message } = useStudio();
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [vol, setVolume] = useState(0.8);
  const [repeat, setRepeat] = useState(loop);
  const live = useRef<Playing>();
  const ctx = useRef<AudioContext>();
  const epoch = useRef(0);
  const duration = frames(pcm) / pcm.sampleRate;
  const stop = useCallback((hold = false) => {
    const run = live.current;
    epoch.current++;
    let pos = 0;
    if (run) {
      const now = run.ctx.currentTime;
      if (hold)
        pos = run.node.loop
          ? (now - run.start) % run.node.buffer!.duration
          : Math.min(now - run.start, run.node.buffer!.duration);
      run.node.onended = null;
      run.gain.gain.cancelScheduledValues(now);
      run.gain.gain.setTargetAtTime(0, now, 0.004);
      run.node.stop(now + 0.025);
      live.current = undefined;
    }
    setPlaying(false);
    setAt(Math.max(0, pos));
  }, []);
  useEffect(() => {
    setRepeat(loop);
  }, [loop]);
  useEffect(() => {
    const pause = () => {
      if (document.hidden) stop(true);
    };
    document.addEventListener('visibilitychange', pause);
    return () => {
      document.removeEventListener('visibilitychange', pause);
      stop();
    };
  }, [active, pcm, stop]);
  useEffect(
    () => () => {
      void ctx.current?.close();
    },
    []
  );
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      const s = live.current;
      if (s) {
        const now = s.ctx.currentTime - s.start;
        setAt(s.node.loop ? now % duration : Math.min(duration, now));
      }
    }, 40);
    return () => clearInterval(timer);
  }, [playing, duration]);
  const start = async (offset = at) => {
    try {
      stop();
      const ticket = epoch.current;
      const context = autoPlayIn ?? (ctx.current ??= new AudioContext());
      await context.resume();
      if (ticket !== epoch.current || !active || document.hidden) return;
      const node = context.createBufferSource();
      const buffer = context.createBuffer(pcm.channels.length, frames(pcm), pcm.sampleRate);
      pcm.channels.forEach((c, i) => buffer.getChannelData(i).set(c));
      node.buffer = buffer;
      node.loop = repeat;
      const gain = context.createGain();
      gain.gain.value = vol;
      node.connect(gain);
      gain.connect(context.destination);
      const from = offset >= duration ? 0 : offset;
      live.current = { node, gain, ctx: context, start: context.currentTime - from };
      node.onended = () => {
        if (live.current?.node === node) {
          live.current = undefined;
          setPlaying(false);
          setAt(0);
        }
      };
      node.start(0, from);
      setPlaying(true);
    } catch (e) {
      stop();
      message(errorText(e), true);
    }
  };
  // A library row is mounted in response to the Listen button after
  // processing. Reuse the context resumed by that same user gesture.
  useEffect(() => {
    if (autoPlayIn && active && !document.hidden) void start(0);
  }, [autoPlayIn, pcm, active]);
  return (
    <div className="preview">
      <Waveform pcm={pcm} position={at / duration} />
      <div className="row playback">
        <div className="row tight">
          <button
            className="play"
            aria-label={playing ? 'Pause preview' : label}
            onClick={() => (playing ? stop(true) : void start())}
          >
            {playing ? <Pause /> : <Play />}
          </button>
          <button className="plain icon" aria-label="Stop preview" onClick={() => stop()}>
            <Square />
          </button>
          <button
            className="plain icon"
            title="Repeat preview"
            aria-label="Repeat preview"
            aria-pressed={repeat}
            onClick={() => {
              if (live.current) live.current.node.loop = !repeat;
              setRepeat(!repeat);
            }}
          >
            <Repeat2 />
          </button>
        </div>
        <div className="row grow scrub">
          <time>{at.toFixed(2)}</time>
          <input
            type="range"
            min="0"
            max={duration}
            step="any"
            aria-label="Seek preview"
            value={at}
            onChange={(e) => (playing ? void start(+e.target.value) : setAt(+e.target.value))}
          />
          <time>{duration.toFixed(2)} s</time>
        </div>
        <div className="row monitor">
          <Volume2 />
          <input
            aria-label="Preview volume"
            type="range"
            min="0"
            max="1"
            step=".01"
            value={vol}
            onChange={(e) => {
              const val = +e.target.value;
              setVolume(val);
              if (live.current) live.current.gain.gain.setTargetAtTime(val, live.current.ctx.currentTime, 0.015);
            }}
          />
        </div>
      </div>
    </div>
  );
}
const fmt = (n: number | null) => (n === null ? '—' : n.toFixed(1));
export function Meters({ stats: s }: { stats: AudioStats }) {
  return (
    <div className="meters">
      <div>
        Sample peak<strong>{fmt(s.peakDb)} dBFS</strong>
      </div>
      <div>
        True peak<strong>{fmt(s.truePeakDb)} dBTP</strong>
      </div>
      <div>
        RMS<strong>{fmt(s.rmsDb)} dBFS</strong>
      </div>
      <div title="Integrated loudness requires at least 400 ms of audible material">
        Loudness<strong>{fmt(s.lufs)} LUFS</strong>
      </div>
      <div>
        Clipped<strong>{s.clipped}</strong>
      </div>
      <div>
        Seam Δ<strong>{s.seam.toFixed(4)}</strong>
      </div>
    </div>
  );
}
export function ExportAudio({ pcm, stats, draft }: { pcm: RenderedAudio; stats: AudioStats; draft: Draft }) {
  const { run, message } = useStudio();
  const [target, setTarget] = useState<Target>('wav');
  return (
    <div className="row wrap">
      <SelectTarget target={target} on={setTarget} />
      <button
        onClick={() =>
          run('Encoding audio', async () => {
            checkDelivery(draft.rev, stats);
            const bytes = await encodeDelivery(pcm, draft.rev.edit, target);
            sendBytes(slug(draft.name) + (target === 'wav' ? '.wav' : '.ogg'), bytes);
            message(
              target === 'roblox'
                ? 'Ogg passed local file checks. Review permissions and moderation in Studio.'
                : 'Exported ' + draft.name
            );
          })
        }
        disabled={!cleared(draft.rev)}
      >
        <Download />
        Export audio
      </button>
    </div>
  );
}
