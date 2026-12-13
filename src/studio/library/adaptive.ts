import { strToU8 } from 'fflate';
import { isSting } from '../../engine';
import { cleared, sha256, toBase64, type Revision, type Rights } from './model';
import { buildAdaptive, fileList, json, type AdaptiveBundle, type Files } from './render';
import project from '../../../integrations/godot/project.godot?raw';
import tscn from '../../../integrations/godot/Main.tscn?raw';
import script from '../../../integrations/godot/main.gd?raw';
import docs from '../../../integrations/godot/README.md?raw';
import rbx from '../../../integrations/roblox/AtlasAudio.luau?raw';
import studio from '../../../integrations/roblox/README.md?raw';
import html from '../../../integrations/browser/index.html?raw';
import browser from '../../../integrations/browser/atlas.js?raw';
import styles from '../../../integrations/browser/game.css?raw';
import webHelp from '../../../integrations/browser/README.md?raw';
import license from '../../../LICENSE?raw';

const templates = {
  'project.godot': project,
  'Main.tscn': tscn,
  'main.gd': script,
  'README.md': docs,
  'LICENSE.txt': license,
  'roblox/AtlasAudio.luau': rbx,
  'roblox/README.md': studio,
  'browser/index.html': html,
  'browser/atlas.js': browser,
  'browser/game.css': styles,
  'browser/README.md': webHelp,
};
export function renderGame(rev: Revision, progress?: (s: string) => void) {
  if (rev.source.kind !== 'music' || !cleared(rev))
    throw new Error('Choose a score with documented usage rights.');
  if (isSting(rev.source.score.meta.resolved.sceneId))
    throw new Error('Choose a looping scene. Victory and defeat are ending cues.');
  return buildAdaptive(rev.source.score, progress);
}
const publicFiles = ['bed.wav', 'theme.wav', 'drive.wav', 'event.wav'] as const;
function runtimeSettings(bundle: AdaptiveBundle) {
  const { format, version, bpm, beatsPerBar, sampleRate, frames, loop, gains } = bundle.manifest;
  return { format, version, bpm, beatsPerBar, sampleRate, frames, loop, gains };
}

// Keep both the local player and the browser adapter on the same allowlist.
function browserSettings(bundle: AdaptiveBundle) {
  const files = publicFiles.map((path) => {
    const row = bundle.manifest.files.find((f) => f.path === path);
    if (!row || bundle.files[path]?.byteLength !== row.bytes)
      throw new Error('Missing or incomplete ' + path + '. Build the game again.');
    return { path, bytes: row.bytes, sha256: row.sha256 };
  });
  return { ...runtimeSettings(bundle), title: bundle.manifest.title, files };
}

const bootstrap = `
function decodeEmbedded(id) {
  const encoded = document.getElementById(id).textContent;
  const decoded = atob(encoded);
  const bytes = new Uint8Array(decoded.length);
  for(let i=0;i<bytes.length;i++) bytes[i]=decoded.charCodeAt(i);
  return bytes;
}
const root = document.getElementById('trail');
try {
  const manifest = JSON.parse(new TextDecoder().decode(decodeEmbedded('atlas-settings')));
  const files = Object.create(null);
  for(const row of manifest.files)
    Object.defineProperty(files,row.path,{get:()=>decodeEmbedded(row.path)});
  root.replaceChildren();
  mountGame(root,{manifest,files});
} catch {
  root.textContent = 'The game settings are damaged. Download the game again.';
}
`;

/** A double-clickable rehearsal copy. Keep raw media and the title out of
 * markup and script. Only the shipped game module runs. Its ordinary loader
 * verifies the embedded audio on Start before sending it to Web Audio. */
export async function offlineGame(bundle: AdaptiveBundle) {
  const settings = browserSettings(bundle);
  // Larger cues remain available in the ZIP layout. Budget for
  // both the base64 copy and the browser's decoded stereo AudioBuffers.
  if (settings.files.reduce((n, row) => n + row.bytes, 0) > 48 * 1024 * 1024)
    throw new Error('This game exceeds the 48 MiB offline preview limit. Download the game ZIP instead.');
  const code = (browser + '\n' + bootstrap).replace(/\r\n?/g, '\n');
  if (/<\/script/i.test(code) || /<\/style/i.test(styles) || license.includes('--'))
    throw new Error('Check the offline player template.');
  const hash = toBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code))));
  const parts = [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; base-uri 'none'; form-action 'none'; style-src 'unsafe-inline'; script-src 'sha256-" +
      hash +
      '\'">',
    '<title>Glasswater Pass · Motif Atlas</title><!--\n',
    license,
    '\n-->',
    '<style>body{margin:0;background:#eaf1ef}#trail{max-width:1040px;margin:auto;padding:clamp(8px,3.5vw,56px)}\n',
    styles,
    '</style></head><body><main id="trail">The game could not start. Enable JavaScript or download the game again.</main>',
    '<script type="application/octet-stream" id="atlas-settings">',
    toBase64(json(settings)),
    '</script>',
  ];
  for (const { path, sha256: expected } of settings.files) {
    const bytes = bundle.files[path]!;
    if ((await sha256(bytes)) !== expected) throw new Error('Audio changed. Build the game again.');
    parts.push('<script type="application/octet-stream" id="' + path + '">', toBase64(bytes), '</script>');
  }
  parts.push('<script type="module">', code, '</script></body></html>');
  return new Blob(parts, { type: 'text/html;charset=utf-8' });
}

export async function gameFiles(bundle: AdaptiveBundle, rights: Rights) {
  const files: Files = { ...bundle.files };
  for (const [path, text] of Object.entries(templates)) files[path] = strToU8(text);
  files['roblox/AtlasPack.json'] = json(runtimeSettings(bundle));
  files['atlas-runtime.json'] = json(browserSettings(bundle));
  files['atlas-pack.json'] = json({
    ...bundle.manifest,
    rights,
    origin: 'Procedural stems and pickup. Check similarity and rights before distribution.',
    files: await fileList(files),
  });
  return files;
}
