// Run the shipped ModuleScript in the official standalone Luau runtime.
// Roblox objects below are test doubles. No network, Studio login or uploads.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const [bundle, work, toolPath] = process.argv.slice(2);
assert(
  bundle && work && toolPath,
  'Pass a game export, a fresh output directory, and a trusted Luau tools directory.'
);
const exe = (name) => join(resolve(toolPath), name + (process.platform === 'win32' ? '.exe' : ''));
const source = await readFile(new URL('../integrations/roblox/AtlasAudio.luau', import.meta.url), 'utf8');
const modulePath = resolve(bundle, 'roblox/AtlasAudio.luau');
const deployed = await readFile(modulePath, 'utf8');
assert.equal(source.replaceAll('\r\n', '\n'), deployed.replaceAll('\r\n', '\n'), 'Stale module');
const manifest = JSON.parse(await readFile(join(bundle, 'atlas-pack.json'), 'utf8'));
const roles = ['bed', 'theme', 'drive', 'event'];
const files = [];
for (const role of roles) {
  const path = role + '.wav';
  const data = await readFile(join(bundle, path));
  const hash = createHash('sha256').update(data).digest('hex');
  const records = manifest.files.filter((x) => x.path === path);
  assert.equal(records.length, 1);
  assert.equal(data.length, records[0].bytes);
  assert.equal(hash, records[0].sha256);
  files.push({ path, bytes: data.length, sha256: hash });
}
// Encode only validated literals. The module comes from the trusted checkout.
function literal(value) {
  if (typeof value === 'string') {
    assert.match(value, /^[a-z0-9_.-]{1,80}$/i);
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    assert(Number.isFinite(value));
    return String(value);
  }
  if (Array.isArray(value)) return '{' + value.map(literal).join(',') + '}';
  assert(value && typeof value === 'object');
  return (
    '{' +
    Object.entries(value)
      .map(([k, v]) => '[' + literal(k) + ']=' + literal(v))
      .join(',') +
    '}'
  );
}
const { format, version, bpm, beatsPerBar, sampleRate, frames, loop, gains } = manifest;
const client = JSON.parse(await readFile(join(bundle, 'roblox/AtlasPack.json'), 'utf8'));
assert.deepEqual(client, { format, version, bpm, beatsPerBar, sampleRate, frames, loop, gains });
const prelude =
  'local pack=' + literal({ format, version, bpm, beatsPerBar, sampleRate, frames, loop, gains, files });
const tests = await readFile(new URL('../tests/integration/roblox.luau', import.meta.url), 'utf8');
const dest = resolve(work, 'session.luau');
await mkdir(resolve(work));
await writeFile(dest, prelude + '\n' + tests.replace('-- MODULE HERE', () => source), { flag: 'wx' });
execFileSync(exe('luau-compile'), ['--null', modulePath], { stdio: 'inherit', timeout: 10000, windowsHide: true });
execFileSync(exe('luau'), [dest], { stdio: 'inherit', timeout: 15000, windowsHide: true });
