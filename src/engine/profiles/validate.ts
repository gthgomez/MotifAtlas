import { INSTRUMENTS } from './instruments';
import { MOODS } from './moods';
import type { MoodProfile, StyleProfile } from './types';
import type { ValidationIssue, ValidationResult } from '../core/validation';

/**
 * Style/mood profile validation. New styles must pass this check before the
 * composer will accept them — it is the extensibility contract.
 */

const BASS_ARCHETYPES = ['root-fifth', 'walking', 'arpeggio', 'driving', 'syncopated', 'sustained', 'ostinato'];
const ACCOMPANIMENT_KINDS = ['arpeggio', 'stabs', 'pad', 'ostinato', 'block-chords', 'none'];
const KITS = ['retro', 'electronic', 'orchestral', 'minimal'];

export function validateStyleProfile(profile: StyleProfile): ValidationResult {
  const issues: ValidationIssue[] = [];
  const at = (field: string) => `style[${profile.id ?? '?'}].${field}`;

  if (!profile.id || !/^[a-z0-9-]+$/.test(profile.id)) {
    issues.push({ path: 'id', message: 'id must be kebab-case non-empty', severity: 'error' });
  }
  if (!profile.name) issues.push({ path: at('name'), message: 'name required', severity: 'error' });
  if (profile.arrangement.battleMotion !== undefined && !['pursuit','siege'].includes(profile.arrangement.battleMotion)) {
    issues.push({path:at('arrangement.battleMotion'),message:'unknown battle motion',severity:'error'});
  }
  if (profile.melodic.phraseDesign !== undefined && !['period','sentence'].includes(profile.melodic.phraseDesign)) {
    issues.push({path:at('melodic.phraseDesign'),message:'unknown phrase design',severity:'error'});
  }
  if (profile.harmonic.phraseCadences !== undefined && typeof profile.harmonic.phraseCadences !== 'boolean') {
    issues.push({path:at('harmonic.phraseCadences'),message:'phraseCadences must be boolean',severity:'error'});
  }
  if (profile.tempo[0] < 40 || profile.tempo[1] > 240 || profile.tempo[0] >= profile.tempo[1]) {
    issues.push({ path: at('tempo'), message: 'tempo range invalid', severity: 'error' });
  }
  if (profile.meters.length === 0) issues.push({ path: at('meters'), message: 'at least one meter required', severity: 'error' });
  if (profile.preferredForms.length === 0) issues.push({ path: at('preferredForms'), message: 'at least one form required', severity: 'error' });
  if (profile.scalePreferences.length === 0) {
    issues.push({ path: at('scalePreferences'), message: 'at least one scale preference required', severity: 'error' });
  }
  for (const sp of profile.scalePreferences) {
    if (sp.weight < 0) issues.push({ path: at('scalePreferences'), message: `negative weight for ${sp.mode}`, severity: 'error' });
  }
  if (profile.harmonic.progressionTemplates.length === 0) {
    issues.push({ path: at('harmonic.progressionTemplates'), message: 'at least one progression template required', severity: 'error' });
  }
  for (const t of profile.harmonic.progressionTemplates) {
    if (t.slots.length === 0) {
      issues.push({ path: at('harmonic.progressionTemplates'), message: `template ${t.id} has no slots`, severity: 'error' });
    }
    if (t.weight <= 0) {
      issues.push({ path: at('harmonic.progressionTemplates'), message: `template ${t.id} has non-positive weight`, severity: 'error' });
    }
    for (const s of t.slots) {
      if (s.degree === 0) {
        issues.push({ path: at('harmonic.progressionTemplates'), message: `template ${t.id}: degree 0 invalid (use 1..7)`, severity: 'error' });
      }
    }
  }
  if (profile.bass.archetypes.length === 0) {
    issues.push({ path: at('bass.archetypes'), message: 'at least one bass archetype required', severity: 'error' });
  }
  for (const a of profile.bass.archetypes) {
    if (!BASS_ARCHETYPES.includes(a)) {
      issues.push({ path: at('bass.archetypes'), message: `unknown bass archetype ${a}`, severity: 'error' });
    }
  }
  for (const p of profile.accompaniment.patterns) {
    if (!ACCOMPANIMENT_KINDS.includes(p)) {
      issues.push({ path: at('accompaniment.patterns'), message: `unknown accompaniment pattern ${p}`, severity: 'error' });
    }
  }
  if (!KITS.includes(profile.percussion.kit)) {
    issues.push({ path: at('percussion.kit'), message: `unknown kit ${profile.percussion.kit}`, severity: 'error' });
  }
  if (profile.percussion.patterns.length === 0) {
    issues.push({ path: at('percussion.patterns'), message: 'at least one drum pattern required', severity: 'error' });
  }
  for (const pat of profile.percussion.patterns) {
    const maxStep = pat.steps - 1;
    for (const voice of ['kick', 'snare', 'hat', 'openHat', 'clap', 'tom', 'crash', 'ride', 'shaker'] as const) {
      for (const step of pat[voice]) {
        if (step < 0 || step > maxStep) {
          issues.push({ path: at('percussion.patterns'), message: `pattern ${pat.id}: ${voice} step ${step} outside 0..${maxStep}`, severity: 'error' });
        }
      }
    }
  }
  for (const [role, ids] of Object.entries(profile.instruments) as [string, unknown][]) {
    if (role === 'percussion') {
      if (typeof ids === 'string' && !INSTRUMENTS[ids]) {
        issues.push({ path: at(`instruments.${role}`), message: `unknown instrument ${ids}`, severity: 'error' });
      } else if (typeof ids !== 'string') {
        issues.push({ path: at(`instruments.${role}`), message: 'percussion instrument must be a string id', severity: 'error' });
      }
      continue;
    }
    if (role === 'timpani') {
      if (typeof ids !== 'boolean' && ids !== undefined) {
        issues.push({ path: at('instruments.timpani'), message: 'timpani flag must be boolean', severity: 'error' });
      }
      continue;
    }
    if (!Array.isArray(ids)) {
      issues.push({ path: at(`instruments.${role}`), message: 'instrument list must be an array', severity: 'error' });
      continue;
    }
    for (const id of ids) {
      if (typeof id !== 'string' || !INSTRUMENTS[id]) {
        issues.push({ path: at(`instruments.${role}`), message: `unknown instrument ${String(id)}`, severity: 'error' });
      }
    }
  }
  for (const reg of ['lead', 'counter', 'pad', 'bass', 'harmony'] as const) {
    if(reg==='harmony' && profile.register.harmony===undefined)continue;
    const range=profile.register[reg];
    if(!Array.isArray(range) || range.length!==2) {
      issues.push({path:at(`register.${reg}`),message:'register must be a two-note range',severity:'error'});
      continue;
    }
    const [lo, hi] = range;
    if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo >= hi || lo < 0 || hi > 127 || (reg==='harmony' && hi-lo<11)) {
      issues.push({ path: at(`register.${reg}`), message: 'register range invalid', severity: 'error' });
    }
  }
  if (profile.moodWeights) {
    for (const [mood, w] of Object.entries(profile.moodWeights)) {
      if ((w ?? 0) < 0) issues.push({ path: at('moodWeights'), message: `negative weight for mood ${mood}`, severity: 'error' });
    }
  }
  return { valid: !issues.some((i) => i.severity === 'error'), issues };
}

export function validateMoodProfile(profile: MoodProfile): ValidationResult {
  const issues: ValidationIssue[] = [];
  const knownMoods = new Set(MOODS.map((m) => m.id));
  if (!knownMoods.has(profile.id)) {
    issues.push({ path: 'id', message: `unknown mood id ${profile.id}`, severity: 'error' });
  }
  if (profile.tempoMultiplier[0] <= 0 || profile.tempoMultiplier[0] > profile.tempoMultiplier[1]) {
    issues.push({ path: 'tempoMultiplier', message: 'tempo multiplier range invalid', severity: 'error' });
  }
  for (const v of Object.values(profile.dynamics)) {
    if (v <= 0) issues.push({ path: 'dynamics', message: 'dynamics multipliers must be positive', severity: 'error' });
  }
  if (profile.energy < 0 || profile.energy > 1) {
    issues.push({ path: 'energy', message: 'energy must be 0..1', severity: 'error' });
  }
  if (!['static', 'rising', 'falling', 'arc'].includes(profile.development)) {
    issues.push({ path: 'development', message: 'unknown development kind', severity: 'error' });
  }
  return { valid: issues.length === 0, issues };
}
