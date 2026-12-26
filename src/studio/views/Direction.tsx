import { Dice5, ListMusic, Shuffle, SlidersHorizontal, Sparkles } from 'lucide-react';
import { useState } from 'react';
import {
  cueSettings,
  DIRECTION_PRESETS,
  FORMS,
  MOODS,
  noteName,
  randomSeed,
  SCALES,
  SCALE_NAMES,
  SCENES,
  STYLES,
  type GenerationSettings,
} from '../../engine';
import { useStudio } from '../context';
import { Field, Slider } from '../components';

export function Direction({
  settings: s,
  on,
  generate,
  theme,
  useTheme,
}: {
  settings: GenerationSettings;
  on: (s: GenerationSettings) => void;
  generate: (s: GenerationSettings) => void;
  theme: boolean;
  useTheme: (next: boolean) => void;
}) {
  const { game } = useStudio();
  const [preset, setPreset] = useState('');
  const set = (patch: Partial<GenerationSettings>) => {
    setPreset('');
    on({ ...s, ...patch });
  };
  const long = s.form === 'concert' || s.form === 'journey';
  const key = s.key && s.key !== 'random' ? s.key : undefined;
  const profile = STYLES.find((st) => st.id === s.styleId);
  const meter =
    s.timeSignature ??
    (theme ? game.theme?.score.meta.resolved.timeSignature : undefined) ??
    (profile?.meters.length === 1 ? profile.meters[0] : undefined);
  // Display the written score time only for a fixed tempo and meter. The
  // playback loop may omit the introduction, and a full render adds tails.
  const perBar = meter && s.tempo && s.tempo >= 40 && s.tempo <= 260 ? (60 * meter.beats) / s.tempo : null;
  return (
    <form
      className="panel direction"
      onSubmit={(e) => {
        e.preventDefault();
        generate(s);
      }}
    >
      <h2>
        <SlidersHorizontal />
        Music direction
      </h2>
      <Field label="Starting point">
        <select
          aria-label="Starting point"
          value={preset}
          onChange={(e) => {
            const id = e.target.value;
            setPreset(id);
            if (id) {
              const d = DIRECTION_PRESETS.find((p) => p.id === id);
              on(d ? { ...d.settings, seed: s.seed } : cueSettings(id, s.seed));
            }
          }}
        >
          <option value="">Custom settings</option>
          <optgroup label="Game cues">
            {SCENES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </optgroup>
          <optgroup label="Signature sounds">
            {DIRECTION_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </optgroup>
        </select>
      </Field>
      <div className="grid two genre">
        <Field label="Scene">
          <select value={s.sceneId} onChange={(e) => set({ sceneId: e.target.value })}>
            {SCENES.map((sc) => (
              <option key={sc.id} value={sc.id}>
                {sc.id === 'route' ? 'Exploration' : sc.id === 'story' ? 'Story' : sc.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Mood">
          <select value={s.moodId} onChange={(e) => set({ moodId: e.target.value })}>
            <option value="random">Any mood</option>
            {MOODS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Musical style">
        <select title={profile?.description} value={s.styleId} onChange={(e) => set({ styleId: e.target.value })}>
          <option value="random">Any style</option>
          {STYLES.map((st) => (
            <option key={st.id} value={st.id}>
              {st.name}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid two">
        <Field label="Tempo (BPM)">
          <input
            type="number"
            placeholder="Auto"
            aria-label="Tempo (BPM)"
            title="Leave blank for automatic tempo"
            min={40}
            max={260}
            step="any"
            value={s.tempo ?? ''}
            onChange={(e) => set({ tempo: e.target.value ? Number(e.target.value) : undefined })}
          />
        </Field>
        <Field label="Length">
          <select
            aria-label="Length (bars)"
            title="Approximate full score time, including any intro"
            value={s.bars}
            onChange={(e) => set({ bars: +e.target.value })}
          >
            {Array.from({ length: s.form === 'journey' ? 23 : 15 }, (_, i) => (i + 2) * 4).map((b) => (
              <option key={b} value={b} disabled={long && b < 32}>
                {b} bars{perBar ? ' · ' + Math.round(perBar * b) + 's' : ''}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="grid two key-row">
        <Field label="Key">
          <select
            value={key?.rootPc ?? ''}
            onChange={(e) =>
              set({
                key: e.target.value === '' ? 'random' : { rootPc: +e.target.value, mode: key?.mode ?? 'major' },
              })
            }
          >
            <option value="">Auto</option>
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i} value={i}>
                {noteName(i)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Scale">
          <select
            value={key?.mode ?? ''}
            onChange={(e) =>
              set({ key: e.target.value ? { rootPc: key?.rootPc ?? 0, mode: e.target.value } : 'random' })
            }
          >
            <option value="">Auto</option>
            {SCALE_NAMES.map((k) => (
              <option key={k} value={k}>
                {SCALES[k]!.label.split(' (')[0]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="sliders">
        <Slider label="Intensity" value={s.intensity} on={(intensity) => set({ intensity })} />
        <Slider label="Complexity" value={s.complexity} on={(complexity) => set({ complexity })} />
        <Slider label="Variation" value={s.variation} on={(variation) => set({ variation })} />
      </div>
      <Field label="Musical arc">
        <select value={s.arc ?? ''} onChange={e => set({ arc: (e.target.value || undefined) as GenerationSettings['arc'] })}>
          <option value="">Scene default</option>
          <option value="surge">Build to a strong return</option>
          <option value="resolve">Rise and settle</option>
        </select>
      </Field>
      <details>
        <summary>Structure options</summary>
        <Field label="Meter">
          <select
            aria-label="Meter"
            value={s.timeSignature?.beats ?? 0}
            onChange={(e) =>
              set({ timeSignature: +e.target.value ? { beats: +e.target.value, beatUnit: 4 } : undefined })
            }
          >
            <option value="0">Style preference</option>
            <option value="4">4/4</option>
            <option value="3">3/4</option>
          </select>
        </Field>
        <Field label="Form">
          <select aria-label="Form" value={s.form ?? 'random'} onChange={(e) => {
            const form = e.target.value;
            set({ form, bars: (form === 'concert' || form === 'journey') && s.bars < 32
              ? 64 : Math.min(s.bars, form === 'journey' ? 96 : 64) });
          }}>
            <option value="random">Automatic</option>
            {FORMS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </Field>
        {s.form === 'journey' && <p>32–96 bars. The seed shapes the section lengths, two key changes,
          a false return and a transformed reprise. Try 80 bars at 72 BPM.</p>}
        {s.form === 'concert' && <p>32–64 bars with a key change, a shared melody and a coda.
          For a three-minute piece, try 64 bars in 4/4 at 80 BPM.</p>}
        <label className="check">
          <input type="checkbox" checked={s.expressive ?? long}
            onChange={e => set({ expressive: e.target.checked })} />
          Expressive phrasing
        </label>
        {s.orchestration === 'studio' &&
          profile?.arrangement.battleMotion &&
          ['battle', 'boss'].includes(s.sceneId) && (
            <Field label="Drum fills">
              <select
                value={s.drumRolls ? 'roll' : 'turn'}
                onChange={(e) => set({ drumRolls: e.target.value === 'roll' })}
              >
                <option value="turn">Light tom pickup</option>
                <option value="roll">Driving snare roll</option>
              </select>
            </Field>
          )}
      </details>
      {game.theme && (
        <label className="check">
          <input type="checkbox" checked={theme} onChange={(e) => useTheme(e.target.checked)} />
          Use game theme · {game.theme.name}
        </label>
      )}
      <div className="row end">
        <Field label="Seed" className="grow">
          <input
            aria-label="Seed (deterministic)"
            type="number"
            min="0"
            max="4294967295"
            required
            value={s.seed}
            onChange={(e) => set({ seed: +e.target.value })}
          />
        </Field>
        <button
          type="button"
          className="icon"
          title="Randomize seed"
          aria-label="Randomize seed"
          onClick={() => set({ seed: randomSeed() })}
        >
          <Dice5 />
        </button>
      </div>
      <div className="row">
        <button className="primary grow" title="Generate music using the current seed">
          <Sparkles />
          Generate music
        </button>
        <button
          type="button"
          className="icon"
          aria-label="New Composition · new seed"
          title="Generate with a new seed"
          onClick={() => generate({ ...s, seed: randomSeed() })}
        >
          <Shuffle />
        </button>
      </div>
    </form>
  );
}
