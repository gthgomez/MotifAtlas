import { expect, test } from 'vitest';
import { createGame, latest, validateGame } from '../../src/studio/library/model';
import { exampleGame } from '../../src/studio/library/examples';
import { createKit, matchKit } from '../../src/studio/library/portfolio';
import { libraryPack } from '../../src/studio/library/render';
import { decodeWav, levels } from '../../src/engine';

test('every showcase score, original effect and game theme validates in a single portable game', () => {
  const game = validateGame(exampleGame());
  expect(game.assets).toHaveLength(39);
  expect(game.theme?.name).toEqual('Glasswater Pass');
  const scores = game.assets.map((a) => latest(a).source).filter((s) => s.kind === 'music');
  expect(new Set(scores.map((s) => s.score.meta.resolved.sceneId)).size).toBe(10);
  expect(scores.some((s) => s.score.meta.resolved.timeSignature.beats === 3)).toBe(true);
});
for (const id of ['reliquary', 'mananet'] as const)
  test(id + ' maps only a complete and unambiguous selection into fixed paths', async () => {
    const game = validateGame(createKit(createGame('Demo'), id, 9137));
    const assets = game.assets;
    expect(matchKit(assets)?.key).toBe(id);
    expect(matchKit(assets.slice(0, 14))).toBeUndefined();
    expect(matchKit([...assets.slice(1), assets[1]!])).toBeUndefined();
    expect(matchKit([{ ...assets[0]!, tags: [id, 'slot-../other'] }, ...assets.slice(1)])).toBeUndefined();
    assets[0]!.name = '../../user name';
    const files = await libraryPack(game, assets, 'wav');
    expect(Object.keys(files).some((f) => f.includes('..'))).toBe(false);
    if (id === 'reliquary') {
      expect(files['index.html']).toBeDefined();
      expect(files['effects.js']).toBeDefined();
      const adapter = JSON.parse(new TextDecoder().decode(files['atlas-effects.json']));
      expect(adapter.assets).toHaveLength(15);
      expect(Object.keys(adapter.assets[0]).sort()).toEqual(['event', 'loop', 'path']);
      expect(adapter.files).toHaveLength(15);
      expect(JSON.stringify(adapter)).not.toMatch(/user name|rights|recipe|source|generated/);
    } else expect(files['project.godot']).toBeUndefined();
    const events = Object.keys(files).filter((f) => f.endsWith('.wav'));
    expect(events).toHaveLength(15);
    expect(events).toContain(id === 'reliquary' ? 'audio/confirm.wav' : 'assets/sfx/wave_shop.wav');
    for (const path of events) {
      const stats = levels(decodeWav(files[path]!));
      expect(stats.clipped).toBe(0);
      expect(stats.peak).toBeGreaterThan(0.02);
    }
  });

for (const id of ['reliquary', 'mananet'] as const) {
  test(id + ' refuses looped assets at the mapped one-shot export boundary', async () => {
    const game = createKit(createGame('Loop'), id, 42);
    const item = game.assets[0]!;
    latest(item).edit.loop = true;
    await expect(
      libraryPack(game, game.assets, id === 'reliquary' ? 'wav' : 'ogg').then(() => true)
    ).rejects.toThrow(new RegExp(item.name + '.*(one-shot|loop)', 'i'));
  });
}
test('Reliquary checks final mixed duration and rejects an offset that would disable every event', async () => {
  const game = createKit(createGame('Long'), 'reliquary', 42);
  const a = game.assets[0]!;
  const { source, rights, edit } = latest(game.assets[1]!);
  if (source.kind !== 'effect') throw new Error('Expected effect');
  const extended = { ...source, recipe: { ...source.recipe, duration: 12 } };
  latest(a).overlay = { source: extended, rights, edit, offset: 0.2, gain: -6, name: 'delayed' };
  await expect(libraryPack(game, game.assets, 'wav').then(() => true)).rejects.toThrow(
    new RegExp(a.name + '.*12', 'i')
  );
});
