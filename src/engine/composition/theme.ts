import { hashString } from '../core/random';
import { ticksPerBar } from '../core/time';
import type { Composition, MotifSnapshot, Track } from '../core/types';
import { getInstrument } from '../profiles/instruments';

/** One pitched melodic line. A replacement kit can live on a lead track. */
export function isThemeTrack(track: Track) {
  return (
    ['lead', 'counter', 'bass'].includes(track.role) &&
    (track.instrumentId === 'timpani' || getInstrument(track.instrumentId).family !== 'percussion')
  );
}

/** Make a game theme from one or two complete bars in the edited score.
 * Bar numbers are one-based, as in the studio. The original arrangement
 * stays attached so the exact source can be recovered from a backup. */
export function captureTheme(score: Composition, trackId: string, firstBar: number, bars: 1 | 2): Composition {
  const track = score.tracks.find((t) => t.id === trackId);
  if (!track || !isThemeTrack(track)) throw new Error('Choose a pitched lead, counter or bass track.');
  const width = ticksPerBar(score.meta.resolved.timeSignature);
  const start = (firstBar - 1) * width;
  const end = start + width * bars;
  if (!Number.isInteger(firstBar) || firstBar < 1 || (bars !== 1 && bars !== 2) || end > score.totalTicks)
    throw new Error('Choose one or two whole bars inside this score.');
  const events = track.events
    .filter((e) => e.start < end && e.start + e.duration > start)
    .sort((a, b) => a.start - b.start);
  if (events.length < 2) throw new Error('Choose bars with at least two notes.');
  if (events.length > 64) throw new Error('Choose a simpler phrase with up to 64 notes.');
  // A rest spanning the entire opening bar can put every note inside
  // a destination's answer, where the foreground deliberately rests.
  if (events[0]!.start >= start + width)
    throw new Error('The first bar is empty. Start one bar later and choose one bar.');
  const anchorPitch = events[0]!.pitch;
  let last = start;
  const notes = events.map((e) => {
    const from = Math.max(start, e.start);
    if (from < last) throw new Error('Choose a line without overlapping notes.');
    last = Math.min(end, e.start + e.duration);
    return { pitchOffset: e.pitch - anchorPitch, start: from - start, duration: last - from };
  });
  // v1 derives the length of a motif from the end of its last note.
  if (last <= end - width) throw new Error('The last bar is empty. Shorten the selection to one bar.');
  const label = 'Bars ' + firstBar + '–' + (firstBar + bars - 1) + ' of ' + trackId + ' in ' + score.id;
  const id =
    'phrase-' +
    hashString(JSON.stringify([label, score.meta.resolved.key, width, anchorPitch, notes])).toString(16);
  const primary: MotifSnapshot = { id, name: 'primary', anchorPitch, notes, transformations: [label] };
  const motifs = score.motifs.slice();
  const index = motifs.findIndex((m) => m.name === 'primary');
  motifs[Math.max(0, index)] = primary;
  return { ...score, id, motifs };
}
