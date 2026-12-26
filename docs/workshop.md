# Journey and the Composition workshop

For a first listen, choose **Music → Structure options → Form → Journey**, a seed and a length from 32 to 96 bars. Press **Generate music**. Try Clockwork Waltz in 3/4 at 90 BPM. For a slower piece, try 80 bars in 4/4 at 72 BPM. The full score plays once by default. Turning on the loop also changes WAV export to the loop region.

## Keep a phrase and try other directions

1. Open **Composition workshop** above the piano roll. Pick a section on the map to seek there. Use **From bar** and **Through bar** for a smaller selection. Both ends count.
2. Choose the lead in **Part to edit or lock** and press **Lock passage**. Switch back to **All eligible parts**. Use the entrances and exits view to see which parts are playing or to undo a lock.
3. Choose **Surprise me** or a specific revision and press **Compare takes**. Listen to the original and up to three alternatives. **Keep** applies one to the current score. **Keep original** discards the previews. The piano roll's Undo and Redo controls include workshop edits.
4. Choose a chord to select its bar. A chord change replaces the harmony for the whole selected range, including any split beats. It revoices unlocked backing notes and retains both melodic lines. Listen for tensions against the new harmony. Unmute the backing before reharmonizing.
5. For a fade or swell, choose **Draw a dynamic curve**. Start, middle and end control the velocity multiplier at note attacks. Sustained notes already sounding keep their original envelope. Select a row under **Entrances and exits** to rest that part for the chosen bars.
6. Save a library version or export JSON. These preserve the written notes, the last 100 workshop decisions and up to 64 locks. Save separate versions for future comparisons. The live undo stack is local to the current editing session.

Comparisons accept 1–16 bars at a time. A lock applies to workshop edits on one part or all parts. Direct piano roll edits remain available. A whole-score variation or generation starts another take. Notes that cross a selection or lock boundary are left in place. Muted or solo-excluded parts are skipped. A lock on all parts also protects the chord timeline.

## How the music develops

Journey shares Concert's eight section roles. A seeded plan assigns unequal section lengths when space permits, moves through two other key areas and delays the return with an interrupted cadence. The harmony includes borrowed chords, chromatic mediants, secondary dominants and half-bar changes. The first melody is answered in a second register. The climb can introduce a delayed line moving against the soloist. A compressed return changes the second half of the call. The last two bars retain special victory and defeat endings.

**Expressive phrasing** adds a shared pulse and instrument-specific timing to Journey. Downbeats at chord changes stay anchored, with upper notes of keyboard and harp chords allowed to roll forward. The timing and velocity changes travel in MIDI. The procedural sound changes, including wind articulation, bowed attacks, piano resonance and alternating drum strokes, are heard in the browser and WAV render. Earlier projects retain their note events but may sound different on a new render. Keep the original WAV to preserve an exact performance.

## Reading the listening notes

The workshop reports the start of the section with the highest written activity. Its contour percentage compares the signs of consecutive pitch changes in the first two lead bars of the theme and return. It counts matches in order and divides by the longer interval count. An inverted reply may intentionally score low. The critic also checks adjacent two- and four-bar statements for at least four matching attacks and 80% shared onset and pitch positions on a sixteenth-note grid. Other prompts cover repeated rhythms, constant density, a crowded peak and open endings.

**Compare takes** renders the active mix at 22,050 Hz before limiting, with up to one neighboring bar on either side. Held notes entering that excerpt start again. A short fade softens the end. The previews share a measured loudness target of at most −20 LUFS with 2 dB of peak headroom. Silent or unmeasurable excerpts are marked separately. **Fewer prompts** means a render reduced audio warnings, or reduced overlapping writing prompts with the same audio warning types. The artist still picks the take. Check the full export for transitions, release tails and the final balance. Multi-stem rendering retains its 220 MiB memory limit. For long cues export a full mix or choose a shorter loop.

## Engine example

```ts
import { artisticReview, comparePassages, composeCue, cueSettings, proposePassages,
  togglePassageLock } from '@motif-atlas/engine'

const score = composeCue({ ...cueSettings('story', 581713), form: 'journey', bars: 80 })
const range = { first: 9, last: 12 }
const lead = score.tracks.find(t => t.role === 'lead')!
const fixed = togglePassageLock(score, { ...range, trackId: lead.id })
const change = { ...range, idea: 'surprise' as const, seed: 1123 }
const candidates = proposePassages(fixed, change)
const notes = candidates.map(candidate => artisticReview(candidate).notes)

// In a browser with OfflineAudioContext
const session = await comparePassages(fixed, change)
const original = session.takes[0]!.wav
const alternative = session.takes[1]!.score
```

A seed repeats the choices with the same source score and engine version. An edited composition can contain a captured theme, manual notes, mix changes and an inherited harmonic plan. Keep its native project to reproduce the whole piece.
