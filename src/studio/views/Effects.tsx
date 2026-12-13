import { useMemo, useState } from 'react';
import {
  AudioLines,
  CopyPlus,
  Dice5,
  Download,
  Layers,
  RotateCcw,
  Scissors,
  Search,
  Shuffle,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  defaultEdit,
  defaultSfx,
  deriveSeed,
  randomSeed,
  SFX_PRESETS,
  validateSfx,
  varySfx,
  type SfxRecipe,
} from '../../engine';
import { AssetTitle, Compare, Field, SaveButton, Slider, useTakes } from '../components';
import { slug } from '../bridge';
import { useStudio, useDirty, type Draft, sendText, errorText } from '../context';
import { original, pending, revision, saveAsset, type Rights } from '../library/model';
import { ExportAudio, Meters, Preview } from './Preview';
import { useAudio } from '../useAudio';
type Take = { recipe: SfxRecipe; name: string; dirty: boolean; id?: string; rights: Rights };
const preset = (recipe: SfxRecipe) => SFX_PRESETS.find((s) => s.id === recipe.presetId)!;
const take = (recipe: SfxRecipe, options: Partial<Take> = {}): Take => ({
  recipe,
  name: preset(recipe).name,
  dirty: false,
  rights: original(),
  ...options,
});
const categories = [...new Set(SFX_PRESETS.map((p) => p.category))];
export function Effects({ initial, active }: { initial?: Draft; active: boolean }) {
  const { run, game, message, go, commit } = useStudio();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('');
  const history = useTakes<Take>();
  const [current, set] = useState<Take>(() =>
    initial?.rev.source.kind === 'effect'
      ? take(initial.rev.source.recipe, { id: initial.id, name: initial.name, rights: initial.rev.rights })
      : take(defaultSfx('coin', 9137))
  );
  const { recipe: s, name, rights } = current;
  const edit = useMemo(() => defaultEdit(s.loop), [s.loop]);
  const output = useAudio(active, s, edit);
  const filtered = SFX_PRESETS.filter(
    (p) =>
      (!kind || p.category === kind) &&
      [p.name, p.id, p.description, p.category].join(' ').toLowerCase().includes(query.trim().toLowerCase())
  );
  const rev = revision({ kind: 'effect', recipe: s }, rights);
  const draft = { id: current.id, name, rev };
  const p = preset(s);
  useDirty('effect', current.dirty || history.dirty);
  const swap = (next: Take, index?: number) => {
    if (!history.push(current, index)) return false;
    set(next);
    return true;
  };
  const change = (patch: Partial<SfxRecipe>) => {
    try {
      set({ ...current, dirty: true, recipe: validateSfx({ ...s, ...patch }) });
    } catch (e) {
      message(errorText(e), true);
    }
  };
  const generate = (n: number) => swap(take(varySfx(s, n), { name, rights, dirty: true }));
  function batch() {
    run('Generating four variations', async () => {
      if (!s.variation) throw new Error('Raise the variation amount first.');
      let next = game;
      for (let i = 1; i <= 4; i++) {
        const recipe = varySfx(s, deriveSeed(s.seed, 'family-' + i));
        next = saveAsset(next, name.trim().slice(0, 94) + ' · ' + i, revision({ kind: 'effect', recipe }, rights));
      }
      await commit(next, 'Saved four variations to ' + game.name);
    });
  }
  return (
    <main className="two-pane">
      <section className="panel presets">
        <h2>
          <AudioLines />
          Sound effects
        </h2>
        <label className="search">
          <Search />
          <input
            aria-label="Search effects"
            placeholder="Find a sound…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <select aria-label="Effect category" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">All categories · {SFX_PRESETS.length}</option>
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <div className="preset-list">
          {filtered.map((v) => (
            <button
              key={v.id}
              className="plain"
              aria-pressed={p.id === v.id}
              onClick={() => swap(take(defaultSfx(v.id, s.seed)))}
            >
              <AudioLines />
              <span className="grow">
                {v.name}
                <small>{v.category}</small>
              </span>
              <small>{v.duration}s</small>
            </button>
          ))}
          {!filtered.length && <p>No matching presets. Try another category or search term.</p>}
        </div>
      </section>
      <div className="stack">
        <section className="panel stack">
          <div className="row wrap">
            <div className="grow">
              <div className="eyebrow">
                {p.category} · Seed {s.seed}
              </div>
              <AssetTitle value={name} on={(name) => set({ ...current, name, dirty: true })} />
            </div>
            <Compare history={history} on={swap} label={(t) => t.recipe.duration + ' s · seed ' + t.recipe.seed} />
            <button onClick={() => generate(deriveSeed(s.seed, 'variation'))}>
              <Shuffle />
              Vary effect
            </button>
            <SaveButton
              draft={draft}
              done={(id) => set({ ...current, id, dirty: false })}
              disabled={!output || 'error' in output}
            />
          </div>
          <p>{p.description}</p>
          {!output ? (
            <div className="pending">Synthesizing…</div>
          ) : 'error' in output ? (
            <div role="alert">{output.error}</div>
          ) : (
            <>
              <Preview pcm={output.audio.pcm} active={active} loop={s.loop} label="Preview effect" />
              <Meters stats={output.audio.stats} />
              <div className="row wrap">
                <div className="grow">
                  <ExportAudio draft={draft} pcm={output.audio.pcm} stats={output.audio.stats} />
                </div>
                <button onClick={() => go('editor', draft)}>
                  <Scissors />
                  Edit audio
                </button>
              </div>
            </>
          )}
        </section>
        <section className="panel stack">
          <div className="row wrap">
            <h2 className="grow">
              <Sparkles />
              Shape the sound
            </h2>
            <label className="check">
              <input type="checkbox" checked={s.loop} onChange={(e) => change({ loop: e.target.checked })} />
              Seamless loop
            </label>
            <button onClick={() => swap(take(defaultSfx(p.id, s.seed)))}>
              <RotateCcw />
              Reset preset
            </button>
          </div>
          <div className="grid three">
            <Slider
              label="Pitch"
              min={-24}
              max={24}
              step={1}
              unit=" st"
              value={s.pitch}
              on={(pitch) => change({ pitch })}
            />
            <Slider
              label="Duration"
              min={0.04}
              max={12}
              step={0.01}
              unit=" s"
              value={s.duration}
              on={(duration) => change({ duration })}
            />
            <Slider label="Brightness" value={s.brightness} on={(brightness) => change({ brightness })} />
            <Slider
              label="Attack"
              min={0}
              max={Math.max(s.duration, s.attack)}
              step={0.001}
              unit=" s"
              value={s.attack}
              on={(attack) => change({ attack })}
            />
            <Slider
              label="Release"
              min={0}
              max={Math.max(s.duration, s.release)}
              step={0.001}
              unit=" s"
              value={s.release}
              on={(release) => change({ release })}
            />
            <Slider label="Variation amount" value={s.variation} on={(variation) => change({ variation })} />
          </div>
          <div className="row end wrap">
            <Field label="Effect seed" className="grow">
              <input
                aria-label="Effect seed"
                type="number"
                min={0}
                max={4294967295}
                value={s.seed}
                onChange={(e) => change({ seed: +e.target.value })}
              />
            </Field>
            <button className="icon" aria-label="Random effect seed" onClick={() => generate(randomSeed())}>
              <Dice5 />
            </button>
            <button onClick={batch}>
              <CopyPlus />
              Save four variations
            </button>
          </div>
        </section>
        <section className="panel stack">
          <div className="row wrap">
            <h2 className="grow">
              <Layers />
              Layers
            </h2>
            <select
              aria-label="Add layer from preset"
              className="inline-select"
              value=""
              disabled={s.layers.length >= 8}
              onChange={(e) => {
                if (e.target.value)
                  change({ layers: [...s.layers, defaultSfx(e.target.value, s.seed).layers[0]!] });
              }}
            >
              <option value="">Add a layer…</option>
              {SFX_PRESETS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} · {defaultSfx(v.id, s.seed).layers[0]!.name}
                </option>
              ))}
            </select>
          </div>
          {s.layers.map((layer, i) => {
            const update = (patch: Partial<typeof layer>) =>
              change({ layers: s.layers.map((l, j) => (i === j ? { ...l, ...patch } : l)) });
            return (
              <div className="fx-layer" key={i}>
                <div>
                  <strong>{layer.name}</strong>
                  <small>{[...new Set(layer.events.map((e) => e.source))].join(' + ')}</small>
                </div>
                <Slider label="Level" value={layer.gain} on={(gain) => update({ gain })} />
                <Slider
                  label="Tuning"
                  min={-24}
                  max={24}
                  step={1}
                  unit=" st"
                  value={layer.pitch}
                  on={(pitch) => update({ pitch })}
                />
                <Slider label="Pan" min={-1} max={1} unit="" value={layer.pan} on={(pan) => update({ pan })} />
                <button
                  className="icon plain"
                  disabled={s.layers.length === 1}
                  aria-label={'Remove ' + layer.name}
                  onClick={() => change({ layers: s.layers.filter((_, j) => j !== i) })}
                >
                  <Trash2 />
                </button>
              </div>
            );
          })}
        </section>
        <section className="panel row wrap">
          <h3 className="grow">Reusable recipe</h3>
          <button onClick={() => sendText(slug(name) + '.sfx.json', JSON.stringify(s, null, 2))}>
            <Download />
            Save recipe
          </button>
          {active && (
            <label className="button file">
              <Upload />
              Open recipe
              <input
                type="file"
                accept=".json"
                aria-label="Import effect recipe"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file)
                    run('Reading recipe', async () => {
                      if (file.size > 100000) throw new Error('Recipe exceeds 100 KB.');
                      const recipe = validateSfx(JSON.parse(await file.text()));
                      if (swap(take(recipe, { rights: pending(), dirty: true })))
                        message('Imported effect. Record rights in Editor before exporting.');
                    });
                }}
              />
            </label>
          )}
        </section>
      </div>
    </main>
  );
}
