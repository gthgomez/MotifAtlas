# Motif Atlas 2.0 architecture

The studio and the engine share one score format. The [studio guide](studio-guide.md) describes the controls and the [engine guide](usage.md) covers embedding.

## Musical time and identity

`src/engine` owns a 480 ticks-per-quarter-note score. A note has an integer onset, duration, pitch, velocity and articulation. Sections, harmony and loops share this clock. Convert once at a real boundary such as MIDI serialization or an audio frame. Keep the exclusive end tick. The UI and export code use the same score.

The composer resolves the musical direction, plans a form and harmonic rhythm, develops a primary motif and an answer, and places parts against voice-led chords. Named random streams prevent a drum choice from also drawing a melody. Chord-tone repairs constrain downbeats and held tones. Interior passing notes may add tension. `scoring.ts` supplies scene behavior and endings. `arrangement/studio.ts` adds voicing, instrumentation and dynamics, including the rests and answering string lines in battle music. The recovered directions remain available.

When a high chord leaves no room to stack the next voices, `voiceLeadChord` chooses a nearby inversion with a root and at least three different pitch classes. It checks the actual MIDI bounds, including a range beginning between octave boundaries. Signature settings for the original five scenes and the approved Lantern Borough town arrangement retain their open voicings. Forest, menu, story, victory and defeat use full chords throughout, even if the chosen starting sound came from an earlier arrangement. The pitch and timing of prior exported scores never depend on regeneration.

- `cueSettings` chooses an editable game starting point. `composeCue` can inherit the primary cell of a saved theme. The melody adapts to the destination meter, register, key, chord changes and phrase ending. It can differ from the original statement.
- `editNote` changes the written events. `captureTheme` takes a one- or two-bar monophonic selection from the edited score, clips held notes at its boundaries and replaces the primary motif in a separate copy. A source label and deterministic ID distinguish this selection. That ID is for music relationships. Content integrity uses SHA-256.
- The studio chooses generated or captured motifs explicitly. Theme, source and overlay permission records remain attached to derivatives. Marking a document as cleared is a user assertion. Reseeding cannot restore an edited arrangement. Save its actual score and project backup.
- Fixed settings, theme, version and seed are the reproducibility boundary. File save times, project IDs and individual Web Audio samples can change. Exact release bytes need their own stored copy and hash.

## Audio graph and exports

`MusicPlayer` controls a lookahead transport over Web Audio. A virtual tick clock schedules past the loop boundary before the display wraps. Stop, pause, seek and hiding the page release or stop scheduled work. The selected instrument, solo, mute and track volume are baked into the score used for delivery. The monitor remains separate.

`audio/renderer.ts` schedules the same instruments in an offline context in short blocks. Full renders include releases. Each envelope clamps the end of the decay to the absolute note-off time. A rounded event landing just past note-off can otherwise put a gain step before its ramp. Loop renders warm the graph, repeat the selected body and preserve the rounded frame count of one cycle. A short continuation smooths the join without shortening the musical period. The audio editor offers a separate, deliberate time-shortening overlap for textures. Memory still grows with duration. Stem rendering and pack export have independent size limits.

MIDI uses a format-1 file with tempo, meter, key, markers, programs and controller data. The effective instrument determines routing. Unpitched kits use MIDI channel 10. Pitched tracks use separate channels. Additional kits or a sixteenth pitched track request an additional port. Test that behavior in the intended sequencer. WAV uses interleaved little-endian PCM16 with optional `smpl` loop bounds. Ogg Vorbis uses a lazy encoder. Keep the manifest for loop ranges.

`src/engine/sfx` renders deterministic pitched layers, noise and transients from editable recipes. The editor can mix a second saved sound into the source at a frame offset. It trims, removes DC when selected, applies fades, maps channels, resamples with a sinc filter, optionally overlaps loop ends and applies gain with peak protection. The source and processing steps stay separate. A recording remains addressable by its unaltered SHA-256.

RMS, sample peak, estimated true peak and integrated LUFS are separate measurements. The loudness calculation uses complete overlapping blocks. Do not infer loudness from the length of a transient. PCM16 silence, clipping, invalid channels or missing rights block delivery. Check encoded assets and the actual engine mix for overshoot.

## Project model

React views live in `src/studio`. The browser database `motif-atlas-studio` holds a project record and a small name index. A generation check and one IndexedDB transaction protect both records against stale writes and partial saves. Successful project opens replace all live drafts. Ordinary saves keep other open drafts. Separate flags track unsaved work across views. Older localStorage scores on an empty same-origin database migrate with pending rights and are retained at the original location.

A game contains a theme, an ordered asset collection with append-only revisions and a content-addressed set of source WAVs. A revision stores the score, recipe or recording reference plus processing, usage terms and optional mixed layer. A music source can pin its input range independently of output looping. Older v1 sources without `loopBody` use the prior edit setting. Some earlier development builds reject the added field. Do not downgrade a working profile without preserving a copy.

A full backup keeps the game and original recordings. A selection walks every revision and mix layer of the chosen assets and excludes unrelated sources and the game theme. The emergency draft route uses the same source traversal. Restore checks the envelope digest, each WAV hash and shape, metadata limits and all asset references before assigning a new project ID. Checksums detect damage. Anyone able to edit a file can recompute one.

## Game boundary

`AdaptiveSession` can change a live browser arrangement or swap cues at a planned boundary. Scheduling depends on the browser event loop. Runtime synthesis is a separate choice from game packs.

A game pack is pre-rendered from an eligible score with whole bars. Its bed, theme and drive layers share one rate, frame count and gain calculation. Gains are chosen against a common reference sum, including protection for subsets. The browser, Godot and Luau adapters keep the layers running together and change gains at musical boundaries. A pickup is a separate sound. The pack never applies an arbitrary post-render trim or overlay to only one layer.

`atlas-pack.json` and `atlas-library.json` include private production data. `atlas-runtime.json`, `atlas-effects.json` and `roblox/AtlasPack.json` limit client data to the appropriate playback contract. Never host a private authoring ZIP as a public folder. Refer to the READMEs under `integrations`. Test the actual target after import and compression.

## Local distribution

`scripts/windows` assembles the reviewed static build, a signed Node runtime, checksums, notices and the user guide. The per-user installer verifies a supplied ZIP hash and refuses occupied destinations. The launcher checks its payload and binds only to loopback. It serves an allowlist of studio files. Probes check the program identity within response size and time limits. The launcher is local software and the complete archive is not code-signed. The expected ZIP hash must come from a trusted record.

The [engine package](engine-package.md) builds separately, including declarations and a license inventory. No project database, React application, owner recordings, reference tracks, external model or production game is required in a consumer.
