import type { Rng } from '../core/random';
import { PPQ, type NoteEvent, type TimeSignature } from '../core/types';
import { PERCUSSION_DRUM_IDS } from '../profiles/instruments';
import type { DrumPattern } from '../profiles/types';
import { ticksPerBar } from '../core/time';
import type { GenContext } from './context';
import { harmonyAt } from './progression';
import { chordPitchClasses } from '../theory/chords';
import {battleMotion} from './battle';

/**
 * Rhythm subsystem: lead grids, drum track synthesis, fills, and timpani.
 * Every pattern is quantized to the 16th-step grid and scaled to the active
 * meter, so generated events always fit their measures exactly.
 */

const STEP = PPQ / 4; // 16th note in ticks

export function stepsPerBar(meter: TimeSignature): number {
  return meter.beats * 4;
}

/** Retain beat/subdivision positions; remove the fourth beat in 3/4.
 * Compressing 16 steps into 12 would turn quarter notes into dotted eighths. */
export function adaptPatternToMeter(pattern: number[], meter: TimeSignature): number[] {
  const spb = stepsPerBar(meter);
  const scaled = pattern.filter(s => s >= 0 && s < spb);
  return [...new Set(scaled)].sort((a, b) => a - b);
}

/**
 * Lead rhythm grid for a section: style vocabulary + density thinning +
 * syncopation displacement. Returns per-bar arrays of on-steps.
 */
export function generateLeadGrid(
  rng: Rng,
  ctx: GenContext,
  bars: number,
  density: number,
): number[][] {
  const spb = stepsPerBar(ctx.meter);
  const grids: number[][] = [];
  for (let b = 0; b < bars; b++) {
    const pattern = rng.weightedPick(
      ctx.style.melodic.leadRhythms.map((p) => p.steps),
      ctx.style.melodic.leadRhythms.map((p) => p.weight),
    );
    let steps = adaptPatternToMeter(pattern, ctx.meter);
    // Phrase-final bars thin out to create breathing room.
    const retain = b % 4 === 3 ? density * 0.85 : density;
    steps = steps.filter((s, i) => i === 0 || rng.chance(retain));
    // Syncopation: displace non-downbeat on-steps.
    steps = steps.map((s) => {
      if (s % (spb / ctx.meter.beats) === 0) return s; // keep beats stable
      if (rng.chance(ctx.style.melodic.syncopation)) {
        const shifted = s + (rng.chance(0.5) ? 1 : -1);
        return shifted >= 0 && shifted < spb ? shifted : s;
      }
      return s;
    });
    grids.push([...new Set(steps)].sort((a, b) => a - b));
  }
  return grids;
}

interface DrumVoiceDef {
  pitch: number;
  steps: number[];
  velocity: number;
  durationTicks: number;
}

/**
 * Generate a percussion track's note events for a section. Pattern variant
 * (calm/standard/intense) follows section intensity; fills land on the last
 * bar of each 4-bar phrase; the loop-final bar stays fill-free so the wrap
 * is clean, and a crash marks the loop's first downbeat.
 */
export function generateDrumEvents(
  rng: Rng,
  ctx: GenContext,
  sectionStartBar: number,
  bars: number,
  intensity: number,
  opts: { isLoopFinalBar?: (bar: number) => boolean; allowFills?: boolean },
): NoteEvent[] {
  const events: NoteEvent[] = [];
  const spb = stepsPerBar(ctx.meter);
  const tpBar = ticksPerBar(ctx.meter);
  const patterns = ctx.style.percussion.patterns;
  const percVel = Math.round(95 * ctx.mood.dynamics.percussion);
  let fillCounter = 0;

  for (let b = 0; b < bars; b++) {
    const globalBar = sectionStartBar + b;
    const barStart = globalBar * tpBar;
    const isFinalLoopBar = opts.isLoopFinalBar?.(globalBar) ?? false;
    const variant = intensity > 0.72 ? 'intense' : intensity < 0.45 ? 'calm' : 'standard';
    const pattern = pickPattern(patterns, variant, rng);
    const scaled = scalePattern(pattern, ctx.meter);

    const isFillBar = !isFinalLoopBar && opts.allowFills !== false &&
      (battleMotion(ctx) ? b===bars-1 : b % 4 === 3 && rng.chance(ctx.style.percussion.fillDensity * (0.5 + intensity)));

    const voices: DrumVoiceDef[] = [
      { pitch: drum('kick'), steps: scaled.kick, velocity: percVel + 12, durationTicks: STEP },
      { pitch: drum('snare'), steps: scaled.snare, velocity: Math.round(percVel * 0.92), durationTicks: STEP * 2 },
      { pitch: drum('clap'), steps: scaled.clap, velocity: Math.round(percVel * 0.8), durationTicks: STEP * 2 },
      { pitch: drum('closed-hat'), steps: scaled.hat, velocity: Math.round(percVel * 0.6), durationTicks: Math.round(STEP * 0.7) },
      { pitch: drum('open-hat'), steps: scaled.openHat, velocity: Math.round(percVel * 0.7), durationTicks: STEP * 2 },
      { pitch: drum('low-tom'), steps: scaled.tom, velocity: Math.round(percVel * 0.9), durationTicks: STEP * 2 },
      { pitch: drum('mid-tom'), steps: [], velocity: percVel, durationTicks: STEP * 2 },
      { pitch: drum('crash'), steps: b === 0 && intensity > .55 ? scaled.crash : [], velocity: Math.min(127, percVel + 20), durationTicks: STEP * 4 },
      { pitch: drum('ride'), steps: scaled.ride, velocity: Math.round(percVel * 0.65), durationTicks: STEP },
      { pitch: drum('shaker'), steps: scaled.shaker, velocity: Math.round(percVel * 0.5), durationTicks: Math.round(STEP * 0.6) },
    ];

    for (const v of voices) {
      for (const s of v.steps) {
        const isDownbeat = s % (spb / ctx.meter.beats) === 0;
        const vel = Math.max(30, Math.min(127, Math.round(v.velocity * (isDownbeat ? 1 : 0.85))));
        events.push({
          id: '',
          pitch: v.pitch,
          start: barStart + s * STEP,
          duration: v.durationTicks,
          velocity: vel,
          articulation: 'staccato',
          label: 'drum',
        });
      }
    }

    if (isFillBar) {
      fillCounter++;
      // Snare roll across the last beat + tom pickup; crash on next downbeat.
      const fillStart = barStart + (spb - 4) * STEP;
      const rollSteps = 4;
      for (let i = 0; i < rollSteps; i++) {
        events.push({
          id: '',
          pitch: drum('snare'),
          start: fillStart + i * STEP,
          duration: Math.round(STEP * 0.8),
          velocity: Math.min(127, Math.round(percVel * (0.6 + (i / rollSteps) * 0.4))),
          articulation: 'staccato',
          label: 'fill',
        });
      }
      events.push({
        id: '',
        pitch: drum('mid-tom'),
        start: barStart + (spb - 2) * STEP,
        duration: STEP,
        velocity: percVel,
        articulation: 'staccato',
        label: 'fill',
      });
      events.push({
        id: '',
        pitch: drum('crash'),
        start: barStart + tpBar,
        duration: STEP * 4,
        velocity: Math.min(127, percVel + 22),
        articulation: 'accent',
        label: 'fill-crash',
      });
    }
  }

  if(battleMotion(ctx)) {
    // The first stroke of a roll can coincide with the backbeat. It is one
    // physical hit, not two overlapping note-ons on a GM drum channel.
    const hits=new Map<string,NoteEvent>();
    for(const event of events) {
      const key=event.start+':'+event.pitch,existing=hits.get(key);
      if(existing) {
        existing.velocity=Math.max(existing.velocity,event.velocity);
        existing.duration=Math.max(existing.duration,event.duration);
      } else hits.set(key,{...event});
    }
    events.splice(0,events.length,...hits.values());
  }
  // Deterministic ids.
  events.forEach((e, i) => {
    e.id = `perc-${globalSectionId(sectionStartBar)}-${i}`;
  });
  return events;
}

function globalSectionId(startBar: number): string {
  return `s${startBar}`;
}

function pickPattern(patterns: DrumPattern[], variant: string, rng: Rng): DrumPattern {
  // Prefer a pattern whose id contains the variant name; fall back gracefully.
  const match = patterns.filter((p) => p.id.includes(variant));
  if (match.length > 0) return rng.pick(match);
  return rng.pick(patterns);
}

function scalePattern(pattern: DrumPattern, meter: TimeSignature): DrumPattern {
  if (pattern.steps === stepsPerBar(meter)) return pattern;
  const scale = (arr: number[]) => adaptPatternToMeter(arr, meter);
  return {
    ...pattern,
    kick: scale(pattern.kick),
    snare: scale(pattern.snare),
    hat: scale(pattern.hat),
    openHat: scale(pattern.openHat),
    clap: scale(pattern.clap),
    tom: scale(pattern.tom),
    crash: scale(pattern.crash),
    ride: scale(pattern.ride),
    shaker: scale(pattern.shaker),
  };
}

/**
 * Timpani track for dramatic styles: low hits on section/phrase boundaries,
 * rolls (accelerating 16ths) before section changes, and climax impacts.
 */
export function generateTimpaniEvents(
  rng: Rng,
  ctx: GenContext,
  sections: { startBar: number; barCount: number; intensity: number }[],
  rootPc: number,
  totalBars: number,
): NoteEvent[] {
  const events: NoteEvent[] = [];
  const tpBar = ticksPerBar(ctx.meter);
  const spb = stepsPerBar(ctx.meter);
  const STEP = PPQ / 4;
  const lowHit = 36 + rootPc; // tonic-ish low drum
  const fifthHit = 36 + ((rootPc + 7) % 12);
  let id = 0;

  for (const s of sections) {
    // Section-start impact.
    events.push({
      id: `timp-${id++}`,
      pitch: lowHit,
      start: s.startBar * tpBar,
      duration: STEP * 8,
      velocity: 110,
      articulation: 'accent',
      label: 'timpani-section',
    });
    // Roll into the next section boundary (climax only).
    if (s.intensity > 0.7 && rng.chance(0.7)) {
      const rollBar = s.startBar + s.barCount - 1;
      const rollStart = rollBar * tpBar + (spb - spb / 2) * STEP;
      const rollLen = spb / 2;
      for (let i = 0; i < rollLen; i++) {
        events.push({
          id: `timp-${id++}`,
          pitch: i % 2 === 0 ? lowHit : fifthHit,
          start: rollStart + i * STEP,
          duration: Math.round(STEP * 0.7),
          velocity: Math.min(127, Math.round(70 + (i / rollLen) * 45)),
          articulation: 'staccato',
          label: 'timpani-roll',
        });
      }
    }
    // Mid-phrase pulse on intense sections.
    if (s.intensity > 0.6) {
      for (let b = s.startBar; b < s.startBar + s.barCount; b += 2) {
        if (b === s.startBar) continue;
        events.push({
          id: `timp-${id++}`,
          pitch: rng.chance(0.5) ? lowHit : fifthHit,
          start: b * tpBar,
          duration: STEP * 6,
          velocity: 85,
          articulation: 'accent',
          label: 'timpani-pulse',
        });
      }
    }
  }
  // Final impact at the very end (standalone export punctuation).
  events.push({
    id: `timp-${id++}`,
    pitch: lowHit,
    start: totalBars * tpBar - tpBar,
    duration: STEP * 8,
    velocity: 118,
    articulation: 'accent',
    label: 'timpani-final',
  });
  // Timpani is pitched. Preserve the rhythmic figure while tuning each hit
  // to the current root/fifth rather than the tonic of the entire piece.
  for (const e of events) {
    const h = harmonyAt(ctx.harmony, e.start);
    if (!h) continue;
    const pcs = chordPitchClasses(h.chord.rootPc, h.chord.quality);
    const fifth = (h.chord.rootPc + 7) % 12;
    const pc = e.pitch === fifthHit && pcs.includes(fifth) ? fifth : h.chord.rootPc;
    e.pitch = 36 + pc;
    e.duration = Math.min(e.duration, h.start + h.duration - e.start);
  }
  return events;
}

/** Shared STEP constant for callers composing drum-adjacent patterns. */
export const DRUM_STEP = STEP;

function drum(name: keyof typeof PERCUSSION_DRUM_IDS): number {
  return PERCUSSION_DRUM_IDS[name] ?? 36;
}
