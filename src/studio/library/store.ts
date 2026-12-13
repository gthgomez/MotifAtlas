import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { parseProject } from '../../engine';
import { loadLibrary, snapshotMix } from '../bridge';
import { createGame, revision, saveAsset, pending, validateGame, type Game } from './model';

export type GameRef = Pick<Game, 'id' | 'name' | 'generation'>;
interface LibraryDB extends DBSchema {
  projects: { key: string; value: Game };
  names: { key: string; value: GameRef };
}
let db: Promise<IDBPDatabase<LibraryDB>> | undefined;
const database = () =>
  (db ??= openDB<LibraryDB>('motif-atlas-studio', 1, {
    upgrade(store) {
      store.createObjectStore('projects', { keyPath: 'id' });
      store.createObjectStore('names', { keyPath: 'id' });
    },
    terminated() {
      db = undefined;
    },
  }));
const pref = 'motif-atlas-current-game';
const migrated = 'motif-atlas-library-migrated';
function remember(id: string) {
  try {
    localStorage.setItem(pref, id);
  } catch {
    /* Optional preference only. */
  }
}
export async function listGames() {
  return (await database()).getAll('names');
}
export async function openGame(id: string) {
  const game = validateGame(await (await database()).get('projects', id));
  remember(game.id);
  return game;
}
export async function persist(input: Game): Promise<Game> {
  const game = validateGame(input);
  const store = await database();
  const tx = store.transaction(['projects', 'names'], 'readwrite');
  try {
    const current = await tx.objectStore('names').get(game.id);
    if ((current?.generation ?? 0) !== game.generation)
      throw new Error('This game changed in another window. Download your backup, then reopen it.');
    const saved = { ...game, generation: game.generation + 1 };
    await tx.objectStore('projects').put(saved);
    await tx.objectStore('names').put({ id: saved.id, name: saved.name, generation: saved.generation });
    await tx.done;
    remember(saved.id);
    return saved;
  } catch (error) {
    try {
      tx.abort();
    } catch {
      /* The transaction may already have aborted. */
    }
    await tx.done.catch(() => {});
    throw error;
  }
}

/** Keep the v1 localStorage library intact. The two stores are per origin. */
export async function startup(): Promise<Game> {
  let preferred: string | null = null,
    imported = false;
  try {
    preferred = localStorage.getItem(pref);
    imported = localStorage.getItem(migrated) === '1';
  } catch {
    /* Storage may be blocked. */
  }
  const games = await listGames();
  const match = games.find((g) => g.id === preferred) ?? games[0];
  if (match) return openGame(match.id);
  let project = createGame('First soundtrack');
  if (!imported)
    for (const entry of loadLibrary().reverse()) {
      const file = parseProject(entry.projectJson).project;
      if (file) {
        const score = snapshotMix(file.composition, file.paletteId ?? 'style-default', {}, {});
        project = saveAsset(project, score.title.slice(0, 100), revision({ kind: 'music', score }, pending()));
      }
    }
  const saved = await persist(project);
  try {
    localStorage.setItem(migrated, '1');
  } catch {
    /* Already retained in IndexedDB. */
  }
  return saved;
}
