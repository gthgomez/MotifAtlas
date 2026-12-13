import { createContext, useContext, useEffect } from 'react';
import type { Game, Revision } from './library/model';
import type { GameRef } from './library/store';
import { bytesBlob, downloadBlob } from './bridge';

export type Page = 'music' | 'effect' | 'editor' | 'playtest' | 'library';
export interface Draft {
  name: string;
  rev: Revision;
  id?: string;
  file?: Uint8Array;
}
export type Work = (progress: (message: string) => void, signal: AbortSignal) => Promise<void> | void;
export interface Shell {
  game: Game;
  message: (text: string, error?: boolean) => void;
  run: (label: string, work: Work) => void;
  go: (page: Page, draft?: Draft) => void;
  commit: (next: Game, notice: string) => Promise<void>;
  save: (draft: Draft, asNew?: boolean) => Promise<string>;
  changeGame: (next: Game) => void;
  projects: GameRef[];
  changed: (page: Page, dirty: boolean) => void;
  dirty: Set<Page>;
}
export const Studio = createContext<Shell | null>(null);
export const useStudio = () => useContext(Studio)!;
export function useDirty(page: Page, dirty: boolean) {
  const { changed } = useStudio();
  useEffect(() => {
    changed(page, dirty);
    return () => changed(page, false);
  }, [page, dirty, changed]);
}
export function withFile(game: Game, draft: Draft) {
  const s = draft.rev.source;
  if (s.kind === 'recording' && draft.file) return { ...game, sources: { ...game.sources, [s.hash]: draft.file } };
  return game;
}
export function sendBytes(file: string, bytes: Uint8Array) {
  const type = file.endsWith('.wav')
    ? 'audio/wav'
    : file.endsWith('.mid')
      ? 'audio/midi'
      : file.endsWith('.ogg')
        ? 'audio/ogg'
        : file.endsWith('.zip')
          ? 'application/zip'
          : 'application/json';
  downloadBlob(file, bytesBlob(bytes, type));
}
export function sendText(file: string, value: string) {
  downloadBlob(file, new Blob([value], { type: 'application/json' }));
}
export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const clock = (seconds: number) =>
  Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
export const waitFrame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
