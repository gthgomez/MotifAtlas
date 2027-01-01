import { CONCERT, FORMS } from '../composition/structure';
import { PPQ, PROJECT_SCHEMA_VERSION, type Composition } from '../core/types';
import { INSTRUMENTS, PALETTE_IDS, STYLE_IDS, MOOD_IDS, SCENE_IDS } from '../profiles';
import { SCALES } from '../theory/scales';
import { CHORD_QUALITIES } from '../theory/chords';
import { validateComposition } from '../core/validation';

/**
 * Versioned native JSON project format. The composition (symbolic layer),
 * its generation metadata, and the active sound palette are preserved so a
 * saved piece can be reconstructed, re-rendered with another palette, or
 * migrated when the schema evolves.
 */

export interface ProjectFile {
  app: 'motif-atlas';
  schemaVersion: number;
  engineVersion: string;
  savedAt: string;
  paletteId?: string;
  composition: Composition;
}

export function serializeComposition(comp: Composition, paletteId?: string): string {
  const project: ProjectFile = {
    app: 'motif-atlas',
    schemaVersion: PROJECT_SCHEMA_VERSION,
    engineVersion: comp.meta.engineVersion,
    savedAt: new Date().toISOString(),
    paletteId,
    composition: comp,
  };
  return JSON.stringify(project, null, 2);
}

export interface ProjectParseResult {
  valid: boolean;
  project: ProjectFile | null;
  warnings: string[];
  error?: string;
}

/** Parse + validate + migrate a project file. */
export function parseProject(json: string): ProjectParseResult {
  const warnings: string[] = [];
  if (json.length > 12_000_000) return { valid: false, project: null, warnings, error: 'Project exceeds 12 MB limit' };
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch (err) {
    return { valid: false, project: null, warnings, error: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}` };
  }
  const hadVersion = typeof (data as { schemaVersion?: unknown } | null)?.schemaVersion === 'number';
  const migrated = migrateProject(data);
  if (!hadVersion) warnings.push('unversioned payload migrated to schema v1');
  const validation = validateProjectFile(migrated);
  if (!validation.valid) {
    return {
      valid: false,
      project: null,
      warnings,
      error: `Invalid project: ${validation.issues.join('; ')}`,
    };
  }
  const project = migrated as ProjectFile;
  // Re-validate the embedded composition symbolically.
  const compValidation = validateComposition(project.composition);
  if (!compValidation.valid) {
    warnings.push(`composition validation: ${compValidation.issues.map((i) => i.message).join('; ')}`);
  }
  if (typeof project.schemaVersion === 'number' && project.schemaVersion < PROJECT_SCHEMA_VERSION) {
    warnings.push(`migrated from schema v${project.schemaVersion} to v${PROJECT_SCHEMA_VERSION}`);
  }
  return { valid: true, project, warnings };
}

/** Forward migration hook. v1 is the current schema; future versions add cases. */
export function migrateProject(data: unknown): unknown {
  const obj = data as { schemaVersion?: number } | null;
  if (!obj || typeof obj !== 'object') return data;
  if (obj.schemaVersion === undefined) {
    // Pre-versioned payloads are treated as v1.
    return { ...(obj as Record<string, unknown>), schemaVersion: PROJECT_SCHEMA_VERSION };
  }
  if (obj.schemaVersion === PROJECT_SCHEMA_VERSION) return data;
  if (obj.schemaVersion > PROJECT_SCHEMA_VERSION) return data; // future version — pass through for forward compat
  // v1 < current migrations would be chained here.
  return data; // No invented migration for an unknown historical schema.
}

export function validateProjectFile(data: unknown): { valid: boolean; issues: string[] } {
  const issues: string[] = [];
  const obj = data as any;
  const record = (v: any): boolean => !!v && typeof v === 'object' && !Array.isArray(v);
  const supported = (dictionary: object, key: unknown): boolean => typeof key === 'string' && Object.prototype.hasOwnProperty.call(dictionary, key);
  const integer = (v: any, lo: number, hi: number): boolean => Number.isInteger(v) && v >= lo && v <= hi;
  const real = (v: any, lo: number, hi: number): boolean => Number.isFinite(v) && v >= lo && v <= hi;
  const fail = (message: string) => ({ valid: false, issues: [message] });
  if (!record(obj) || obj.app !== 'motif-atlas') return fail('unknown project format');
  if (obj.schemaVersion !== PROJECT_SCHEMA_VERSION) return fail('unsupported schema version');
  if (obj.paletteId !== undefined && (typeof obj.paletteId !== 'string' || (obj.paletteId !== 'style-default' && !PALETTE_IDS.includes(obj.paletteId)))) return fail('unknown palette');
  const c = obj.composition;
  if (!record(c) || !record(c.meta) || !record(c.meta.resolved) || !record(c.meta.settings)) return fail('composition metadata missing');
  const r = c.meta.resolved;
  const journey = r.form === 'journey';
  const maxBars = journey ? 96 : 64;
  const forms = FORMS.map(f => f.id);
  if (!forms.includes(r.form)) return fail('unsupported form');
  if (!STYLE_IDS.includes(r.styleId) || !MOOD_IDS.includes(r.moodId) || !SCENE_IDS.includes(r.sceneId)) return fail('unknown style, mood or scene');
  if (!record(r.key) || !integer(r.key.rootPc, 0, 11) || !supported(SCALES, r.key.mode)) return fail('invalid key');
  if (!record(r.timeSignature) || ![3, 4].includes(r.timeSignature.beats) || r.timeSignature.beatUnit !== 4) return fail('unsupported meter');
  if (!real(r.tempo, 40, 260) || c.ppq !== PPQ || r.ppq !== PPQ || !integer(c.totalTicks, 1, c.ppq * r.timeSignature.beats * maxBars)) return fail('invalid timing (schema v1 requires 480 PPQ)');
  if (typeof c.id !== 'string' || typeof c.title !== 'string' || !real(c.durationSec, 0.01, 1000)) return fail('invalid identity or duration');
  if (Math.abs(c.durationSec - c.totalTicks * 60 / (r.tempo * c.ppq)) > .01) return fail('duration disagrees with tempo and ticks');
  const text = (v:unknown,limit=200) => typeof v==='string' && v.trim().length>0 && v.length<=limit;
  const identity = (v:unknown) => text(v,100) && !Object.prototype.hasOwnProperty.call(Object.prototype,v as string);
  if (!text(c.title) || !identity(c.id) || !text(c.meta.engineVersion,64) || c.meta.schemaVersion!==1 ||
      !text(c.meta.generatedAt,64) || !record(r.seeds) || Object.keys(r.seeds).length>64 ||
      Object.values(r.seeds).some(n=>!integer(n,0,4294967295))) return fail('invalid score identity or generation record');
  if (r.soundPalette!=='style-default' && !PALETTE_IDS.includes(r.soundPalette)) return fail('invalid resolved palette');
  if (!integer(c.meta.settings.seed, 0, 4294967295)) return fail('invalid seed');
  const settings = c.meta.settings;
  if (![...STYLE_IDS, 'random'].includes(settings.styleId) || ![...MOOD_IDS, 'random'].includes(settings.moodId) || !SCENE_IDS.includes(settings.sceneId)) return fail('invalid generation profile');
  if(settings.key!==undefined && settings.key!=='random' && (!record(settings.key)||!integer(settings.key.rootPc,0,11)||
     !supported(SCALES,settings.key.mode)))return fail('invalid generation key');
  if((settings.variationOf!==undefined&&!identity(settings.variationOf)) ||
     (settings.variationStrength!==undefined&&!real(settings.variationStrength,0,1)))return fail('invalid variation source');
  if (settings.tempo !== undefined && !real(settings.tempo, 40, 260)) return fail('invalid generation tempo');
  if (!integer(settings.bars, 8, maxBars) || (settings.form !== undefined && settings.form !== 'random' && !forms.includes(settings.form))) return fail('invalid generation structure');
  if (settings.timeSignature!==undefined && (!record(settings.timeSignature) || ![3, 4].includes(settings.timeSignature.beats) || settings.timeSignature.beatUnit !== 4)) return fail('invalid generation meter');
  if (settings.drumRolls!==undefined&&typeof settings.drumRolls!=='boolean')return fail('invalid drum roll setting');
  if (settings.expressive !== undefined && typeof settings.expressive !== 'boolean') return fail('invalid phrasing setting');
  if ((settings.form === CONCERT || r.form === CONCERT) && settings.bars < 32) return fail('Concert needs at least 32 bars');
  if (settings.arc !== undefined && settings.arc !== 'surge' && settings.arc !== 'resolve') return fail('invalid musical arc');
  if (settings.orchestration !== undefined && settings.orchestration !== 'studio') return fail('invalid orchestration');
  if (settings.soundPalette !== undefined && (typeof settings.soundPalette !== 'string' || (settings.soundPalette !== 'style-default' && !PALETTE_IDS.includes(settings.soundPalette)))) return fail('invalid generation palette');
  for (const key of ['intensity', 'complexity', 'variation']) if (!real(c.meta.settings[key], 0, 1)) return fail('invalid generation settings');
  if (!Array.isArray(c.tracks) || !c.tracks.length || c.tracks.length > 16) return fail('invalid tracks');
  const ids = new Set();
  const roles = ['lead', 'counter', 'harmony', 'bass', 'pad', 'percussion', 'atmos'];
  let noteCount = 0;
  const starts:number[]=[];
  const ends:number[]=[];
  for (const t of c.tracks) {
    if (!record(t) || !identity(t.id) || ids.has(t.id) || !text(t.name,100) || !roles.includes(t.role) || !roles.includes(t.layerId)) return fail('invalid track identity or role');
    ids.add(t.id);
    if (t.sampleProgram !== undefined && !integer(t.sampleProgram,0,127)) return fail("invalid sample program");
    if (!supported(INSTRUMENTS, t.instrumentId) || !integer(t.channel, 0, 15) || !real(t.volume, 0, 1) || !real(t.pan, -1, 1) || !Array.isArray(t.events)) return fail('invalid instrument or mixer');
    noteCount += t.events.length;
    if (noteCount > 100000) return fail('too many notes');
    for (const e of t.events) {
      if (!record(e) || (e.label !== undefined && typeof e.label !== 'string') || typeof e.id !== 'string') return fail('invalid note provenance');
      if (!record(e) || !integer(e.pitch, 0, 127) || !integer(e.start, 0, c.totalTicks - 1) || !integer(e.duration, 1, c.totalTicks - e.start) || !integer(e.velocity, 1, 127) || !['normal', 'legato', 'staccato', 'accent', 'tenuto'].includes(e.articulation)) return fail('invalid note');
      starts.push(e.start);ends.push(e.start+e.duration);
    }
  }
  // Bound both short attacks and sustained polyphony before creating any Web Audio nodes.
  starts.sort((a,b)=>a-b);ends.sort((a,b)=>a-b);
  const windowTicks=4*r.tempo*c.ppq/60;
  for(let i=0,ended=0,first=0;i<starts.length;i++){
    while(ends[ended]!<=starts[i]!)ended++;
    while(starts[first]!<=starts[i]!-windowTicks)first++;
    if(i-ended>=128 || i-first>=1500)return fail('too many simultaneous notes');
  }
  if (!record(c.loop) || !integer(c.loop.startTick, 0, c.totalTicks - 1) || !integer(c.loop.endTick, c.loop.startTick + 1, c.totalTicks)) return fail('invalid loop');
  if((c.loop.endTick-c.loop.startTick)*60/(r.tempo*c.ppq)<.25 ||
     [c.loop.introEndTick,c.loop.outroStartTick].some(n=>n!==undefined&&!integer(n,0,c.totalTicks)))return fail('invalid loop markers');
  if (!Array.isArray(c.sections) || !c.sections.length || c.sections.length > 64) return fail('missing sections');
  for (const s of c.sections) if (!record(s) || typeof s.id !== 'string' || !['intro', 'A', 'A2', 'B', 'C', 'outro'].includes(s.kind) || typeof s.label !== 'string' || !integer(s.startBar, 0, maxBars - 1) || !integer(s.barCount, 1, maxBars) || !real(s.intensity, 0, 1)) return fail('invalid section');
  if(new Set(c.sections.map((s:any)=>s.id)).size!==c.sections.length ||
     c.sections.reduce((total:number,s:any)=>total+s.barCount,0)*r.timeSignature.beats*c.ppq!==c.totalTicks)return fail('invalid section grid');
  if (c.workshop !== undefined) {
    const w = c.workshop;
    const bars = c.totalTicks / (c.ppq * r.timeSignature.beats);
    if (!record(w) || !Array.isArray(w.locks) || w.locks.length > 64 ||
        w.locks.some((l: any) => !record(l) || !integer(l.first, 1, bars) || !integer(l.last, l.first, bars) ||
          (l.trackId !== undefined && !ids.has(l.trackId))) ||
        !Array.isArray(w.decisions) || w.decisions.length > 100 || w.decisions.some((d: unknown) => !text(d, 256)))
      return fail('invalid passage locks or history');
  }
  if (r.form === CONCERT || journey) {
    const length = c.totalTicks / (r.timeSignature.beats * c.ppq);
    const kinds = FORMS.find(f => f.id === r.form)!.kinds;
    if (journey && (settings.form !== r.form || settings.bars < 32 ||
        length !== Math.round(settings.bars / 4) * 4 || !integer(r.seeds.journey, 0, 4294967295) ||
        c.sections.some((s: any) => s.barCount < 4))) return fail('invalid Journey structure');
    if (!integer(length, 32, maxBars) || length % 4 || c.sections.length !== kinds.length ||
      kinds.some((kind, i) => c.sections[i].kind !== kind)) return fail('invalid long-form structure');
  }
  if (!Array.isArray(c.harmony) || !c.harmony.length || c.harmony.length > 1024) return fail('missing harmony');
  for (const h of c.harmony) {
    if (!record(h) || !record(h.chord) || !supported(CHORD_QUALITIES, h.chord.quality) || typeof h.chord.label !== 'string' || !integer(h.chord.bassPc, 0, 11) || typeof h.sectionId !== 'string') return fail('invalid chord metadata');
    if (!record(h) || !integer(h.start, 0, c.totalTicks - 1) || !integer(h.duration, 1, c.totalTicks - h.start) || !record(h.chord) || !integer(h.chord.rootPc, 0, 11) || !Array.isArray(h.chord.tones) || !h.chord.tones.length || h.chord.tones.length>128 || h.chord.tones.some((n: any) => !integer(n, 0, 127))) return fail('invalid harmony');
  }
  if (!Array.isArray(c.motifs) || !c.motifs.length || c.motifs.length > 16) return fail('missing motifs');
  for (const m of c.motifs) {
    if (record(m) && Array.isArray(m.transformations) && (m.transformations.length>512 || m.transformations.some((s: unknown) => typeof s !== 'string' || s.length>500))) return fail('invalid motif transformation');
    if (!record(m) || typeof m.id !== 'string' || typeof m.name !== 'string' || !integer(m.anchorPitch, 0, 127) || !Array.isArray(m.transformations) || !Array.isArray(m.notes) || !m.notes.length || m.notes.length > 1024) return fail('invalid motif');
    for (const n of m.notes) if (!record(n) || !integer(n.start, 0, c.totalTicks) || !integer(n.duration, 1, c.totalTicks) || !integer(n.pitchOffset, -127, 127)) return fail('invalid motif note');
  }
  const sym = validateComposition(c);
  issues.push(...sym.issues.filter(i => i.severity === 'error').map(i => `${i.path}: ${i.message}`));
  return { valid: issues.length === 0, issues };
}
