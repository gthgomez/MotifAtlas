import { MusicPlayer, serializeComposition, parseProject, getPalette } from '../engine';
import type { Composition } from '../engine';

/**
 * Studio bridge: owns the single MusicPlayer instance, file downloads, and
 * the localStorage-backed composition library.
 */

let player: MusicPlayer | null = null;

export function getPlayer(): MusicPlayer {
  if (!player) player = new MusicPlayer();
  return player;
}

export function disposePlayer(): void {
  if (player) {
    void player.dispose();
    player = null;
  }
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Uint8Array → Blob (exact-buffer assumption holds for our encoders). */
export function bytesBlob(bytes: Uint8Array, type: string): Blob {
  return new Blob([bytes.slice().buffer as ArrayBuffer], { type });
}

export function slug(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'composition';
}

// ---------------------------------------------------------------------------
// Library (localStorage)
// ---------------------------------------------------------------------------

const LIB_KEY = 'motif-atlas-library-v1';

export interface LibraryEntry {
  id: string;
  title: string;
  savedAt: string;
  styleId: string;
  moodId: string;
  sceneId: string;
  seed: number;
  bars: number;
  projectJson: string;
}

export function loadLibrary(): LibraryEntry[] {
  try {
    const raw = localStorage.getItem(LIB_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(e => e && typeof e.id === 'string' && typeof e.projectJson === 'string' && parseProject(e.projectJson).valid).slice(0,48) : [];
  } catch {
    return [];
  }
}

export function saveToLibrary(comp: Composition, paletteId: string): LibraryEntry {
  const entry: LibraryEntry = {
    id: `${comp.id}-${Date.now()}`,
    title: comp.title,
    savedAt: new Date().toISOString(),
    styleId: comp.meta.resolved.styleId,
    moodId: comp.meta.resolved.moodId,
    sceneId: comp.meta.resolved.sceneId,
    seed: comp.meta.settings.seed,
    bars: Math.round(comp.totalTicks / (comp.ppq * comp.meta.resolved.timeSignature.beats)),
    projectJson: serializeComposition(comp, paletteId),
  };
  const lib = loadLibrary();
  lib.unshift(entry);
  localStorage.setItem(LIB_KEY, JSON.stringify(lib.slice(0, 48)));
  return entry;
}

export function deleteLibraryEntry(id: string): void {
  localStorage.setItem(LIB_KEY, JSON.stringify(loadLibrary().filter((e) => e.id !== id)));
}

export function libraryEntryToComposition(entry: LibraryEntry): Composition | null {
  try {
    const parsed = JSON.parse(entry.projectJson);
    return (parsed as { composition?: Composition }).composition ?? null;
  } catch {
    return null;
  }
}

/** Freeze the audible mixer into a portable arrangement; notes stay intact. */
export function snapshotMix(comp: Composition, paletteId: string, mix: Record<string, { volume: number; muted: boolean; solo: boolean; instrumentId?: string }>, layers: Record<string, boolean>): Composition {
  const solo = Object.values(mix).some(m => m.solo);
  const palette = paletteId !== 'style-default' ? getPalette(paletteId) : null;
  return {
    ...comp,
    meta: { ...comp.meta, settings: { ...comp.meta.settings, soundPalette: undefined }, resolved: { ...comp.meta.resolved, soundPalette: paletteId } },
    tracks: comp.tracks.map(t => {
      const m = mix[t.id];
      const off = layers[t.layerId] === false || m?.muted || (solo && !m?.solo);
      const instrumentId = m?.instrumentId ?? (t.instrumentId === 'timpani' ? 'timpani' : palette?.mapping[t.role] ?? t.instrumentId);
      return { ...t, instrumentId, sampleProgram: instrumentId === t.instrumentId ? t.sampleProgram : undefined,
        volume: off ? 0 : m?.volume ?? t.volume };
    }),
  };
}
