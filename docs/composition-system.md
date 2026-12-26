# Composition system

## Identity and development

A primary two-bar motif is generated from a weighted rhythm vocabulary and scale-index contour. Repeated tones, steps and bounded leaps give each cell an identity. A second motif supplies contrast. Section and phrase roles choose restatement, answer, rhythmic change, register movement, sequence, fragment, inversion, expansion, augmentation and ornament operations. Transformations are recorded as provenance labels on note events.

The four short forms are A–A′–B–A, A–B–A–C, Intro–A–B–A′, and A–B–C–B. The default is 32 bars; 8–64 bars are supported, rounded to multiples of four. Section lengths tile the requested length. Phrase lengths fit their sections. An introductory section can play once before the loop region. The two longer forms are Concert (32–64 bars) and [Journey](workshop.md) (32–96 bars).

Harmony draws from multiple weighted progression templates per style. Mood and energy change harmonic pacing and color. Borrowed chords and seventh/ninth extensions provide controlled tension. Chord voicings minimize travel from previous voices. Melody, bass and accompaniment read the same timeline. Cadential phrase endings create answers; bass uses root/fifth, walking, arpeggio, repeated, syncopated, sustained or ostinato patterns, independent of melody notes.

Accompaniment chooses pad, arpeggio, stabs, block chords or ostinato patterns. Counters leave room for the lead; density and section intensity shape activity. Drum patterns adapt to 3/4 or 4/4, with section-aware fills and restrained loop endings. Note gates stay within composition and loop boundaries. Same-pitch retriggers end the previous gate to avoid ambiguous MIDI voices.

## Reproduction and variation

Named RNG streams are recorded under `meta.resolved.seeds`. A palette swap changes instrumentation only. A related variation preserves meter, key, form and tempo and probabilistically inherits motifs and the harmonic skeleton according to strength. It requires its source composition to reproduce fully; save the variation as JSON rather than assuming its new seed alone includes inherited material.

Metadata timestamps are wall-clock observations, not part of symbolic determinism. The same seed and parameters under the same engine version reproduce tracks, harmony, sections, loops and motifs. Algorithm changes between engine versions may change regeneration; native project files retain the already-generated material.

## Musical arcs

Choose a starting point first. Under **Music → Musical arc**, choose an arrangement and press **Generate music**. Compare takes by keeping the seed, scene, meter and variation amount fixed. **Scene default** preserves existing generation. **Variation** inherits the arc of the active score, just as it inherits its meter.

- **Build to a strong return** (`arc: 'surge'`) thins the section before the theme comes back, leaves a beat free and emphasizes the return. In A–B–A–C the last C is a quieter coda.
- **Rise and settle** (`arc: 'resolve'`) swells toward the middle, leaves two beats before the last section and withdraws drums, counter and pad there.

Both arcs delay backing chords slightly while preserving note-offs. Lead phrasing uses dynamics, articulation and shorter releases. With Variation above zero, the returning theme reflects a fragment of the opening phrase into nearby chord tones. A–B–C–B uses B as its theme. Victory and defeat keep their written two-bar endings. The rests stop written notes. Reverb and release tails can still be audible.

For a comparison, try Clockwork Waltz, Melancholic, Story, seed 7291, 24 bars, intensity 54%, complexity 55% and variation 48%. Listen for the answer in the second half of A′ and the space before bar 19. Save the native score to keep the exact notes.

## Score review

Expand **Score review** above the piano roll to inspect the current mix. The engine also exposes `reviewScore(score)`. For each section it sums the duration of each note inside that section, weighted by track volume and MIDI velocity divided by 127, then divides by section duration. Held chords can push activity above one. Muted tracks contribute nothing. This describes the written arrangement and cannot predict perceived loudness.

Suggestions flag nearly literal returns (at least 90% shared lead onsets, pitches and gates), similar activity across sections, a weak surge, close overlapping voices on the same instrument and non-tonic lead endings in victory or defeat. Deliberate doubling, steady loops and open endings can all work. Audition the passage before editing.

## Quality review

Engine 1.1.0 coordinates every accompaniment/bass attack with active harmony, preserves quarter-note spacing across 3/4 and 4/4, and uses half/whole/two-bar harmonic pulses. Pentatonic/blues melodies use parent-key harmony. Mood influences contour weighting, phrase dynamics, section energy and instrument choice within each style's families. The generation variation control changes motif development; intensity changes section activity. Written note-offs are not lengthened by expressive synthesis articulation.

Run the [generation matrix and audio checks](verification.md) before auditioning a new arrangement. Compare the melody alone, the full score and the transition through the loop.

Metrics describe pitch/interval distribution, motif reuse, onset independence, density, register, harmonic color and section activity. They are diagnostics, not a substitute for musical judgment. The matrix includes every style–mood pair with multiple seeds and exports. Representative samples should be auditioned for phrase direction, motif identity, chord clashes, balance and loop seams before being chosen for a game soundtrack.

## A longer performance

In Music, open **Structure options**, select **Concert** and generate 32–64 bars. At 80 BPM in 4/4, 64 bars take 3 minutes and 12 seconds before the release tail. Playback and WAV export start with looping off for a new Concert. The loop control still lets you audition the game loop separately.

Try the same seed twice, once with **Expressive phrasing** turned off. The phrasing pass moves attacks and releases together inside a chord, keeps the chord, section and loop boundaries fixed, shapes dynamics over two bars and leaves room for breaths and bow changes. These changes travel in the notes, including in MIDI. The Web Audio instruments add breath, friction and evolving tone during playback. External MIDI instruments supply their own sound. Existing saved notes are preserved, though the flute, bowed ensemble, horns and electric piano can sound different when rendered again.

The engine accepts `form: 'concert'` and `expressive: true | false`. Phrasing defaults on for Concert and off elsewhere. Other forms remain available for short cues. The Concert plan treats the opening key as major or minor for its cadences. It moves to the dominant major or relative major, then delays the return with a deceptive cadence and a suspension. The second voice takes the opening call, plays the departure and answers the reprise. A victory or defeat cue keeps its own ending. A forced sound palette can give both players the same sound.

### Check what came through the mix

**Score review** looks at written notes, including repeated pitches, long gates and persistent snare hits. Choose **Analyze rendered audio** for a separate offline Web Audio pass. Use the time buttons to compare the full mix with the melody alone. Repeat the check after changing a part.

- `reviewAudio(score)` renders the full score in the browser at 22,050 Hz before limiting. It excludes the release tail.
- `analyzeStems(score, mix, theme?)` also works in Node with PCM from `renderStems`. Use the additive mix and the theme at the same gain and start time, with matching channels and a sample rate of at least 20 kHz. Omitting the theme skips the masking check.
- Each prompt points to the start of the longest qualifying passage of its kind. Masking estimates where the backing covers most of the theme’s energy in the same bands and ear. Sharpness checks for concentrated upper midrange energy. Both require at least one second. The fatigue prompt looks for twelve seconds with little level relief relative to the louder parts of that performance.

A sustained climax can trigger a prompt intentionally. The theme group includes both melody players, so this check cannot isolate conflicts between those two voices. Listen to transitions, the stereo image and the exported master before deciding what to change.
