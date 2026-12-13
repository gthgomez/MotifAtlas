import { z } from 'zod';
import {
  decodeWav,
  defaultEdit,
  editSchema,
  getScene,
  isSting,
  SFX_PRESETS,
  validateProjectFile,
  validateSfx,
  type AudioEdit,
  type Composition,
  type SfxRecipe,
} from '../../engine';

export type Source =
  // Old v1 music revisions used edit.loop to choose the source range.
  // Pin that range on entry to the editor before changing output looping.
  | { kind: 'music'; score: Composition; loopBody?: boolean }
  | { kind: 'effect'; recipe: SfxRecipe }
  | { kind: 'recording'; hash: string; filename: string };
export type Rights = { status: 'generated' | 'pending' | 'documented'; note: string };
export type Clip = { source: Source; edit: AudioEdit; rights: Rights };
export interface Revision extends Clip {
  savedAt: string;
  overlay?: Clip & { name: string; offset: number; gain: number };
}
export interface Asset {
  id: string;
  name: string;
  tags: string[];
  favorite: boolean;
  versions: Revision[]; // Append-only. Latest version is last.
}
export interface Game {
  format: 'motif-atlas-game';
  version: 1;
  id: string;
  name: string;
  generation: number;
  theme?: { name: string; score: Composition; rights: Rights };
  assets: Asset[];
  sources: Record<string, Uint8Array>;
}
export const latest = (asset: Asset) => asset.versions[asset.versions.length - 1]!;
export const uid = () => crypto.randomUUID();
export const now = () => new Date().toISOString();

export function createGame(name: string): Game {
  if (!name.trim() || name.trim().length > 80) throw new Error('Give the game a name up to 80 characters.');
  return {
    format: 'motif-atlas-game',
    version: 1,
    id: uid(),
    generation: 0,
    name: name.trim(),
    assets: [],
    sources: {},
  };
}
export const original = (): Rights => ({
  status: 'generated',
  note: 'Original procedural synthesis. Review for resemblance and intended use before release.',
});
export const pending = (): Rights => ({ status: 'pending', note: '' });
export function revision(
  source: Source,
  rights: Rights = source.kind === 'recording' ? pending() : original()
): Revision {
  const loop =
    source.kind === 'music'
      ? !isSting(source.score.meta.resolved.sceneId)
      : source.kind === 'effect' && source.recipe.loop;
  return { source, rights, edit: defaultEdit(loop), savedAt: now() };
}
export function pinMusicRange(rev: Revision): Revision {
  const { source } = rev;
  return source.kind === 'music' && source.loopBody === undefined
    ? { ...rev, source: { ...source, loopBody: rev.edit.loop } }
    : rev;
}
export function category(s: Source) {
  return s.kind === 'music'
    ? getScene(s.score.meta.resolved.sceneId).name
    : s.kind === 'effect'
      ? (SFX_PRESETS.find((p) => p.id === s.recipe.presetId)?.category ?? 'Effect')
      : 'Recording';
}
export function cleared(r: Revision) {
  return [r, r.overlay].every(
    (c) =>
      !c ||
      (c.rights.status === 'generated' && c.source.kind !== 'recording') ||
      (c.rights.status === 'documented' && c.rights.note.trim().length >= 5)
  );
}
export function byFilter(assets: Asset[], query: string, kind: string, favorites: boolean) {
  const terms = query.trim().toLowerCase().split(/\s+/);
  return assets.filter((a) => {
    const s = latest(a).source;
    const text = [
      a.name,
      ...a.tags,
      category(s),
      s.kind,
      s.kind === 'effect'
        ? s.recipe.presetId
        : s.kind === 'music'
          ? [
              s.score.meta.resolved.sceneId,
              s.score.meta.resolved.styleId,
              s.score.meta.resolved.moodId,
              s.score.meta.settings.seed,
            ].join(' ')
          : s.filename,
    ]
      .join(' ')
      .toLowerCase();
    return (!favorites || a.favorite) && (!kind || kind === s.kind) && terms.every((t) => text.includes(t));
  });
}

export function saveAsset(game: Game, name: string, rev: Revision, id?: string): Game {
  name = name.trim();
  if (!name || name.length > 100) throw new Error('Name the asset using 1–100 characters.');
  const old = game.assets.find((a) => a.id === id);
  if (id && !old) throw new Error('That asset is no longer in this project.');
  if (old && latest(old).source.kind !== rev.source.kind) throw new Error('Save this as a separate asset.');
  if (!old && game.assets.length >= 256)
    throw new Error('This project already holds 256 assets. Start another collection.');
  if (old && old.versions.length >= 64) throw new Error('Save a new asset after 64 revisions.');
  const asset: Asset = {
    id: old?.id ?? uid(),
    name,
    tags: old?.tags ?? [],
    favorite: old?.favorite ?? false,
    versions: [...(old?.versions ?? []), { ...rev, savedAt: now() }],
  };
  return { ...game, assets: [asset, ...game.assets.filter((a) => a.id !== id)] };
}

export function setMetadata(
  game: Game,
  id: string,
  patch: Partial<Pick<Asset, 'name' | 'favorite' | 'tags'>>
): Game {
  const name = patch.name?.trim();
  if (name !== undefined && (!name || name.length > 100)) throw new Error('Enter a name up to 100 characters.');
  if (patch.tags && (patch.tags.length > 20 || patch.tags.some((t) => !t.trim() || t.length > 40)))
    throw new Error('Use up to 20 tags with 1–40 characters each.');
  return { ...game, assets: game.assets.map((a) => (a.id === id ? { ...a, ...patch, name: name ?? a.name } : a)) };
}

export async function sha256(value: Uint8Array | string) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  const hashed = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(hashed), (b) => b.toString(16).padStart(2, '0')).join('');
}
export async function importWav(
  game: Game,
  bytes: Uint8Array,
  filename: string
): Promise<{ game: Game; rev: Revision }> {
  const pcm = decodeWav(bytes);
  const hash = await sha256(bytes);
  const rev = revision({ kind: 'recording', hash, filename });
  if (pcm.loop) rev.edit = { ...rev.edit, loop: true, start: pcm.loop.start, end: pcm.loop.endExclusive };
  const next = { ...game, sources: { ...game.sources, [hash]: bytes } };
  checkSize(next);
  return { game: next, rev };
}

const hashSchema = z.string().regex(/^[0-9a-f]{64}$/);
const title = z.string().trim().min(1).max(100);
const score = z.custom<Composition>(
  (v) => validateProjectFile({ app: 'motif-atlas', schemaVersion: 1, composition: v }).valid,
  'Invalid music score.'
);
const effect = z.unknown().transform((value, ctx): SfxRecipe => {
  try {
    return validateSfx(value);
  } catch {
    ctx.addIssue({ code: 'custom', message: 'Invalid effects recipe.' });
    return z.NEVER;
  }
});
const source = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('music'), score, loopBody: z.boolean().optional() }),
  z.strictObject({ kind: z.literal('effect'), recipe: effect }),
  z.strictObject({ kind: z.literal('recording'), hash: hashSchema, filename: z.string().min(1).max(280) }),
]);
const rightsSchema = z.strictObject({
  status: z.enum(['generated', 'pending', 'documented']),
  note: z.string().max(1500),
});
const base = { source, edit: editSchema, rights: rightsSchema };
const version = z.strictObject({
  ...base,
  savedAt: z.iso.datetime(),
  overlay: z
    .strictObject({
      ...base,
      name: title,
      offset: z.number().min(0).max(610),
      gain: z.number().min(-60).max(12),
    })
    .optional(),
});
const metadata = z.strictObject({
  format: z.literal('motif-atlas-game'),
  version: z.literal(1),
  id: z.uuid(),
  name: title.max(80),
  generation: z.int().nonnegative(),
  // Early local projects did not attach rights to the theme. A missing
  // record must never grant automatic distribution rights to derivatives.
  theme: z.strictObject({ name: title, score, rights: rightsSchema.default(pending) }).optional(),
  assets: z
    .array(
      z.strictObject({
        id: z.uuid(),
        name: title,
        favorite: z.boolean(),
        tags: z.array(title.max(40)).max(20),
        versions: z.array(version).min(1).max(64),
      })
    )
    .max(256),
});
const rawLimit = 64 * 1024 * 1024;
export const BACKUP_LIMIT = 128 * 1024 * 1024;
export function checkSize(game: Game) {
  const { sources, ...meta } = game;
  if (Object.values(sources).reduce((n, b) => n + b.length, 0) > rawLimit)
    throw new Error('Source audio exceeds 64 MiB. Start a separate collection.');
  if (new TextEncoder().encode(JSON.stringify(meta)).length > 28 * 1024 * 1024)
    throw new Error('Recipes exceed 28 MiB. Back up and split this project.');
}

export function verifyLinks(game: Game) {
  if (new Set(game.assets.map((a) => a.id)).size !== game.assets.length)
    throw new Error('Duplicate asset identity.');
  const used = new Set<string>();
  for (const asset of game.assets)
    for (const rev of asset.versions) {
      if (rev.source.kind !== latest(asset).source.kind) throw new Error('Asset type changed across versions.');
      for (const clip of [rev, rev.overlay])
        if (clip) {
          const { source, rights, edit } = clip;
          if (source.kind === 'recording') {
            if (!game.sources[source.hash]) throw new Error('Missing original recording.');
            if (rights.status === 'generated')
              throw new Error('Imported audio requires a separate rights record.');
            used.add(source.hash);
          }
          if (edit.end !== null && (edit.end <= edit.start || edit.fadeIn + edit.fadeOut > edit.end - edit.start))
            throw new Error('Invalid edit range.');
        }
    }
  if (Object.keys(game.sources).some((k) => !used.has(k))) throw new Error('Orphaned recording in backup.');
}

export function validateGame(input: unknown): Game {
  if (!input || typeof input !== 'object') throw new Error('Invalid game project.');
  const { sources, ...rest } = input as Game;
  if (!sources || Array.isArray(sources) || typeof sources !== 'object')
    throw new Error('Invalid source collection.');
  for (const [hash, bytes] of Object.entries(sources))
    if (!hashSchema.safeParse(hash).success || !(bytes instanceof Uint8Array))
      throw new Error('Invalid source data.');
  const parsed = metadata.safeParse(rest);
  if (!parsed.success) throw new Error('Unsupported or damaged game project. ' + parsed.error.issues[0]?.message);
  const game: Game = { ...parsed.data, sources };
  checkSize(game);
  verifyLinks(game);
  return game;
}

export function toBase64(bytes: Uint8Array) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x4000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x4000));
  return btoa(binary);
}
export async function backup(input: Game): Promise<string> {
  const game = validateGame(input);
  const sources: Record<string, string> = {};
  for (const [key, bytes] of Object.entries(game.sources)) {
    if ((await sha256(bytes)) !== key) throw new Error('Changed original recording. Export blocked.');
    sources[key] = toBase64(bytes);
  }
  const data = { ...game, sources };
  return JSON.stringify({ data, sha256: await sha256(JSON.stringify(data)) });
}

/** A partial backup is an independent game. Follow references from
 * every selected version without leaking other recordings or the theme. */
function linkedSources(input: Game, versions: Revision[]) {
  const sources: Game['sources'] = {};
  for (const rev of versions)
    for (const clip of [rev, rev.overlay]) {
      if (clip?.source.kind !== 'recording') continue;
      const hash = clip.source.hash;
      const bytes = input.sources[hash];
      if (!bytes) throw new Error('Missing original recording. Keep this window open.');
      sources[hash] = bytes;
    }
  return sources;
}

export async function backupSelection(input: Game, ids: string[]) {
  const keys = new Set(ids);
  const assets = input.assets.filter((a) => keys.has(a.id));
  if (!assets.length || assets.length !== ids.length || keys.size !== ids.length)
    throw new Error('Select saved assets in this project.');
  const game = createGame(input.name.slice(0, 67) + ' · selection');
  const sources = linkedSources(
    input,
    assets.flatMap((a) => a.versions)
  );
  return backup({ ...game, assets, sources });
}

/** Emergency backup after quota or stale-writer failures. */
export async function backupDraft(input: Game, name: string, rev: Revision): Promise<string> {
  const game = createGame((input.name.slice(0, 70) + ' · draft').trim());
  game.sources = linkedSources(input, [rev]);
  return backup(saveAsset(game, name.trim() || 'Untitled', rev));
}

export async function restore(text: string): Promise<Game> {
  if (text.length > BACKUP_LIMIT) throw new Error('Backup is too large.');
  const envelope = JSON.parse(text);
  if (
    !envelope?.data ||
    !hashSchema.safeParse(envelope.sha256).success ||
    (await sha256(JSON.stringify(envelope.data))) !== envelope.sha256
  )
    throw new Error('The backup checksum does not match. Nothing was imported.');
  const { sources, ...rest } = envelope.data;
  if (!sources || typeof sources !== 'object' || Array.isArray(sources))
    throw new Error('Missing source collection.');
  const decoded: Record<string, Uint8Array> = {};
  let total = 0;
  for (const [k, value] of Object.entries(sources)) {
    if (typeof value !== 'string' || !hashSchema.safeParse(k).success) throw new Error('Invalid recording.');
    const raw = atob(value);
    if ((total += raw.length) > rawLimit) throw new Error('Audio in backup exceeds 64 MiB.');
    const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
    if ((await sha256(bytes)) !== k) throw new Error('Original recording checksum failed.');
    decodeWav(bytes);
    decoded[k] = bytes;
  }
  const game = validateGame({ ...rest, sources: decoded });
  // A backup is data, not an assertion of rights by this user. Always open
  // a new identity so even a valid old backup cannot replace local work.
  return { ...game, id: uid(), generation: 0 };
}
