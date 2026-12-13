# Extending profiles and patches

## New styles

Add a StyleProfile to `src/engine/profiles/styles.ts`, using the exported type in `profiles/types.ts`, then run `validateStyleProfile(profile)` and the matrix. IDs are unique kebab-case strings. Define tempo range/default; meters; preferred forms; weighted scales; lead/counter/pad/bass ranges; contour, step/leap and rhythm preferences; progression templates and cadences; bass archetypes; accompaniment vocabulary; drum patterns; articulation; density; instruments; and mood compatibility weights.

Use an existing profile as a complete starting point. Change musical rhythm, harmonic motion, phrase length and texture before tuning patches. The same shared pipeline should produce the new style; add a reusable accompaniment/bass pattern only if the existing vocabulary cannot express a concrete musical idea. Scale and instrument IDs must exist. Drum positions are zero-based sixteenth-step indices, adapted to meter by the rhythm generator. Progression degrees are one-based; borrowed chord roots use explicit pitch classes.

The optional `melodic.phraseDesign` selects `period` or `sentence`. Use four-bar periods or eight-bar sentences with two-bar source cells. The period preserves its opening and develops the answering tail; the sentence repeats a statement, then sequences shorter fragments. `harmonic.phraseCadences` enables a bar-four dominant and bar-seven/eight dominant–tonic closure, keeps the configured harmonic rhythm, and preserves A/A′ harmonic identity. Leave both absent to retain the classic generator. The new profiles in `profiles/reference-styles.ts` demonstrate these reusable options; no profile gets its own composer.

Battle-oriented profiles can additionally set `arrangement.battleMotion` to `pursuit` or `siege`, with sentence phrasing and one-bar harmonic rhythm. In battle/boss scenes this enables hook grammar, a shared eighth-note motor, planned textural withdrawal, phrase dynamics, battle mix weights and suspended-dominant turnarounds. The siege option uses a flat-second color before the dominant. Other scenes retain ordinary generation. These options are validated; see `composition/battle.ts` and `profiles/reference-styles.ts`.

Version 1.4's battle hooks use repeated anchors and narrow descending answers. Climaxes develop by a scale step instead of an automatic octave lift. Set `register.harmony` to an optional inclusive MIDI range for accompaniment, including structural doublings. It must contain at least twelve chromatic pitches (`hi - lo >= 11`) so octave voicing can preserve every chord pitch class. Omit it for the previous default voicings. This does not transpose exported/imported project notes; it affects new generation. Lead, counter and harmony ranges should be planned together: lowering the bass alone does not lower the perceived foreground.

When octave fitting puts two accompaniment voices on the same pitch at the same tick, the generator keeps one note with the longer gate and stronger accent. This applies to block chords, pads and structural doublings as well as the battle motor, avoiding ambiguous repeated note-ons in MIDI.

## New moods

Add a MoodProfile in `profiles/moods.ts`. Define weighted modes, tempo multiplier range, density and register shifts, dissonance, harmonic pacing and surprise, phrase length, dynamics, articulation and emotional development. Test against every style. Keep combinations possible; compatibility weights shape random selection without forbidding explicit choices. A mood resolves once per composition.

## New instruments

Add metadata to `profiles/instruments.ts` and a matching builder in `audio/instruments.ts`. A builder accepts BaseAudioContext, destination and tempo and returns a VoiceFn taking absolute audio time, MIDI pitch, velocity, duration and articulation. Use the shared voice bank and disposal contract; never read wall-clock time for musical scheduling. Schedule envelopes relative to the supplied audio time and release tails after the note gate. Update instrument ranges, MIDI program hints and palette mappings as appropriate. Render early and late scheduled notes in the browser patch test so offline scheduling cannot silently erase the start of a piece.

Patches use original synthesis. Approximate parameters: brass saw/square with 50ms attack and lowpass swell; horn rounded sine/triangle with 140ms attack; pulse square stack with 4ms attack; triangle lead with 12ms attack; piano fundamental/octave/fifth with 3ms hammer; FM electric piano with 5ms attack; music box inharmonic partials 1:3.98:9.2; bass filtered pluck; strings detuned saws with 450ms attack; warm pad 550ms attack; kick pitch-drop, noise snare/hats, toms/clap/bell; timpani low resonant pitched tone/noise with 4ms attack. Short notes compress envelope stages to fit. Actual constants in `audio/instruments.ts` are authoritative.

Voice polyphony is limited by overlap in audio time. Every patch returns disposal logic for stop/seek/reload. Stereo pan, effects sends and fixed input headroom are shared by realtime and offline graphs. Keep peaks below full scale without flattening phrase dynamics.

Version 1.2 adds Concert Brass (6ms attack, velocity-dependent lowpass brightness, 90ms release), Bowed Ostinato (8ms attack, detuned saw/triangle, 80ms release), Picked Bass (3ms attack, 2600→450Hz filter pluck, 70ms release), and Festival Reed (14ms attack, triangle/square/sine, 120ms release). These are synthesized approximations, not sampled acoustic instruments.

Version 1.3 adds Battle Brass (8ms attack, .86 sustain, 55ms release; two detuned saws and a quiet octave square, velocity-responsive lowpass), Battle Strings (4ms attack, .62 sustain, 45ms release; detuned saws and triangle), and Battle Percussion (stronger 180→46Hz kick transient, 2400Hz noise snare and 168Hz body). They use the existing voice bank and shared live/offline renderer. Original patches are unchanged.

Version 1.4 adds Low Brass (triangle .48, saw .34 and a -4-cent saw .14; no upper octave; attack 10ms, decay 85ms, sustain .82, release 65ms; lowpass `1400 + velocity*8` → `650 + velocity*4` Hz in 80ms) and Cello Motor (±4-cent saws .3 each, triangle .3; attack 7ms, decay 75ms, sustain .58, release 50ms; 2100→950Hz lowpass in 55ms). Both are original synthetic approximations, not acoustic samples. The 1.3 patches remain unchanged so archived comparisons can still render from their saved scores.
