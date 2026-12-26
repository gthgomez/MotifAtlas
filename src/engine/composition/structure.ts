import { ticksPerBar } from '../core/time';
import type { LoopInfo, SectionKind, TimeSignature } from '../core/types';
import type { GenContext, PlannedSection } from './context';
import { JOURNEY, journeyLengths } from './journey';
import {battleMotion} from './battle';

/**
 * Song structure. Forms distribute a configurable bar count across
 * sections; intensity curves follow scene energy + mood development; loop
 * boundaries are computed explicitly for seamless game-music looping.
 */

export interface FormDef {
  id: string;
  label: string;
  kinds: SectionKind[];
  weights: number[];
}

export const CONCERT = 'concert';
export const FORMS: FormDef[] = [
  { id: 'A-A2-B-A', label: 'A–A′–B–A', kinds: ['A', 'A2', 'B', 'A'], weights: [1, 1, 1, 1] },
  { id: 'A-B-A-C', label: 'A–B–A–C', kinds: ['A', 'B', 'A', 'C'], weights: [1, 1, 1, 1] },
  { id: 'Intro-A-B-A2', label: 'Intro–A–B–A′', kinds: ['intro', 'A', 'B', 'A2'], weights: [0.5, 1, 1, 1] },
  { id: 'A-B-C-B', label: 'A–B–C–B', kinds: ['A', 'B', 'C', 'B'], weights: [1, 1, 1, 1] },
  { id: CONCERT, label: 'Concert · 8 sections', kinds: ['intro', 'A', 'A2', 'B', 'C', 'B', 'A', 'outro'],
    weights: [1, 1, 1, 1, 1, 1, 1, 1] },
  { id: JOURNEY, label: 'Journey · evolving themes', kinds: ['intro', 'A', 'A2', 'B', 'C', 'B', 'A', 'outro'],
    weights: [1, 1, 1, 1, 1, 1, 1, 1] },
];

const KIND_BASE_INTENSITY: Record<SectionKind, number> = {
  intro: 0.4,
  A: 0.72,
  A2: 0.85,
  B: 0.62,
  C: 1.0,
  outro: 0.5,
};

const KIND_VARIANT: Record<SectionKind, string> = {
  intro: 'opening',
  A: 'statement',
  A2: 'varied',
  B: 'contrast',
  C: 'climax',
  outro: 'closing',
};

const KIND_LABEL: Record<SectionKind, string> = {
  intro: 'Intro',
  A: 'A',
  A2: 'A′',
  B: 'B',
  C: 'C',
  outro: 'Outro',
};

export function pickForm(ctx: GenContext, forced?: string): string {
  if (forced && forced !== 'random') return forced;
  const sceneForms = ctx.scene.forms;
  const styleForms = ctx.style.preferredForms;
  const shared = sceneForms.filter((f) => styleForms.includes(f));
  const pool = shared.length > 0 ? shared : [...new Set([...styleForms, ...sceneForms])];
  return ctx.rng.structure.pick(pool);
}

export interface StructurePlan {
  sections: PlannedSection[];
  loop: LoopInfo;
  totalTicks: number;
}

export function planStructure(ctx: GenContext, formId: string, totalBars: number, meter: TimeSignature, planSeed = 0): StructurePlan {
  const form = FORMS.find((f) => f.id === formId) ?? FORMS[0]!;
  const tpBar = ticksPerBar(meter);

  // Distribute bars across sections: weighted, even, minimum 2 bars each.
  if (totalBars < form.kinds.length * 2 || !Number.isInteger(totalBars) || totalBars % 2) {
    throw new Error('Each section needs at least two bars and an even total.');
  }
  const weights = form.weights;
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const raw = weights.map((w) => (totalBars * w) / totalWeight);
  const counts = formId === JOURNEY ? journeyLengths(totalBars, planSeed) : raw.map((r) => Math.max(2, roundEven(r)));
  let drift = totalBars - counts.reduce((a, b) => a + b, 0);
  // Absorb drift on the largest section(s), keeping even counts.
  let idx = counts.indexOf(Math.max(...counts));
  while (drift !== 0) {
    if (drift > 0) {
      counts[idx]! += 2;
      drift -= 2;
    } else if (counts[idx]! > 2) {
      counts[idx]! -= 2;
      drift += 2;
    }
    idx = (idx + 1) % counts.length;
  }

  // Section records with intensity curves.
  const sections: PlannedSection[] = [];
  let bar = 0;
  const n = form.kinds.length;
  form.kinds.forEach((kind, i) => {
    const base = KIND_BASE_INTENSITY[kind];
    let intensity = base * .3 + ctx.scene.intensityBase * .2 + ctx.mood.energy * .25 + ctx.intensity * .25;
    // Mood development curve across the piece.
    const t = n > 1 ? i / (n - 1) : 0;
    const dev = ctx.mood.development;
    let curve = 1;
    if (dev === 'rising') curve = 0.85 + 0.3 * t;
    else if (dev === 'falling') curve = 1.15 - 0.3 * t;
    else if (dev === 'arc') curve = .9 + 0.2 * Math.sin(Math.PI * t);
    intensity *= curve;
    if(battleMotion(ctx)) {
      // Tension is carried by an explicit arc, not four equally loud blocks.
      const role=kind==='B'?.62:kind==='C'||kind==='A2'||i===n-1?.96:.82;
      intensity=role*(.55+.45*ctx.intensity)*(.8+.2*ctx.mood.energy);
    }
    if ((kind === 'C' || kind === 'A2') && ctx.style.arrangement.climaxLayering) {
      intensity += ctx.style.energy.climaxBoost * 0.4;
    }
    if (kind === 'intro') intensity = Math.min(intensity, 0.45);
    if (kind === 'outro') intensity = Math.min(intensity, 0.6);
    intensity = clamp(intensity, 0.15, 1);
    sections.push({
      id: `${kind}-${i + 1}`,
      kind,
      label: KIND_LABEL[kind],
      startBar: bar,
      barCount: counts[i]!,
      intensity,
      variant: KIND_VARIANT[kind],
      formRole: kind === 'intro' ? 'intro' : kind === 'outro' ? 'outro' : 'main',
    });
    bar += counts[i]!;
  });

  // Loop plan.
  const totalTicks = totalBars * tpBar;
  const mainSections = sections.filter((s) => s.formRole === 'main');
  const introSection = sections.find((s) => s.formRole === 'intro');
  const outroSection = sections.find((s) => s.formRole === 'outro');
  const firstMain = mainSections[0];
  const lastMain = mainSections[mainSections.length - 1];

  let loop: LoopInfo;
  if (ctx.scene.loopOnly || !firstMain || !lastMain) {
    loop = { startTick: 0, endTick: totalTicks };
  } else {
    loop = {
      startTick: firstMain.startBar * tpBar,
      endTick: (lastMain.startBar + lastMain.barCount) * tpBar,
      introEndTick: introSection ? (introSection.startBar + introSection.barCount) * tpBar : undefined,
      outroStartTick: outroSection ? outroSection.startBar * tpBar : undefined,
    };
  }

  return { sections, loop, totalTicks };
}

function roundEven(r: number): number {
  const rounded = Math.round(r);
  return rounded % 2 === 0 ? rounded : rounded + 1;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** Which sections are musically compatible for a horizontal transition. */
export function sectionLoopLabel(section: PlannedSection): string {
  return `${section.label} (${section.variant})`;
}
