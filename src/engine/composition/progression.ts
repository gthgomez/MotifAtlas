import type { Rng } from '../core/random';
import { ticksPerBar } from '../core/time';
import type { ChordQuality, HarmonyEvent, PitchClass } from '../core/types';
import { diatonicChords, type DiatonicChord } from '../theory/chords';
import { pitchClass, SCALES } from '../theory/scales';
import { makeChord, voiceLeadChord } from '../theory/harmony';
import type { GenContext, PlannedSection } from './context';
import { effectiveHarmonicRhythm } from './context';
import type { ProgressionSlot } from '../profiles/types';
import {battleMotion} from './battle';

const SCALE_INTERVALS: Record<string, number[]> = Object.fromEntries(
  Object.entries(SCALES).map(([k, v]) => [k, v.intervals]),
);

/**
 * Harmony generator. Builds a bar-accurate chord timeline from style
 * progression templates, mood-influenced richness/surprise, and section
 * cadences. Melodies and bass read this timeline, so all parts share the
 * same harmonic frame — no accidental clashes between independent streams.
 */

interface PlannedSlot {
  degree: number;
  quality?: ChordQuality;
  seventh?: boolean;
  rootPcOverride?: PitchClass;
  bars: number;
}

export function generateHarmonyTimeline(
  ctx: GenContext,
  constrained?: Record<string, ProgressionSlot[]>,
): HarmonyEvent[] {
  const events: HarmonyEvent[] = [];
  const tpBar = ticksPerBar(ctx.meter);
  const scaleLen = ctx.diatonic.length;
  const tonicPc = ctx.key.rootPc;
  const rng = ctx.rng.harmony;
  // Only these five scenes existed in the archived engine. Switching a
  // signature sound to a new scene should voice the whole cue consistently,
  // including the prepared cadence in victory and defeat.
  const archived =
    (ctx.orchestration !== 'studio' && ['route', 'town', 'battle', 'boss', 'dungeon'].includes(ctx.scene.id)) ||
    (ctx.scene.id === 'town' && ctx.style.id === 'lantern-borough');
  let prevTones: number[] | null = null;
  let lastTemplateId = '';
  let themeSlots:PlannedSlot[]|undefined;

  for (const section of ctx.sections) {
    const sectionStart = section.startBar * tpBar;
    const sectionEnd = sectionStart + section.barCount * tpBar;
    const barsPerChord = ctx.style.harmonic.phraseCadences
      ? ctx.style.harmonic.harmonicRhythmBars : effectiveHarmonicRhythm(ctx, section.intensity);
    const totalChanges = Math.max(1, Math.round(section.barCount / barsPerChord));

    // 1. Choose or inherit the progression template.
    const constrainedSlots = constrained?.[section.id];
    const constrainedMode = !!(constrainedSlots && constrainedSlots.length > 0);
    let slots: PlannedSlot[];
    if (constrainedMode) {
      // Variation inheritance: the skeleton is final — no re-mutation.
      slots = constrainedSlots!.map((s) => ({
        degree: s.degree,
        rootPcOverride: s.rootPc,
        quality: s.quality,
        seventh: s.seventh,
        bars: s.bars ?? barsPerChord,
      }));
    } else {
      const template = pickTemplate(ctx, section, lastTemplateId);
      lastTemplateId = template.id;
      slots = [];
      for (let i = 0; i < totalChanges; i++) {
        const t = template.slots[i % template.slots.length]!;
        slots.push({ degree: t.degree, quality: t.quality, seventh: t.seventh, bars: barsPerChord });
      }

      // 2. Harmonic color: borrowed chords + richness upgrades.
      for (let i = 1; i < slots.length - 1; i++) {
        const slot = slots[i]!;
        const surpriseP = ctx.style.harmonic.surprise * ctx.mood.harmonicSurprise;
        if (rng.chance(surpriseP * 0.8) && ctx.style.harmonic.borrowedColors.length > 0) {
          const color = rng.pick(ctx.style.harmonic.borrowedColors)!;
          slot.rootPcOverride = pitchClass(tonicPc + color.rootOffset);
          slot.quality = color.quality;
          slot.seventh = false;
        } else if (slot.quality === undefined && rng.chance(ctx.style.harmonic.richness * (0.5 + ctx.mood.dissonance))) {
          slot.seventh = true;
        }
      }

      // 3. Cadences at section boundaries.
      if (ctx.style.harmonic.phraseCadences) {
        // Fit inherited theme material BEFORE preparing the destination's
        // cadence. Unequal returns must not cycle back into an opening.
        if(section.kind==='A' || section.kind==='A2') {
          if(themeSlots) slots=Array.from({length:totalChanges},(_,i)=>({...themeSlots![i%themeSlots!.length]!}));
          else themeSlots=slots.map(s=>({...s}));
        }
        const dominant=():PlannedSlot=>({degree:5,rootPcOverride:pitchClass(tonicPc+7),quality:'dom7',bars:barsPerChord});
        // A half cadence asks a question at bar four; V–I answers at eight.
        // Chord rhythm stays on the same phrase grid as the melody.
        slots.forEach((_,i)=>{
          const endBar=(i+1)*barsPerChord;
          if(endBar%8===4 || endBar%8===7) slots[i]=dominant();
          else if(endBar%8===0) slots[i]={degree:1,bars:barsPerChord};
        });
        // Complete a shorter closing phrase on the same grid.
        if(slots.length>=2) slots[slots.length-2]=dominant();
        slots[slots.length-1]={degree:1,bars:barsPerChord};
        if(battleMotion(ctx)) {
          // Battle loops sustain the question. Resolution occurs on the
          // next section/downbeat, instead of announcing victory every 8 bars.
          slots[0]={degree:section.kind==='B'?6:1,bars:barsPerChord};
          if(section.startBar===0)slots[0]={degree:1,bars:barsPerChord};
          if(slots.length>=3) {
            slots[slots.length-3]=battleMotion(ctx)==='siege'
              ? {degree:2,rootPcOverride:pitchClass(tonicPc+1),quality:'maj',bars:barsPerChord}
              : {degree:4,bars:barsPerChord};
          }
          if(slots.length>=3)slots[slots.length-2]=dominant();
          // Suspended dominant tightens to a third-bearing dominant halfway
          // through the last bar. Both harmony and rhythm share this clock.
          slots[slots.length-1]={...dominant(),quality:'sus4',bars:barsPerChord/2};
          slots.push({...dominant(),bars:barsPerChord/2});
        }
      } else applyCadence(ctx, slots, section, barsPerChord);
    }

    // 4. Voice-led emission across the section.
    let cursor = sectionStart;
    let i = 0;
    while (cursor < sectionEnd) {
      const slot = slots[i % slots.length]!;
      i++;
      const remaining = sectionEnd - cursor;
      const dur = Math.min(Math.round(slot.bars * tpBar), remaining);
      if (dur <= 0) break;

      const rootPc = slot.rootPcOverride ?? ctx.diatonic[(slot.degree - 1) % scaleLen]!.rootPc;
      let quality = resolveQuality(ctx, slot);
      if (!constrainedMode && !ctx.style.harmonic.phraseCadences) quality = maybeExtend(quality, rng, ctx.style.harmonic.richness);

      const voicingSize = Math.max(
        3,
        Math.min(5, 3 + (ctx.style.harmonic.richness > 0.45 ? 1 : 0) + (ctx.mood.dissonance > 0.4 ? 1 : 0)),
      );
      const tones = voiceLeadChord(prevTones, rootPc, quality, voicingSize, 48, 79, rng, true,
        archived ? 'legacy' : 'complete');
      prevTones = tones;

      events.push({
        start: cursor,
        duration: dur,
        chord: makeChord(rootPc, quality, tones),
        sectionId: section.id,
      });
      cursor += dur;
    }
  }
  return events;
}

function pickTemplate(ctx: GenContext, section: PlannedSection, lastTemplateId: string) {
  const templates = ctx.style.harmonic.progressionTemplates;
  const wantContrast = section.kind === 'B' || section.kind === 'C';
  if (wantContrast && templates.length > 1 && rngChance(ctx)) {
    const alternatives = templates.filter((t) => t.id !== lastTemplateId);
    return ctx.rng.harmony.weightedPick(alternatives, alternatives.map((t) => t.weight));
  }
  return ctx.rng.harmony.weightedPick(templates, templates.map((t) => t.weight));
}

function rngChance(ctx: GenContext): boolean {
  return ctx.rng.harmony.chance(0.7);
}

function applyCadence(ctx: GenContext, slots: PlannedSlot[], section: PlannedSection, barsPerChord: number): void {
  if (slots.length === 0) return;
  const rng = ctx.rng.harmony;
  if (section.kind === 'intro') {
    slots[0]!.degree = 1;
    slots[0]!.rootPcOverride = undefined;
    return;
  }
  const isLastMainSection = section.formRole === 'main' && ctx.sections.filter((s) => s.formRole === 'main').slice(-1)[0]?.id === section.id;
  const endOnDominant = isLastMainSection && ctx.scene.loopOnly && ctx.scene.energyCurve === 'build' && rng.chance(0.5);

  if (rng.chance(ctx.style.harmonic.cadenceStrength)) {
    const dom: PlannedSlot = { degree: 5, seventh: true, bars: barsPerChord };
    if (endOnDominant) {
      slots[slots.length - 1] = dom;
    } else {
      const tonic: PlannedSlot = { degree: 1, bars: barsPerChord };
      if (slots.length >= 2) {
        slots.splice(slots.length - 2, 2, dom, tonic);
      } else {
        slots.push(dom, tonic);
      }
    }
  } else if (!isLastMainSection && rng.chance(0.35)) {
    // Half cadence: end a non-final section on the dominant.
    slots[slots.length - 1] = { degree: 5, seventh: true, bars: barsPerChord };
  }
}

function resolveQuality(ctx: GenContext, slot: PlannedSlot): ChordQuality {
  const scaleLen = ctx.diatonic.length;
  const diatonic = ctx.diatonic[(slot.degree - 1) % scaleLen]!;
  if (slot.quality) {
    if (slot.seventh) {
      if (slot.quality === 'maj') return 'maj7';
      if (slot.quality === 'min') return 'min7';
      return slot.quality;
    }
    return slot.quality;
  }
  if (slot.seventh) return diatonic.seventh ?? diatonic.triad;
  return diatonic.triad;
}

/** Occasional 9th/add9 colors for richer styles. */
function maybeExtend(quality: ChordQuality, rng: Rng, richness: number): ChordQuality {
  if (richness <= 0.55 || !rng.chance(0.3)) return quality;
  switch (quality) {
    case 'maj7':
      return 'maj9';
    case 'min7':
      return 'min9';
    case 'dom7':
      return 'dom9';
    case 'maj':
      return 'add9';
    case 'min':
      return 'min7';
    default:
      return quality;
  }
}

/** Chord active at a tick (last event whose start <= tick). */
export function harmonyAt(events: HarmonyEvent[], tick: number): HarmonyEvent | null {
  let found: HarmonyEvent | null = null;
  for (const e of events) {
    if (e.start <= tick) found = e;
    else break;
  }
  return found;
}

/** Pitch classes present in a chord voicing. */
export function chordPcs(tones: number[]): Set<number> {
  return new Set(tones.map((t) => pitchClass(t)));
}

/** Rebuild diatonic chord table for a key (used by composer + variation extraction). */
export function buildDiatonic(rootPc: PitchClass, mode: string): DiatonicChord[] {
  // Progression degrees describe seven-note functional harmony. Pentatonic
  // and blues melodies use their parent key rather than treating the fifth
  // pentatonic note as V or stacking a major triad on a minor tonic.
  const parent = mode === 'pentatonicMajor' ? 'major' : ['pentatonicMinor','blues'].includes(mode) ? 'minor' : mode;
  const intervals = diatonicIntervalsFor(parent);
  return diatonicChords(rootPc, parent, intervals);
}

function diatonicIntervalsFor(mode: string): number[] {
  const def = SCALE_INTERVALS[mode];
  if (!def) throw new Error(`Unknown scale mode: ${mode}`);
  return def;
}
