import { useEffect, useRef, useState } from 'react';
import {
  AdaptiveSession,
  buildDemoScenario,
  type DemoScenario,
  type GameEvent,
  type TransitionBoundary,
  SOUND_PALETTES,
} from '../../engine';
import { getPlayer } from '../bridge';

const EVENTS: Array<{ event: GameEvent; label: string; payload?: Record<string, unknown> }> = [
  { event: 'enter-location', label: 'Enter route', payload: { location: 'route' } },
  { event: 'increase-intensity', label: 'Danger approaches' },
  { event: 'start-battle', label: 'Start battle' },
  { event: 'decrease-intensity', label: 'Decrease intensity' },
  { event: 'end-battle', label: 'Return to exploration' },
  { event: 'change-time-of-day', label: 'Night falls', payload: { timeOfDay: 'night' } },
  { event: 'change-time-of-day', label: 'Day breaks', payload: { timeOfDay: 'day' } },
  { event: 'story-event', label: 'Story event' },
  { event: 'exit-location', label: 'Exit location' },
];
export function AdaptiveView() {
  const [seed, setSeed] = useState(42819);
  const [scenario, setScenario] = useState<DemoScenario | null>(null);
  const [boundary, setBoundary] = useState<TransitionBoundary>('next-measure');
  const [log, setLog] = useState<string[]>([]);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(0.8);
  const [palette, setPalette] = useState('analog-ensemble');
  const [state, setState] = useState('Build a scenario to begin.');
  const [running, setRunning] = useState(false);
  const session = useRef<AdaptiveSession | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const player = getPlayer();
  const report = (message: string) => setLog((l) => [message, ...l].slice(0, 50));
  useEffect(() => {
    const timer = setInterval(() => {
      setPlaying(player.state === 'playing');
      if (session.current) setPalette(player.paletteId);
      const d = session.current?.director.state;
      if (d)
        setState(
          `cue: ${d.currentCueId} · intensity ${d.intensity.toFixed(2)} · ${player.positionSec.toFixed(1)}s · ${player.state}`
        );
    }, 100);
    return () => {
      clearInterval(timer);
      timers.current.forEach(clearTimeout);
      session.current?.dispose();
      session.current = null;
    };
  }, [player]);
  const build = async () => {
    timers.current.forEach(clearTimeout);
    const sc = buildDemoScenario(seed);
    session.current?.dispose();
    player.setMasterVolume(volume);
    player.setLoopEnabled(true);
    const run = new AdaptiveSession(player, sc.cues);
    run.onChange(report);
    session.current = run;
    setScenario(sc);
    setRunning(false);
    setLog(['Built route, danger and victory cues with the same primary motif and tonal center.']);
    await run.prepare();
  };
  const fire = (e: (typeof EVENTS)[number]) => {
    session.current?.handleEvent(e.event, e.payload, boundary);
  };
  const script = async () => {
    if (!session.current || !scenario) return;
    const current = session.current;
    await current.start();
    if (session.current !== current || player.state !== 'playing') return;
    setRunning(true);
    // A short, actually audible exploration → danger → battle → route arc.
    const steps = [EVENTS[1]!, EVENTS[2]!, EVENTS[4]!];
    steps.forEach((e, i) =>
      timers.current.push(
        setTimeout(
          () => {
            fire(e);
            if (i === 2) setRunning(false);
          },
          5000 + i * 9000
        )
      )
    );
  };
  return (
    <main className="adaptive-grid">
      <aside>
        <div className="panel">
          <h2>Game music sandbox</h2>
          <p>
            One location motif follows you from a quiet route into danger and home again. Events change the sound
            at musical boundaries.
          </p>
          <div className="field">
            <label htmlFor="adaptive-seed">Scenario seed</label>
            <input
              id="adaptive-seed"
              type="number"
              value={seed}
              onChange={(e) => setSeed(Number(e.target.value))}
            />
          </div>
          <button className="btn btn-primary" onClick={() => void build().catch((e) => report(String(e)))}>
            Build Scenario
          </button>
          <div className="field">
            <label htmlFor="boundary">Transition boundary</label>
            <select
              id="boundary"
              value={boundary}
              onChange={(e) => setBoundary(e.target.value as TransitionBoundary)}
            >
              <option value="next-beat">Next beat</option>
              <option value="next-measure">Next measure</option>
              <option value="next-phrase">End of phrase (4 bars)</option>
            </select>
          </div>
          <button
            className="btn"
            disabled={!scenario || running}
            onClick={() => void script().catch((e) => report(String(e)))}
          >
            Run Demo Script
          </button>
        </div>
        <div className="panel">
          <h2>Game events</h2>
          {EVENTS.map((e) => (
            <button
              className="btn script-btn"
              key={e.label}
              aria-label={e.label}
              disabled={!scenario}
              onClick={() => fire(e)}
            >
              {e.label}
              <span className="note">{e.event}</span>
            </button>
          ))}
        </div>
      </aside>
      <section>
        <div className="panel">
          <h2>Adaptive playback</h2>
          <div className="transport">
            <button
              className="btn"
              disabled={!scenario}
              onClick={() => (playing ? player.pause() : void player.play().catch((e) => report(String(e))))}
            >
              {playing ? 'Pause' : 'Play'}
            </button>
            <button
              className="btn"
              onClick={() => {
                session.current?.stop();
                timers.current.forEach(clearTimeout);
                setRunning(false);
              }}
            >
              Stop
            </button>
          </div>
          <div className="status-line" role="status">
            {state}
          </div>
          <div className="field">
            <label htmlFor="runtime-volume">Demo volume</label>
            <input
              id="runtime-volume"
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={volume}
              onChange={(e) => {
                setVolume(+e.target.value);
                player.setMasterVolume(+e.target.value);
              }}
            />
          </div>
          <div className="field">
            <label htmlFor="adaptive-palette">Runtime sound palette</label>
            <select
              id="adaptive-palette"
              disabled={!scenario}
              value={palette}
              onChange={(e) => {
                setPalette(e.target.value);
                player.setPalette(e.target.value);
              }}
            >
              {SOUND_PALETTES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="panel">
          <h2>Connected cues</h2>
          {scenario?.cues.map((c) => (
            <div className="cue-card" key={c.id}>
              <div className="cue-title">{c.label}</div>
              <div className="cue-sub">
                {c.composition.title} · {c.composition.meta.resolved.tempo} BPM · motif{' '}
                {c.composition.motifs[0]?.id}
              </div>
            </div>
          )) ?? <p>Build a scenario to create the music.</p>}
        </div>
        <div className="panel">
          <h2>Runtime events</h2>
          <div className="event-log" aria-live="polite">
            {log.map((m, i) => (
              <div className="entry" key={i}>
                {m}
              </div>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
