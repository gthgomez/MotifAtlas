import type { SfxEvent, SfxLayer, SfxPreset, SfxRecipe, SfxScatter, SfxSource } from './types';

type Patch = SfxPreset & Pick<SfxRecipe, 'attack' | 'release' | 'brightness' | 'variation' | 'layers'>;
type Shape = Partial<Omit<SfxEvent, 'source' | 'hz' | 'start' | 'length' | 'gain'>>;

// Short constructors keep the event timing visible. All defaults expand into the saved recipe.
function event(
  source: SfxSource,
  hz: number,
  start: number,
  length: number,
  gain = 1,
  shape: Shape = {}
): SfxEvent {
  return {
    source,
    hz,
    start,
    length,
    gain,
    endHz: hz,
    attack: 0.015,
    decay: 4.5,
    bend: 0,
    rate: 0,
    vibrato: 0,
    tremolo: 0,
    resonance: 0.9,
    ...shape,
  };
}

function noise(hz: number, start: number, length: number, gain = 1, shape: Shape = {}): SfxEvent {
  return event('noise', hz, start, length, gain, shape);
}

function scatter(count: number, span: number, detune: number, width: number): SfxScatter {
  return { count, span, detune, width };
}

function layer(name: string, gain: number, pan: number, ...events: SfxEvent[]): SfxLayer {
  return { name, gain, pitch: 0, pan, events };
}

function patch(
  id: string,
  name: string,
  category: string,
  description: string,
  duration: number,
  attack: number,
  release: number,
  brightness: number,
  variation: number,
  layers: SfxLayer[],
  loop = false
): Patch {
  return { id, name, category, description, duration, attack, release, brightness, variation, layers, loop };
}

const patches: Patch[] = [
  patch(
    'ui-click',
    'Key tap',
    'Interface',
    'A muted button with a light return click.',
    0.095,
    0.001,
    0.017,
    0.62,
    0.22,
    [
      layer('Button', 0.67, 0, event('wood', 748, 0, 0.78, 1, { endHz: 420, decay: 7 })),
      layer('Switch', 0.48, -0.06, noise(3750, 0, 0.19), noise(1880, 0.23, 0.22, 0.65)),
      layer('Rebound', 0.3, 0.08, event('tone', 1250, 0.19, 0.81, 1, { endHz: 950 })),
    ]
  ),
  patch(
    'ui-confirm',
    'Clear choice',
    'Interface',
    'Two rounded notes lift a fifth for confirmation.',
    0.32,
    0.002,
    0.07,
    0.58,
    0.15,
    [
      layer('Pluck', 0.61, -0.07, event('chime', 587.33, 0, 0.53), event('chime', 880, 0.24, 0.76)),
      layer('Body', 0.39, 0.08, event('tone', 293.66, 0, 0.37), event('tone', 440, 0.24, 0.68)),
      layer('Touch', 0.23, 0, noise(2450, 0, 0.075), noise(3660, 0.24, 0.085)),
    ]
  ),
  patch(
    'ui-error',
    'Locked out',
    'Interface',
    'Two short, descending buzzes for an unavailable action.',
    0.36,
    0.002,
    0.035,
    0.49,
    0.13,
    [
      layer(
        'Rejection',
        0.73,
        0,
        event('reed', 294, 0, 0.36, 1, { endHz: 246, decay: 1.2 }),
        event('reed', 220, 0.41, 0.59, 1, { endHz: 169, decay: 2.8 })
      ),
      layer(
        'Rattle',
        0.36,
        -0.09,
        noise(550, 0, 0.31, 1, { rate: 32, tremolo: 0.95 }),
        noise(385, 0.41, 0.51, 1, { rate: 27, tremolo: 0.86 })
      ),
      layer('Detune', 0.31, 0.13, event('tone', 235, 0.412, 0.54, 1, { endHz: 179 })),
    ]
  ),
  patch(
    'notification',
    'Courier bell',
    'Interface',
    'A clear three-note message with a glassy after-ring.',
    0.91,
    0.004,
    0.17,
    0.64,
    0.1,
    [
      layer(
        'Bell',
        0.63,
        -0.15,
        event('chime', 659.25, 0, 0.49),
        event('chime', 987.77, 0.12, 0.44),
        event('chime', 783.99, 0.32, 0.68, 1, { decay: 3.7 })
      ),
      layer(
        'Mallet',
        0.34,
        0,
        event('wood', 329.63, 0, 0.14),
        event('wood', 493.88, 0.12, 0.14),
        event('wood', 392, 0.32, 0.18)
      ),
      layer(
        'Reflection',
        0.29,
        0.49,
        event('tone', 1318.5, 0.075, 0.45),
        event('tone', 1975.53, 0.195, 0.4),
        event('tone', 1567.98, 0.395, 0.605)
      ),
    ]
  ),
  patch(
    'step-stone',
    'Step on stone',
    'Movement',
    'A solid heel strike followed by a quiet toe and scattering grit.',
    0.27,
    0.0012,
    0.038,
    0.52,
    0.73,
    [
      layer(
        'Heel',
        0.81,
        0,
        event('wood', 141, 0, 0.51, 0.83, { endHz: 97, bend: -1.2, decay: 5.1 }),
        noise(736, 0, 0.27, 0.87, { endHz: 310, resonance: 0.52 })
      ),
      layer(
        'Toe',
        0.53,
        0.12,
        event('wood', 289, 0.34, 0.52, 0.61, { endHz: 247 }),
        noise(1110, 0.34, 0.32, 0.77)
      ),
      layer('Grit', 0.38, -0.12, noise(2930, 0, 0.14, 1, { scatter: scatter(8, 0.73, 9, 0.3) })),
    ]
  ),
  patch(
    'step-grass',
    'Step through grass',
    'Movement',
    'Soft ground contact and a brush of leaves.',
    0.34,
    0.003,
    0.049,
    0.56,
    0.82,
    [
      layer(
        'Sole',
        0.77,
        0,
        noise(212, 0.025, 0.75, 1, { endHz: 106, attack: 0.035, decay: 5.4 }),
        event('tone', 125, 0.04, 0.48, 0.48, { endHz: 67 })
      ),
      layer(
        'Brush',
        0.33,
        -0.17,
        noise(1200, 0, 0.69, 1, { endHz: 740, attack: 0.18, decay: 4, resonance: 0.48 }),
        noise(583, 0.35, 0.62, 0.91, { endHz: 1360, attack: 0.36, decay: 3.9 })
      ),
      layer('Leaves', 0.29, 0.19, noise(3170, 0.03, 0.15, 1, { scatter: scatter(19, 0.79, 8, 0.33) })),
    ]
  ),
  patch(
    'step-water',
    'Step in shallows',
    'Movement',
    'A low plunge with spray and rising bubbles.',
    0.48,
    0.002,
    0.084,
    0.58,
    0.83,
    [
      layer(
        'Plunge',
        0.76,
        0,
        noise(465, 0, 0.55, 1, { endHz: 88, resonance: 0.66 }),
        event('tone', 170, 0, 0.33, 0.7, { endHz: 61, bend: -5 })
      ),
      layer(
        'Splash',
        0.52,
        -0.16,
        noise(970, 0.015, 0.72, 1, { endHz: 4630, attack: 0.11, decay: 4.1 }),
        noise(3800, 0.08, 0.17, 0.52, { scatter: scatter(16, 0.56, 7, 0.5) })
      ),
      layer(
        'Bubbles',
        0.37,
        0.2,
        event('tone', 480, 0.08, 0.2, 1, { endHz: 1310, attack: 0.09, scatter: scatter(11, 0.72, 11, 0.65) })
      ),
    ]
  ),
  patch(
    'jump',
    'Spring jump',
    'Movement',
    'A springy launch and a soft rush of passing air.',
    0.42,
    0.003,
    0.078,
    0.58,
    0.31,
    [
      layer('Lift', 0.62, 0, event('reed', 194, 0, 0.95, 1, { endHz: 914, bend: 5.5, attack: 0.08, decay: 2.8 })),
      layer('Spring', 0.52, -0.12, event('wood', 103, 0, 0.5, 1, { endHz: 233, rate: 23, vibrato: 2.7 })),
      layer('Air', 0.4, 0.13, noise(420, 0.05, 0.95, 1, { endHz: 1780, attack: 0.28, decay: 2.7 })),
    ]
  ),
  patch(
    'impact',
    'Heavy impact',
    'Combat',
    'A sharp contact over a deep, fast-falling thud and loose debris.',
    0.49,
    0.0008,
    0.074,
    0.56,
    0.64,
    [
      layer(
        'Weight',
        0.88,
        0,
        event('tone', 168, 0, 0.83, 1, { endHz: 45, bend: -8, attack: 0.005, decay: 6 }),
        noise(179, 0.002, 0.89, 0.9, { endHz: 77, resonance: 1.25 })
      ),
      layer(
        'Crack',
        0.65,
        -0.08,
        noise(3210, 0, 0.165, 1, { endHz: 455, decay: 6 }),
        event('wood', 542, 0.001, 0.29, 0.64, { endHz: 179 })
      ),
      layer('Debris', 0.39, 0.15, noise(1260, 0.09, 0.23, 1, { scatter: scatter(10, 0.68, 15, 0.56) })),
    ]
  ),
  patch(
    'clang',
    'Steel parry',
    'Combat',
    'A bright inharmonic ring and a shorter answering clink.',
    0.82,
    0.0008,
    0.17,
    0.72,
    0.43,
    [
      layer('Ring', 0.77, -0.08, event('metal', 728, 0, 1, 1, { attack: 0.003, decay: 4.2 })),
      layer(
        'Contact',
        0.56,
        0,
        noise(5540, 0, 0.09, 1, { endHz: 1800 }),
        event('wood', 326, 0, 0.22, 0.9, { endHz: 214 })
      ),
      layer('Clink', 0.42, 0.28, event('metal', 1240, 0.047, 0.41), event('tone', 737, 0.03, 0.88, 0.34)),
    ]
  ),
  patch(
    'swoosh',
    'Crescent swing',
    'Combat',
    'A fast arc with a narrow whistle and a wide passing tail.',
    0.43,
    0.011,
    0.068,
    0.55,
    0.58,
    [
      layer('Arc', 0.8, -0.28, noise(235, 0, 0.78, 1, { endHz: 2720, bend: 12, attack: 0.38, decay: 3.2 })),
      layer(
        'Whistle',
        0.39,
        0,
        noise(1520, 0.1, 0.62, 1, { endHz: 395, bend: 5.4, attack: 0.37, decay: 3, resonance: 8.6 })
      ),
      layer('Wake', 0.67, 0.42, noise(1230, 0.33, 0.67, 1, { endHz: 101, attack: 0.1, resonance: 0.64 })),
    ]
  ),
  patch(
    'projectile',
    'Comet bolt',
    'Combat',
    'A charged pulse zips past with a falling trail.',
    0.39,
    0.0016,
    0.078,
    0.65,
    0.36,
    [
      layer('Pulse', 0.71, -0.09, event('reed', 1540, 0, 0.69, 1, { endHz: 206, bend: -5.7, decay: 3 })),
      layer('Charge', 0.37, -0.35, event('chime', 427, 0, 0.19, 1, { endHz: 2010, decay: 2.1 })),
      layer('Trail', 0.61, 0.42, noise(4260, 0.1, 0.9, 1, { endHz: 324, attack: 0.11, resonance: 2.8 })),
    ]
  ),
  patch(
    'fire',
    'Ember burst',
    'Magic',
    'A swelling flame followed by drifting crackles.',
    1.18,
    0.005,
    0.18,
    0.56,
    0.78,
    [
      layer(
        'Flare',
        0.85,
        -0.08,
        noise(74, 0, 0.89, 1, { endHz: 196, bend: 14, attack: 0.14, decay: 3.7, rate: 9.5, tremolo: 0.32 })
      ),
      layer(
        'Flame',
        0.57,
        0.16,
        noise(2100, 0, 0.77, 1, {
          endHz: 417,
          attack: 0.08,
          decay: 3.7,
          resonance: 0.45,
          rate: 14.2,
          tremolo: 0.45,
        })
      ),
      layer(
        'Sparks',
        0.44,
        0,
        noise(4260, 0.07, 0.047, 1, { endHz: 864, scatter: scatter(26, 0.88, 12, 0.89), decay: 6 })
      ),
    ]
  ),
  patch(
    'frost',
    'Frost veil',
    'Magic',
    'A cold breath breaks into brittle, high crystal shards.',
    1.23,
    0.011,
    0.2,
    0.57,
    0.61,
    [
      layer('Breath', 0.49, -0.26, noise(941, 0, 0.89, 1, { endHz: 6150, attack: 0.31, decay: 3 })),
      layer(
        'Crystal',
        0.45,
        0.16,
        event('metal', 1320, 0.17, 0.78, 1, { endHz: 1308 }),
        event('chime', 1976, 0.26, 0.74, 0.76)
      ),
      layer(
        'Shards',
        0.25,
        0,
        event('chime', 2108, 0.21, 0.22, 1, { scatter: scatter(14, 0.57, 10, 0.85), decay: 6.1 })
      ),
    ]
  ),
  patch(
    'lightning',
    'Storm strike',
    'Magic',
    'A broken electric snap unfolds into rolling thunder.',
    1.36,
    0.0007,
    0.22,
    0.65,
    0.79,
    [
      layer(
        'Fork',
        0.72,
        0,
        noise(6220, 0, 0.09, 1, { endHz: 1270 }),
        noise(2970, 0.036, 0.086, 1, { endHz: 330, scatter: scatter(6, 0.13, 9, 0.61) })
      ),
      layer(
        'Surge',
        0.64,
        -0.27,
        noise(925, 0, 0.52, 1, { endHz: 118, rate: 41, tremolo: 0.83, resonance: 0.57 })
      ),
      layer(
        'Thunder',
        0.77,
        0.19,
        noise(127, 0.047, 0.953, 1, { endHz: 51, attack: 0.07, rate: 6.7, tremolo: 0.48, decay: 4 })
      ),
    ]
  ),
  patch(
    'heal',
    'Restoring light',
    'Magic',
    'A rising chord with a soft, sparkling halo.',
    1.42,
    0.012,
    0.24,
    0.54,
    0.18,
    [
      layer(
        'Chimes',
        0.58,
        -0.13,
        ...[440, 554.37, 659.26, 880].map((hz, i) =>
          event('chime', hz, i * 0.096, 0.67, 0.94, { attack: 0.044, decay: 3.8 })
        )
      ),
      layer(
        'Glow',
        0.38,
        0.13,
        event('tone', 220, 0, 0.91, 1, { attack: 0.21, decay: 2.4 }),
        event('tone', 329.63, 0.085, 0.915, 0.83, { attack: 0.24, decay: 2.2 })
      ),
      layer(
        'Halo',
        0.31,
        0.12,
        event('tone', 1318.51, 0.18, 0.58, 1, { rate: 6.2, tremolo: 0.42 }),
        event('chime', 1760, 0.33, 0.63, 0.8, { attack: 0.06 })
      ),
    ]
  ),
  patch(
    'poison',
    'Venom blight',
    'Magic',
    'Uneven bubbles rise against a sinking, pulsing tone.',
    1.04,
    0.005,
    0.13,
    0.46,
    0.52,
    [
      layer(
        'Blight',
        0.48,
        -0.14,
        event('reed', 262, 0, 0.41, 1, { endHz: 231, attack: 0.035, rate: 9, tremolo: 0.31, decay: 2.9 }),
        event('reed', 185, 0.29, 0.71, 0.89, {
          endHz: 127,
          attack: 0.05,
          rate: 8,
          endRate: 4,
          tremolo: 0.68,
          decay: 2.4,
        })
      ),
      layer(
        'Bubbles',
        0.35,
        0.17,
        event('tone', 401, 0.13, 0.075, 1, {
          endHz: 747,
          bend: -6,
          attack: 0.07,
          scatter: scatter(18, 0.78, 7, 0.58),
        })
      ),
      layer(
        'Hiss',
        0.31,
        0,
        noise(2360, 0.08, 0.92, 1, { endHz: 831, resonance: 1.6, rate: 7, tremolo: 0.24, attack: 0.27 })
      ),
    ]
  ),
  patch(
    'chirp',
    'Canopy call',
    'Creatures',
    'Two trills and a short, rising reply.',
    0.79,
    0.004,
    0.071,
    0.52,
    0.56,
    [
      layer(
        'Call',
        0.45,
        -0.1,
        event('tone', 980, 0, 0.21, 1, {
          endHz: 1380,
          bend: 5,
          attack: 0.27,
          rate: 11,
          endRate: 26,
          vibrato: 0.78,
          decay: 1.8,
        }),
        event('tone', 1470, 0.185, 0.33, 1, {
          endHz: 790,
          bend: 1,
          attack: 0.19,
          rate: 28,
          endRate: 9,
          vibrato: 1.15,
          decay: 2.65,
        })
      ),
      layer(
        'Breath',
        0.18,
        0.04,
        noise(2205, 0.01, 0.46, 1, { endHz: 3380, rate: 9.4, tremolo: 0.71, resonance: 3.7, decay: 2.2 })
      ),
      layer(
        'Reply',
        0.31,
        0.43,
        event('tone', 823, 0.581, 0.127, 0.94, { endHz: 1262, bend: 2.3, attack: 0.27 }),
        event('reed', 1050, 0.724, 0.276, 1, {
          endHz: 1620,
          bend: 2,
          rate: 12,
          endRate: 29,
          vibrato: 0.84,
          tremolo: 0.37,
          attack: 0.13,
          decay: 3.2,
        })
      ),
    ]
  ),
  patch(
    'growl',
    'Cavern growl',
    'Creatures',
    'A low, rough call with an uneven throat flutter.',
    1.44,
    0.023,
    0.21,
    0.43,
    0.65,
    [
      layer(
        'Throat',
        0.57,
        -0.09,
        event('reed', 104, 0, 0.62, 1, {
          endHz: 67,
          bend: 9,
          attack: 0.29,
          rate: 27,
          endRate: 9,
          vibrato: 1.92,
          tremolo: 0.39,
          decay: 2.3,
        }),
        event('reed', 94, 0.48, 0.52, 0.97, {
          endHz: 48,
          bend: 3,
          attack: 0.17,
          rate: 15,
          endRate: 6,
          vibrato: 1.22,
          tremolo: 0.47,
          decay: 2.6,
        })
      ),
      layer(
        'Snarl',
        0.49,
        0.12,
        noise(418, 0.01, 0.87, 1, {
          endHz: 225,
          bend: 10.3,
          attack: 0.21,
          rate: 32,
          endRate: 12,
          tremolo: 0.41,
          resonance: 3.1,
          decay: 1.9,
        })
      ),
      layer(
        'Rasp',
        0.39,
        0.23,
        noise(1390, 0.07, 0.51, 0.87, {
          endHz: 730,
          attack: 0.29,
          rate: 19.8,
          endRate: 37,
          tremolo: 0.48,
          decay: 3.2,
        }),
        noise(834, 0.43, 0.57, 1, {
          endHz: 312,
          bend: 6,
          attack: 0.27,
          rate: 21,
          endRate: 7,
          tremolo: 0.29,
          decay: 3.8,
        }),
        noise(1550, 0.09, 0.086, 0.62, { endHz: 501, scatter: scatter(16, 0.62, 8, 0.15) })
      ),
    ]
  ),
  patch(
    'wind',
    'Valley wind',
    'Ambience',
    'Looping gusts cross a valley with a thin distant whistle.',
    6.4,
    0.54,
    0.68,
    0.47,
    0.62,
    [
      layer(
        'Air',
        0.193,
        -0.54,
        noise(211, 0, 1, 1, {
          endHz: 249,
          attack: 0,
          decay: 0,
          rate: 0.38,
          tremolo: 0.49,
          vibrato: 4,
          resonance: 0.65,
        })
      ),
      layer(
        'Gusts',
        0.205,
        0.56,
        noise(330, 0, 1, 1, {
          endHz: 201,
          attack: 0,
          decay: 0,
          rate: 0.51,
          tremolo: 0.61,
          vibrato: 5.8,
          resonance: 0.77,
        })
      ),
      layer(
        'Whistle',
        0.094,
        0.06,
        noise(595, 0, 1, 1, {
          endHz: 494,
          attack: 0,
          decay: 0,
          rate: 0.31,
          tremolo: 0.82,
          vibrato: 1.53,
          resonance: 13.4,
        })
      ),
    ],
    true
  ),
  patch(
    'rain',
    'Courtyard rain',
    'Ambience',
    'Looping rain with wide runoff and individual drops on stone.',
    6,
    0.42,
    0.33,
    0.423,
    0.68,
    [
      layer(
        'Rain',
        0.102,
        -0.58,
        noise(2210, 0, 1, 1, {
          attack: 0,
          decay: 0,
          rate: 0.25,
          endRate: 0.61,
          vibrato: 3.2,
          tremolo: 0.51,
          resonance: 0.61,
        })
      ),
      layer(
        'Runoff',
        0.169,
        0.54,
        noise(997, 0, 1, 1, { attack: 0, decay: 0, rate: 0.49, endRate: 0.16, tremolo: 0.49, resonance: 0.64 })
      ),
      layer(
        'Drops',
        0.229,
        0,
        noise(3120, 0, 0.016, 0.9, { endHz: 1140, scatter: scatter(84, 0.984, 11, 0.89) }),
        event('wood', 516, 0, 0.017, 0.71, { endHz: 934, scatter: scatter(33, 0.983, 12, 0.81) })
      ),
    ],
    true
  ),
  patch(
    'coin',
    'Sun coin',
    'Rewards',
    'A quick, bright pair of pings for repeated pickups.',
    0.44,
    0.0026,
    0.094,
    0.56,
    0.24,
    [
      layer('Ping', 0.37, -0.09, event('chime', 1318.51, 0, 0.46), event('chime', 1975.53, 0.136, 0.864, 0.77)),
      layer('Edge', 0.21, 0.15, event('metal', 1741, 0, 0.21), noise(3970, 0.126, 0.085, 0.68)),
      layer('Body', 0.39, 0, event('tone', 659.26, 0, 0.31), event('tone', 987.77, 0.136, 0.53)),
    ]
  ),
  patch(
    'level-up',
    'New horizon',
    'Rewards',
    'A rising arpeggio opens into a sustained major chord.',
    1.58,
    0.003,
    0.29,
    0.62,
    0.16,
    [
      layer(
        'Rise',
        0.55,
        -0.19,
        ...[392, 493.88, 587.33, 739.99, 987.77].map((hz, i) =>
          event('chime', hz, 0.074 * i, 0.43, 1, { decay: 5.4 })
        )
      ),
      layer(
        'Arrival',
        0.46,
        0.09,
        event('reed', 392, 0.405, 0.595, 0.84, { attack: 0.04, decay: 2.9 }),
        event('tone', 587.33, 0.405, 0.595, 0.81),
        event('tone', 987.77, 0.405, 0.595, 0.68)
      ),
      layer('Stars', 0.31, 0.38, event('chime', 1567.98, 0.4, 0.59), event('chime', 1975.53, 0.49, 0.51)),
    ]
  ),
  patch(
    'door',
    'Timber door',
    'World',
    'A lifted latch, a straining hinge and a heavy wooden stop.',
    1.28,
    0.0015,
    0.088,
    0.51,
    0.48,
    [
      layer('Latch', 0.57, -0.31, event('metal', 470, 0, 0.14), noise(1540, 0.032, 0.082)),
      layer(
        'Hinge',
        0.43,
        0,
        event('reed', 377, 0.073, 0.42, 0.91, {
          endHz: 263,
          bend: 7,
          rate: 31,
          endRate: 9,
          vibrato: 0.59,
          tremolo: 0.44,
          attack: 0.18,
          decay: 2.1,
        }),
        noise(718, 0.067, 0.61, 0.81, {
          endHz: 219,
          rate: 13,
          endRate: 43,
          tremolo: 0.45,
          attack: 0.08,
          decay: 2,
        }),
        event('reed', 425, 0.38, 0.272, 0.64, {
          endHz: 160,
          bend: 4.3,
          rate: 38,
          endRate: 10,
          tremolo: 0.31,
          attack: 0.26,
          decay: 2.4,
        }),
        event('wood', 180, 0.115, 0.091, 0.89, { endHz: 121, scatter: scatter(14, 0.409, 5, 0.26) })
      ),
      layer(
        'Frame',
        0.82,
        0.23,
        event('wood', 167, 0.675, 0.325, 1, { endHz: 94, decay: 5.4 }),
        noise(355, 0.675, 0.24),
        event('wood', 242, 0.722, 0.19, 0.43)
      ),
    ]
  ),
  patch(
    'latch',
    'Chest latch',
    'World',
    'A short metal lift with a firm catch and a small internal spring.',
    0.39,
    0.001,
    0.072,
    0.57,
    0.55,
    [
      layer(
        'Lift',
        0.5,
        -0.13,
        noise(1650, 0, 0.32, 1, { endHz: 2810, attack: 0.09 }),
        event('metal', 954, 0, 0.24, 0.8)
      ),
      layer(
        'Catch',
        0.72,
        0.09,
        event('wood', 385, 0.29, 0.58, 1, { endHz: 214 }),
        noise(2220, 0.28, 0.17, 1, { endHz: 650 })
      ),
      layer('Spring', 0.42, 0.18, event('metal', 1260, 0.37, 0.63, 1, { rate: 33, vibrato: 1.1, decay: 6 })),
    ]
  ),
  patch(
    'gears',
    'Clockwork gate',
    'World',
    'A ratchet accelerates over a motor and locks into place.',
    1.33,
    0.003,
    0.082,
    0.53,
    0.32,
    [
      layer(
        'Ratchet',
        0.61,
        -0.24,
        ...[0, 0.194, 0.356, 0.489, 0.601, 0.689, 0.752].flatMap((start, i) => [
          event('metal', i % 2 ? 1147 : 808, start, 0.175, 1, { decay: 4.1 }),
          noise(1790, start + 0.019, 0.083, 0.84, { endHz: 475, decay: 4.2 }),
        ])
      ),
      layer(
        'Motor',
        0.19,
        0.17,
        event('tone', 87, 0, 0.81, 1, {
          endHz: 196,
          attack: 0.23,
          rate: 10,
          endRate: 29,
          tremolo: 0.22,
          decay: 0.6,
        }),
        noise(380, 0, 0.78, 0.91, { endHz: 1012, attack: 0.15, rate: 15, endRate: 45, tremolo: 0.34, decay: 0.83 })
      ),
      layer(
        'Lock',
        0.87,
        0,
        noise(1910, 0.804, 0.122),
        event('wood', 174, 0.81, 0.19, 1, { endHz: 92 }),
        event('metal', 578, 0.837, 0.163, 0.83, { decay: 4.4 })
      ),
    ]
  ),
];

/** Expose only the immutable menu data. The factory returns a separate editable copy. */
export const SFX_PRESETS: readonly SfxPreset[] = Object.freeze(
  patches.map(({ id, name, category, description, duration, loop }) =>
    Object.freeze({ id, name, category, description, duration, loop })
  )
);

export function presetRecipe(presetId: string, seed: number): SfxRecipe {
  const preset = patches.find((p) => p.id === presetId);
  if (!preset) throw new Error('Unknown sound effect preset');
  const { duration, attack, release, brightness, variation, loop, layers } = preset;
  return { version: 1, presetId, seed, pitch: 0, duration, attack, release, brightness, variation, loop, layers };
}
