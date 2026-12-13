import { expect, test } from 'vitest';
import { composeCue, cueSettings, defaultSfx, encodeWav, renderSfx } from '../../src/engine';
import {
  backup,
  backupSelection,
  byFilter,
  cleared,
  createGame,
  importWav,
  latest,
  restore,
  revision,
  saveAsset,
  setMetadata,
  sha256,
  validateGame,
} from '../../src/studio/library/model';
import { libraryPack, prepare, zipFiles } from '../../src/studio/library/render';
import { unzipSync } from 'fflate';

const score = composeCue(cueSettings('route', 37));
const sound = defaultSfx('ui-click', 75);
const fixture = () => saveAsset(createGame('New score'), 'Road to the lake', revision({ kind: 'music', score }));

test('versions remain editable and isolated, favorites and tags survive a portable round trip', async () => {
  const g = fixture(),
    first = g.assets[0]!;
  const rename = setMetadata(g, first.id, { name: 'Road', tags: ['water'], favorite: true });
  const saved = saveAsset(
    rename,
    'Road',
    revision({ kind: 'music', score: { ...score, title: 'Second' } }),
    first.id
  );
  const v = saveAsset(saved, 'OK', revision({ kind: 'effect', recipe: sound }));
  const clone = await restore(await backup(v));
  expect(clone.id).not.toBe(v.id);
  expect(clone.assets).toEqual(v.assets);
  const matches = byFilter(clone.assets, 'water route', 'music', true);
  expect(matches[0]!.versions).toHaveLength(2);
  expect(matches[0]!.versions[0]!.source).toEqual({ kind: 'music', score });
  expect(first.versions).toHaveLength(1);
  expect(byFilter(clone.assets, 'ui-click', 'effect', false)).toHaveLength(1);
  expect(byFilter(clone.assets, 'road', 'effect', false)).toHaveLength(0);
});

test('source hash, edit history and backup digest are independent integrity checks', async () => {
  const bytes = encodeWav(renderSfx(sound));
  const imp = await importWav(createGame('Private'), bytes, 'click.wav');
  const rev = { ...imp.rev, edit: { ...imp.rev.edit, fadeOut: 123 } };
  const game = saveAsset(imp.game, 'click', rev);
  const packed = await backup(game);
  const copy = await restore(packed);
  const file = copy.assets[0]!;
  expect(latest(file).edit.fadeOut).toBe(123);
  expect(cleared(latest(file))).toBe(false);
  await expect(libraryPack(copy, [file], 'wav')).rejects.toThrow(/rights/);
  expect(Object.values(copy.sources)[0]).toEqual(bytes);
  const invalid = JSON.parse(packed);
  invalid.data.name = 'Forged';
  await expect(restore(JSON.stringify(invalid))).rejects.toThrow(/checksum/);
  const key = Object.keys(invalid.data.sources)[0]!;
  invalid.data.sources[key] = 'YQ==';
  invalid.sha256 = await sha256(JSON.stringify(invalid.data));
  await expect(restore(JSON.stringify(invalid))).rejects.toThrow(/recording checksum/);
  Object.values(copy.sources)[0]![48] = 200;
  await expect(prepare(copy, latest(file))).rejects.toThrow(/missing or changed/);
  await expect(backup(copy)).rejects.toThrow();
  expect(() => validateGame({ ...game, sources: {} })).toThrow();
  expect(() => validateGame({ ...game, version: 12 })).toThrow();
  expect(() => validateGame({ ...game, assets: [file, file] })).toThrow();
  expect(() =>
    validateGame({
      ...game,
      assets: [{ ...file, versions: [{ ...rev, rights: { status: 'generated', note: 'unsafe' } }] }],
    })
  ).toThrow();
});

test('batch packaging is collision-free, portable, checksummed, cancellable and fails closed on silent audio', async () => {
  const a = revision({ kind: 'effect', recipe: sound });
  let g = saveAsset(createGame('World'), '../ping', a);
  g = saveAsset(g, 'ping', a);
  const files = unzipSync(zipFiles(await libraryPack(g, g.assets, 'wav')));
  expect(Object.keys(files)).toHaveLength(5);
  expect(Object.keys(files).every((p) => !p.includes('..'))).toBe(true);
  const m = JSON.parse(new TextDecoder().decode(files['atlas-library.json']));
  for (const f of m.files) expect(await sha256(files[f.path]!)).toBe(f.sha256);
  expect(m.assets[1].preEncode.peak).toBeGreaterThan(0.1);
  const controller = new AbortController();
  controller.abort();
  await expect(libraryPack(g, g.assets, 'wav', undefined, controller.signal)).rejects.toThrow();
  const muted = defaultSfx('step-grass', 13);
  muted.layers.forEach((l) => (l.gain = 0));
  const silent = saveAsset(g, 'Muted', revision({ kind: 'effect', recipe: muted }));
  await expect(libraryPack(silent, silent.assets, 'wav')).rejects.toThrow(/audible/);
});

test('older backups without a rights record cannot classify new theme derivatives as generated', async () => {
  const score = composeCue(cueSettings('town', 9137));
  const game = validateGame({ ...createGame('Old edition'), theme: { name: 'Night', score } });
  expect(game.theme!.rights.status).toBe('pending');
  const restored = await restore(await backup(game));
  const rev = revision(
    { kind: 'music', score: composeCue(cueSettings('menu', 14), restored.theme!.score) },
    restored.theme!.rights
  );
  expect(cleared(rev)).toBe(false);
  const next = saveAsset(restored, 'Evening', rev);
  await expect(libraryPack(next, next.assets, 'wav')).rejects.toThrow(/rights/);
});

test('portable drafts retain just their required layer sources after a failed save', async () => {
  const { backupDraft } = await import('../../src/studio/library/model');
  const make = (fill: number) => encodeWav({ sampleRate: 44100, channels: [new Float32Array(500).fill(fill)] });
  const base = await importWav(createGame('Small'), make(0.12), 'base.wav');
  const layer = await importWav(base.game, make(0.5), 'layer.wav');
  const extra = await importWav(layer.game, make(0.7), 'extra.wav');
  const { edit, source, rights } = layer.rev;
  const rev = { ...base.rev, overlay: { edit, source, rights, name: 'Layer', offset: 0.003, gain: -4 } };
  const copy = await restore(await backupDraft(extra.game, 'Combined', rev));
  expect(Object.keys(copy.sources)).toHaveLength(2);
  expect(Object.keys(copy.sources).sort()).toEqual(Object.keys(layer.game.sources).sort());
  const r = latest(copy.assets[0]!);
  expect(cleared(r)).toBe(false);
  expect(await prepare(copy, r)).toEqual(await prepare(extra.game, rev));
  await expect(prepare(copy, { ...r, overlay: { ...rev.overlay, offset: 0.03 } })).rejects.toThrow(/placement/);
  await expect(backupDraft(base.game, 'Invalid', rev)).rejects.toThrow(/Missing/);
});

test('a portable selection keeps every version and linked overlay but excludes unrelated recordings and the game theme', async () => {
  const bytes = encodeWav(renderSfx(sound));
  const a = await importWav(fixture(), bytes, 'take.wav');
  let g = saveAsset(a.game, 'Take', a.rev);
  const b = await importWav(g, encodeWav(renderSfx(defaultSfx('coin', 9))), 'private.wav');
  g = saveAsset(b.game, 'Leave out', b.rev);
  const withOverlay = {
    ...revision({ kind: 'effect', recipe: sound }),
    overlay: { source: a.rev.source, edit: a.rev.edit, rights: a.rev.rights, name: 'Take', offset: 0, gain: -5 },
  };
  g = saveAsset(g, 'Use', withOverlay);
  const id = g.assets[0]!.id;
  g = saveAsset(g, 'Keep both', revision({ kind: 'effect', recipe: sound }), id);
  g = { ...g, theme: { name: 'Private theme', score, rights: revision({ kind: 'music', score }).rights } };
  const before = await backup(g);
  const text = await backupSelection(g, [id]);
  expect(text).not.toContain('private.wav');
  expect(text).not.toContain('Private theme');
  const restored = await restore(text);
  expect(restored.id).not.toBe(g.id);
  expect(restored.assets).toEqual([g.assets.find((a) => a.id === id)]);
  expect(restored.assets[0]!.versions).toHaveLength(2);
  expect(Object.keys(restored.sources)).toEqual([await sha256(bytes)]);
  expect(cleared(restored.assets[0]!.versions[0]!)).toBe(false);
  expect(restored.theme).toBeUndefined();
  for (const ids of [[], [id, 'missing'], [id, id]]) await expect(backupSelection(g, ids)).rejects.toThrow();
  await expect(backupSelection({ ...g, sources: {} }, [id])).rejects.toThrow(/recording/);
  expect(await backup(g)).toBe(before);
});
