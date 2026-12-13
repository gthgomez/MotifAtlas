# Echo Crossing

Walk from a grove through a mountain pass to an open arena. Collect three lights on the way. Listen for the percussion to come forward as you approach the arena, then switch to night and watch the drive meter fall. The score keeps its place through each change.

## Open the game on Windows

1. Extract the complete adaptive game ZIP into a new folder. The project needs `project.godot`, `Main.tscn`, `main.gd`, `atlas-runtime.json`, `bed.wav`, `theme.wav`, `drive.wav` and `event.wav` together at the root. This source template alone contains no recordings.
2. For a distributable build, copy only the eight files above and LICENSE.txt to a clean project. The cue title is visible in the demo. Keep the source archive, atlas-pack.json, asset notes and recipes private. Review the title and redistribution rights first.
3. Open Godot 4.6.2, select **Import**, choose `project.godot` and press **F5**. You can also run the console executable from the unpacked folder. Substitute its actual path if it is outside PATH.
4. Use **A / D**, the left and right arrows or a click on the trail to walk. The four buttons also accept Tab and Enter.

| Key | Action |
| --- | --- |
| 1, 2, 3 | Walk to the grove, pass or arena. Each destination returns to daylight. |
| 4 | Toggle night at the current location. The night mix overrides the terrain until you leave night. |
| P | Pause or resume movement and sound together. Selecting a destination resumes play. |
| R | Return home and restore all three lights. The music keeps its place. |

```powershell
Godot_v4.6.2-stable_win64_console.exe --path .
```

## Replay the acceptance check

Run this from the same folder, without changing the project.

```powershell
Godot_v4.6.2-stable_win64_console.exe --headless --path . -- --verify
if ($LASTEXITCODE -ne 0) { throw "Echo Crossing verification failed" }
```

Require a JSON result line with `format` equal to `motif-atlas-verification`, `ok` true and an exit code of zero. Treat missing output, script errors, timeouts or an unsuccessful exit as failure. The playback deadline is 24 seconds for ordinary tempos. The harness starts eight seconds before the end of loops longer than 18 seconds. It reports the initial offset.

The walker visits all three locations, enters night, returns home and leaves night. The check reads actual stem gains and measures finite, active PCM on separate music and pickup buses. It checks three pickup events, a playback wrap, four beat transitions, conservative peak headroom, capture drop counts and rejected inputs. Invalid loop length, gain, duplicate filename, checksum and truncated WAV controls run in memory. To check a damaged installation separately, use a disposable copy with a changed byte in `drive.wav`. The result should identify the hash failure before playback.

Godot's [headless option](https://docs.godotengine.org/en/4.6/tutorials/editor/command_line_tutorial.html) selects the Dummy driver. [AudioEffectCapture](https://docs.godotengine.org/en/4.6/classes/class_audioeffectcapture.html) reports the bus signal. Audition the game with normal audio output to judge transitions, repeated listening, balance and speaker behavior. The display uses a smoothed short-window RMS measurement in dBFS.

## Use the score in a game

This example adapts pre-rendered stems. Composition and synthesis happen in Motif Atlas before export. The [synchronized player](https://docs.godotengine.org/en/4.6/classes/class_audiostreamsynchronized.html) starts all three stems together. The script queues changes for the next beat of the mixer's playback position and interpolates linear gains over at most 190 ms. Changes occur on the first game update observing that beat. The report records the resulting scheduling delay. Individual gain ramps have game-frame resolution.

The three files have matching stereo PCM16 samples at 44.1 kHz. The manifest stores `[0, endExclusive)` in frames. The trailing WAV `smpl` chunk stores an inclusive final frame. The [Godot 4.6.2 WAV mixer](https://github.com/godotengine/godot/blob/4.6.2-stable/scene/resources/audio_stream_wav.cpp#L286-L321) reads through the end index and wraps by the difference between indices. The script adds one copy of frame zero in memory at the exclusive endpoint and uses that as its runtime end index. Recheck the boundary when changing engine versions.

The demo validates byte counts, SHA-256, PCM shape and loop metadata before assigning [AudioStreamWAV](https://docs.godotengine.org/en/4.6/classes/class_audiostreamwav.html) data. Only the four fixed audio paths are read. Digests catch accidental changes relative to the supplied manifest. They cannot establish authorship or authenticate a replacement bundle. Keep the original export and review its rights records before distribution.

Run this example from loose files. An exported Godot application must retain the raw WAVs and JSON, for example by marking WAVs **Keep File** and including JSON in the export filter. Alternatively, adapt the loader for imported resources and review their [compression and trimming settings](https://docs.godotengine.org/en/4.6/classes/class_resourceimporterwav.html). PCM stems use about 30.3 MiB per minute across three stereo layers, plus the mixer and temporary loading buffers. Test long arrangements against the target device budget.
