import { useState, type ReactNode } from 'react';
import { ArrowLeftRight, CopyPlus, Download, Save, Tags } from 'lucide-react';
import { sendText, useStudio, withFile, type Draft } from './context';
import { slug } from './bridge';
import { backupDraft, type Rights } from './library/model';
import type { Target } from './library/render';
export function Field({
  label,
  children,
  className = '',
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={'field ' + className}>
      <span>{label}</span>
      {children}
    </label>
  );
}
export function Slider({
  label,
  value,
  on,
  min = 0,
  max = 1,
  step = 0.01,
  unit,
  disabled = false,
}: {
  label: string;
  value: number;
  on: (n: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  disabled?: boolean;
}) {
  const display = unit === undefined ? Math.round(value * 100) + '%' : Number(value.toFixed(3)) + unit;
  return (
    <label className="slider">
      <span>
        {label}
        <b>{display}</b>
      </span>
      <input
        type="range"
        aria-label={label}
        value={value}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onChange={(e) => on(Number(e.target.value))}
      />
    </label>
  );
}
export function SelectTarget({ target, on }: { target: Target; on: (t: Target) => void }) {
  return (
    <select
      aria-label="Export format"
      className="inline-select"
      value={target}
      onChange={(e) => on(e.target.value as Target)}
    >
      <option value="wav">WAV · 16 bit</option>
      <option value="ogg">Ogg Vorbis</option>
      <option value="roblox">Roblox · Ogg</option>
    </select>
  );
}
export function SaveButton({
  draft,
  done,
  disabled = false,
}: {
  draft: Draft;
  done: (id: string) => void;
  disabled?: boolean;
}) {
  const { save, run, game, message } = useStudio();
  const [failed, setFailed] = useState(false);
  const store = (asNew = false) =>
    run('Saving', async () => {
      try {
        const id = await save(draft, asNew);
        setFailed(false);
        done(id);
      } catch (error) {
        setFailed(true);
        throw error;
      }
    });
  return (
    <div className="row tight wrap">
      <button className="primary" disabled={disabled} onClick={() => store()}>
        <Save />
        {draft.id ? 'Save version' : 'Save to library'}
      </button>
      {failed && (
        <button
          disabled={disabled}
          title="Save this draft and its source files as a separate project"
          onClick={() =>
            run('Backing up draft', async () => {
              sendText(
                slug(draft.name) + '-draft.atlas.json',
                await backupDraft(withFile(game, draft), draft.name, draft.rev)
              );
              message('Draft downloaded. Restore the file as a separate project.');
            })
          }
        >
          <Download />
          Back up draft
        </button>
      )}
      {draft.id && (
        <button
          className="icon"
          title="Save as new asset"
          aria-label="Save as new asset"
          disabled={disabled}
          onClick={() => store(true)}
        >
          <CopyPlus />
        </button>
      )}
    </div>
  );
}
export function RightsEditor({ rights, on }: { rights: Rights; on: (rights: Rights) => void }) {
  return (
    <div className="rights">
      <h3>
        <Tags />
        Usage rights
      </h3>
      {rights.status === 'generated' ? (
        <p>{rights.note}</p>
      ) : (
        <>
          <p>
            Record the creator, permission or license, and any required credit. Check permission to distribute
            across your target games.
          </p>
          <label className="field">
            <span>Source and terms</span>
            <textarea
              maxLength={1500}
              value={rights.note}
              onChange={(e) => on({ status: 'pending', note: e.target.value })}
            />
          </label>
          <label className="check">
            <input
              type="checkbox"
              disabled={rights.note.trim().length < 5}
              checked={rights.status === 'documented'}
              onChange={(e) => on({ ...rights, status: e.target.checked ? 'documented' : 'pending' })}
            />
            I have rights to use and distribute this audio
          </label>
        </>
      )}
    </div>
  );
}
type NamedTake = { name: string; dirty: boolean };

/** Keep both sides of a comparison plus a bounded, session-only list.
 * Never evict edited material while a reproducible clean take can go. */
export function useTakes<T extends NamedTake>() {
  const [previous, save] = useState<T[]>([]);
  const [b, setB] = useState(false);
  const push = (current: T, index?: number) => {
    const retained = previous.slice();
    if (index !== undefined) retained.splice(index, 1);
    if (retained.length >= 12) {
      const clean = retained.map((t) => t.dirty).lastIndexOf(false);
      if (
        clean < 0 &&
        !window.confirm(
          'There are twelve other unsaved takes. Discard the oldest, “' +
            retained[retained.length - 1]!.name +
            '”?'
        )
      )
        return false;
      retained.splice(clean, 1);
    }
    save([current, ...retained]);
    setB(index === 0 ? !b : true);
    return true;
  };
  return { previous, b, push, dirty: previous.some((t) => t.dirty) };
}

export function Compare<T extends NamedTake>({
  history,
  on,
  label,
}: {
  history: { previous: T[]; b: boolean };
  on: (t: T, index: number) => void;
  label: (t: T) => string;
}) {
  const { previous, b } = history;
  const other = previous[0];
  return (
    <div className="row tight">
      <button
        onClick={() => other && on(other, 0)}
        disabled={!other}
        title={other ? 'Compare with ' + other.name : 'Generate another take to compare'}
        aria-label={other ? 'Switch to take ' + (b ? 'A' : 'B') : 'A / B'}
      >
        <ArrowLeftRight />
        {other ? 'Switch to take ' + (b ? 'A' : 'B') : 'A / B'}
      </button>
      {previous.length > 1 && (
        <select
          className="inline-select take-history"
          aria-label="Previous takes"
          title="Recall a take from this session"
          value=""
          onChange={(e) => {
            if (e.target.value === '') return;
            const index = Number(e.target.value);
            on(previous[index]!, index);
          }}
        >
          <option value="">History · {previous.length}</option>
          {previous.map((t, i) => (
            <option key={i} value={i}>
              {i + 1}. {t.name || 'Untitled'} · {label(t)}
              {t.dirty ? ' · unsaved' : ''}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
export function AssetTitle({ value, on }: { value: string; on: (s: string) => void }) {
  return (
    <input
      value={value}
      aria-label="Asset name"
      className="asset-name"
      maxLength={100}
      onChange={(e) => on(e.target.value)}
      placeholder="Name your asset"
    />
  );
}
export function useUndo<T>(initial: T) {
  const [state, setState] = useState<{ past: T[]; value: T; future: T[] }>({
    past: [],
    value: initial,
    future: [],
  });
  return {
    value: state.value,
    set: (value: T) => setState((s) => ({ past: [...s.past.slice(-39), s.value], value, future: [] })),
    reset: (value: T) => setState({ past: [], value, future: [] }),
    undo: state.past.length
      ? () =>
          setState((s) => ({
            past: s.past.slice(0, -1),
            value: s.past[s.past.length - 1]!,
            future: [s.value, ...s.future],
          }))
      : undefined,
    redo: state.future.length
      ? () => setState((s) => ({ past: [...s.past, s.value], value: s.future[0]!, future: s.future.slice(1) }))
      : undefined,
  };
}
