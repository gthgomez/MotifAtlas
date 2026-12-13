import { useMemo, useState } from 'react';
import { BookMarked, Square, Volume2 } from 'lucide-react';
import { captureTheme, isThemeTrack, midiName, ticksPerBar, type Composition } from '../../engine';
import { Field } from '../components';
import { errorText, useStudio } from '../context';
import { cleared, type Revision } from '../library/model';
import { useNoteVoice } from '../noteTools';

type Props = {
  active: boolean;
  score: Composition;
  rev: Revision;
  pause: () => void;
  clear: () => void;
};

/** Keep the default generated motif available, even after hand edits.
 * The alternate selection is deliberately explicit about the line and bars. */
export function GameTheme({ active, score, rev, pause, clear }: Props) {
  const { game, run, commit } = useStudio();
  const [selected, setSelected] = useState('');
  const [first, setFirst] = useState(1);
  const [count, setCount] = useState<1 | 2>(2);
  const tracks = score.tracks.filter(isThemeTrack);
  const track = tracks.find((t) => t.id === selected) ?? tracks[0];
  const preview = useNoteVoice(active, track?.instrumentId ?? '', score);
  const total = Math.floor(score.totalTicks / ticksPerBar(score.meta.resolved.timeSignature));
  const allowed = cleared(rev);
  const save = (source: Composition, name: string) => {
    if (!allowed) return;
    preview.stop();
    run('Setting game theme', () =>
      commit(
        { ...game, theme: { name: name.slice(0, 100).trim(), score: source, rights: rev.rights } },
        'Game theme set. Enable it under Music direction.'
      )
    );
  };
  const phrase = useMemo(() => {
    if (!track) return { error: 'Choose a pitched lead, counter or bass in the mixer.' };
    try {
      const theme = captureTheme(score, track.id, first, count);
      const primary = theme.motifs.find((m) => m.name === 'primary')!;
      const notes = primary.notes.map((n) => ({
        ...n,
        pitch: primary.anchorPitch + n.pitchOffset,
        velocity: 86,
        articulation: 'normal' as const,
      }));
      const barLabel = count === 1 ? 'bar ' + first : 'bars ' + first + '–' + (first + 1);
      const suffix = ' · ' + track.name.slice(0, 32) + ' · ' + barLabel;
      const name = score.title.slice(0, 100 - suffix.length) + suffix;
      return { theme, notes, name };
    } catch (error) {
      return { error: errorText(error) };
    }
  }, [track, score, first, count]);
  return (
    <section className="panel stack">
      <div className="row wrap">
        <div className="grow">
          <h3>
            <BookMarked /> Game theme
          </h3>
          <small className="break">
            {game.theme?.name ?? 'Reuse the generated motif or choose notes from the score.'}
          </small>
          {game.theme?.rights.status === 'documented' && <small className="break">{game.theme.rights.note}</small>}
          {(game.theme?.rights.status === 'pending' || !allowed) && (
            <small>Rights pending. Document usage in Editor and set the saved score as the theme again.</small>
          )}
        </div>
        <button
          disabled={!allowed}
          title="Use the score’s original motif"
          onClick={() => save(score, score.title)}
        >
          Set as theme
        </button>
        {game.theme && (
          <button
            onClick={() =>
              run('Removing theme', async () => {
                await commit({ ...game, theme: undefined }, 'Game theme removed');
                clear();
              })
            }
          >
            Clear theme
          </button>
        )}
      </div>
      <details
        onToggle={(e) => {
          if (!e.currentTarget.open) preview.stop();
        }}
      >
        <summary>Choose edited bars</summary>
        <div className="stack">
          <small>
            Apply note edits first. Hear this line alone, then use its pitch and rhythm as the theme. New cues
            adapt it to their key and meter.
          </small>
          <div className="grid three">
            <Field label="Theme track">
              <select
                value={track?.id ?? ''}
                onChange={(e) => {
                  preview.stop();
                  setSelected(e.target.value);
                }}
              >
                {tracks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="First bar">
              <input
                type="number"
                min={1}
                max={total - count + 1}
                value={first || ''}
                onChange={(e) => {
                  preview.stop();
                  setFirst(+e.target.value);
                }}
              />
            </Field>
            <Field label="Theme length">
              <select
                value={count}
                onChange={(e) => {
                  preview.stop();
                  setCount(e.target.value === '1' ? 1 : 2);
                }}
              >
                <option value="1">1 bar</option>
                <option value="2">2 bars</option>
              </select>
            </Field>
          </div>
          {phrase.notes ? (
            <div className="row wrap">
              <small className="grow break" aria-live="polite">
                {phrase.notes.length} notes ·{' '}
                {phrase.notes
                  .slice(0, 14)
                  .map((n) => midiName(n.pitch))
                  .join(' ')}
                {phrase.notes.length > 14 ? ' …' : ''}
              </small>
              <button
                onClick={() => {
                  if (preview.playing) preview.stop();
                  else {
                    pause();
                    void preview.play(phrase.notes);
                  }
                }}
              >
                {preview.playing ? (
                  <>
                    <Square />
                    Stop phrase
                  </>
                ) : (
                  <>
                    <Volume2 />
                    Hear phrase
                  </>
                )}
              </button>
              <button disabled={!allowed} onClick={() => save(phrase.theme, phrase.name)}>
                Use selected bars
              </button>
            </div>
          ) : (
            <small role="status">{phrase.error}</small>
          )}
        </div>
      </details>
    </section>
  );
}
