import { useEffect, useMemo, useState } from 'react';
import {
  AudioLines,
  Download,
  FolderOpen,
  Layers,
  Redo2,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Undo2,
  Upload,
} from 'lucide-react';
import {
  defaultEdit,
  MAX_WAV_BYTES,
  outputRates,
  trimBounds,
  type AudioEdit,
  type RenderedAudio,
} from '../../engine';
import { slug } from '../bridge';
import { AssetTitle, Field, RightsEditor, SaveButton, Slider, useUndo } from '../components';
import { errorText, sendBytes, sendText, useDirty, useStudio, withFile, type Draft } from '../context';
import { cleared, importWav, latest, pinMusicRange, type Revision } from '../library/model';
import { frames, prepare } from '../library/render';
import { useAudio } from '../useAudio';
import { ExportAudio, Meters, Preview, Waveform } from './Preview';

export function Editor({ active, initial }: { active: boolean; initial?: Draft }) {
  const { game, run, go } = useStudio();
  return (
    <main className="stack">
      <div className="row wrap page-head">
        <h1 className="grow">Audio editor</h1>
        <select
          className="inline-select"
          aria-label="Edit a saved asset"
          value=""
          onChange={(e) => {
            const a = game.assets.find((v) => v.id === e.target.value);
            if (a) go('editor', { name: a.name, rev: latest(a), id: a.id });
          }}
        >
          <option value="">Open from library…</option>
          {game.assets.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        {active && (
          <label className="button primary file">
            <Upload />
            Import WAV
            <input
              type="file"
              aria-label="Import WAV"
              accept=".wav,audio/wav"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file)
                  run('Reading WAV', async () => {
                    if (file.size > MAX_WAV_BYTES) throw new Error('Choose a WAV up to 48 MiB.');
                    const bytes = new Uint8Array(await file.arrayBuffer());
                    const { rev } = await importWav(game, bytes, file.name);
                    go('editor', {
                      rev,
                      file: bytes,
                      name: file.name.replace(/\.wav$/i, '').slice(0, 100) || 'Recording',
                    });
                  });
              }}
            />
          </label>
        )}
      </div>
      {initial ? (
        <Workbench active={active} initial={initial} />
      ) : (
        <div className="panel empty">
          <AudioLines />
          <h2>Start with a sound</h2>
          <p>
            Choose a saved asset or import a mono or stereo WAV up to 48 MiB. Trims, fades and mixes leave the
            original untouched.
          </p>
          <button onClick={() => go('library')}>
            <FolderOpen />
            Browse library
          </button>
        </div>
      )}
    </main>
  );
}
function Workbench({ active, initial }: { active: boolean; initial: Draft }) {
  const { game, message } = useStudio();
  const [id, setId] = useState(initial.id);
  const [name, setName] = useState(initial.name);
  const [dirty, setDirty] = useState(!!initial.file || !id);
  const history = useUndo(pinMusicRange(initial.rev));
  const rev = history.value,
    { edit, overlay, source } = rev;
  const draft = { ...initial, id, name, rev };
  const change = (patch: Partial<Revision>) => {
    history.set({ ...rev, ...patch });
    setDirty(true);
  };
  const update = (patch: Partial<AudioEdit>) => change({ edit: { ...edit, ...patch } });
  const [input, setInput] = useState<RenderedAudio>();
  const [error, setError] = useState('');
  const [compare, setCompare] = useState(false);
  useDirty('editor', dirty);
  useEffect(() => {
    if (!active) return;
    let live = true;
    setInput(undefined);
    setError('');
    const timer = setTimeout(
      () =>
        void prepare(withFile(game, initial), rev)
          .then((pcm) => {
            if (live) setInput(pcm);
          })
          .catch((err) => {
            if (live) setError(errorText(err));
          }),
      overlay ? 180 : 0
    );
    return () => {
      clearTimeout(timer);
      live = false;
    };
    // Imported bytes and asset sources are immutable throughout this draft.
  }, [active, initial, overlay]);
  const output = useAudio(active, input, edit);
  const audio = output && 'audio' in output ? output.audio : undefined;
  const n = input ? frames(input) : 0;
  const end = edit.end ?? n;
  const selection = (a: number, b: number) => update({ start: a, end: b === n ? null : b });
  const candidates = game.assets.filter((a) => !latest(a).overlay && cleared(latest(a)));
  const originalFile = source.kind === 'recording' ? (initial.file ?? game.sources[source.hash]) : undefined;
  const rawNames = ['Original channels', 'Mono sum', 'Stereo', 'Left only', 'Right only'];
  return (
    <div className="two-pane editor">
      <div className="stack">
        <section className="panel stack">
          <div className="row wrap">
            <div className="grow">
              <div className="eyebrow">
                {source.kind} · {id ? 'saved source' : 'new asset'}
              </div>
              <AssetTitle
                value={name}
                on={(n) => {
                  setName(n);
                  setDirty(true);
                }}
              />
            </div>
            <div className="row tight">
              <button
                className="icon"
                aria-label="Undo processing"
                disabled={!history.undo}
                onClick={() => {
                  history.undo?.();
                  setDirty(true);
                }}
              >
                <Undo2 />
              </button>
              <button
                className="icon"
                aria-label="Redo processing"
                disabled={!history.redo}
                onClick={() => {
                  history.redo?.();
                  setDirty(true);
                }}
              >
                <Redo2 />
              </button>
            </div>
            <SaveButton
              disabled={!audio}
              draft={draft}
              done={(next) => {
                setId(next);
                setDirty(false);
              }}
            />
          </div>
          {error ? (
            <p role="alert">{error}</p>
          ) : !input ? (
            <div className="pending">Preparing source…</div>
          ) : (
            <>
              <div className="row wrap">
                <h3 className="grow">
                  <Scissors />
                  Select a range
                </h3>
                <small>
                  {source.kind === 'music' && (source.loopBody ? 'Loop body · ' : 'Full cue · ')}
                  {input.sampleRate} Hz · {n.toLocaleString()} frames · {(n / input.sampleRate).toFixed(3)} s
                </small>
              </div>
              <Waveform pcm={input} start={edit.start} end={end} select={selection} />
              <small>Drag across the waveform or enter exact source frames. The end frame is excluded.</small>
              <div className="grid four">
                {(
                  [
                    ['start', 'Start frame'],
                    ['end', 'End frame'],
                    ['fadeIn', 'Fade in (frames)'],
                    ['fadeOut', 'Fade out (frames)'],
                  ] as const
                ).map(([k, label]) => (
                  <Field label={label} key={k}>
                    <input
                      type="number"
                      aria-label={label}
                      value={edit[k] ?? n}
                      min={k === 'end' ? 1 : 0}
                      max={n}
                      step={1}
                      onChange={(e) =>
                        update({
                          [k]:
                            k === 'end' && +e.target.value === n ? null : Math.max(0, Math.round(+e.target.value)),
                        })
                      }
                    />
                  </Field>
                ))}
              </div>
              <div className="row wrap">
                <small className="grow">Selection · {((end - edit.start) / input.sampleRate).toFixed(3)} s</small>
                <button
                  onClick={() => {
                    try {
                      selection(...trimBounds(input));
                    } catch (e) {
                      message(errorText(e), true);
                    }
                  }}
                >
                  Trim silence
                </button>
                <button onClick={() => update({ start: 0, end: null, fadeIn: 0, fadeOut: 0 })}>Select all</button>
                <button
                  onClick={() => {
                    const fade = Math.min(Math.floor((end - edit.start) / 2), Math.round(0.01 * input.sampleRate));
                    if (fade > 0) update({ fadeIn: fade, fadeOut: fade });
                  }}
                >
                  Fade 10 ms
                </button>
              </div>
            </>
          )}
        </section>
        <section className="panel stack">
          <div className="row wrap">
            <h2 className="grow">{compare ? 'Unprocessed mix' : 'Processed audio'}</h2>
            <button disabled={!audio} aria-pressed={compare} onClick={() => setCompare(!compare)}>
              Bypass processing
            </button>
          </div>
          {output && 'error' in output ? (
            <p role="alert">{output.error}</p>
          ) : !audio || !input ? (
            <div className="pending">{error || 'Processing…'}</div>
          ) : (
            <>
              <Preview pcm={compare ? input : audio.pcm} active={active} loop={edit.loop} label="Preview audio" />
              <h3>Export measurements</h3>
              <Meters stats={audio.stats} />
              <p>
                {audio.stats.channels === 1 ? 'Mono' : 'Stereo'} · {audio.stats.sampleRate} Hz ·{' '}
                {audio.stats.frames.toLocaleString()} frames · {audio.stats.seconds.toFixed(3)} s ·{' '}
                {audio.appliedDb.toFixed(2)} dB applied.
                {audio.limited ? ' Peak protection reduced the requested gain.' : ''}
                {audio.stats.lufs === null
                  ? ' Integrated loudness requires at least 400 ms of measurable sound.'
                  : ''}
              </p>
              {edit.loop && (
                <p>
                  Loop covers frames 0 through {audio.stats.frames - 1}. Check the transition by ear. The seam
                  value measures the largest channel step.
                </p>
              )}
              {!cleared(rev) && <p className="warning">Record usage rights to enable game audio export.</p>}
              <div className="row wrap">
                <div className="grow">
                  <ExportAudio pcm={audio.pcm} stats={audio.stats} draft={draft} />
                </div>
                <button onClick={() => sendText(slug(name) + '.recipe.json', JSON.stringify(rev, null, 2))}>
                  <Download />
                  Edit recipe
                </button>
              </div>
            </>
          )}
        </section>
        <section className="panel stack">
          <div className="row">
            <h2 className="grow">
              <Layers />
              Mix another asset
            </h2>
            {overlay && <button onClick={() => change({ overlay: undefined })}>Remove layer</button>}
          </div>
          <select
            aria-label="Mix saved asset"
            value=""
            onChange={(e) => {
              const a = candidates.find((v) => v.id === e.target.value);
              if (a) {
                const { source, edit, rights } = latest(a);
                change({ overlay: { source, edit, rights, name: a.name, offset: 0, gain: -6 } });
              }
            }}
          >
            <option value="">{overlay ? 'Replace ' + overlay.name + '…' : 'Choose a saved sound…'}</option>
            {candidates.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          {overlay ? (
            <div className="grid two">
              <Field label="Offset (seconds)">
                <input
                  type="number"
                  min={0}
                  max={600}
                  step={0.01}
                  value={overlay.offset}
                  onChange={(e) =>
                    change({ overlay: { ...overlay, offset: Math.max(0, Math.min(600, +e.target.value)) } })
                  }
                />
              </Field>
              <Slider
                label="Layer gain"
                min={-60}
                max={12}
                step={0.5}
                unit=" dB"
                value={overlay.gain}
                on={(gain) => change({ overlay: { ...overlay, gain } })}
              />
            </div>
          ) : (
            <small>
              Choose one saved, rights-cleared sound without an existing mix layer. The mix happens before
              trimming.
            </small>
          )}
        </section>
      </div>
      <aside className="stack">
        <section className="panel stack">
          <div className="row">
            <h2 className="grow">
              <SlidersHorizontal />
              Processing
            </h2>
            <button
              className="icon"
              title="Reset processing"
              aria-label="Reset processing"
              onClick={() => change({ edit: defaultEdit(initial.rev.edit.loop), overlay: undefined })}
            >
              <RotateCcw />
            </button>
          </div>
          <Slider
            label="Gain"
            min={-60}
            max={18}
            step={0.1}
            unit=" dB"
            value={edit.gain}
            on={(gain) => update({ gain })}
          />
          <Field label="Normalize">
            <select
              aria-label="Normalize"
              value={edit.normalize}
              onChange={(e) => update({ normalize: e.target.value as AudioEdit['normalize'] })}
            >
              <option value="off">Off · peak protection</option>
              <option value="peak">Peak level</option>
              <option value="loudness">Integrated loudness</option>
            </select>
          </Field>
          {edit.normalize !== 'off' && (
            <Slider
              label="Peak ceiling"
              min={-24}
              max={-0.2}
              step={0.1}
              unit=" dB"
              value={edit.peakDb}
              on={(peakDb) => update({ peakDb })}
            />
          )}
          {edit.normalize === 'loudness' && (
            <Slider
              label="Loudness target"
              min={-36}
              max={-9}
              step={0.5}
              unit=" LUFS"
              value={edit.targetLufs}
              on={(targetLufs) => update({ targetLufs })}
            />
          )}
          <Field label="Channels">
            <select
              aria-label="Channels"
              value={edit.channels}
              onChange={(e) => update({ channels: e.target.value as AudioEdit['channels'] })}
            >
              {['source', 'mono', 'stereo', 'left', 'right'].map((v, i) => (
                <option key={v} value={v}>
                  {rawNames[i]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Sample rate">
            <select
              aria-label="Sample rate"
              value={edit.rate}
              onChange={(e) => update({ rate: +e.target.value as AudioEdit['rate'] })}
            >
              <option value="0">Original rate</option>
              {outputRates.map((r) => (
                <option key={r} value={r}>
                  {r} Hz
                </option>
              ))}
            </select>
          </Field>
          <label className="check">
            <input
              type="checkbox"
              checked={edit.removeDC}
              onChange={(e) => update({ removeDC: e.target.checked })}
            />
            Remove DC offset
          </label>
          <label className="check">
            <input type="checkbox" checked={edit.loop} onChange={(e) => update({ loop: e.target.checked })} />
            Loop selection
          </label>
          {edit.loop && (
            <>
              <Slider
                label="Edge crossfade"
                min={0}
                max={100}
                step={1}
                unit=" ms"
                value={edit.smoothMs}
                on={(smoothMs) => update({ smoothMs })}
              />
              <small>Crossfading shortens the loop. Leave at zero to preserve musical timing.</small>
            </>
          )}
        </section>
        <section className="panel stack">
          <RightsEditor rights={rev.rights} on={(rights) => change({ rights })} />
          {source.kind === 'recording' && (
            <>
              <small className="break">
                {source.filename} · SHA-256 {source.hash}
              </small>
              {originalFile && (
                <button onClick={() => sendBytes(slug(name) + '.original.wav', originalFile)}>
                  <Download />
                  Original WAV
                </button>
              )}
            </>
          )}
        </section>
      </aside>
    </div>
  );
}
