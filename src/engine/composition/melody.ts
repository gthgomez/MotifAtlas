import { TICKS_PER_16TH, ticksPerBar } from '../core/time';
import type { NoteEvent } from '../core/types';
import { pitchClass } from '../theory/scales';
import { chordPitchClasses } from '../theory/chords';
import type { GenContext, PlannedSection } from './context';
import {
  augmentMotif,
  developPhraseCell,
  cadentialMotif,
  expandMotif,
  fragmentMotif,
  invertMotif,
  motifFromSnapshot,
  ornamentMotif,
  registerShiftMotif,
  rhythmicVariationMotif,
  sequenceMotif,
  transposeMotif,
  type MotifSpec,
} from './motifs';
import { chordPcs, harmonyAt } from './progression';
import {battleMotion,shapeBattlePart} from './battle';

/**
 * Melody generator. Question-and-answer phrasing over the harmony timeline,
 * motif transformations gated by section role and style preferences, and
 * chord-tone repair on strong beats so melody and harmony never fight.
 */

type MotifSource = 'primary' | 'contrast';

interface PhrasePlan {
  source: MotifSource;
  transforms: Array<(m: MotifSpec, ctx: GenContext) => MotifSpec>;
  cadence: 'open' | 'closed' | 'sustain';
  densityScale: number;
  velocityBoost: number;
}

export function generateSectionMelody(
  ctx: GenContext,
  section: PlannedSection,
  primary: MotifSpec,
  contrast: MotifSpec,
): NoteEvent[] {
  const tpBar = ticksPerBar(ctx.meter);
  const sectionStart = section.startBar * tpBar;
  const phraseBars = choosePhraseLength(ctx, section.barCount);
  const phraseCount = Math.max(1, ctx.style.melodic.phraseDesign
    ? Math.ceil(section.barCount / phraseBars) : Math.floor(section.barCount / phraseBars));
  const plan = phrasePlanFor(ctx, section, phraseCount);
  const events: NoteEvent[] = [];
  const scale = ctx.scaleAbs;
  const [regLo, regHi] = effectiveRegister(ctx.style.register.lead, ctx.mood.registerDelta);

  for (let p = 0; p < phraseCount; p++) {
    const op = plan[p % plan.length]!;
    let startTick = sectionStart + p * phraseBars * tpBar;
    // Phrase breaths belong at the end, preserving the next downbeat.
    const phraseEnd = Math.min(sectionStart + section.barCount * tpBar, sectionStart + (p + 1) * phraseBars * tpBar);

    // Material: apply planned transformations to the source motif.
    let motif = op.source === 'primary' ? cloneMotif(primary) : cloneMotif(contrast);
    for (const t of op.transforms) {
      const use = ctx.rng.melody.next();
      if (section.kind === 'intro' || use < ctx.variation) {
        const transformed=t(motif,ctx);
        // Sentence grammar owns the cell count; embellishments may alter
        // notes but cannot silently replace a four/eight-bar sentence.
        if (!ctx.style.melodic.phraseDesign || transformed.barCount===motif.barCount) motif=transformed;
      }
    }

    const shared = motif.contour === 'inherited';
    if (battleMotion(ctx) || shared) {
      // Imported themes from the earlier high-register presets retain their
      // intervals when varied. Clamping every note to the top of the new
      // range would turn the inherited hook into one repeated pitch.
      const pitches=motif.notes.map(n=>motif.anchorPitch+n.pitchOffset);
      const low=Math.min(...pitches),high=Math.max(...pitches);
      // A game theme may come from a bass line or a different key.
      // Fit the whole gesture before individual scale and chord repairs.
      const outside = shared ? low < regLo || high > regHi : low > regHi || high < regLo;
      if (outside) {
        const shift=12*Math.round(((regLo+regHi)-(low+high))/24);
        motif={...motif,anchorPitch:motif.anchorPitch+shift,
          transformations:[...motif.transformations,`register-fit(${shift})`]};
      }
    }

    // Cadence treatment on the phrase-final note.
    // Cadences are applied to the completed phrase, not every two-bar cell.

    // Place motif notes across the phrase (cycling if motif shorter than phrase).
    const motifSpan = motif.barCount * tpBar;
    const phraseSpan = phraseEnd - startTick;
    let reps = Math.max(1, Math.ceil(phraseSpan / motifSpan));
    if (op.cadence === 'sustain') reps = 1;
    const placed: NoteEvent[] = [];
    for (let r = 0; r < reps; r++) {
      const cell=ctx.style.melodic.phraseDesign
        ? developPhraseCell(motif,r,ctx.style.melodic.phraseDesign,ctx) : motif;
      for (const n of cell.notes) {
        const tick = startTick + r * motifSpan + n.start;
        if (tick >= phraseEnd) break;
        const absPitch = cell.anchorPitch + n.pitchOffset;
        placed.push({
          id: '',
          pitch: clampToRegister(scale, absPitch, regLo, regHi),
          start: tick,
          duration: n.duration,
          velocity: 0,
          articulation: 'normal',
          label: `${cell.id}|${cell.transformations.join('>')}|p${p}`,
        });
      }
      if (tickEnd(placed) >= phraseEnd) break;
    }

    // Phrase-final note held to phrase end (cadential gesture).
    if (placed.length > 0) {
      const last = placed[placed.length - 1]!;
      const breath = ctx.mood.energy < .45 ? ctx.ppq / 2 : ctx.ppq / 4;
      const remaining = phraseEnd - last.start;
      // A late cadence takes priority over the breath: preserve at least a
      // sixteenth when available instead of collapsing to a one-tick note.
      last.duration = Math.max(Math.min(TICKS_PER_16TH, remaining), remaining - breath);
      if (op.cadence === 'sustain') {
        // Trim earlier notes so the final tone dominates.
        for (const e of placed.slice(0, -1)) e.velocity = Math.round(e.velocity * 0.85);
      }
    }

    // Remove notes that overflow the phrase (motif longer than phrase).
    const fitted = placed.filter((e, i) => e.start < phraseEnd &&
      (op.densityScale >= 1 || i === 0 || i === placed.length - 1 || i % Math.max(2, Math.round(1 / (1 - op.densityScale))) !== 1));

    // Velocities, articulation, chord-tone repair.
    const baseVel = (74 + 26 * section.intensity) * ctx.mood.dynamics.lead + op.velocityBoost;
    let peakPitch = -1;
    for (const e of fitted) peakPitch = Math.max(peakPitch, e.pitch);
    fitted.forEach((e, i) => {
      const isDownbeat = e.start % tpBar === 0;
      const phase = i / Math.max(1, fitted.length - 1);
      const shape = ctx.mood.development === 'falling' ? 6 - 12 * phase
        : ctx.mood.development === 'rising' ? 8 * phase : 8 * Math.sin(Math.PI * phase);
      let vel = baseVel + (isDownbeat ? 7 : 0) + (e.pitch === peakPitch ? 8 : 0) + shape;
      e.velocity = clamp(Math.round(vel), 45, 127);
      e.articulation = chooseArticulation(ctx, isDownbeat, i === fitted.length - 1);
      // Strong-beat anchors and sustained/cadential tones resolve to the
      // sounding chord. Interior short notes retain motif passing motion.
      const chord = harmonyAt(ctx.harmony, e.start)?.chord;
      const isFinal = i === fitted.length - 1;
      if (isFinal && op.cadence !== 'sustain') {
        const degree = op.cadence === 'closed' ? 1 : 5;
        const target = ctx.style.harmonic.phraseCadences && chord
          ? chord.rootPc : ctx.diatonic[(degree - 1) % ctx.diatonic.length]!.rootPc;
        e.pitch = snapToChordTone(scale, e.pitch, { tones: [target] }, regLo, regHi);
      }
      if (chord && (isDownbeat || e.duration >= ctx.ppq * 1.5 || isFinal || (battleMotion(ctx) && e.start%ctx.ppq===0))) {
        const pcs = new Set(chordPitchClasses(chord.rootPc, chord.quality));
        if (!pcs.has(pitchClass(e.pitch))) {
          const candidate = snapToChordTone(scale, e.pitch, chord, regLo, regHi);
          if (isFinal || battleMotion(ctx) || Math.abs(candidate - e.pitch) <= 3) e.pitch = candidate;
        }
      }
      e.duration = Math.min(e.duration, phraseEnd - e.start);
      // Passing tones may cross weak subdivisions; a sustained tone may
      // cross a chord change only when it remains a common tone.
      for (const h of ctx.harmony) {
        if (h.start <= e.start || h.start >= e.start + e.duration) continue;
        if (!chordPitchClasses(h.chord.rootPc, h.chord.quality).includes(pitchClass(e.pitch))) {
          e.duration = h.start - e.start;
          break;
        }
      }
    });

    events.push(...fitted);
  }

  events.sort((a, b) => a.start - b.start);
  // Ornament/expansion operations may land on an existing onset. A lead
  // voice has one note per onset, so retain the later developed gesture.
  const monophonic = events.filter((e, i) => events[i + 1]?.start !== e.start);
  monophonic.forEach((e, i) => {
    const next = monophonic[i + 1];
    if (next) e.duration = Math.min(e.duration, next.start - e.start);
    e.id = `mel-${section.id}-${i}`;
  });
  return shapeBattlePart(ctx,section,monophonic,'lead');
}

function tickEnd(events: NoteEvent[]): number {
  return events.reduce((m, e) => Math.max(m, e.start + e.duration), 0);
}

function cloneMotif(m: MotifSpec): MotifSpec {
  return { ...m, notes: m.notes.map((n) => ({ ...n })), transformations: [...m.transformations] };
}

function choosePhraseLength(ctx: GenContext, barCount: number): number {
  const [lo, hi] = ctx.style.melodic.phraseLengthBars;
  const preferred = Math.max(1, Math.round((lo + hi) / 2 + (ctx.style.melodic.phraseDesign ? 0 : ctx.mood.phraseLengthDelta)));
  if(ctx.style.melodic.phraseDesign) return Math.min(barCount,preferred);
  const divisors: number[] = [];
  for (let d = 1; d <= barCount; d++) if (barCount % d === 0) divisors.push(d);
  if (divisors.length === 0) return barCount;
  let best = divisors[0]!;
  let bestDist = Math.abs(best - preferred);
  for (const d of divisors) {
    const dist = Math.abs(d - preferred);
    if (dist < bestDist || (dist === bestDist && d < best)) {
      best = d;
      bestDist = dist;
    }
  }
  return best;
}

function phrasePlanFor(ctx: GenContext, section: PlannedSection, phraseCount: number): PhrasePlan[] {
  const rng = ctx.rng.melody;
  const plans: Record<string, PhrasePlan[]> = {
    intro: [
      { source: 'primary', transforms: [fragmentOp(2)], cadence: 'sustain', densityScale: 0.6, velocityBoost: -8 },
      { source: 'primary', transforms: [fragmentOp(3)], cadence: 'open', densityScale: 0.7, velocityBoost: -4 },
    ],
    A: [
      { source: 'primary', transforms: [], cadence: 'open', densityScale: 1, velocityBoost: 0 },
      { source: 'primary', transforms: [cadOp(1)], cadence: 'closed', densityScale: 1, velocityBoost: 2 },
      { source: 'primary', transforms: [rhythmicOp()], cadence: 'open', densityScale: 1, velocityBoost: 2 },
      { source: 'primary', transforms: [seqOp(rng)], cadence: 'closed', densityScale: 1.05, velocityBoost: 4 },
    ],
    A2: [
      { source: 'primary', transforms: [registerOp(ctx, 1)], cadence: 'open', densityScale: 1, velocityBoost: 2 },
      { source: 'primary', transforms: [ornamentOp(ctx)], cadence: 'open', densityScale: 1.1, velocityBoost: 2 },
      { source: 'primary', transforms: [rhythmicOp(), ...(rng.chance(0.5) ? [invertOp()] : [])], cadence: 'open', densityScale: 1.05, velocityBoost: 3 },
      { source: 'primary', transforms: [seqOp(rng), cadOp(1)], cadence: 'closed', densityScale: 1.1, velocityBoost: 5 },
    ],
    B: [
      { source: 'contrast', transforms: [], cadence: 'open', densityScale: 0.9, velocityBoost: 0 },
      { source: 'contrast', transforms: [rhythmicOp()], cadence: 'open', densityScale: 0.95, velocityBoost: 2 },
      { source: 'primary', transforms: [fragmentOp(3), seqOp(rng)], cadence: 'open', densityScale: 0.9, velocityBoost: 2 },
      { source: 'contrast', transforms: [cadOp(1)], cadence: 'closed', densityScale: 1, velocityBoost: 4 },
    ],
    C: [
      { source: 'primary', transforms: [registerOp(ctx, 1), expandOp()], cadence: 'open', densityScale: 1.15, velocityBoost: 8 },
      { source: 'primary', transforms: [seqOp(rng), expandOp()], cadence: 'open', densityScale: 1.2, velocityBoost: 10 },
      { source: 'primary', transforms: [registerOp(ctx, 1), augmentOp()], cadence: 'open', densityScale: 1.1, velocityBoost: 9 },
      { source: 'primary', transforms: [seqOp(rng), cadOp(1)], cadence: 'closed', densityScale: 1.2, velocityBoost: 12 },
    ],
    outro: [
      { source: 'primary', transforms: [fragmentOp(3), cadOp(1)], cadence: 'sustain', densityScale: 0.7, velocityBoost: 0 },
    ],
  };
  const base = plans[section.kind] ?? plans['A'] ?? [];
  if (base.length === 0) return [];
  const out: PhrasePlan[] = [];
  for (let i = 0; i < phraseCount; i++) out.push(base[i % base.length]!);
  return out;
}

function seqOp(rng: { chance(p: number): boolean }) {
  return (m: MotifSpec, c: GenContext) => sequenceMotif(m, rng.chance(0.5) ? [0, 2] : [0, -2], c);
}

function fragmentOp(n: number) {
  return (m: MotifSpec) => fragmentMotif(m, n);
}

function cadOp(degree: number) {
  return (m: MotifSpec, c: GenContext) => cadentialMotif(m, degree, c);
}

function rhythmicOp() {
  return (m: MotifSpec, c: GenContext) => rhythmicVariationMotif(m, c.rng.melody, c.meter);
}

function registerOp(ctx: GenContext, octaves: number) {
  // A boss climax intensifies within the phrase's tessitura; an octave
  // lift turns the low challenge into the high fanfare it was avoiding.
  if(battleMotion(ctx))return (m:MotifSpec)=>sequenceMotif(m,[octaves],ctx);
  return (m: MotifSpec) => registerShiftMotif(m, octaves, ctx, ctx.style.register.lead);
}

function ornamentOp(ctx: GenContext) {
  return (m: MotifSpec) => ornamentMotif(m, ctx.rng.ornament, ctx.style.melodic.ornamentDensity, ctx);
}

function invertOp() {
  return (m: MotifSpec) => invertMotif(m);
}

function expandOp() {
  return (m: MotifSpec, c: GenContext) => expandMotif(m, c);
}

function augmentOp() {
  return (m: MotifSpec) => augmentMotif(m);
}

function effectiveRegister(base: [number, number], delta: number): [number, number] {
  return [base[0] + delta, base[1] + delta];
}

function clampToRegister(scale: number[], pitch: number, lo: number, hi: number): number {
  if (pitch >= lo && pitch <= hi && scale.includes(pitch)) return pitch;
  let best = scale[0]!;
  let bestDist = Infinity;
  for (const p of scale) {
    if (p < lo || p > hi) continue;
    const d = Math.abs(p - pitch);
    if (d < bestDist) {
      bestDist = d;
      best = p;
    }
  }
  return bestDist === Infinity ? pitch : best;
}

function snapToChordTone(scale: number[], pitch: number, chord: { tones: number[] }, lo: number, hi: number): number {
  const pcs = new Set(chord.tones.map((t) => pitchClass(t)));
  let best: number | null = null;
  let bestDist = Infinity;
  for (let p = lo; p <= hi; p++) {
    if (!pcs.has(pitchClass(p))) continue;
    const d = Math.abs(p - pitch);
    if (d < bestDist) {
      bestDist = d;
      best = p;
    }
  }
  if (best === null) return pitch;
  // Prefer the octave nearest the original pitch.
  let nearest = best;
  for (let oct = best - 24; oct <= best + 24; oct += 12) {
    if (pitchClass(oct) === pitchClass(best) && Math.abs(oct - pitch) < Math.abs(nearest - pitch) && oct >= lo && oct <= hi) {
      nearest = oct;
    }
  }
  return nearest;
}

function chooseArticulation(ctx: GenContext, downbeat: boolean, phraseFinal: boolean): NoteEvent['articulation'] {
  if (phraseFinal) return 'tenuto';
  const rng = ctx.rng.melody;
  const legatoP = ctx.style.articulation.leadLegato + ctx.mood.articulation.legato * 0.25;
  const staccatoP = ctx.style.articulation.staccatoBias + ctx.mood.articulation.staccato * 0.2;
  const r = rng.next();
  if (downbeat && rng.chance(0.3)) return 'accent';
  if (r < legatoP) return 'legato';
  if (r < legatoP + staccatoP) return 'staccato';
  return 'normal';
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** Motif reuse entry point for variations: rebuild a spec from a snapshot. */
export function motifSpecFromSnapshot(snapshot: import('../core/types').MotifSnapshot, meter?: import('../core/types').TimeSignature): MotifSpec {
  return motifFromSnapshot(snapshot, meter);
}
