import { linear, measure } from '../audio/pcm';
import { renderReviewMix } from '../audio/renderer';
import { passageBounds, proposePassages, type Revision } from '../composition/revision';
import type { BarRange, Composition } from '../core/types';
import { encodeWav, type RenderedAudio } from '../export/wav';
import { artisticReview } from './artistry';
import { analyzeStems } from './listen';

function excerpt(score: Composition, range: BarRange): Composition {
  const { from, to } = passageBounds(score, range);
  return { ...score, totalTicks:to-from, durationSec:score.durationSec*(to-from)/score.totalTicks,
    tracks: score.tracks.map(t => ({ ...t, events:t.events.flatMap(e => {
      const a = Math.max(from,e.start), b = Math.min(to,e.start+e.duration);
      return b>a ? [{ ...e, start:a-from, duration:b-a }] : [];
    }) })) };
}

async function audition(c: Composition, region: BarRange, range: BarRange) {
  const clip = excerpt(c,region);
  const silent = !clip.tracks.some(t => t.volume > 0 && t.events.length);
  const silence = (): RenderedAudio => ( { sampleRate:22050, channels:Array.from({length:2},() =>
    new Float32Array(Math.ceil(clip.durationSec*22050))) });
  const { mix, theme } = silent ? { mix:silence(), theme:undefined } : await renderReviewMix(clip);
  const flags = silent ? [] : analyzeStems(clip,mix,theme).map(f => ({ kind:f.kind, bar:f.bar+region.first-1 }));
  const ideas = artisticReview(c).notes.filter(n => n.first <= range.last && n.last >= range.first);
  // Fade only the listening copy. The stored gates and export levels never change.
  for (const x of mix.channels) for (let i=0; i<220; i++) x[x.length-1-i]! *= i/220;
  const { lufs, truePeakDb, peakDb } = measure(mix);
  return { score:c, mix, flags, ideas, lufs, peak:truePeakDb ?? peakDb };
}

/** Render in sequence. Each listening copy includes one bar of context on either
 * side, where available. Choose a common safe target instead of peak clipping. */
export async function comparePassages(score: Composition, change: Revision,
  options: { signal?: AbortSignal; progress?: (message: string) => void } = {}) {
  const { bar } = passageBounds(score,change);
  if (change.last-change.first >= 16) throw new Error('Compare up to 16 bars at a time.');
  const region = { first:Math.max(1,change.first-1), last:Math.min(score.totalTicks/bar,change.last+1) };
  const variants = proposePassages(score, change).filter(candidate =>
    score.tracks.some((t,i) => t.volume > 0 && JSON.stringify(t.events) !== JSON.stringify(candidate.tracks[i]!.events)));
  if (!variants.length) throw new Error('No editable notes changed. Check the part, range, mute settings and locks.');
  const rendered = [];
  for (const c of [score,...variants]) {
    options.signal?.throwIfAborted();
    options.progress?.('Listening to take ' + (rendered.length+1) + ' of ' + (variants.length+1));
    rendered.push(await audition(c,region,change));
  }
  options.signal?.throwIfAborted();
  const target = Math.min(-20,...rendered.map(r => r.lufs !== null && r.peak !== null ? r.lufs-r.peak-2 : 0));
  const takes = rendered.map(({ mix, lufs, ...rest }) => {
    const gain = linear(lufs === null ? Math.min(0,-2-(rest.peak ?? -2)) : target-lufs);
    for (const x of mix.channels) for (let i=0; i<x.length; i++) x[i]! *= gain;
    return { ...rest, wav:encodeWav(mix), matched:lufs !== null };
  });
  // Recommend a change only if it removes a listening prompt without
  // introducing new audio problems. Silence cannot win this comparison.
  const fewer = (i: number, j: number) => {
    const a = takes[i]!, b = takes[j]!;
    return a.matched && a.flags.every(f => b.flags.some(g => g.kind === f.kind)) &&
      (a.flags.length < b.flags.length || (a.flags.length === b.flags.length && a.ideas.length < b.ideas.length));
  };
  const suggested = takes.reduce((best,_,i) => fewer(i,best) ? i : best,0);
  return { region, target, takes, suggested };
}
