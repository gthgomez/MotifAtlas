// Glasswater Pass. The built-in preview and the extracted game run this same module.
const states = ['explore', 'danger', 'combat', 'night'];
const stems = ['bed', 'theme', 'drive'];
const roles = [...stems, 'event'];
const checkpoints = [0.085, 0.335, 0.61, 0.845];
const lights = [0.18, 0.335, 0.437, 0.61, 0.704, 0.845, 0.945];
const W = 624,
  H = 224;
const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
const titleCase = (s) => s[0].toUpperCase() + s.slice(1);
const check = (ok, reason) => {
  if (!ok) throw new Error(reason);
};

function settings(m) {
  check(m?.format === 'motif-atlas-pack' && m.version === 1, 'Expected a Motif Atlas v1 game pack.');
  check(
    typeof m.title === 'string' &&
      Number.isFinite(m.bpm) &&
      m.bpm >= 20 &&
      m.bpm <= 400 &&
      [3, 4].includes(m.beatsPerBar),
    'Check the title, tempo and meter in atlas-runtime.json.'
  );
  check(
    m.sampleRate === 44100 &&
      Number.isSafeInteger(m.frames) &&
      m.frames >= 11025 &&
      m.loop?.start === 0 &&
      m.loop.endExclusive === m.frames,
    'Invalid stem length or loop endpoints.'
  );
  const framesPerBar = (44100 * 60 * m.beatsPerBar) / m.bpm;
  const bars = Math.round(m.frames / framesPerBar);
  check(bars >= 1 && Math.abs(m.frames - bars * framesPerBar) <= 0.5001, 'The music must cover whole bars.');
  const gains = {};
  for (const state of states) {
    gains[state] = stems.map((role) => m.gains?.[state]?.[role]);
    check(
      gains[state].every((g) => Number.isFinite(g) && g >= 0 && g <= 1),
      'Invalid gains for ' + state + '.'
    );
  }
  const records = {};
  let total = 0;
  check(Array.isArray(m.files), 'Missing file records.');
  for (const role of roles) {
    const path = role + '.wav';
    const rows = m.files.filter((file) => file?.path === path);
    const row = rows[0];
    check(
      rows.length === 1 &&
        typeof row.sha256 === 'string' &&
        /^[a-f0-9]{64}$/i.test(row.sha256) &&
        Number.isSafeInteger(row.bytes) &&
        row.bytes >= 48,
      'Invalid file record for ' + path
    );
    check(
      role === 'event' ? row.bytes <= 96000 * 12 * 4 + 44 : row.bytes === m.frames * 4 + 112,
      'Wrong length for ' + path
    );
    total += row.bytes;
    records[role] = { path, bytes: row.bytes, hash: row.sha256.toLowerCase() };
  }
  check(total <= 200 * 1024 * 1024, 'Audio exceeds 200 MiB. Export a shorter loop.');
  return {
    gains,
    records,
    seconds: m.frames / 44100,
    beatSeconds: m.frames / (44100 * bars * m.beatsPerBar),
    bpm: m.bpm,
    meter: m.beatsPerBar,
    title: m.title.slice(0, 120),
  };
}

// Standalone mode only. Fetch fixed sibling names with bounded reads, never a manifest URL.
async function readFile(name, limit, signal) {
  const url = new URL('../' + name, location.href);
  const response = await fetch(url, { signal, mode: 'same-origin', credentials: 'omit', redirect: 'error' });
  check(response.ok && response.body, 'Cannot load ' + name + '. Extract the whole pack and serve its root.');
  const reader = response.body.getReader(),
    data = new Uint8Array(limit);
  let offset = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return data.subarray(0, offset);
    check(offset + value.length <= limit, 'Oversized ' + name);
    data.set(value, offset);
    offset += value.length;
  }
}

async function readPack(ctx, bundle, signal) {
  check(globalThis.crypto?.subtle, 'Use localhost or HTTPS so the game can verify the audio files.');
  const local = bundle !== undefined;
  const m = local
    ? bundle?.manifest
    : JSON.parse(new TextDecoder().decode(await readFile('atlas-runtime.json', 1048576, signal)));
  const pack = settings(m),
    buffers = {};
  let peakSum = 0;
  for (const role of roles) {
    const { path, bytes, hash } = pack.records[role];
    const input = local ? bundle.files?.[path] : await readFile(path, bytes, signal);
    check(input instanceof Uint8Array && input.byteLength === bytes, 'Missing or changed ' + path);
    // Own the bytes we verify, even if the host later edits its typed array.
    const data = local ? new Uint8Array(input) : input;
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    signal.throwIfAborted();
    check(
      Array.from(digest, (n) => n.toString(16).padStart(2, '0')).join('') === hash,
      'SHA-256 mismatch for ' + path
    );
    const { audio, peak } = unpack(ctx, data, role === 'event', path);
    buffers[role] = audio;
    if (role !== 'event') peakSum += peak;
  }
  return { ...pack, buffers, volume: 0.64 / Math.max(1, peakSum) };
}

// Read the pack's exact PCM16 layout into native-rate buffers. No device-rate rounding of loop points.
function unpack(ctx, data, event, path) {
  const view = new DataView(data.buffer, data.byteOffset, data.length);
  const u16 = (i) => view.getUint16(i, true),
    u32 = (i) => view.getUint32(i, true);
  const tag = (i) => String.fromCharCode(...data.subarray(i, i + 4));
  const rate = u32(24),
    count = u32(40) / 4,
    end = 44 + count * 4;
  check(
    tag(0) === 'RIFF' &&
      u32(4) === data.length - 8 &&
      tag(8) === 'WAVE' &&
      tag(12) === 'fmt ' &&
      u32(16) === 16 &&
      u16(20) === 1 &&
      u16(22) === 2 &&
      u32(28) === rate * 4 &&
      u16(32) === 4 &&
      u16(34) === 16 &&
      tag(36) === 'data' &&
      Number.isInteger(count) &&
      count > 0,
    'Invalid PCM16 header in ' + path
  );
  if (event) {
    check(end === data.length && rate >= 8000 && rate <= 96000 && count <= 12 * rate, 'Invalid pickup WAV.');
  } else {
    check(
      rate === 44100 &&
        end + 68 === data.length &&
        tag(end) === 'smpl' &&
        u32(end + 4) === 60 &&
        u32(end + 36) === 1 &&
        u32(end + 48) === 0 &&
        u32(end + 52) === 0 &&
        u32(end + 56) === count - 1 &&
        u32(end + 64) === 0,
      'Invalid loop in ' + path
    );
  }
  const audio = ctx.createBuffer(2, count, rate),
    a = audio.getChannelData(0),
    b = audio.getChannelData(1);
  let peak = 0;
  for (let i = 0, offset = 44; i < count; i++, offset += 4) {
    a[i] = view.getInt16(offset, true) / 32768;
    b[i] = view.getInt16(offset + 2, true) / 32768;
    peak = Math.max(peak, Math.abs(a[i]), Math.abs(b[i]));
  }
  check(peak > 0, 'No signal in ' + path);
  return { audio, peak };
}

function meter(ctx, input, output) {
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  const samples = new Float32Array(analyser.fftSize);
  input.connect(analyser).connect(output);
  return () => {
    analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
    return Math.sqrt(sum / samples.length);
  };
}

function play(session, pack) {
  const { ctx } = session;
  const music = ctx.createGain(),
    effects = ctx.createGain();
  music.gain.value = pack.volume;
  effects.gain.value = 0.33;
  session.music = meter(ctx, music, ctx.destination);
  session.effect = meter(ctx, effects, ctx.destination);
  session.tracks = stems.map((role, i) => {
    const source = ctx.createBufferSource(),
      bus = ctx.createGain();
    source.buffer = pack.buffers[role];
    source.loop = true;
    source.loopEnd = pack.seconds;
    bus.gain.value = pack.gains.explore[i];
    source.connect(bus);
    return { source, gain: bus.gain, level: meter(ctx, bus, music) };
  });
  session.collect = () => {
    // Re-trigger a single voice, even after rapid travel between checkpoints.
    if (session.pickup) session.pickup.stop();
    const shot = ctx.createBufferSource();
    shot.buffer = pack.buffers.event;
    shot.connect(effects);
    shot.onended = () => {
      shot.disconnect();
      if (session.pickup === shot) session.pickup = null;
    };
    shot.start();
    session.pickup = shot;
  };
  session.pack = pack;
  session.beat = pack.beatSeconds;
  session.origin = ctx.currentTime + 0.08;
  for (const { source } of session.tracks) source.start(session.origin);
}

// Future automation can be replaced without touching a fade already in progress.
function selectState(s, state) {
  if (s.pending?.state === state || (!s.pending && s.active === state)) return;
  const beat = Math.max(1, Math.ceil((s.ctx.currentTime - s.origin + 0.02) / s.beat));
  const at = s.origin + beat * s.beat;
  s.tracks.forEach(({ gain }, i) => {
    if (s.pending) gain.cancelScheduledValues(s.pending.at);
    if (state === s.active) return;
    gain.setValueAtTime(s.pack.gains[s.active][i], at);
    gain.linearRampToValueAtTime(s.pack.gains[state][i], at + Math.min(0.19, 0.65 * s.beat));
  });
  s.pending = state === s.active ? null : { state, at, beat };
}

// The same valley under four skies. Keep terrain deterministic and cache the static layers.
const skies = [
  '4799c2 fce7ad fff5bc 9ababb 628e9c 496880 eaf6e8 3d7980 184f55 5bc3b6 388c9b 93bd65 296957 ddb56d',
  '9c738c ffce89 fff0a1 e39e80 b7696e 804c65 ffd9ac 905366 473953 d78c76 885c7a b89d4e 695353 d59860',
  '613b66 fe9070 ffd18b e97c63 b3545c 71334e ffa682 813551 3f2642 cd5966 784268 975452 532f49 cf8258',
  '141e48 729acf feeabb 586ba2 445484 282f5a 9bbdeb 2c4774 142444 43729a 184066 456377 192e4a 7e7890',
].map((row) => row.split(' ').map((hex) => '#' + hex));
const pathY = (x) => Math.round(169 - Math.sin(x / 46) * 6 + Math.cos(x / 22) * 3);

function landscape(zone) {
  const tile = document.createElement('canvas');
  tile.width = W;
  tile.height = H;
  const g = tile.getContext('2d');
  g.imageSmoothingEnabled = false;
  const [sky, horizon, sun, far, rock, shade, snow, foothill, pine, lake, deep, meadow, root, trail] = skies[zone];
  let seed = 29317;
  const random = (n) => Math.floor(n * ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296));
  function box(x, y, w, h, color) {
    g.fillStyle = color;
    g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }
  function gradient(y, h, a, b) {
    const ramp = g.createLinearGradient(0, y, 0, y + h);
    ramp.addColorStop(0, a);
    ramp.addColorStop(1, b);
    box(0, y, W, h, ramp);
  }
  function poly(color, ...xy) {
    g.fillStyle = color;
    g.beginPath();
    for (let i = 0; i < xy.length; i += 2) g.lineTo(xy[i], xy[i + 1]);
    g.closePath();
    g.fill();
  }
  function tree(x, y, h, dark, lit) {
    box(x - 1, y - h, 3, h, dark);
    for (let i = 0; i < 6; i++) {
      const top = y - h + i * h * 0.115,
        half = h * (0.075 + i * 0.025);
      const foot = top + 0.28 * h;
      poly(dark, x, top, x + half, foot - 2, x + 2, foot, x - half, foot - 2);
      poly(lit, x, top, x - 1, foot - 5, x - half, foot - 2);
    }
  }
  gradient(0, 109, sky, horizon);
  const sx = 367 + 4 * zone,
    sy = [39, 53, 59, 31][zone];
  for (let i = 0; i < 78; i++) box(random(W), random(71), 1, 1, zone === 3 ? '#ddecff' : '#ffffff14');
  for (let r = 32; r > 0; r -= 4) {
    g.fillStyle = r > 18 ? sun + '19' : sun;
    g.beginPath();
    g.arc(sx, sy, r, 0, 2 * Math.PI);
    g.fill();
  }
  if (zone === 3) {
    g.fillStyle = '#233462';
    g.beginPath();
    g.arc(sx + 6, sy - 4, 14, 0, 2 * Math.PI);
    g.fill();
  }
  for (let i = 0; i < 18; i++) {
    const x = random(W),
      y = 12 + random(54);
    for (let j = 0; j < 7; j++) box(x + random(66), y - random(6), random(37), 1 + random(3), snow + '52');
  }
  for (let x = 0; x < W; x++) {
    const y = 75 + 8 * Math.sin(x * 0.052) + 4 * Math.sin(x * 0.099) + random(3);
    box(x, y, 1, 111 - y, far);
  }
  function peak(x, y, w) {
    const h = 108 - y;
    const facet = (c, ...v) => poly(c, ...v.map((n, i) => (i % 2 ? y + h * n : x + w * n)));
    facet(
      rock,
      -1,
      1,
      -0.44,
      0.44,
      -0.37,
      0.47,
      -0.16,
      0.18,
      -0.1,
      0.16,
      0,
      0,
      0.16,
      0.24,
      0.22,
      0.22,
      0.46,
      0.52,
      0.55,
      0.5,
      1,
      1
    );
    facet(
      shade,
      0,
      0,
      0.16,
      0.24,
      0.22,
      0.22,
      0.46,
      0.52,
      0.55,
      0.5,
      1,
      1,
      0.19,
      1,
      0.04,
      0.5,
      -0.1,
      0.55,
      0.06,
      0.32
    );
    facet(shade, -0.8, 1, -0.31, 0.49, -0.42, 0.7, -0.16, 0.39, -0.29, 0.74, -0.32, 0.58, -0.62, 1);
    facet(
      snow,
      -0.48,
      0.54,
      -0.16,
      0.18,
      -0.1,
      0.16,
      0,
      0,
      0.16,
      0.24,
      0.22,
      0.22,
      0.35,
      0.41,
      0.18,
      0.32,
      0.12,
      0.38,
      0.06,
      0.21,
      0.08,
      0.49,
      -0.05,
      0.29,
      -0.19,
      0.45,
      -0.15,
      0.29,
      -0.33,
      0.57,
      -0.29,
      0.39
    );
    facet(
      far,
      0,
      0,
      0.16,
      0.24,
      0.22,
      0.22,
      0.35,
      0.41,
      0.18,
      0.32,
      0.12,
      0.38,
      0.06,
      0.21,
      0.08,
      0.49,
      0.01,
      0.26
    );
  }
  peak(18, 24, 129);
  peak(112, 43, 108);
  peak(237, 38, 112);
  peak(173, 13, 101);
  peak(557, 27, 141);
  peak(467, 39, 103);
  for (let x = 0; x < W; x++) {
    const y = 103 - Math.floor(14 * (1 + Math.sin(x / 85 + 0.5)) + 4 * Math.sin(x * 0.047)) - random(4);
    box(x, y, 1, 113 - y, foothill);
  }
  for (let x = 0; x < W; x += 4) tree(x, 108, 3 + random(11) + Math.abs(x - 333) * 0.05, pine, foothill);
  box(0, 153, W, H - 153, deep);
  gradient(108, 53, lake, deep);
  // Slivers of reflected treeline with small, horizontal wave offsets.
  g.globalAlpha = 0.24;
  for (let y = 0; y < 45; y++) g.drawImage(tile, 0, 107 - y, W, 1, random(5) - 2, 108 + y, W, 1);
  g.globalAlpha = 1;
  for (let i = 0; i < 260; i++) {
    const x = random(W);
    box(x, 109 + random(45), random(15), 1, Math.abs(x - sx) < 27 ? sun + 'a0' : snow + '50');
  }
  // Narrow islets, alpine cottages and the distant far shore.
  for (const [x, y] of [
    [64, 122],
    [250, 118],
    [462, 125],
    [577, 115],
  ]) {
    poly(pine, x - 44, y, x - 9, y - 7, x + 31, y - 4, x + 45, y);
    for (let i = 0; i < 10; i++) tree(x - 23 + 5 * i, y - 3, 9 + random(22), pine, foothill);
  }
  function hut(x, y) {
    box(x, y - 25, 35, 25, rock);
    box(x + 23, y - 44, 6, 18, shade);
    poly(pine, x - 6, y - 21, x + 13, y - 42, x + 25, y - 42, x + 40, y - 21);
    poly(shade, x - 6, y - 21, x + 13, y - 42, x + 26, y - 21);
    box(x + 5, y - 14, 9, 14, pine);
    for (const dx of [19, 25]) box(x + dx, y - 16, 4, 7, '#ffcd67');
    box(x + 3, y - 16, 13, 2, sun);
  }
  for (let x = 0; x < W; x++) {
    const y = pathY(x);
    if (x > 167 && x < 287) continue;
    box(x, y - 14 - random(6), 1, 80, root);
    box(x, y - 10 - random(6), 1, 27 + random(5), meadow);
    box(x, y - 4 - random(3), 1, 12 + random(3), trail);
    box(x, y + 26 + random(12), 1, 40, pine);
  }
  for (let x = 0; x < 153; x += 13) tree(x, pathY(x) - 10, 45 + random(63), pine, root);
  for (let x = 456; x < W; x += 15) tree(x, pathY(x) - 10, 36 + random(65), pine, root);
  hut(98, pathY(98) - 8);
  hut(555, pathY(555) - 8);
  // Timber bridge with a stone arch underneath.
  for (let x = 167; x <= 287; x++) {
    const y = pathY(x),
      d = (x - 227) / 60;
    box(x, y + 2, 1, 11 + d * d * 41, shade);
    box(x, y + 9 + d * d * 41, 1, H, deep);
    box(x, y + 7 + d * d * 41, 1, 3, pine);
    box(x, y - 19, 1, 3, pine);
    if ((x - 167) % 15 === 0) box(x - 1, y - 23, 4, 26, pine);
    box(x, y - 5, 1, 12, x % 8 ? trail : shade);
  }
  for (let i = 0; i < 140; i++) {
    const x = random(W);
    if (x > 162 && x < 292) continue;
    box(x, pathY(x) + 8 + random(12), 2 + random(4), 1 + random(3), i % 4 ? root : sun);
    box(x, pathY(x) - 3 + random(7), 2 + random(4), 1, root + '70');
  }
  // Ruined watch posts mark the approach to the arena.
  for (const x of [306, 344, 420, 456]) {
    const y = pathY(x) - 6,
      h = x === 344 || x === 420 ? 58 : 31;
    box(x, y - h, 15, h, shade);
    box(x, y - h, 4, h, rock);
    box(x - 3, y - h, 21, 5, pine);
    box(x - 2, y - h + 5, 19, 3, far);
    for (let j = 10; j < h; j += 9) box(x, y - j, 15, 1, pine);
    if (h > 40) {
      box(x + 7, y - h - 21, 2, 21, pine);
      poly('#d74e37', x + 8, y - h - 21, x + 29, y - h - 16, x + 19, y - h - 13, x + 8, y - h - 10);
    }
  }
  for (const x of [17, 45, 145, 233, 297, 460, 512, 608]) tree(x, H + 16, 32 + random(33), pine, root);
  return tile;
}

const traveler = [
  '     rrrr    ',
  '    rrrrrr   ',
  '   rraaaarr  ',
  '   rrrrrrrrr ',
  '  nnnnnnnnn  ',
  '  nndfffffn  ',
  '  nndffnffn  ',
  '   nfffffn   ',
  '  aanrrrrr   ',
  '  dnbbbba    ',
  '  dnbbbbnf   ',
  '  dnccccon   ',
  '   nbbbbn    ',
  '   nnnnnn    ',
];
const dyes = {
  r: '#dc503e',
  a: '#ffbf53',
  n: '#192940',
  d: '#744b46',
  f: '#ffe1ae',
  b: '#287f89',
  c: '#205165',
  o: '#ffec9b',
};

function painter(canvas) {
  const g = canvas.getContext('2d'),
    tiles = [];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let camera = 0,
    previous = 0,
    zone = 0,
    changed = -1;
  function draw(x, active, gathered, facing, t) {
    const px = Math.round(x * W);
    camera = clamp(px - Math.floor(canvas.width / 2), 0, W - canvas.width);
    if (zone !== active) {
      previous = zone;
      zone = active;
      changed = t;
    }
    const blend = reduced ? 1 : Math.min(1, (t - changed) / 0.52);
    g.imageSmoothingEnabled = false;
    g.save();
    g.translate(-camera, 0);
    if (blend < 1) g.drawImage((tiles[previous] ||= landscape(previous)), 0, 0);
    g.globalAlpha = blend;
    g.drawImage((tiles[zone] ||= landscape(zone)), 0, 0);
    g.globalAlpha = 1;
    const time = reduced ? 0 : t;
    for (let i = 0; i < 24; i++) {
      g.fillStyle = 'rgba(255,244,195,' + (0.33 + 0.28 * Math.sin(time * 2 + i)) + ')';
      g.fillRect(132 + ((i * 71) % 200), 115 + ((i * 31) % 26), 3 + (i % 6), 1);
    }
    for (let i = 0; i < 4; i++) {
      const bx = Math.round(293 + ((i * 14 + time * 6) % 70)),
        by = 49 + i * 4;
      g.fillStyle = skies[zone][8];
      g.fillRect(bx, by, 2, 1);
      g.fillRect(bx + 3, by, 2, 1);
      g.fillRect(bx + 2, by + Math.sign(Math.sin(time * 7 + i)), 1, 1);
    }
    lights.forEach((p, i) => {
      if (gathered.has(i)) return;
      const cx = Math.round(p * W),
        cy = pathY(cx) - 15 + Math.round(Math.sin(time * 3 + i) * 2);
      g.fillStyle = '#ffdd5e54';
      g.fillRect(cx - 8, cy - 5, 17, 11);
      g.fillRect(cx - 5, cy - 8, 11, 17);
      for (let j = -7; j <= 7; j++) {
        const w = Math.floor((7 - Math.abs(j)) * 0.7);
        g.fillStyle = '#713b26';
        g.fillRect(cx - w - 1, cy + j, w * 2 + 3, 1);
        g.fillStyle = j < 1 ? '#fff8ac' : '#ffae31';
        g.fillRect(cx - w, cy + j, w * 2 + 1, 1);
      }
      g.fillStyle = 'white';
      g.fillRect(cx - 1, cy - 3, 2, 5);
    });
    g.translate(px, pathY(px) + 1);
    g.scale(facing, 1);
    const step = reduced ? 0 : Math.sin(px * 0.28);
    g.fillStyle = '#16274080';
    g.fillRect(-13, 0, 26, 4);
    for (const side of [-1, 1]) {
      g.fillStyle = dyes.n;
      g.fillRect(side * (4 + Math.round(step * 2)) - 3, -6, 6, 8);
    }
    g.translate(-13, -33 - Math.round(Math.abs(step) * 2));
    traveler.forEach((row, y) => {
      for (let i = 0; i < row.length; i++) {
        if (dyes[row[i]]) {
          g.fillStyle = dyes[row[i]];
          g.fillRect(i * 2, y * 2, 2, 2);
        }
      }
    });
    g.restore();
  }
  function destination(clientX) {
    const rect = canvas.getBoundingClientRect();
    return (camera + ((clientX - rect.left) / rect.width) * canvas.width) / W;
  }
  return { draw, destination };
}

function add(parent, tag, className, text) {
  const el = document.createElement(tag);
  el.className = 'ag-' + className;
  if (text !== undefined) el.textContent = text;
  if (tag === 'button') el.type = 'button';
  parent.append(el);
  return el;
}

export function mountGame(element, bundle) {
  const root = document.createElement('div');
  root.className = 'atlas-game';
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'Glasswater Pass adaptive audio game');
  element.append(root);
  const data = root.dataset;
  const top = add(root, 'div', 'top'),
    caption = add(top, 'div', 'caption');
  add(caption, 'strong', 'title', 'Glasswater Pass');
  const track = add(caption, 'span', 'track', 'A changing score for an alpine trail');
  const start = add(top, 'button', 'start', 'Start game');
  const world = add(root, 'div', 'world');
  const canvas = add(world, 'canvas', 'scene');
  canvas.tabIndex = 0;
  canvas.height = H;
  canvas.setAttribute('role', 'group');
  canvas.setAttribute(
    'aria-label',
    'Lake trail. Move with the left and right arrows or press 1 to 4 to jump between regions.'
  );
  const art = painter(canvas);
  const badge = add(world, 'span', 'badge');
  const score = add(world, 'span', 'score');
  score.setAttribute('aria-live', 'polite');
  const steps = [-1, 1].map((dir) => {
    const button = add(world, 'button', 'move', dir < 0 ? '←' : '→');
    button.setAttribute('aria-label', dir < 0 ? 'Move left' : 'Move right');
    return button;
  });
  const zones = add(root, 'div', 'zones');
  const choices = states.map((state) => {
    const button = add(zones, 'button', 'zone', titleCase(state));
    button.setAttribute('aria-label', titleCase(state));
    button.dataset.zone = state;
    return button;
  });
  const mixer = add(root, 'div', 'mixer');
  const bars = stems.map((role) => {
    const lane = add(mixer, 'div', 'lane', titleCase(role));
    return add(add(lane, 'span', 'meter'), 'span', 'level');
  });
  const pulse = add(mixer, 'span', 'pulse', 'Beat —');
  const help = 'Walk with ← → or tap the trail. Press 1–4 to jump to a region.';
  const note = add(root, 'div', 'note', help);
  note.setAttribute('role', 'status');
  const listeners = new AbortController();
  const on = (el, event, fn) => el.addEventListener(event, fn, { signal: listeners.signal });
  let run = null,
    request = 0,
    x = checkpoints[0],
    goal = x,
    held = 0,
    facing = 1;
  let keyStarted = 0,
    keyPosition = 0;
  const gathered = new Set();

  function phase(next, message) {
    data.phase = next;
    data.error = next === 'error' ? message : '';
    note.textContent = message;
    start.textContent = run ? 'Stop' : 'Start game';
    for (const button of [...steps, ...choices]) button.disabled = next !== 'running';
  }

  function showScore() {
    data.pickups = String(gathered.size);
    score.textContent = gathered.size + ' / ' + lights.length;
    score.setAttribute('aria-label', gathered.size + ' of ' + lights.length + ' lights collected');
  }

  function showState(current, queued) {
    data.state = current;
    data.queued = queued;
    badge.textContent = titleCase(current) + (queued ? ' → ' + titleCase(queued) : '');
    choices.forEach((button, i) => {
      button.setAttribute('aria-pressed', String(states[i] === current));
      button.dataset.pending = String(states[i] === queued);
    });
  }

  function draw() {
    art.draw(x, states.indexOf(data.state), gathered, facing, performance.now() / 1000);
  }

  function resize() {
    canvas.width = clamp(Math.round(world.clientWidth * 1.13), 260, W);
    draw();
  }

  function reset() {
    held = 0;
    facing = 1;
    x = goal = checkpoints[0];
    gathered.clear();
    Object.assign(data, {
      beat: '0',
      transitions: '0',
      lastTransitionBeat: '0',
      wraps: '0',
      loopSeconds: '0',
      position: '0',
      x: String(x),
      signal: '0',
      maxRms: '0',
      pickupSignal: '0',
    });
    showScore();
    showState('explore', '');
    resize();
  }

  function stop(message = 'Stopped. Start again to replay the trail.', next = 'stopped') {
    const s = run;
    run = null;
    cancelAnimationFrame(request);
    held = 0;
    goal = x;
    if (s) {
      s.cancel.abort();
      clearTimeout(s.timer);
      if (s.ctx) {
        s.ctx.onstatechange = null;
        for (const item of s.tracks || []) item.source.disconnect();
        s.pickup?.disconnect();
        s.ctx.close().catch(() => {});
      }
    }
    data.signal = '0';
    for (const bar of bars) bar.style.transform = 'scaleX(0)';
    pulse.textContent = 'Beat —';
    showState(data.state, '');
    phase(next, message);
  }

  function moveTo(point, jump = false) {
    const before = x;
    x = clamp(point, 0.035, 0.965);
    if (x !== before) facing = x > before ? 1 : -1;
    data.x = x.toFixed(4);
    if (jump) {
      goal = x;
      held = 0;
    }
    lights.forEach((p, i) => {
      if (gathered.has(i)) return;
      if (Math.abs(p - x) > 0.015 && (jump || (p - before) * (p - x) > 0)) return;
      gathered.add(i);
      run.collect();
      showScore();
      if (gathered.size === lights.length)
        note.textContent = 'All seven lights found. Keep exploring or stop to replay.';
    });
  }

  function frame(timestamp) {
    const s = run;
    if (!s || data.phase !== 'running') return;
    const dt = clamp((timestamp - s.last) / 1000, 0, 0.08);
    s.last = timestamp;
    const now = s.ctx.currentTime;
    if (s.pending && now >= s.pending.at) {
      s.active = s.pending.state;
      data.lastTransitionBeat = String(s.pending.beat);
      data.transitions = String(Number(data.transitions) + 1);
      s.pending = null;
    }
    if (held || x !== goal) {
      const step = 0.23 * dt;
      moveTo(x + (held ? held * step : clamp(goal - x, -step, step)));
      if (held) goal = x;
    }
    selectState(s, states[Math.floor(x * 4)]);
    const queued = s.pending?.state || '';
    if (data.state !== s.active || data.queued !== queued) showState(s.active, queued);
    const elapsed = Math.max(0, now - s.origin);
    const beat = Math.floor(elapsed / s.beat);
    const tick = 'Beat ' + (1 + (beat % s.pack.meter)) + ' / ' + s.pack.meter;
    if (pulse.textContent !== tick) pulse.textContent = tick;
    data.beat = String(beat);
    data.wraps = String(Math.floor(elapsed / s.pack.seconds));
    data.position = (elapsed % s.pack.seconds).toFixed(4);
    data.signal = s.music().toFixed(7);
    data.maxRms = String(Math.max(Number(data.maxRms), Number(data.signal)));
    data.pickupSignal = Math.max(Number(data.pickupSignal), s.effect()).toFixed(7);
    s.tracks.forEach(({ gain, level }, i) => {
      data[stems[i]] = gain.value.toFixed(4);
      bars[i].style.transform = 'scaleX(' + Math.min(1, Math.sqrt(level() * 6)).toFixed(3) + ')';
    });
    draw();
    request = requestAnimationFrame(frame);
  }

  async function launch() {
    if (run) {
      stop();
      return;
    }
    reset();
    const s = { cancel: new AbortController(), active: 'explore', pending: null };
    run = s;
    phase('loading', 'Checking the four audio files…');
    s.timer = setTimeout(() => {
      if (run === s) stop('Audio did not start. Check playback permission and the local files.', 'error');
    }, 30000);
    try {
      check(
        bundle !== undefined || location.protocol !== 'file:',
        'Open the game through localhost. See README.md.'
      );
      s.ctx = new AudioContext({ latencyHint: 'interactive' });
      await s.ctx.resume();
      if (s !== run) return;
      const pack = await readPack(s.ctx, bundle, s.cancel.signal);
      if (s !== run) return;
      check(s.ctx.state === 'running', 'Audio is blocked. Allow playback and start again.');
      play(s, pack);
      data.loopSeconds = String(pack.seconds);
      track.textContent = pack.title + '  /  ' + pack.bpm + ' BPM  /  ' + pack.meter + '/4';
      clearTimeout(s.timer);
      s.ctx.onstatechange = () => {
        if (s === run && s.ctx.state !== 'running') stop('Audio interrupted. Start again to resume sound.');
      };
      phase('running', help);
      canvas.focus({ preventScroll: true });
      s.last = performance.now();
      request = requestAnimationFrame(frame);
    } catch (error) {
      if (s === run) stop(error instanceof Error ? error.message : 'Could not start the game.', 'error');
    }
  }

  on(start, 'click', launch);
  choices.forEach((button, i) => on(button, 'click', () => moveTo(checkpoints[i], true)));
  on(canvas, 'click', (event) => {
    if (data.phase === 'running') goal = clamp(art.destination(event.clientX), 0.035, 0.965);
  });
  on(root, 'keydown', (event) => {
    if (data.phase !== 'running' || event.altKey || event.ctrlKey || event.metaKey) return;
    if (/^[1-4]$/.test(event.key)) moveTo(checkpoints[Number(event.key) - 1], true);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      if (!event.repeat) {
        keyStarted = performance.now();
        keyPosition = x;
      }
      held = event.key === 'ArrowLeft' ? -1 : 1;
    } else return;
    event.preventDefault();
  });
  on(window, 'keyup', (event) => {
    if (!held || event.key !== (held < 0 ? 'ArrowLeft' : 'ArrowRight')) return;
    // Even a tap shorter than one animation frame moves one stride.
    if (performance.now() - keyStarted < 165) goal = clamp(keyPosition + held * 0.095, 0.035, 0.965);
    held = 0;
  });
  steps.forEach((button, index) => {
    const direction = index ? 1 : -1;
    let pressed = 0;
    on(button, 'pointerdown', (event) => {
      if (!event.isPrimary || event.button !== 0 || data.phase !== 'running') return;
      pressed = performance.now();
      held = direction;
      button.setPointerCapture(event.pointerId);
    });
    on(button, 'lostpointercapture', () => {
      held = 0;
    });
    on(button, 'click', (event) => {
      if (!event.detail || performance.now() - pressed < 165) goal = clamp(x + direction * 0.095, 0.035, 0.965);
    });
  });
  on(window, 'blur', () => {
    held = 0;
  });
  on(document, 'visibilitychange', () => {
    if (document.hidden && run) stop('Game stopped in the background. Start again when ready.');
  });
  on(window, 'pagehide', () => {
    if (run) stop();
  });
  const observer = new ResizeObserver(resize);
  reset();
  phase('ready', 'Start the game and collect seven lights along the trail.');
  observer.observe(world);
  return {
    destroy() {
      listeners.abort();
      observer.disconnect();
      stop();
      root.remove();
    },
  };
}
