import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Check,
  ChevronDown,
  Download,
  Gamepad2,
  Heart,
  LibraryBig,
  ListMusic,
  Music2,
  Play,
  Square,
  PencilLine,
  Scissors,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { composeCue, cueSettings, deriveSeed, SCENES, SFX_PRESETS, type RenderedAudio } from '../../engine';
import { slug } from '../bridge';
import { Field, SelectTarget } from '../components';
import { sendBytes, sendText, useStudio } from '../context';
import {
  backup,
  backupSelection,
  byFilter,
  category,
  cleared,
  latest,
  original,
  revision,
  saveAsset,
  setMetadata,
  type Asset,
  type Game,
  type Revision,
} from '../library/model';
import { libraryPack, prepare, zipFiles, type Target } from '../library/render';
import { useAudio } from '../useAudio';
import { Preview } from './Preview';
import { createKit, matchKit, profiles, type Profile } from '../library/portfolio';

type Audition = { id: string; rev: Revision; input: RenderedAudio; context: AudioContext };
function Listening({ audition }: { audition: Audition }) {
  const output = useAudio(true, audition.input, audition.rev.edit);
  return (
    <div className="asset-audition">
      {!output ? (
        <small role="status">Processing preview…</small>
      ) : 'error' in output ? (
        <p role="alert">{output.error}</p>
      ) : (
        <Preview active pcm={output.audio.pcm} autoPlayIn={audition.context} label="Replay asset" />
      )}
    </div>
  );
}

function AssetRow({
  asset,
  expanded,
  checked,
  check,
  expand,
  audition,
  listen,
}: {
  asset: Asset;
  expanded: boolean;
  checked: boolean;
  check: () => void;
  expand: () => void;
  audition?: Audition;
  listen: (id: string, rev?: Revision) => void;
}) {
  const { game, go, commit, run } = useStudio();
  const [index, setIndex] = useState(asset.versions.length - 1);
  const [name, setName] = useState(asset.name);
  const [tags, setTags] = useState(asset.tags.join(', '));
  const rev = asset.versions[index]!,
    s = rev.source;
  const id = asset.id;
  const draft = { id, name: asset.name, rev };
  const detail =
    s.kind === 'effect'
      ? SFX_PRESETS.find((p) => p.id === s.recipe.presetId)!.name + ' · ' + s.recipe.duration + ' s'
      : s.kind === 'music'
        ? s.score.meta.resolved.tempo + ' BPM · ' + s.score.meta.settings.bars + ' bars'
        : s.filename;
  return (
    <article className={'asset' + (expanded ? ' open' : '')}>
      <div className="row asset-row">
        <input type="checkbox" aria-label={'Select ' + asset.name} checked={checked} onChange={check} />
        <button
          className="icon plain heart"
          aria-pressed={asset.favorite}
          aria-label={'Favorite ' + asset.name}
          onClick={() =>
            run('Saving', () =>
              commit(
                setMetadata(game, id, { favorite: !asset.favorite }),
                asset.favorite ? 'Removed from favorites' : 'Added to favorites'
              )
            )
          }
        >
          <Heart />
        </button>
        <button
          className={'icon glyph ' + s.kind}
          aria-pressed={!!audition}
          aria-label={(audition ? 'Close preview of ' : 'Listen to ') + asset.name + ' v' + (index + 1)}
          onClick={() => listen(id, audition ? undefined : rev)}
        >
          {audition ? <Square /> : <Play />}
        </button>
        <button className="plain asset-details grow" onClick={expand} aria-expanded={expanded}>
          <span className="grow">
            {asset.name}
            <small>
              {category(s)} · {detail}
            </small>
          </span>
          <span className="tags">
            {asset.tags.slice(0, 3).map((t) => (
              <small key={t}>{t}</small>
            ))}
          </span>
          {!cleared(rev) && <small className="warning">Rights pending</small>}
          <small>v{index + 1}</small>
          <ChevronDown />
        </button>
        <button onClick={() => go('editor', draft)}>
          <Scissors />
          Open
        </button>
      </div>
      {audition && <Listening audition={audition} />}
      {expanded && (
        <div className="asset-expanded stack">
          <div className="grid three">
            <Field label="Asset name">
              <input maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Tags · comma separated">
              <input value={tags} placeholder="forest, outdoors" onChange={(e) => setTags(e.target.value)} />
            </Field>
            <Field label="Revision to open">
              <select
                value={index}
                onChange={(e) => {
                  if (audition) listen(id);
                  setIndex(+e.target.value);
                }}
              >
                {asset.versions.map((v, i) => (
                  <option key={i} value={i}>
                    v{i + 1} · {new Date(v.savedAt).toLocaleString()}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="row wrap">
            <button
              onClick={() =>
                run('Saving', () =>
                  commit(
                    setMetadata(game, id, {
                      name,
                      tags: [
                        ...new Set(
                          tags
                            .split(',')
                            .map((t) => t.trim())
                            .filter(Boolean)
                        ),
                      ],
                    }),
                    'Details saved'
                  )
                )
              }
            >
              <Check />
              Save details
            </button>
            <div className="grow" />
            {s.kind !== 'recording' && (
              <button onClick={() => go(s.kind === 'music' ? 'music' : 'effect', draft)}>
                <PencilLine />
                {s.kind === 'music' ? 'Edit score' : 'Edit effect'}
              </button>
            )}
            {s.kind === 'music' && (
              <button onClick={() => go('playtest', draft)}>
                <Gamepad2 />
                Playtest score
              </button>
            )}
            {index !== asset.versions.length - 1 && (
              <button
                onClick={() => {
                  listen(id);
                  run('Restoring', () =>
                    commit(saveAsset(game, asset.name, rev, id), 'Restored as a new revision')
                  );
                }}
              >
                Restore as latest
              </button>
            )}
          </div>
          <small>
            {rev.rights.note || 'Record usage rights in Editor.'}{' '}
            {rev.overlay ? 'Layered with ' + rev.overlay.name + '.' : ''}
          </small>
          <small>
            Open previews the processed mix. Editing a score or effect starts from its source. Pack exports always
            use the latest revision.
          </small>
        </div>
      )}
    </article>
  );
}

export function soundtrack(game: Game, seed: number) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295)
    throw new Error('Choose a whole seed from 0 to 4294967295.');
  const theme = game.theme?.score ?? composeCue(cueSettings('route', seed));
  const rights = game.theme ? game.theme.rights : original();
  let next: Game = game.theme ? game : { ...game, theme: { name: theme.title, score: theme, rights } };
  for (const sc of SCENES) {
    const score =
      sc.id === 'route' && !game.theme ? theme : composeCue(cueSettings(sc.id, deriveSeed(seed, sc.id)), theme);
    next = saveAsset(next, sc.name + ' · ' + score.title, revision({ kind: 'music', score }, rights));
    next = setMetadata(next, next.assets[0]!.id, { tags: ['soundtrack', 'set-' + seed, sc.id] });
  }
  return next;
}
export function Library() {
  const { game, run, commit, go, message } = useStudio();
  const [query, setQuery] = useState('');
  const [type, setType] = useState('');
  const [favorites, setFavorites] = useState(false);
  const [opened, setOpened] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [target, setTarget] = useState<Target>('wav');
  const [seed, setSeed] = useState(42819);
  const [batch, setBatch] = useState(false);
  const [kit, setKit] = useState<Profile>();
  const filtered = useMemo(() => byFilter(game.assets, query, type, favorites), [game, query, type, favorites]);
  const context = useRef<AudioContext>();
  const [audition, setAudition] = useState<Audition>();
  useEffect(
    () => () => {
      void context.current?.close();
    },
    []
  );
  useEffect(() => {
    // Filtering a row out must stop the audio. Clearing the filter later
    // should never start another performance without a new user gesture.
    if (audition && !filtered.some((a) => a.id === audition.id)) setAudition(undefined);
  }, [filtered, audition]);
  const listen = (id: string, rev?: Revision) => {
    setAudition(undefined);
    if (!rev) return;
    run('Preparing preview', async () => {
      const ctx = (context.current ??= new AudioContext());
      await ctx.resume();
      const input = await prepare(game, rev);
      setAudition({ id, rev, input, context: ctx });
    });
  };
  const selected = game.assets.filter((a) => picked.includes(a.id));
  const visibleCount = filtered.filter((a) => picked.includes(a.id)).length;
  const profile = matchKit(selected);
  const all = filtered.length > 0 && filtered.every((a) => picked.includes(a.id));
  const pack = () =>
    run('Building game pack', async (progress, signal) => {
      const files = await libraryPack(game, selected, target, progress, signal);
      sendBytes(slug(game.name) + '-' + target + '.zip', zipFiles(files));
      message('Exported ' + selected.length + ' assets with recipes and checksums.');
    });
  return (
    <main className="stack">
      <div className="row wrap page-head">
        <div className="grow">
          <div className="eyebrow">
            Library · {game.assets.length} {game.assets.length === 1 ? 'asset' : 'assets'}
          </div>
          <h1>{game.name}</h1>
        </div>
        <button
          onClick={() =>
            run('Building backup', async () => sendText(slug(game.name) + '.atlas.json', await backup(game)))
          }
        >
          <Download />
          Back up project
        </button>
        <button
          aria-expanded={!!kit}
          onClick={() => {
            setBatch(false);
            setKit(kit ? undefined : 'mananet');
          }}
        >
          <AudioLines />
          Game effect kit
        </button>
        <button
          className="primary"
          aria-expanded={batch}
          onClick={() => {
            setKit(undefined);
            setBatch(!batch);
          }}
        >
          <ListMusic />
          Generate soundtrack
        </button>
      </div>
      {kit && (
        <div className="panel stack">
          <h2>Game effect kit</h2>
          <p>
            Generate editable sounds with the fifteen event names used by {profiles[kit].name}.{' '}
            {profiles[kit].description}. Export all fifteen together to keep their mapped paths. Test in an
            isolated copy first.
          </p>
          <div className="row end wrap">
            <Field label="Game profile" className="grow">
              <select value={kit} onChange={(e) => setKit(e.target.value as Profile)}>
                <option value="mananet">ManaNet</option>
                <option value="reliquary">Reliquary</option>
              </select>
            </Field>
            <Field label="Effects seed" className="grow">
              <input
                type="number"
                min={0}
                max={4294967295}
                value={seed}
                onChange={(e) => setSeed(+e.target.value)}
              />
            </Field>
            <button
              className="primary"
              onClick={() =>
                run('Building effect kit', async () => {
                  const next = createKit(game, kit, seed);
                  await commit(next, 'Created a ' + profiles[kit].name + ' kit.');
                  setFavorites(false);
                  setQuery(kit + ' kit-' + seed);
                  setType('effect');
                  setTarget(kit === 'mananet' ? 'ogg' : 'wav');
                  setPicked(next.assets.slice(0, profiles[kit].slots.length).map((a) => a.id));
                  setKit(undefined);
                })
              }
            >
              <Sparkles />
              Create 15 effects
            </button>
          </div>
        </div>
      )}
      {batch && (
        <div className="panel stack">
          <div className="row">
            <h2 className="grow">A connected set of {SCENES.length} cues</h2>
            <button className="icon plain" aria-label="Close batch generator" onClick={() => setBatch(false)}>
              <X />
            </button>
          </div>
          <p>
            Start from {game.theme ? 'the game theme “' + game.theme.name + '”' : 'a new exploration theme'}. Each
            scene gets a related motif, its own arrangement and a searchable set tag. Existing assets stay intact.
          </p>
          {game.theme && (
            <small>
              {game.theme.rights.status === 'pending'
                ? 'This theme needs a rights record. Generated cues will require review.'
                : 'Each cue inherits the theme’s usage rights.'}
            </small>
          )}
          <div className="row end wrap">
            <Field label="Soundtrack seed" className="grow">
              <input
                type="number"
                min={0}
                max={4294967295}
                value={seed}
                onChange={(e) => setSeed(+e.target.value)}
              />
            </Field>
            <button
              className="primary"
              onClick={() =>
                run('Composing soundtrack', async () => {
                  const next = soundtrack(game, seed);
                  await commit(next, 'Saved ' + SCENES.length + ' related cues.');
                  setBatch(false);
                  setFavorites(false);
                  setQuery('set-' + seed);
                  setType('');
                  setPicked(next.assets.slice(0, SCENES.length).map((a) => a.id));
                })
              }
            >
              <Sparkles />
              Create {SCENES.length} cues
            </button>
          </div>
        </div>
      )}
      <section className="panel shelf">
        <div className="row wrap filters">
          <label className="search grow">
            <Search />
            <input
              type="search"
              placeholder="Find an asset, category, tag or seed…"
              aria-label="Search library"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <select
            className="inline-select"
            aria-label="Asset type"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            <option value="">All types</option>
            <option value="music">Music</option>
            <option value="effect">Effects</option>
            <option value="recording">Recordings</option>
          </select>
          <button className="heart" aria-pressed={favorites} onClick={() => setFavorites(!favorites)}>
            <Heart />
            Favorites
          </button>
        </div>
        <div className="row wrap selection">
          <label className="check">
            <input
              type="checkbox"
              checked={all}
              disabled={!filtered.length}
              onChange={() =>
                setPicked(
                  all
                    ? picked.filter((id) => !filtered.some((a) => a.id === id))
                    : [...new Set([...picked, ...filtered.map((a) => a.id)])]
                )
              }
            />
            All {filtered.length} shown
          </label>
          <small className="grow">
            {selected.length} selected{' '}
            {visibleCount < selected.length && ' · ' + (selected.length - visibleCount) + ' hidden by filters'}{' '}
            {profile && ' · ' + profile.profile.name + ' paths'}
            {profile?.key === 'mananet'
              ? target === 'ogg'
                ? ' · includes Godot soundboard'
                : ' · use Ogg for the soundboard'
              : profile?.key === 'reliquary'
                ? target === 'wav'
                  ? ' · includes browser soundboard'
                  : ' · use WAV for the soundboard'
                : ''}
          </small>
          {picked.length > 0 && (
            <button className="plain" onClick={() => setPicked([])}>
              Clear
            </button>
          )}
          {selected.length > 0 && (
            <button
              onClick={() =>
                run('Backing up selected assets', async () => {
                  sendText(slug(game.name) + '-selection.atlas.json', await backupSelection(game, picked));
                  message('Saved the selection. Restore a copy to open it as a separate project.');
                })
              }
            >
              Back up selection
            </button>
          )}
          <SelectTarget target={target} on={setTarget} />
          <button disabled={!picked.length} onClick={pack}>
            <Download />
            Export pack
          </button>
        </div>
        {!filtered.length ? (
          <div className="empty">
            <LibraryBig />
            {game.assets.length ? (
              <>
                <h2>No matching sounds</h2>
                <button
                  onClick={() => {
                    setQuery('');
                    setType('');
                    setFavorites(false);
                  }}
                >
                  Reset filters
                </button>
              </>
            ) : (
              <>
                <h2>Build your soundtrack</h2>
                <p>Save a score or effect to keep editable versions here.</p>
                <div className="row wrap">
                  <button onClick={() => go('music')}>
                    <Music2 />
                    Compose music
                  </button>
                  <button onClick={() => go('effect')}>
                    <AudioLines />
                    Make a sound
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          filtered.map((a) => (
            <AssetRow
              key={a.id + '-' + a.versions.length}
              asset={a}
              audition={audition?.id === a.id ? audition : undefined}
              listen={listen}
              checked={picked.includes(a.id)}
              check={() => setPicked((p) => (p.includes(a.id) ? p.filter((id) => id !== a.id) : [...p, a.id]))}
              expanded={opened === a.id}
              expand={() => setOpened(opened === a.id ? '' : a.id)}
            />
          ))
        )}
      </section>
      <small>
        {picked.length
          ? 'Back up selection includes all versions and linked recordings for the selected assets, including hidden rows. The game theme stays in this project. Export pack uses the latest saved versions.'
          : 'Projects live in this browser. Back up project keeps every version and original recording. A game pack includes selected renders and their recipes.'}
      </small>
    </main>
  );
}
