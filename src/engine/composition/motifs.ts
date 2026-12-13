import type { Rng } from '../core/random';
import { TICKS_PER_16TH, ticksPerBar } from '../core/time';
import type { MotifNote, MotifSnapshot, TimeSignature } from '../core/types';
import { scalePitches, scaleDegreeOf, SCALES, pitchClass } from '../theory/scales';
import type { GenContext } from './context';
import { adaptPatternToMeter } from './rhythm';
import {battleMotion} from './battle';

/**
 * Motif system. A motif is a 1–2 bar cell with characteristic rhythm,
 * contour, and intervallic identity. Motifs are generated in scale-index
 * space (diatonic by construction) and developed through explicit,
 * musically-gated transformations — never blind random walks.
 */

export interface MotifSpec {
  id: string;
  name: string;
  anchorPitch: number; // absolute MIDI anchor
  notes: MotifNote[]; // pitchOffset in semitones from anchor; start/duration relative ticks
  barCount: number;
  contour: string;
  transformations: string[];
}

export interface MotifGenOptions {
  bars: 1 | 2;
  register: [number, number];
  registerDelta: number;
  density: number;
  contour?: string;
  /** Bias bar-start notes toward these pitch classes (current harmony). */
  chordBias?: (barIndex: number) => number[] | null;
  /** Restrict to a subset of scale degrees (1-based). */
  degreeWindow?: [number, number];
}

/** Generate an original motif from style vocabulary + constraints. */
export function generateMotif(rng: Rng, ctx: GenContext, opts: MotifGenOptions): MotifSpec {
  if(battleMotion(ctx))return generateBattleHook(rng,ctx,opts);
  const { style, meter } = ctx;
  const stepsPerBar = meter.beats * 4;
  const tpBar = ticksPerBar(meter);
  const scale = ctx.scaleAbs.filter(p => p >= opts.register[0] + opts.registerDelta && p <= opts.register[1] + opts.registerDelta);

  // Anchor: scale pitch near register center + mood register shift.
  const center = Math.round((opts.register[0] + opts.register[1]) / 2) + opts.registerDelta;
  const anchor = nearestScalePitch(scale, center);
  const anchorIdx = scale.indexOf(anchor);

  // Rhythm: per-bar style vocabulary (each bar may draw a different pattern),
  // adapted to meter, thinned by density, with a guaranteed minimum so the
  // motif keeps its identity even in sparse styles.
  const onSteps: number[] = [];
  for (let b = 0; b < opts.bars; b++) {
    const pattern = rng.weightedPick(
      style.melodic.leadRhythms.map((p) => p.steps),
      style.melodic.leadRhythms.map((p) => p.weight),
    );
    const barSteps = adaptStepsToMeter(pattern, stepsPerBar, rng);
    let kept = barSteps.filter((s, i) => i === 0 || rng.chance(opts.density));
    if (kept.length < 3) kept = barSteps.slice(0, Math.min(3, barSteps.length));
    kept = applySyncopation(rng, kept, stepsPerBar, style.melodic.syncopation);
    for (const s of kept) onSteps.push(b * stepsPerBar + s);
  }
  const steps = onSteps;

  // Contour walk in scale-index space. Anti-stall: never three repeated
  // notes in a row, so even "static" contours keep moving.
  const moodContour = ctx.mood.development === 'falling' ? 'descending' : ctx.mood.development === 'rising' ? 'ascending' : ctx.mood.development === 'arc' ? 'arch' : 'wave';
  const contours = [...new Set([...style.melodic.contours, moodContour])];
  const contour = opts.contour ?? rng.weightedPick(contours, contours.map(c => c === moodContour ? 3 : 1));
  const maxLeapIdx = Math.max(1, Math.round(style.melodic.maxLeap / 2));
  let idx = anchorIdx;
  const offsets: number[] = [];
  let up = contour !== 'descending';
  let prevRepeat = false;
  for (let i = 0; i < steps.length; i++) {
    if (i > 0) {
      const r = rng.next();
      const repeatP = prevRepeat ? 0 : style.melodic.repeatedNoteBias;
      const leapP = style.melodic.leapWeight / (style.melodic.stepWeight + style.melodic.leapWeight);
      if (r < repeatP) {
        prevRepeat = true;
      } else {
        prevRepeat = false;
        if (r < repeatP + (1 - repeatP) * leapP) {
          const leap = rng.int(2, Math.min(4, maxLeapIdx));
          idx += up ? leap : -leap;
        } else {
          idx += up ? 1 : -1;
        }
      }
      // Contour steering.
      if (contour === 'arch') up = i < steps.length / 2;
      else if (contour === 'wave') up = !up;
      else if (contour === 'ascending') up = rng.chance(0.75);
      else if (contour === 'descending') up = rng.chance(0.25);
      else if (contour === 'static') up = rng.chance(0.5);
    }
    // Reflect at register boundaries instead of flattening an ascending
    // gesture into a long run of identical clamped pitches.
    if (idx >= scale.length) { idx = 2 * (scale.length - 1) - idx; up = false; }
    if (idx < 0) { idx = -idx; up = true; }
    idx = Math.max(0, Math.min(scale.length - 1, idx));
    // Degree window constraint.
    const degree = scaleDegreeOf(ctx.key.rootPc, ctx.key.mode, scale[idx]! % 12);
    if (opts.degreeWindow && (degree < opts.degreeWindow[0] || degree > opts.degreeWindow[1])) {
      idx = Math.max(0, Math.min(scale.length - 1, idx + (idx < anchorIdx ? 1 : -1)));
    }
    offsets.push(scale[idx]! - anchor);
  }

  // Bar-start chord-tone bias.
  if (opts.chordBias) {
    let lastBar = -1;
    for (let i = 0; i < steps.length; i++) {
      const bar = Math.floor(steps[i]! / stepsPerBar);
      if (bar !== lastBar && steps[i]! % stepsPerBar === 0) {
        lastBar = bar;
        const pcs = opts.chordBias(bar);
        if (pcs && pcs.length > 0) {
          const abs = anchor + offsets[i]!;
          const pc = ((abs % 12) + 12) % 12;
          if (!pcs.includes(pc) && rng.chance(0.4)) {
            offsets[i] = nearestPcOffset(scale, anchor, abs, pcs);
          }
        }
      }
    }
  }

  // Build relative notes with durations from grid gaps.
  const totalSteps = stepsPerBar * opts.bars;
  const notes: MotifNote[] = [];
  for (let i = 0; i < steps.length; i++) {
    const start = steps[i]! * TICKS_PER_16TH;
    const nextStart = i + 1 < steps.length ? steps[i + 1]! * TICKS_PER_16TH : totalSteps * TICKS_PER_16TH;
    const gap = nextStart - start;
    const breath = i === steps.length - 1 ? TICKS_PER_16TH * (ctx.mood.energy < .45 ? 2 : 1) : 0;
    notes.push({ pitchOffset: offsets[i]!, start, duration: Math.max(TICKS_PER_16TH, gap - breath) });
  }

  return {
    id: `m${Math.floor(rng.next() * 1e6)}`,
    name: `motif-${contour}`,
    anchorPitch: anchor,
    notes,
    barCount: opts.bars,
    contour,
    transformations: ['generated'],
  };
}

/** Repeated anchors and close descending answers create a low challenge.
 * The rhythm, descent size, gesture family and key remain seeded.
 * This is an original contour grammar, not a stored soundtrack phrase. */
function generateBattleHook(rng:Rng,ctx:GenContext,opts:MotifGenOptions):MotifSpec {
  const bar=ticksPerBar(ctx.meter),step=TICKS_PER_16TH;
  const lo=opts.register[0]+opts.registerDelta,hi=opts.register[1]+opts.registerDelta;
  const scale=ctx.scaleAbs.filter(p=>p>=lo && p<=hi);
  const center=(lo+hi)/2+1;
  const tonic=scale.filter(p=>pitchClass(p)===ctx.key.rootPc);
  const anchor=nearestScalePitch(tonic.length?tonic:scale,center);
  const anchorIndex=scale.indexOf(anchor);
  const descent=rng.pick([2,3,3]);
  const family=rng.int(0,2);
  const contours=[
    [0,0,-1,0,-descent,-descent+1,0,-1,0,-2,-descent,-1],
    [0,-1,0,0,-descent,-2,0,1,0,-2,-1,0],
    [0,0,-2,0,1,0,-1,-2,0,-descent,-2,-1],
  ];
  const studio=ctx.orchestration==='studio';
  const pursuit=battleMotion(ctx)==='pursuit';
  const duelling=ctx.scene.id==='battle';
  // The duel drives toward an offbeat and vaults up. The champion holds
  // over beat two and answers late. The siege alternates broad unisons and
  // a tightening pickup. These grids are relative sixteenths in one bar.
  const grids=!pursuit?[
    [[0,4,7,8,12],[0,4,6,7,10,14]],
    [[0,6,8,12],[0,3,6,8,11,12]],
    [[0,4,6,10,12],[0,2,6,8,14,15]],
  ]:duelling?[
    [[0,2,5,6,9,12,14],[0,3,4,7,8,11,14]],
    [[0,2,3,6,8,10,14],[0,3,6,7,10,12]],
    [[0,2,5,8,9,12,15],[0,3,4,6,9,12,14]],
  ]:[
    [[0,6,7,10,12],[0,4,6,8,11,14]],
    [[0,5,8,10,14],[0,4,7,8,13,14]],
    [[0,5,6,9,14],[0,4,6,8,10,13]],
  ];
  const attack=studio?rng.int(0,grids.length-1):0;
  if(studio&&pursuit&&duelling){
    contours[0]=[0,2,1,3,2,0,-descent,-1,0,3,1,0,2,-1];
    contours[1]=[0,2,3,4,2,1,0,1,-1,2,0,-descent,0,1];
    contours[2]=[0,0,-1,2,4,3,1,2,3,1,0,-1,0,2];
  }
  if(studio&&pursuit&&!duelling){
    contours[0]=[0,-3,-2,0,2,1,0,-1,-3,-2,-1,-descent];
    contours[1]=[0,-1,-2,-4,-3,-2,0,2,0,-3,-1,1];
    contours[2]=[0,-descent,0,1,0,2,1,0,-1,1,-2,-4];
  }
  const notes:MotifNote[]=[];
  for(let b=0;b<opts.bars;b++) {
    const vocabulary=ctx.style.melodic.leadRhythms;
    const pattern=studio?grids[attack]![b%2]!:rng.weightedPick(vocabulary,vocabulary.map(v=>v.weight)).steps;
    const steps=adaptPatternToMeter(pattern,ctx.meter);
    for(let i=0;i<steps.length;i++) {
      const contour=contours[family]!;
      const index=Math.max(0,Math.min(scale.length-1,anchorIndex+contour[(i+b*5)%contour.length]!));
      const start=b*bar+steps[i]!*step;
      const gap=((steps[i+1]??ctx.meter.beats*4)-steps[i]!)*step;
      notes.push({start,pitchOffset:scale[index]!-anchor,duration:Math.max(step,Math.round(gap*.86))});
    }
  }
  return {id:`m${Math.floor(rng.next()*1e6)}`,name:'battle-hook',anchorPitch:anchor,notes,barCount:opts.bars,
    contour:studio&&pursuit&&duelling?'ascending':'descending',transformations:['generated','battle-hook',studio&&pursuit&&duelling?'duel':'low-challenge']};
}

export function motifToSnapshot(m: MotifSpec): MotifSnapshot {
  return {
    id: m.id,
    name: m.name,
    anchorPitch: m.anchorPitch,
    notes: m.notes.map((n) => ({ ...n })),
    transformations: [...m.transformations],
  };
}

/** Rebuild a motif spec from a snapshot (variation constraints). */
export function motifFromSnapshot(s: MotifSnapshot, meter: TimeSignature = { beats: 4, beatUnit: 4 }): MotifSpec {
  return {
    id: s.id,
    name: s.name,
    anchorPitch: s.anchorPitch,
    notes: s.notes.map((n) => ({ ...n })),
    barCount: Math.max(1, Math.ceil(Math.max(...s.notes.map(n => n.start + n.duration)) / ticksPerBar(meter))),
    contour: 'inherited',
    transformations: [...s.transformations],
  };
}

// ---------------------------------------------------------------------------
// Transformations. Each returns a new spec; none mutate the input.
// ---------------------------------------------------------------------------

export function transposeMotif(m: MotifSpec, semitones: number, ctx: GenContext): MotifSpec {
  const scale = ctx.scaleAbs;
  const notes = m.notes.map((n) => {
    const target = m.anchorPitch + n.pitchOffset + semitones;
    return { ...n, pitchOffset: nearestScalePitch(scale, target) - m.anchorPitch };
  });
  return { ...m, notes, transformations: [...m.transformations, `transpose(${semitones})`] };
}

export function registerShiftMotif(m: MotifSpec, octaves: number, ctx: GenContext, register: [number, number]): MotifSpec {
  const [lo, hi] = register;
  const min = Math.min(...m.notes.map(n => n.pitchOffset));
  const max = Math.max(...m.notes.map(n => n.pitchOffset));
  const lower = lo - min, upper = hi - max;
  const target = lower <= upper ? Math.max(lower, Math.min(upper, m.anchorPitch + octaves * 12)) : m.anchorPitch;
  const snapped = nearestScalePitch(ctx.scaleAbs.filter(p => p >= lo && p <= hi), target);
  return { ...m, anchorPitch: snapped, notes: m.notes.map(n => ({ ...n })), transformations: [...m.transformations, `register(${octaves > 0 ? '+' : ''}${octaves * 12})`] };
}

export function invertMotif(m: MotifSpec): MotifSpec {
  const notes = m.notes.map((n) => ({ ...n, pitchOffset: -n.pitchOffset }));
  return { ...m, notes, transformations: [...m.transformations, 'invert'] };
}

export function rhythmicVariationMotif(m: MotifSpec, rng: Rng, meter: TimeSignature): MotifSpec {
  const notes: MotifNote[] = [];
  for (let i = 0; i < m.notes.length; i++) {
    const n = m.notes[i]!;
    if (i > 0 && rng.chance(0.35)) {
      const shift = rng.pick([-1, 1])! * TICKS_PER_16TH;
      const newStart = Math.max(0, n.start + shift);
      // Avoid collisions with the previous output note.
      const prev = notes[i - 1]!;
      if (prev && newStart < prev.start + prev.duration) {
        notes.push({ ...n });
        continue;
      }
      notes.push({ ...n, start: newStart });
    } else {
      notes.push({ ...n });
    }
  }
  notes.sort((a, b) => a.start - b.start);
  return { ...m, notes, transformations: [...m.transformations, 'rhythmic-variation'] };
}

export function augmentMotif(m: MotifSpec): MotifSpec {
  const notes = m.notes.map((n) => ({ ...n, start: n.start * 2, duration: n.duration * 2 }));
  return { ...m, notes, barCount: m.barCount * 2, transformations: [...m.transformations, 'augment'] };
}

export function diminishMotif(m: MotifSpec): MotifSpec {
  const notes = m.notes.map((n) => ({
    ...n,
    start: Math.max(0, Math.round(n.start / 2)),
    duration: Math.max(TICKS_PER_16TH, Math.round(n.duration / 2)),
  }));
  return { ...m, notes, barCount: Math.max(1, Math.round(m.barCount / 2)), transformations: [...m.transformations, 'diminish'] };
}

/**
 * Diatonic sequence: repeat the motif transposed by scale STEPS (not
 * semitones), so sequences preserve modal interval structure instead of
 * collapsing back onto the same pitches after scale snapping.
 */
export function sequenceMotif(m: MotifSpec, scaleSteps: number[], ctx: GenContext): MotifSpec {
  const scale = ctx.scaleAbs;
  const notes: MotifNote[] = [];
  const span = m.barCount * ticksPerBar(ctx.meter);
  scaleSteps.forEach((k, i) => {
    for (const n of m.notes) {
      const abs = m.anchorPitch + n.pitchOffset;
      const absIdx = scale.indexOf(abs);
      const fromIdx = absIdx >= 0 ? absIdx : scale.indexOf(m.anchorPitch);
      const targetIdx = Math.max(0, Math.min(scale.length - 1, fromIdx + k));
      notes.push({
        pitchOffset: scale[targetIdx]! - m.anchorPitch,
        start: n.start + i * span,
        duration: n.duration,
      });
    }
  });
  return { ...m, notes, barCount: m.barCount * scaleSteps.length, transformations: [...m.transformations, `sequence(steps ${scaleSteps.join(',')})`] };
}

export function fragmentMotif(m: MotifSpec, keepFirstN: number): MotifSpec {
  const notes = m.notes.slice(0, Math.max(1, keepFirstN)).map((n) => ({ ...n }));
  return { ...m, notes, transformations: [...m.transformations, `fragment(${keepFirstN})`] };
}

/** Develop a two-bar cell without discarding its recognizable opening.
 * Period: statement then an answering tail. Sentence: statement, repeat,
 * shorter sequential fragments, then a cadential tail. No new RNG stream.
 */
export function developPhraseCell(m:MotifSpec, repetition:number, design:'period'|'sentence', ctx:GenContext):MotifSpec {
  const bar=ticksPerBar(ctx.meter);
  let notes=m.notes.map(n=>({...n}));
  let gesture='statement';
  if (design==='sentence' && repetition%4===1) gesture='repeat';
  else if (design==='sentence' && repetition%4>=2) {
    gesture='continuation';
    const motor=!!battleMotion(ctx);
    const fragmentSpan=motor?bar/2:bar;
    const fragment=notes.filter(n=>n.start<fragmentSpan).slice(0,4);
    notes=[];
    for(let b=0;b<(motor?4:2);b++) for(const n of fragment) {
      // Inversion/ornamentation may produce a chromatic pitch. Find its
      // neighboring scale position rather than treating index -1 as bass.
      const idx=ctx.scaleAbs.indexOf(nearestScalePitch(ctx.scaleAbs,m.anchorPitch+n.pitchOffset));
      const sequenceStep=motor?Math.floor(b/2):b;
      const shift=motor ? -sequenceStep-(repetition%4===3?1:0)
        : repetition%4===2?1+sequenceStep:1-sequenceStep;
      const target=ctx.scaleAbs[Math.max(0,Math.min(ctx.scaleAbs.length-1,idx+shift))]!;
      notes.push({...n,start:n.start+b*fragmentSpan,pitchOffset:target-m.anchorPitch,
        duration:motor?Math.min(n.duration,fragmentSpan-n.start):n.duration});
    }
  } else if (design==='period' && repetition%2===1) gesture='answer';
  if (gesture==='answer' || (design==='sentence' && repetition%4===3)) {
    // Preserve the first bar; make room for a longer cadential gesture.
    const tail=notes.filter(n=>n.start>=bar).slice(0,3);
    notes=[...notes.filter(n=>n.start<bar),...tail];
    const last=notes[notes.length-1];
    if(last) last.duration=Math.max(TICKS_PER_16TH,m.barCount*bar-last.start-ctx.ppq/2);
  }
  return {...m,notes,transformations:[...m.transformations,design+'-'+gesture]};
}

export function expandMotif(m: MotifSpec, ctx: GenContext): MotifSpec {
  // Insert scale passing tones into leaps larger than a fourth.
  const scale = ctx.scaleAbs;
  const notes: MotifNote[] = [];
  for (let i = 0; i < m.notes.length; i++) {
    const n = m.notes[i]!;
    notes.push({ ...n });
    const next = m.notes[i + 1];
    if (!next) continue;
    const from = m.anchorPitch + n.pitchOffset;
    const to = m.anchorPitch + next.pitchOffset;
    if (Math.abs(to - from) > 5) {
      const fromIdx = scale.indexOf(from);
      const toIdx = scale.indexOf(to);
      if (fromIdx >= 0 && toIdx >= 0) {
        const midIdx = Math.round((fromIdx + toIdx) / 2);
        const mid = scale[midIdx]!;
        const midStart = n.start + Math.round((next.start - n.start) / 2);
        if (mid !== from && mid !== to) {
          notes.push({ pitchOffset: mid - m.anchorPitch, start: midStart, duration: Math.max(TICKS_PER_16TH, next.start - midStart) });
          notes[notes.length - 2]!.duration = midStart - n.start;
        }
      }
    }
  }
  notes.sort((a, b) => a.start - b.start);
  return { ...m, notes, transformations: [...m.transformations, 'expand'] };
}

/** Rewrite the motif's final pitch to land on a target scale degree. */
export function cadentialMotif(m: MotifSpec, targetDegree: number, ctx: GenContext): MotifSpec {
  const scale = ctx.scaleAbs;
  const intervals = SCALES[ctx.key.mode]!.intervals;
  const targetPc = pitchClass(ctx.key.rootPc + intervals[(targetDegree - 1) % intervals.length]!);
  const previous = m.notes[Math.max(0, m.notes.length - 2)];
  const target = nearestScalePitch(scale.filter(p => p % 12 === targetPc), m.anchorPitch + (previous?.pitchOffset ?? 0));
  const notes = m.notes.map((n, i) => (i === m.notes.length - 1 ? { ...n, pitchOffset: target - m.anchorPitch } : n));
  return { ...m, notes, transformations: [...m.transformations, `cadential(deg${targetDegree})`] };
}

export function ornamentMotif(m: MotifSpec, rng: Rng, density: number, ctx: GenContext): MotifSpec {
  const scale = ctx.scaleAbs;
  const notes: MotifNote[] = [];
  for (let i = 0; i < m.notes.length; i++) {
    const n = m.notes[i]!;
    if (i > 0 && rng.chance(density) && n.start - (m.notes[i - 1]!.start + m.notes[i - 1]!.duration) >= 2 * TICKS_PER_16TH) {
      const prevAbs = m.anchorPitch + m.notes[i - 1]!.pitchOffset;
      const grace = nearestScalePitch(scale, prevAbs + (rng.chance(0.5) ? 1 : -1) * (rng.chance(0.5) ? 1 : 2));
      notes.push({ pitchOffset: grace - m.anchorPitch, start: n.start - TICKS_PER_16TH, duration: TICKS_PER_16TH });
    }
    notes.push({ ...n });
  }
  return { ...m, notes, transformations: [...m.transformations, 'ornament'] };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function nearestScalePitch(scale: number[], target: number): number {
  let best = scale[0]!;
  let bestDist = Math.abs(target - best);
  for (const p of scale) {
    const d = Math.abs(p - target);
    if (d < bestDist) {
      best = p;
      bestDist = d;
    }
  }
  return best;
}

function nearestPcOffset(scale: number[], anchor: number, absPitch: number, pcs: number[]): number {
  let best = absPitch;
  let bestDist = Infinity;
  for (const p of scale) {
    const pc = ((p % 12) + 12) % 12;
    if (pcs.includes(pc)) {
      const d = Math.abs(p - absPitch);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
  }
  return best - anchor;
}

function adaptStepsToMeter(pattern: number[], stepsPerBar: number, rng: Rng): number[] {
  void rng;
  const steps = adaptPatternToMeter(pattern, { beats: stepsPerBar / 4, beatUnit: 4 });
  return steps.length < 2 ? [0, 4] : steps;
}

function applySyncopation(rng: Rng, steps: number[], stepsPerBar: number, amount: number): number[] {
  const out = new Set<number>();
  for (const s of steps) {
    if (s !== 0 && rng.chance(amount)) {
      const shifted = s + (rng.chance(0.5) ? 1 : -1);
      if (shifted >= 0 && shifted < stepsPerBar) out.add(shifted);
      else out.add(s);
    } else {
      out.add(s);
    }
  }
  return [...out].sort((a, b) => a - b);
}

/** Lookup scale pitches once per key (cached by caller in context). */
export function buildScaleAbs(rootPc: number, mode: string): number[] {
  return scalePitches(rootPc, mode, 24, 108);
}
