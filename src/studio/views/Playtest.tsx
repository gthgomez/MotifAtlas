import { useEffect, useRef, useState } from 'react';
import { Download, Gamepad2, Radio, Waves } from 'lucide-react';
import { mountGame } from '../../../integrations/browser/atlas.js';
import '../../../integrations/browser/game.css';
import { composeCue, cueSettings } from '../../engine';
import { downloadBlob, slug } from '../bridge';
import { useStudio, sendBytes, type Draft } from '../context';
import { latest, revision, type Revision } from '../library/model';
import { gameFiles, offlineGame, renderGame } from '../library/adaptive';
import { zipFiles, type AdaptiveBundle } from '../library/render';
import { AdaptiveView } from './AdaptiveView';

function BrowserGame({ bundle }: { bundle: AdaptiveBundle }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const game = mountGame(el.current!, bundle);
    return () => game.destroy();
  }, [bundle]);
  return <div ref={el} />;
}
export function Playtest({ initial }: { initial?: Draft }) {
  const { game, run, message } = useStudio();
  const [mode, setMode] = useState(initial ? 'stems' : 'live');
  const [source, setSource] = useState(initial ? 'draft' : 'route');
  const [bundle, setBundle] = useState<AdaptiveBundle>();
  const [demo] = useState(() =>
    revision({ kind: 'music', score: composeCue({ ...cueSettings('route', 42819), bars: 8 }) })
  );
  const scores = game.assets.filter((a) => latest(a).source.kind === 'music');
  const selected: Revision =
    source === 'draft' ? initial!.rev : source === 'route' ? demo : latest(scores.find((s) => s.id === source)!);
  return (
    <div className="stack">
      <div className="row wrap page-head">
        <h1 className="grow">Playtest</h1>
        <div className="switcher row tight">
          <button aria-pressed={mode === 'live'} onClick={() => setMode('live')}>
            <Radio />
            Runtime synthesis
          </button>
          <button aria-pressed={mode === 'stems'} onClick={() => setMode('stems')}>
            <Gamepad2 />
            Game with stems
          </button>
        </div>
      </div>
      {mode === 'live' ? (
        <AdaptiveView />
      ) : (
        <main className="stack">
          <section className="panel stack">
            <div className="row wrap">
              <h2 className="grow">
                <Waves />
                Adaptive game pack
              </h2>
              <select
                className="inline-select"
                aria-label="Adaptive score"
                value={source}
                onChange={(e) => {
                  setSource(e.target.value);
                  setBundle(undefined);
                }}
              >
                {initial && <option value="draft">{initial.name} · current score</option>}
                <option value="route">Exploration · short demo</option>
                {scores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <button
                className="primary"
                onClick={() =>
                  run('Rendering synchronized layers', async (progress, signal) => {
                    setBundle(undefined);
                    const next = await renderGame(selected, progress);
                    signal.throwIfAborted();
                    setBundle(next);
                  })
                }
              >
                <Gamepad2 />
                Build game
              </button>
              {bundle && (
                <>
                  <button
                    onClick={() =>
                      run('Preparing offline game', async (_, signal) => {
                        const page = await offlineGame(bundle);
                        signal.throwIfAborted();
                        downloadBlob(slug(bundle.manifest.title) + '-play.html', page);
                        message('Open the HTML file in Edge or Chrome and choose Start game.');
                      })
                    }
                  >
                    <Download />
                    Download offline game
                  </button>
                  <button
                    onClick={() =>
                      run('Preparing game ZIP', async () => {
                        sendBytes(
                          slug(bundle.manifest.title) + '-game.zip',
                          zipFiles(await gameFiles(bundle, selected.rights))
                        );
                        message('Game exported with Godot, browser and Roblox examples.');
                      })
                    }
                  >
                    <Download />
                    Download game ZIP
                  </button>
                </>
              )}
            </div>
            <p>
              The score renders into three synchronized loops. Move between regions to change the mix on the next
              beat. Processing from the audio editor stays separate.
              {bundle &&
                ' The offline HTML contains the cue title and audio. The ZIP adds editable files and integration examples.'}
            </p>
          </section>
          {bundle ? (
            <>
              <BrowserGame bundle={bundle} />
              <div className="panel row wrap">
                <h3 className="grow">{bundle.manifest.title}</h3>
                <small>
                  {bundle.manifest.bpm} BPM · {bundle.manifest.frames.toLocaleString()} frames per stem ·{' '}
                  {bundle.manifest.sampleRate} Hz
                </small>
              </div>
            </>
          ) : (
            <div className="panel empty">
              <Gamepad2 />
              <h2>Try your score in a game</h2>
              <p>
                Build a game to preview the browser scene and download the matching stems, loop metadata, MIDI, and
                engine examples.
              </p>
            </div>
          )}
        </main>
      )}
    </div>
  );
}
