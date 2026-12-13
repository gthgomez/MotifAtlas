import type { ArrangedParts } from './arranger';
import type { GenContext } from '../composition/context';
import { battleMotion } from '../composition/battle';
import { harmonyAt } from '../composition/progression';
import { ticksPerBar } from '../core/time';
import type { NoteEvent, Track } from '../core/types';

const limit = (v: number) => Math.min(125, Math.max(1, Math.round(v)));
const above = (pc: number, lo: number) => lo + ((pc - (lo % 12) + 12) % 12);

// A held answer in another register, leaving the low challenge intact.
// All pitches of this layer are chord tones. At a change the bow resets.
function answer(ctx: GenContext, start: number, length: number, target: number, strength: number): NoteEvent[] {
  const result: NoteEvent[] = [];
  let at = start;
  while (at < start + length) {
    const h = harmonyAt(ctx.harmony, at)!;
    const end = Math.min(start + length, h.start + h.duration);
    if (end <= at) throw new Error('Empty chord while scoring a reply.');
    const pitch = h.chord.tones
      .map((p) => above(p % 12, target - 6))
      .reduce((a, b) => (Math.abs(a - target) <= Math.abs(b - target) ? a : b));
    result.push({
      id: 'reply-' + at,
      label: 'String reply',
      pitch,
      start: at,
      duration: end - at,
      velocity: limit(strength),
      articulation: 'legato',
    });
    at = end;
  }
  return result;
}

export function scoreStudio(ctx: GenContext, p: ArrangedParts) {
  const b = ticksPerBar(ctx.meter),
    q = ctx.ppq;
  const motion = battleMotion(ctx);
  if (motion) {
    const siege = motion === 'siege';
    p.counter = [];
    for (const section of ctx.sections) {
      const { startBar, barCount } = section;
      const exposed = section.kind === 'B';
      for (let local = 0; local < barCount; local++) {
        const n = startBar + local,
          down = n * b;
        const cadence = local === barCount - 1;
        const target = (siege ? 63 : 70) + (exposed ? 4 : 0);
        const mark = local % 4;
        // Stagger the inner strings against the opener. In the middle,
        // hand the hook to the answer while bass and brass make space.
        if (cadence) {
          p.counter.push(
            ...answer(ctx, down, b - q, target + 5, 83),
            ...answer(ctx, down + b - q / 2, q / 2, target - 2, 94)
          );
        } else if (section.kind === 'C' && mark % 2 === 1) {
          // An ascending string answer breaks up the last statement.
          // Let it finish the bar alone while the low line takes a breath.
          const from = down + b - 2 * q;
          p.lead = p.lead.filter((e) => e.start < from || e.start >= down + b);
          for (const e of p.lead)
            if (e.start >= down && e.start < from) e.duration = Math.min(e.duration, from - e.start);
          p.counter.push(...answer(ctx, down, b - 2 * q, target - 3, 74));
          for (const [i, rise] of [-1, 3, 7, 10].entries()) {
            p.counter.push(...answer(ctx, from + (i * q) / 2, q / 2, target + rise, 74 + 8 * i));
          }
        } else if (exposed || mark === 3) {
          p.counter.push(
            ...answer(ctx, down, q * 1.5, target - 2, 90),
            ...answer(ctx, down + q * 1.5, q * 0.5, target + 2, 72),
            ...answer(ctx, down + q * 2, b - q * 2, target + 5, 99)
          );
        } else if (mark === 1) {
          p.counter.push(...answer(ctx, down + (siege ? q : 0), b - q, target + 3, 79));
          if (!siege) p.counter.push(...answer(ctx, down + b - q, q, target, 68));
        } else if (mark === 2 || n > 0) {
          p.counter.push(...answer(ctx, down + b - 1.5 * q, 1.5 * q, target - 1, 65));
        }
      }
    }
    const gaps = new Set(ctx.sections.map((s) => (s.startBar + s.barCount) * b - q));
    p.bass = p.bass.filter((e) => !gaps.has(e.start));
    for (const e of p.bass) {
      const strong = e.start % q === 0;
      e.velocity = limit(e.velocity * (strong ? 0.91 : 0.68));
      e.duration = Math.min(e.duration, strong ? Math.round(q * 0.43) : Math.round(q * 0.32));
    }
    for (const e of p.harmony) {
      // One accented up-bow. Lift selected celli clear of the bass voice.
      if (e.pitch <= 55 && (e.start % q !== 0 || !siege)) e.pitch += 12;
      e.velocity = limit(e.velocity * (e.start % q === q / 2 ? 1 : 0.78));
    }
    for (const e of p.lead) {
      if (e.start % b === 0) e.articulation = 'accent';
      if (e.start % b >= b - q && e.duration > q * 0.64) e.articulation = 'tenuto';
    }
    for (const e of p.percussion) {
      if (e.pitch === 36) e.velocity = limit(e.velocity * 0.88);
      if (e.pitch === 38) e.velocity = limit(e.velocity * 1.12);
    }
  }
  if (ctx.scene.id === 'forest') {
    // Leave gaps between calls. Repeated cymbal partials can otherwise
    // sound like fixed-pitch answers in an unrelated key.
    p.percussion = p.percussion.filter((e) => e.pitch !== 51);
    p.harmony = p.harmony.filter((e) => e.start % q === 0);
    for (const e of p.lead) if (e.duration >= q) e.articulation = 'legato';
  }
  if (ctx.scene.id === 'menu') {
    for (const e of p.lead) {
      if (e.pitch > 76) e.pitch -= 12;
      if (e.duration > q * 1.5) e.duration = Math.round(q * 1.5);
    }
    p.harmony = p.harmony.filter((e) => e.start % q === 0);
  }
  if (ctx.scene.id === 'victory') {
    // Answer the opening statement with a rising brass choir. The last
    // held harmony is already voiced by closePhrase.
    p.counter = [];
    for (let n = 0; n < ctx.bars; n++) {
      const down = n * b;
      if (n === ctx.bars - 1) p.counter.push(...answer(ctx, down, b - 72, 66, 97));
      else if (n % 2 === 1 || n === ctx.bars - 2)
        p.counter.push(...answer(ctx, down + b - 2 * q, q, 59, 71), ...answer(ctx, down + b - q, q, 64, 86));
    }
  }
  if (ctx.scene.id === 'defeat') {
    // Sustain the descending line with a swelling inner voice instead of
    // relying on a short piano decay to carry two slow final measures.
    p.pad = p.pad.filter((e) => e.start < ctx.totalTicks - b * 2);
    for (const h of ctx.harmony.slice(-2))
      for (const pitch of new Set(h.chord.tones)) {
        p.pad.push({
          id: 'veil-' + h.start + '-' + pitch,
          label: 'Last light',
          pitch,
          start: h.start,
          duration: b - 96,
          velocity: h.start === ctx.totalTicks - b ? 48 : 56,
          articulation: 'legato',
        });
      }
  }
}

/** Sound defaults live on the score. A saved piece (including the original
 * town arrangement) never needs to re-run this logic for playback. */
export function studioMix(ctx: GenContext, tracks: Track[], allowPatch: boolean) {
  const motion = battleMotion(ctx);
  const scene = ctx.scene.id;
  for (const t of tracks) {
    const patch = (id: string) => {
      if (allowPatch) t.instrumentId = id;
    };
    if (motion) {
      // The triple-meter challenge carries a bowed unison. The brass
      // march and fast duel keep a different attack at the same pitch.
      const bowed = motion === 'pursuit' && scene === 'boss' && ctx.meter.beats === 3;
      if (t.role === 'lead') patch(bowed ? 'viola-section' : 'march-horns');
      if (t.role === 'counter') {
        patch('viola-section');
        t.volume = 0.8;
        t.pan = -0.32;
      }
      if (t.role === 'harmony') {
        patch('battle-strings');
        t.volume = 0.53;
        t.pan = 0.26;
      }
      if (t.role === 'bass') t.volume = 0.63;
      if (t.role === 'atmos') t.volume = 0.16;
      if (t.instrumentId === 'timpani') t.volume = 0.63;
      else if (t.role === 'percussion') {
        patch('hall-kit');
        t.volume = 0.93;
      }
    } else if (scene === 'victory') {
      if (t.role === 'lead') patch('march-horns');
      if (t.role === 'counter') {
        patch('viola-section');
        t.volume = 0.79;
      }
      if (t.role === 'percussion' && t.instrumentId !== 'timpani') patch('hall-kit');
      if (t.role === 'harmony') t.volume = 0.44;
    } else if (scene === 'defeat') {
      if (t.role === 'lead') {
        patch('viola-section');
        t.volume = 0.91;
      }
      if (t.role === 'pad') {
        patch('string-pad');
        t.volume = 0.46;
      }
      if (t.role === 'harmony') t.volume = 0.38;
    } else if (scene === 'route' && t.instrumentId === 'brass-lead') {
      patch('march-horns');
      t.volume = 0.78;
    } else if (scene === 'menu') {
      if (t.role === 'lead' && t.instrumentId === 'triangle-lead') {
        patch('festival-reed');
        t.volume = 0.74;
      }
      if (t.role === 'harmony') t.volume = 0.46;
      if (t.role === 'bass') t.volume = 0.57;
    } else if (scene === 'forest') {
      if (t.role === 'lead' && t.instrumentId === 'electric-piano') patch('wood-flute');
      if (t.role === 'harmony') {
        patch('felt-harp');
        t.volume = 0.56;
      }
      if (t.role === 'counter') t.volume = 0.84;
    } else if (scene === 'dungeon') {
      if (t.role === 'bass') t.volume = 0.6;
      if (t.role === 'harmony') t.volume = 0.49;
    } else if (ctx.style.id === 'clockwork-waltz') {
      if (t.role === 'counter') {
        patch('viola-section');
        t.volume = 0.84;
      }
      if (t.role === 'harmony') {
        patch('felt-harp');
        t.volume = 0.64;
      }
      if (t.role === 'lead') t.volume = 0.67;
    }
  }
}
