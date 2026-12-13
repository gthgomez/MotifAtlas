// Stage a private local npm package using the same license inventory as the studio.
// Run build:engine and verify:engine first. In the new stage, install its locked
// dependency with npm ci --ignore-scripts before npm pack --ignore-scripts.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile, readdir, mkdir, lstat } from 'node:fs/promises';
import { resolve, dirname, relative, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist-engine');
const [installation, target] = process.argv.slice(2);
if (!installation || !target) throw new Error('Pass the verified program folder and a new package folder.');
const dest = resolve(target);
const hash = (data) => createHash('sha256').update(data).digest('hex');
const json = (value) => JSON.stringify(value, null, 2) + '\n';
const app = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const lock = await readFile(join(root, 'package-lock.json'));
const registry = JSON.parse(lock).packages;
const manifest = JSON.parse(await readFile(join(installation, 'manifest.json'), 'utf8'));
assert.ok(manifest.app === app.name && manifest.product === app.version && manifest.version === 1);
async function verified(name) {
  assert.match(name, /^notices\/[a-zA-Z0-9_@. -]+$/);
  const record = manifest.files.find((r) => r.path === name);
  const data = await readFile(join(installation, name));
  assert.equal(hash(data), record?.sha256, name + ' failed integrity verification');
  return data;
}
const inventory = JSON.parse(await verified('notices/components.json'));
assert.equal(inventory.lockSha256, hash(lock), 'Build studio and engine from the same lock.');
const files = new Map();
const components = new Set();
for (const path of await readdir(dist, { recursive: true })) {
  const p = join(dist, path);
  const stat = await lstat(p);
  if (stat.isDirectory()) continue;
  const name = path.split(sep).join('/');
  assert.ok(stat.isFile() && /^[a-zA-Z0-9_./-]+\.(d\.ts|js|js\.map)$/.test(name));
  const data = await readFile(p);
  if (name.endsWith('.map')) {
    for (const source of JSON.parse(data).sources) {
      if (source.startsWith('../src/engine/')) continue;
      const dependency = source.match(/^\.\.\/node_modules\/((?:@[^/]+\/)?[^/]+)\//);
      assert.ok(dependency, 'Check unexpected source in engine map.');
      components.add(dependency[1]);
    }
  }
  files.set(name, data);
}
assert.ok(files.has('index.js') && files.has('index.d.ts') && components.has('zod'));
for (const [name, data] of files) {
  if (name.endsWith('.js')) assert.ok(files.has(name + '.map'));
  if (!name.endsWith('.d.ts')) continue;
  // NodeNext requires exact ESM specifiers. Resolve only the relative
  // imports emitted by tsc and check each destination before packaging.
  const typed = data.toString('utf8').replace(/(from\s+|import\()(["'])(\.[^"']*)\2/g, (_, prefix, q, spec) => {
    const base = dirname(join(dist, name));
    const resolved = resolve(base, spec);
    for (const src of [resolved, join(resolved, 'index')]) {
      if (!files.has(relative(dist, src).split(sep).join('/') + '.d.ts')) continue;
      let local = relative(base, src).split(sep).join('/');
      if (!local.startsWith('.')) local = './' + local;
      return prefix + q + local + '.js' + q;
    }
    throw new Error('Declaration target not found: ' + spec + ' in ' + name);
  });
  files.set(name, Buffer.from(typed));
}
const used = [];
for (const name of [...components].sort()) {
  const item = inventory.components.find((c) => c.name === name);
  const entry = registry['node_modules/' + name];
  assert.ok(
    item &&
      entry &&
      item.version === entry.version &&
      item.integrity === entry.integrity &&
      item.attribution.length
  );
  for (const license of item.attribution) files.set(license, await verified(license));
  used.push(item);
}
files.set(
  'notices/components.json',
  json({ product: '@motif-atlas/engine', version: app.version, lockSha256: hash(lock), components: used })
);
files.set('LICENSE', await readFile(join(root, 'LICENSE')));
files.set('README.md', await readFile(join(root, 'docs/engine-package.md')));
const zod = registry['node_modules/zod'];
assert.equal(zod.dependencies, undefined, 'Recheck the staged dependency closure.');
const pkg = {
  name: '@motif-atlas/engine',
  version: app.version,
  license: app.license,
  private: true,
  type: 'module',
  main: './index.js',
  types: './index.d.ts',
  exports: { '.': { types: './index.d.ts', import: './index.js' } },
  // The runtime is bundled by Vite. The public AudioEdit declaration still
  // imports Zod. Include the actual package so empty-cache installs work.
  dependencies: { zod: zod.version },
  bundleDependencies: ['zod'],
  engines: { node: app.engines.node },
};
files.set('package.json', json(pkg));
files.set(
  'package-lock.json',
  json({
    name: pkg.name,
    version: pkg.version,
    lockfileVersion: 3,
    requires: true,
    packages: {
      '': {
        name: pkg.name,
        version: pkg.version,
        license: pkg.license,
        dependencies: pkg.dependencies,
        bundleDependencies: pkg.bundleDependencies,
        engines: pkg.engines,
      },
      'node_modules/zod': { ...zod, inBundle: true },
    },
  })
);
await mkdir(dest);
for (const [name, data] of files) {
  const path = join(dest, name);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data, { flag: 'wx' });
}
console.log(
  json({
    package: '@motif-atlas/engine',
    files: files.size,
    dependencies: used.map((c) => c.name),
    indexSha256: hash(files.get('index.js')),
  })
);
