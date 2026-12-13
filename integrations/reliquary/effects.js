// The fifteen reviewed sfxPlay keys. Supply the game's existing effects
// bus to keep its mute/volume controls and a separate four-voice cap.
export const events = Object.freeze([
  'confirm',
  'cancel',
  'menu',
  'hit',
  'crit',
  'heal',
  'catch',
  'fail',
  'faint',
  'step',
  'encounter',
  'save',
  'awaken',
  'evolve',
  'level',
]);

async function bytes(url, limit, signal) {
  const res = await fetch(url, { mode: 'same-origin', credentials: 'omit', redirect: 'error', signal });
  if (!res.ok || !res.body) throw new Error('Cannot read ' + url.pathname);
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Error('Too large ' + url.pathname);
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const part of chunks) {
    all.set(part, offset);
    offset += part.byteLength;
  }
  return all;
}

export async function createEffects(context, destination, base = new URL('.', import.meta.url), signal) {
  if (destination.context !== context) throw new Error('Connect a bus from the same AudioContext.');
  const manifest = JSON.parse(
    new TextDecoder().decode(await bytes(new URL('atlas-effects.json', base), 2 * 1024 * 1024, signal))
  );
  if (
    manifest.format !== 'motif-atlas-library' ||
    manifest.version !== 1 ||
    manifest.consumer?.profile !== 'reliquary' ||
    manifest.target !== 'wav' ||
    manifest.assets?.length !== events.length ||
    !Array.isArray(manifest.files)
  )
    throw new Error('Choose a complete Reliquary WAV kit.');
  const sounds = new Map();
  for (const key of events) {
    const path = 'audio/' + key + '.wav';
    const receipt = manifest.files.filter((r) => r.path === path);
    const asset = manifest.assets.find((a) => a.event === key && a.path === path);
    if (
      receipt.length !== 1 ||
      !asset ||
      asset.loop ||
      !(receipt[0].bytes > 44 && receipt[0].bytes <= 4 * 1024 * 1024)
    )
      throw new Error('Check one-shot mapping for ' + key);
    const data = await bytes(new URL(path, base), receipt[0].bytes, signal);
    const digest = await crypto.subtle.digest('SHA-256', data);
    const hex = Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, '0')).join('');
    if (data.length !== receipt[0].bytes || hex !== receipt[0].sha256)
      throw new Error('Checksum mismatch for ' + key);
    const buffer = await context.decodeAudioData(data.buffer);
    if (buffer.duration <= 0 || buffer.duration > 12 || buffer.numberOfChannels > 2)
      throw new Error('Unsupported audio for ' + key);
    sounds.set(key, buffer);
  }
  signal?.throwIfAborted();
  const active = new Set();
  const output = context.createGain();
  // Four overlapping full-scale one-shots leave headroom at unity on the destination.
  output.gain.value = 0.235;
  output.connect(destination);
  let disposed = false;
  function finish(node) {
    node.disconnect();
    active.delete(node);
  }
  function stop(node) {
    node.onended = null;
    node.stop();
    finish(node);
  }
  function play(key) {
    if (disposed || context.state === 'closed') throw new Error('Audio is closed.');
    if (context.state !== 'running') return false;
    if (active.size >= 4) return false;
    const node = context.createBufferSource();
    node.buffer = sounds.get(key);
    node.connect(output);
    node.onended = () => finish(node);
    active.add(node);
    node.start();
    return true;
  }
  return {
    sfxPlay: Object.freeze(Object.fromEntries(events.map((key) => [key, () => play(key)]))),
    durations: Object.freeze(Object.fromEntries(events.map((key) => [key, sounds.get(key).duration]))),
    get voices() {
      return active.size;
    },
    stop() {
      for (const node of active) stop(node);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const node of active) stop(node);
      output.disconnect();
      sounds.clear();
    },
  };
}
