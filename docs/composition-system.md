# Composition system

## Identity and development

A primary two-bar motif is generated from a weighted rhythm vocabulary and scale-index contour. Repeated tones, steps and bounded leaps give each cell an identity. A second motif supplies contrast. Section and phrase roles choose restatement, answer, rhythmic change, register movement, sequence, fragment, inversion, expansion, augmentation and ornament operations. Transformations are recorded as provenance labels on note events.

Four forms are supported: A–A′–B–A, A–B–A–C, Intro–A–B–A′, and A–B–C–B. The default is 32 bars; 8–64 bars are supported, rounded to multiples of four. Section lengths tile the requested length. Phrase lengths fit their sections. An introductory section can play once before the loop region.

Harmony draws from multiple weighted progression templates per style. Mood and energy change harmonic pacing and color. Borrowed chords and seventh/ninth extensions provide controlled tension. Chord voicings minimize travel from previous voices. Melody, bass and accompaniment read the same timeline. Cadential phrase endings create answers; bass uses root/fifth, walking, arpeggio, repeated, syncopated, sustained or ostinato patterns, independent of melody notes.

Accompaniment chooses pad, arpeggio, stabs, block chords or ostinato patterns. Counters leave room for the lead; density and section intensity shape activity. Drum patterns adapt to 3/4 or 4/4, with section-aware fills and restrained loop endings. Note gates stay within composition and loop boundaries. Same-pitch retriggers end the previous gate to avoid ambiguous MIDI voices.

## Reproduction and variation

Named RNG streams are recorded under `meta.resolved.seeds`. A palette swap changes instrumentation only. A related variation preserves meter, key, form and tempo and probabilistically inherits motifs and the harmonic skeleton according to strength. It requires its source composition to reproduce fully; save the variation as JSON rather than assuming its new seed alone includes inherited material.

Metadata timestamps are wall-clock observations, not part of symbolic determinism. The same seed and parameters under the same engine version reproduce tracks, harmony, sections, loops and motifs. Algorithm changes between engine versions may change regeneration; native project files retain the already-generated material.

## Quality review

Engine 1.1.0 coordinates every accompaniment/bass attack with active harmony, preserves quarter-note spacing across 3/4 and 4/4, and uses half/whole/two-bar harmonic pulses. Pentatonic/blues melodies use parent-key harmony. Mood influences contour weighting, phrase dynamics, section energy and instrument choice within each style's families. The generation variation control changes motif development; intensity changes section activity. Written note-offs are not lengthened by expressive synthesis articulation.

Run the [generation matrix and audio checks](verification.md) before auditioning a new arrangement. Compare the melody alone, the full score and the transition through the loop.

Metrics describe pitch/interval distribution, motif reuse, onset independence, density, register, harmonic color and section activity. They are diagnostics, not a substitute for musical judgment. The matrix includes every style–mood pair with multiple seeds and exports. Representative samples should be auditioned for phrase direction, motif identity, chord clashes, balance and loop seams before being chosen for a game soundtrack.
