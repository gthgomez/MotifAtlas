import { generateComposition } from './composer';
import { motifFromSnapshot } from './motifs';
import { DIRECTION_PRESETS } from '../profiles/reference-styles';
import type { Composition, GenerationSettings, NoteEvent } from '../core/types';
import { getScene } from '../profiles/scenes';
import { validateNoteEvent } from '../core/validation';

function scene(
  sceneId: string,
  styleId: string,
  moodId: string,
  tempo: number,
  bars: number,
  intensity: number,
  complexity: number,
  mode: string,
  rootPc: number,
  beats = 4
): Omit<GenerationSettings, 'seed'> {
  return {
    sceneId,
    styleId,
    moodId,
    tempo,
    bars,
    intensity,
    complexity,
    variation: 0.35,
    key: { mode, rootPc },
    timeSignature: { beats, beatUnit: 4 },
    form: getScene(sceneId).forms[0],
  };
}

/** Starting points for music direction. Changing a scene alone is still
 * supported and never silently replaces the user's sound or meter. */
export const CUE_RECIPES: Record<string, Omit<GenerationSettings, 'seed'>> = {
  route: scene('route', 'brassbound-expedition', 'adventurous', 126, 24, 0.63, 0.53, 'major', 7),
  town: DIRECTION_PRESETS[2]!.settings,
  forest: scene('forest', 'pastoral-hearth', 'mysterious', 105, 24, 0.38, 0.46, 'dorian', 2),
  dungeon: scene('dungeon', 'ancient-monarch', 'ominous', 94, 16, 0.44, 0.45, 'phrygian', 4),
  battle: {
    ...DIRECTION_PRESETS[0]!.settings,
    sceneId: 'battle',
    drumRolls: true,
    key: { mode: 'minor', rootPc: 2 },
  },
  boss: { ...DIRECTION_PRESETS[1]!.settings, key: { mode: 'harmonicMinor', rootPc: 5 } },
  victory: scene('victory', 'brassbound-expedition', 'triumphant', 160, 8, 0.89, 0.53, 'major', 2),
  defeat: scene('defeat', 'silverlight-reverie', 'melancholic', 84, 8, 0.22, 0.24, 'minor', 9, 3),
  menu: scene('menu', 'pocket-pixel', 'peaceful', 108, 16, 0.25, 0.36, 'major', 0),
  story: scene('story', 'tidal-glass', 'melancholic', 76, 16, 0.35, 0.31, 'dorian', 7),
};

export function cueSettings(id: string, seed: number): GenerationSettings {
  getScene(id);
  return { ...CUE_RECIPES[id]!, seed, orchestration: 'studio' };
}

/** Share a theme across a game. Reuse the first cell and its meter.
 * Reharmonize against the chosen destination mode, preserving tonic by default. */
export function composeCue(settings: GenerationSettings, theme?: Composition): Composition {
  // cueSettings opts into the new arrangement. The three recovered
  // signature presets and native v1 recipes keep their original patches.
  if (!theme) return generateComposition(settings);
  const meter = settings.timeSignature ?? theme.meta.resolved.timeSignature;
  const primary = motifFromSnapshot(
    theme.motifs.find((m) => m.name === 'primary') ?? theme.motifs[0]!,
    theme.meta.resolved.timeSignature
  );
  const factor = meter.beats / theme.meta.resolved.timeSignature.beats;
  const key = !settings.key || settings.key === 'random' ? theme.meta.resolved.key : settings.key;
  const delta = key.rootPc - theme.meta.resolved.key.rootPc;
  primary.anchorPitch = Math.max(0, Math.min(127, primary.anchorPitch + delta));
  const line = primary.notes;
  const starts = line.map((n) => Math.round(n.start * factor));
  // A compressed run of very short notes can round to duplicate onsets.
  // Keep ordered phrases monophonic. A backward pass borrows space from
  // the left if the forward pass spilled over a bar line.
  const mono = line.every((n, i) => !i || line[i - 1]!.start + line[i - 1]!.duration <= n.start);
  if (mono && factor < 1) {
    const bar = theme.ppq * theme.meta.resolved.timeSignature.beats;
    for (let i = 1; i < starts.length; i++) starts[i] = Math.max(starts[i]!, starts[i - 1]! + 1);
    for (let i = starts.length - 1; i >= 0; i--) {
      const boundary = (Math.floor(line[i]!.start / bar) + 1) * meter.beats * theme.ppq;
      starts[i] = Math.min(starts[i]!, (starts[i + 1] ?? Infinity) - 1, boundary - 1);
      if (starts[i]! < 0) throw new Error('Too many notes to fit the new meter.');
    }
  }
  primary.notes = line.map((n, i) => {
    const start = starts[i]!;
    const end = Math.round((n.start + n.duration) * factor);
    const gate = mono ? Math.min(end, starts[i + 1] ?? Infinity) : end;
    return { ...n, start, duration: Math.max(1, gate - start) };
  });
  primary.transformations.push('Theme from ' + theme.id);
  return generateComposition(
    { ...settings, key, timeSignature: meter, variationOf: theme.id },
    { motifs: { primary } }
  );
}

export type NoteChange = Partial<Pick<NoteEvent, 'start' | 'duration' | 'velocity' | 'pitch' | 'articulation'>>;

/** Edit by index because older scores can reuse generated labels and IDs. */
export function editNote(c: Composition, trackId: string, index: number, patch: NoteChange | null): Composition {
  const track = c.tracks.find((t) => t.id === trackId);
  if (
    !track ||
    !Number.isInteger(index) ||
    index < 0 ||
    index > track.events.length ||
    (!patch && index === track.events.length)
  ) {
    throw new Error('Select a track and note first.');
  }
  const events = track.events.slice();
  if (!patch) {
    if (events.length < 2) throw new Error('Keep one note or mute the track.');
    events.splice(index, 1);
  } else {
    const next: NoteEvent = {
      ...(events[index] ?? {
        id: 'edit-' + (patch.start ?? 0) + '-' + index,
        pitch: 60,
        velocity: 90,
        start: 0,
        duration: c.ppq,
        articulation: 'normal',
      }),
      ...patch,
      label: 'Hand edit',
    };
    const issues = validateNoteEvent(next, 'Note');
    const end = next.start + next.duration;
    if (
      issues.length ||
      end > c.totalTicks ||
      (next.start < c.loop.endTick && end > c.loop.endTick) ||
      !['normal', 'accent', 'legato', 'tenuto', 'staccato'].includes(next.articulation)
    ) {
      throw new Error('Check pitch, strength and timing. Keep the note inside the cue and loop.');
    }
    const mono = ['lead', 'counter', 'bass'].includes(track.role);
    if (
      events.some(
        (e, i) =>
          i !== index &&
          (mono || e.pitch === next.pitch) &&
          next.start < e.start + e.duration &&
          end > e.start &&
          (!events[index] ||
            next.start !== events[index]!.start ||
            next.duration !== events[index]!.duration ||
            !mono)
      )
    ) {
      throw new Error('This note would overlap another voice. Try a shorter duration or a different start.');
    }
    events[index] = next;
    events.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  }
  return { ...c, tracks: c.tracks.map((t) => (t === track ? { ...track, events } : t)) };
}
