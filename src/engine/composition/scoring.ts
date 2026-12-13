import type { ArrangedParts } from '../arrangement/arranger';
import type { HarmonyEvent, NoteEvent } from '../core/types';
import { PPQ } from '../core/types';
import { ticksPerBar } from '../core/time';
import { makeChord, voiceLeadChord } from '../theory/harmony';
import { harmonyAt } from './progression';
import type { GenContext } from './context';

export function isSting(sceneId: string) {
  return sceneId === 'victory' || sceneId === 'defeat';
}

// Fix the harmonic destination before generating any instruments, including
// on half-bar grids. A win or a loss has an ending, unlike a combat loop.
export function prepareEnding(ctx: GenContext) {
  if (!isSting(ctx.scene.id)) return;
  const bar = ticksPerBar(ctx.meter);
  const start = ctx.totalTicks - bar * 2;
  ctx.harmony = ctx.harmony.filter((h) => h.start < start);
  const before = ctx.harmony[ctx.harmony.length - 1]!;
  before.duration = start - before.start;
  const sectionId = ctx.sections[ctx.sections.length - 1]!.id;
  const root = ctx.key.rootPc;
  const dominant = (root + 7) % 12;
  const v = voiceLeadChord(before.chord.tones, dominant, 'dom7', 4, 48, 76, ctx.rng.harmony);
  const quality = ctx.diatonic[0]!.triad;
  const i = voiceLeadChord(v, root, quality, 3, 48, 74, ctx.rng.harmony);
  ctx.harmony.push(
    { start, duration: bar, chord: makeChord(dominant, 'dom7', v, dominant), sectionId },
    { start: start + bar, duration: bar, chord: makeChord(root, quality, i, root), sectionId }
  );
}

const note = (label: string, pitch: number, start: number, duration: number, velocity: number): NoteEvent => ({
  id: label + '-' + start + '-' + pitch,
  label,
  pitch,
  start,
  duration,
  velocity,
  articulation: duration < PPQ ? 'staccato' : 'tenuto',
});
const atOrAbove = (pc: number, lo: number) => lo + ((pc - (lo % 12) + 12) % 12);

function waltz(ctx: GenContext, parts: ArrangedParts) {
  parts.bass = [];
  parts.harmony = [];
  parts.pad = [];
  parts.percussion = [];
  for (let bar = 0; bar < ctx.bars; bar++) {
    const down = bar * ticksPerBar(ctx.meter);
    const chord = harmonyAt(ctx.harmony, down)!.chord;
    parts.percussion.push(note('Soft pulse', 36, down, 180, bar % 4 === 0 ? 53 : 39));
    if (bar % 4 !== 3) parts.percussion.push(note('Brush', 42, down + PPQ * 2, 140, 34));
    parts.bass.push(note('Downbeat', atOrAbove(chord.bassPc, 35), down, 400, bar % 2 ? 75 : 88));
    for (let beat = 1; beat < ctx.meter.beats; beat++) {
      const start = down + beat * PPQ;
      const tones = harmonyAt(ctx.harmony, start)!.chord.tones;
      // Lightly lean into beat two. Leave a rest at the end of each answer.
      if (bar % 4 === 3 && beat === ctx.meter.beats - 1) continue;
      for (const p of new Set(tones.slice(-3))) {
        parts.harmony.push(note('Afterbeat', p, start, beat === 1 ? 300 : 215, beat === 1 ? 69 : 51));
      }
    }
  }
}

function closePhrase(ctx: GenContext, parts: ArrangedParts) {
  const win = ctx.scene.id === 'victory';
  const bar = ticksPerBar(ctx.meter);
  const end = ctx.totalTicks;
  const cadence = end - 2 * bar;
  const root = atOrAbove(ctx.key.rootPc, win ? 68 : 50);
  for (const events of Object.values(parts) as NoteEvent[][]) {
    for (let n = events.length - 1; n >= 0; n--) {
      const e = events[n]!;
      if (e.start >= cadence) events.splice(n, 1);
      else e.duration = Math.min(e.duration, cadence - e.start);
    }
  }
  const [v, i] = ctx.harmony.slice(-2) as [HarmonyEvent, HarmonyEvent];
  for (const h of [v, i]) {
    const duration = bar - (win && h === v ? 120 : 24);
    const velocity = win ? (h === i ? 102 : 86) : h === i ? 49 : 62;
    for (const p of new Set(h.chord.tones)) parts.harmony.push(note('Cadence', p, h.start, duration, velocity));
    parts.bass.push(note('Root', atOrAbove(h.chord.rootPc, 33), h.start, duration, velocity));
  }
  // A short rhythmic call on the dominant, or a descending sigh. All the
  // shown offsets until the last downbeat are members of V7.
  if (win) {
    const steps = [
      [0, -5, 390],
      [bar - 960, -1, 180],
      [bar - 720, 2, 180],
      [bar - 480, 5, 380],
      [bar, 0, bar - 60],
    ];
    for (const [k, step] of steps.entries()) {
      const [offset, pitch, gate] = step as [number, number, number];
      parts.lead.push(note('Salute', root + pitch, cadence + offset, gate, 90 + k * 7));
    }
    parts.percussion.push(note('Cymbal', 49, end - bar, 420, 95));
  } else {
    parts.lead.push(
      note('Sigh', root + 7, cadence, bar - PPQ, 72),
      note('Sigh', root + 5, end - bar - PPQ, PPQ, 60),
      note('Settle', root, end - bar, bar - 42, 51)
    );
  }
}

export function scoreScene(ctx: GenContext, parts: ArrangedParts) {
  const scene = ctx.scene.id;
  const bar = ticksPerBar(ctx.meter);
  if (ctx.style.id === 'clockwork-waltz') waltz(ctx, parts);
  if (ctx.style.id === 'tidal-glass') {
    parts.percussion = parts.percussion.filter((e) => e.start % (bar * 2) === 0 && e.pitch === 36);
    for (const e of parts.percussion) e.velocity = 36;
    for (const e of parts.lead) e.velocity = Math.round(e.velocity * 0.76);
  }
  switch (scene) {
    case 'forest':
      // Alternate foreground calls and a weaker echo in the answering bar.
      parts.counter = parts.lead
        .filter((e) => e.start % (2 * bar) < bar && e.start + bar < ctx.totalTicks)
        .map((e) => {
          const start = e.start + bar;
          const chord = harmonyAt(ctx.harmony, start)!.chord;
          const nearest = chord.tones.reduce((a, b) =>
            Math.abs(b - e.pitch + 7) < Math.abs(a - e.pitch + 7) ? b : a
          );
          return note(
            'Canopy echo',
            nearest,
            start,
            Math.min(300, e.duration),
            Math.max(1, Math.round(e.velocity * 0.63))
          );
        });
      parts.lead = parts.lead.filter((e) => e.start % (2 * bar) < bar || e.start % bar >= bar * 0.6);
      parts.percussion = parts.percussion.filter((e) => [42, 70, 51].includes(e.pitch) && e.start % PPQ === 0);
      break;
    case 'story':
    case 'defeat':
      parts.percussion = [];
      parts.timpani = [];
      if (scene === 'defeat') parts.counter = [];
      for (const events of [parts.lead, parts.harmony, parts.bass, parts.pad, parts.counter]) {
        for (const e of events) {
          const phase = e.start / ctx.totalTicks;
          const envelope = scene === 'defeat' ? 0.84 - phase * 0.4 : 0.54 + 0.4 * Math.sin(phase * Math.PI);
          e.velocity = Math.max(1, Math.round(e.velocity * envelope));
        }
      }
      break;
    case 'menu':
      parts.timpani = [];
      parts.counter = [];
      parts.percussion = parts.percussion.filter((e) => e.start % (PPQ * 2) === 0 && e.pitch === 36);
      for (const e of parts.lead) e.velocity = Math.max(1, Math.round(e.velocity * 0.74));
      break;
  }
  if (isSting(scene)) closePhrase(ctx, parts);
}
