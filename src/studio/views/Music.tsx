import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AudioLines,
  Download,
  Gamepad2,
  Pause,
  Play,
  Repeat2,
  Scissors,
  Shuffle,
  SkipBack,
  Square,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  composeCue,
  reviewScore,
  reviewAudio,
  createVariation,
  cueSettings,
  deriveSeed,
  exportMidi,
  midiRoutes,
  getScene,
  getStyle,
  isSting,
  measure,
  noteName,
  parseProject,
  renderComposition,
  SCALES,
  serializeComposition,
  SOUND_PALETTES,
  type Composition,
  type GenerationSettings,
} from '../../engine';
import { getPlayer, slug, snapshotMix } from '../bridge';
import { AssetTitle, Compare, SaveButton, useTakes, useUndo } from '../components';
import { clock, errorText, sendBytes, sendText, useDirty, useStudio, type Draft } from '../context';
import { cleared, latest, original, pending, revision, type Rights } from '../library/model';
import { checkDelivery, wave } from '../library/render';
import { initMix, PianoRoll, type Mix } from '../PianoRoll';
import { Direction } from './Direction';
import { GameTheme } from './GameTheme';
import { Workshop } from './Workshop';
import { Performance } from './Performance';
import { Landscape } from './Landscape';

type Take = {
  score: Composition;
  name: string;
  mix: Mix;
  palette: string;
  rights: Rights;
  loop: boolean;
  id?: string;
  dirty: boolean;
};
const take = (score: Composition, opts: Partial<Take> = {}): Take => ({
  score,
  name: score.title,
  mix: initMix(score),
  palette: 'style-default',
  rights: original(),
  loop: !['concert', 'journey'].includes(score.meta.resolved.form) && !isSting(score.meta.resolved.sceneId),
  dirty: false,
  ...opts,
});
function newTake(initial?: Draft) {
  if (initial?.rev.source.kind === 'music')
    return take(initial.rev.source.score, {
      id: initial.id,
      name: initial.name,
      rights: initial.rev.rights,
      loop: initial.rev.source.loopBody ?? initial.rev.edit.loop,
    });
  return take(composeCue(cueSettings('route', 42819)));
}

export function Music({ active, initial }: { active: boolean; initial?: Draft }) {
  const { game, message, go, run } = useStudio();
  const [current, setCurrent] = useState(() => newTake(initial));
  const history = useTakes<Take>();
  const [settings, setSettings] = useState(current.score.meta.settings);
  const [theme, setUseTheme] = useState(false);
  const notes = useUndo(current.score);
  const score = notes.value;
  const { mix, palette, rights, name, loop } = current;
  const [tick, setTick] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [key, setKey] = useState(0);
  const [rollVersion, resetRoll] = useState(0);
  const player = getPlayer();
  const sound = useMemo(
    () => ({ ...snapshotMix(score, palette, mix, {}), title: name.trim() || score.title }),
    [score, mix, palette, name]
  );
  const review = useMemo(() => reviewScore(sound), [sound]);
  const [analysis, setAnalysis] = useState<{ source: Composition; flags: Awaited<ReturnType<typeof reviewAudio>> }>();
  function listen() {
    run('Rendering instrument groups for review', async () => {
      if (player.state === 'playing') {
        player.pause();
        setTick(player.positionTick);
        setPlaying(false);
      }
      const flags = await reviewAudio(sound);
      setAnalysis({ source: sound, flags });
    });
  }
  const rev = revision({ kind: 'music', score: sound, loopBody: loop }, rights);
  rev.edit.loop = loop;
  const draft: Draft = { id: current.id, name, rev };
  const r = score.meta.resolved;
  const recent = game.assets.find((a) => latest(a).source.kind === 'music');
  useDirty('music', current.dirty || history.dirty);
  const patch = (edits: Partial<Take>) => setCurrent((t) => ({ ...t, dirty: true, ...edits }));
  useEffect(() => {
    if (!active) return;
    void player.load(score, { paletteId: palette }).catch((e) => message(errorText(e), true));
    player.setMasterVolume(volume);
    player.setLoopEnabled(loop);
    setTick(0);
    setPlaying(false);
    const update = () => {
      setTick(player.positionTick);
      setPlaying(player.state === 'playing');
    };
    const off = player.onPosition(update);
    const end = player.onEnded(update);
    document.addEventListener('visibilitychange', update);
    return () => {
      off();
      end();
      document.removeEventListener('visibilitychange', update);
      player.stop();
    };
    // Mixer and transport controls update the loaded score in place.
  }, [score, active, player, message]);
  useEffect(() => {
    if (!active) return;
    for (const t of score.tracks) {
      const m = mix[t.id]!;
      player.setTrackVolume(t.id, m.volume);
      player.setTrackMuted(t.id, m.muted);
      player.setTrackSolo(t.id, m.solo);
      if (m.instrumentId) player.setInstrumentOverride(t.id, m.instrumentId);
    }
  }, [score, mix, active, player]);
  const toggle = useCallback(() => {
    if (player.state === 'playing') {
      player.pause();
      setPlaying(false);
      setTick(player.positionTick);
    } else
      void player
        .play()
        .then(() => setPlaying(player.state === 'playing'))
        .catch((e) => message(errorText(e), true));
  }, [player, message]);
  useEffect(() => {
    if (!active) return;
    const space = (e: KeyboardEvent) => {
      if (
        e.code === 'Space' &&
        !e.repeat &&
        e.target === document.body &&
        !document.querySelector('dialog[open]')
      ) {
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener('keydown', space);
    return () => window.removeEventListener('keydown', space);
  }, [toggle, active]);
  function adopt(next: Take, index?: number) {
    if (!history.push({ ...current, score }, index)) return false;
    player.stop();
    setCurrent(next);
    notes.reset(next.score);
    setSettings(next.score.meta.settings);
    player.setLoopEnabled(next.loop);
    setKey((k) => k + 1);
    return true;
  }
  function generate(input: GenerationSettings, variation = false) {
    try {
      if (!Number.isInteger(input.seed) || input.seed < 0 || input.seed > 4294967295)
        throw new Error('Use a whole seed between 0 and 4294967295.');
      if (input.tempo !== undefined && (input.tempo < 40 || input.tempo > 260))
        throw new Error('Tempo must be between 40 and 260 BPM.');
      const next = variation
        ? createVariation(score, {
            seed: deriveSeed(score.meta.settings.seed, 'studio-variation'),
            strength: input.variation,
          })
        : composeCue(
            { ...input, variationOf: undefined, variationStrength: undefined },
            theme ? game.theme?.score : undefined
          );
      const credit = variation ? rights : theme && game.theme ? game.theme.rights : original();
      if (!adopt(take(next, { dirty: true, rights: credit, ...(variation ? { loop } : {}) }))) return;
      message((variation ? 'Variation' : 'Generated') + ' · seed ' + next.meta.settings.seed);
    } catch (e) {
      message(errorText(e), true);
    }
  }
  function seek(n: number) {
    player.seekTick(n);
    setTick(player.positionTick);
  }
  function seekFlag(seconds: number) {
    const target = Math.round(seconds * r.tempo * score.ppq / 60);
    if (loop && target >= score.loop.endTick) {
      player.setLoopEnabled(false);
      patch({ loop: false });
      message('Looping is off so you can hear the ending. WAV export now includes the full cue.');
    }
    seek(target);
  }
  function loadFile(file: File) {
    run('Opening score', async () => {
      if (file.size > 12_000_000) throw new Error('Score exceeds 12 MB.');
      const result = parseProject(await file.text());
      if (!result.project) throw new Error(result.error ?? 'Invalid score.');
      const imported = result.project;
      const candidate =
        imported.paletteId && imported.paletteId !== 'style-default'
          ? snapshotMix(imported.composition, imported.paletteId, {}, {})
          : imported.composition;
      const same = JSON.stringify(candidate) === JSON.stringify(sound);
      if (!adopt(take(candidate, { dirty: true, rights: same ? rights : pending() }))) return;
      message('Imported ' + candidate.title + (same ? '' : ' · record rights in Editor before export.'));
    });
  }
  function deliver(format: string) {
    run('Preparing ' + format, async () => {
      const base = slug(sound.title) + '-' + score.meta.settings.seed;
      if (format === 'JSON') {
        sendText(base + '.motif.json', serializeComposition(sound));
        return;
      }
      if (!cleared(rev)) throw new Error('Open Editor and record usage rights first.');
      if (format === 'MIDI') {
        sendBytes(base + '.mid', exportMidi(sound));
        if (midiRoutes(sound).some((r) => r.port > 0)) {
          message('This MIDI uses multiple ports. Route extra kits separately in your sequencer or use WAV.');
        }
        return;
      }
      const pcm = await renderComposition(sound, { loopBody: loop });
      checkDelivery(rev, measure(pcm));
      sendBytes(base + '.wav', wave(pcm, loop));
      message(loop ? 'Exported loop body with WAV loop points' : 'Exported the full cue with its tail');
    });
  }
  return (
    <main className="two-pane music-grid">
      <Direction
        key={key}
        settings={settings}
        on={setSettings}
        generate={(s) => generate(s)}
        theme={theme}
        useTheme={setUseTheme}
      />
      <div className="stack">
        <div className="panel deck">
          <div className="take-heading">
            <Landscape scene={r.sceneId} />
            <div className="grow">
              <div className="eyebrow">
                {getScene(r.sceneId).name} <span>·</span> {getStyle(r.styleId).name}
              </div>
              <AssetTitle value={name} on={(name) => patch({ name })} />
              <div className="meta">
                {r.tempo} BPM <i />
                {noteName(r.key.rootPc)} {SCALES[r.key.mode]?.label}
                <i />
                {r.timeSignature.beats}/4
                <i />
                Seed {score.meta.settings.seed}
              </div>
            </div>
            <div className="row take-actions wrap">
              <Compare history={history} on={adopt} label={(t) => 'seed ' + t.score.meta.settings.seed} />
              <button aria-label="Create Variation" onClick={() => generate(settings, true)}>
                <Shuffle />
                Variation
              </button>
              <SaveButton draft={draft} done={(id) => patch({ id, dirty: false })} />
            </div>
          </div>
          <div className="row playback">
            <div className="row tight">
              <button className="plain icon" aria-label="Restart" onClick={() => seek(0)}>
                <SkipBack />
              </button>
              <button
                className="play"
                aria-label={playing ? 'Pause' : 'Play'}
                title="Play or pause (Space)"
                onClick={toggle}
              >
                {playing ? <Pause /> : <Play />}
              </button>
              <button
                className="plain icon"
                aria-label="Stop"
                onClick={() => {
                  player.stop();
                  setTick(0);
                  setPlaying(false);
                }}
              >
                <Square />
              </button>
              <button
                className="plain icon"
                title="Loop playback and export the loop body"
                aria-label="Toggle loop"
                aria-pressed={loop}
                onClick={() => {
                  player.setLoopEnabled(!loop);
                  patch({ loop: !loop });
                }}
              >
                <Repeat2 />
              </button>
            </div>
            <div className="row scrub grow">
              <time>{clock((tick / score.totalTicks) * score.durationSec)}</time>
              <input
                type="range"
                aria-label="Seek"
                step="1"
                min="0"
                max={score.totalTicks}
                value={Math.round(tick)}
                onChange={(e) => seek(+e.target.value)}
              />
              <time>{clock(score.durationSec)}</time>
            </div>
            <div className="row monitor">
              <Volume2 />
              <input
                aria-label="Monitor volume"
                type="range"
                min="0"
                max="1"
                step=".01"
                value={volume}
                onChange={(e) => {
                  setVolume(+e.target.value);
                  player.setMasterVolume(+e.target.value);
                }}
              />
            </div>
          </div>
        </div>
        <details className="panel">
          <summary>Score review · {review.tips.length} {review.tips.length === 1 ? 'suggestion' : 'suggestions'}</summary>
          <p>Section activity includes note length, velocity and track volume. Higher values mean more sustained sound.</p>
          <div className="row">
            {review.sections.map(s => <span key={s.bar}>{s.label} · bar {s.bar} · {s.parts} parts · {s.activity.toFixed(2)}</span>)}
          </div>
          {review.tips.length ? <ul>{review.tips.map(t => <li key={t}>{t}</li>)}</ul>
            : <p>No patterns flagged. Listen for how the melody returns.</p>}
          <button onClick={listen}><AudioLines /> Analyze rendered audio</button>
          <p>Pauses playback to check the full arrangement before limiting. Listen for possible masking, sharpness and fatigue.</p>
          {analysis?.source === sound && (analysis.flags.length
            ? <ul>{analysis.flags.map(f => <li key={f.kind}>
                <button onClick={() => seekFlag(f.seconds)}>Bar {f.bar} · {clock(f.seconds)}</button>
                {' '}{f.suggestion}
              </li>)}</ul>
            : <p>No sustained audio issues flagged.</p>)}
        </details>
        <Performance score={sound} active={active} playing={playing} volume={volume} pause={()=>{
          if(player.state==="playing"){player.pause();setPlaying(false);setTick(player.positionTick)}
        }}/>
        <Workshop key={'workshop-' + key} score={score} sound={sound} active={active} playing={playing} volume={volume}
          seek={seekFlag} pause={() => {
            if (player.state === 'playing') { player.pause(); setPlaying(false); setTick(player.positionTick); }
          }} commit={(next) => {
            if (next.tracks !== score.tracks) resetRoll(v => v + 1);
            notes.set(next);
            patch({});
          }} />
        <div className="panel timeline">
          <PianoRoll
            active={active}
            key={key + '/' + rollVersion}
            score={score}
            sound={sound}
            tick={tick}
            seek={seek}
            mix={mix}
            update={(mix) => patch({ mix })}
            change={(s) => {
              notes.set(s);
              patch({});
            }}
            undo={
              notes.undo &&
              (() => {
                notes.undo?.();
                patch({});
              })
            }
            redo={
              notes.redo &&
              (() => {
                notes.redo?.();
                patch({});
              })
            }
          />
          <div className="mix-footer row wrap">
            <label className="row grow">
              <AudioLines />
              Palette
              <select
                aria-label="Sound palette"
                className="inline-select"
                value={palette}
                onChange={(e) => {
                  const value = e.target.value;
                  player.setPalette(value);
                  patch({
                    palette: value,
                    mix: Object.fromEntries(
                      Object.entries(mix).map(([k, m]) => [k, { ...m, instrumentId: undefined }])
                    ),
                  });
                }}
              >
                <option value="style-default">Score instruments</option>
                {SOUND_PALETTES.map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <button onClick={() => go('editor', draft)}>
              <Scissors />
              Edit audio
            </button>
            <button onClick={() => go('playtest', draft)}>
              <Gamepad2 />
              Adaptive pack
            </button>
          </div>
        </div>
        <div className="panel delivery">
          <div className="row wrap">
            <h2 className="grow">
              <Download />
              Export
            </h2>
            {['WAV', 'MIDI', 'JSON'].map((f) => (
              <button key={f} aria-label={'Export ' + f} onClick={() => deliver(f)}>
                <Download />
                {f}
              </button>
            ))}
            {active && (
              <label className="button file">
                <Upload />
                Import score
                <input
                  type="file"
                  aria-label="Import score JSON"
                  accept=".json"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) loadFile(f);
                  }}
                />
              </label>
            )}
          </div>
          <p>
            {loop
              ? 'WAV exports the seamless loop region. Disable looping for the full cue.'
              : 'WAV includes the full cue and release tail.'}{' '}
            MIDI and JSON keep the complete arrangement.
          </p>
        </div>
        <GameTheme
          key={key}
          active={active}
          score={sound}
          rev={rev}
          pause={() => {
            if (player.state === 'playing') {
              player.pause();
              setPlaying(false);
              setTick(player.positionTick);
            }
          }}
          clear={() => setUseTheme(false)}
        />
        {recent && (
          <div className="panel row wrap">
            <span className="grow">Last saved · {recent.name}</span>
            <button onClick={() => go('music', { name: recent.name, id: recent.id, rev: latest(recent) })}>
              Load
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
