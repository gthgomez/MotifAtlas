import type { Composition, NoteEvent, TimeSignature } from './types';
import { ticksPerBar } from './time';

export interface ValidationIssue {
  path: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
}

const MIDI_MIN = 0;
const MIDI_MAX = 127;

/** Validate a single note event's basic invariants. */
export function validateNoteEvent(note: NoteEvent, path: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!Number.isInteger(note.pitch) || note.pitch < MIDI_MIN || note.pitch > MIDI_MAX) {
    issues.push({ path: `${path}.pitch`, message: `pitch ${note.pitch} outside 0..127`, severity: 'error' });
  }
  if (!Number.isInteger(note.start) || note.start < 0) {
    issues.push({ path: `${path}.start`, message: `start ${note.start} is not a non-negative integer tick`, severity: 'error' });
  }
  if (!Number.isInteger(note.duration) || note.duration <= 0) {
    issues.push({ path: `${path}.duration`, message: `duration ${note.duration} is not positive`, severity: 'error' });
  }
  if (!Number.isInteger(note.velocity) || note.velocity < 1 || note.velocity > 127) {
    issues.push({ path: `${path}.velocity`, message: `velocity ${note.velocity} outside 1..127`, severity: 'error' });
  }
  return issues;
}

/**
 * Validate a full composition: note integrity, measure alignment,
 * instrument ranges, loop boundaries, and section coverage.
 */
export function validateComposition(comp: Composition, ranges?: Record<string, [number, number]>): ValidationResult {
  const issues: ValidationIssue[] = [];
  const meter: TimeSignature = comp.meta.resolved.timeSignature;
  const tpBar = ticksPerBar(meter);
  const totalBars = Math.ceil(comp.totalTicks / tpBar);

  for (const track of comp.tracks) {
    const isPerc = track.role === 'percussion';
    const range = ranges?.[track.instrumentId];
    let prevEnd = -1;
    for (let i = 0; i < track.events.length; i++) {
      const ev = track.events[i]!;
      const p = `tracks[${track.id}].events[${i}]`;
      issues.push(...validateNoteEvent(ev, p));
      if (!isPerc && range && (ev.pitch < range[0] || ev.pitch > range[1])) {
        issues.push({ path: `${p}.pitch`, message: `pitch ${ev.pitch} outside instrument range ${range[0]}..${range[1]}`, severity: 'warning' });
      }
      if (ev.start + ev.duration > comp.totalTicks + PPQ_TOLERANCE()) {
        issues.push({ path: p, message: `note extends past composition end (${ev.start + ev.duration} > ${comp.totalTicks})`, severity: 'warning' });
      }
      if (ev.start < prevEnd && ['lead', 'counter', 'bass'].includes(track.role)) {
        // Overlapping notes are legal for pads/legato but flag suspicious ordering.
        issues.push({ path: p, message: 'event starts before previous event ends (check voice layering)', severity: 'warning' });
      }
      prevEnd = Math.max(prevEnd, ev.start + ev.duration);
    }
  }

  // Section coverage must tile the composition without gaps.
  const sorted = [...comp.sections].sort((a, b) => a.startBar - b.startBar);
  let cursor = 0;
  for (const s of sorted) {
    if (s.startBar !== cursor) {
      issues.push({ path: `sections[${s.id}]`, message: `section starts at bar ${s.startBar}, expected ${cursor}`, severity: 'error' });
    }
    cursor = s.startBar + s.barCount;
  }
  if (cursor !== totalBars && totalBars > 0) {
    issues.push({ path: 'sections', message: `sections cover ${cursor} bars but composition has ${totalBars}`, severity: 'warning' });
  }

  // Loop boundaries must be section-aligned and ordered.
  if (comp.loop.startTick < 0 || comp.loop.endTick > comp.totalTicks || comp.loop.startTick >= comp.loop.endTick) {
    issues.push({ path: 'loop', message: `invalid loop bounds ${comp.loop.startTick}..${comp.loop.endTick}`, severity: 'error' });
  }
  if (comp.loop.startTick % tpBar !== 0 || comp.loop.endTick % tpBar !== 0) {
    issues.push({ path: 'loop', message: 'loop bounds are not bar-aligned', severity: 'warning' });
  }

  return { valid: !issues.some((i) => i.severity === 'error'), issues };
}

function PPQ_TOLERANCE(): number {
  // Allow one quarter note of tail beyond totalTicks for release envelopes.
  return 480;
}

/** Instrument practical ranges (MIDI), used as soft validation bounds. */
export const INSTRUMENT_RANGES: Record<string, [number, number]> = {
  'wood-flute': [48,91],
  'felt-harp': [32,93],
  'march-horns': [36,88],
  'viola-section': [36,88],
  'hall-kit': [35,81],
  'low-brass': [36,76],
  'cello-motor': [36,76],
  'battle-brass': [48,91],
  'battle-strings': [36,91],
  'battle-kit': [35,81],
  'concert-brass': [45,88],
  'bowed-ostinato': [36,88],
  'picked-bass': [24,55],
  'festival-reed': [48,91],
  'brass-lead': [45, 84],
  'french-horn': [40, 79],
  'pulse-lead': [48, 96],
  'triangle-lead': [50, 93],
  piano: [36, 96],
  'electric-piano': [36, 93],
  'music-box': [60, 96],
  'pluck-bass': [24, 52],
  'string-pad': [36, 84],
  'analog-pad': [33, 84],
  'perc-kit': [35, 81],
  timpani: [36, 55],
};
