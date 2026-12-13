# Glasswater Pass

Walk around an alpine lake and collect seven lights. The game keeps the same score playing and changes its arrangement as you move between four regions. Explore favors melody. Danger brings forward rhythm. Combat combines all three stems. Night fades the drive stem to zero.

## Try a score without a server

In the studio, choose **Playtest**, **Game with stems**, **Build game** and **Download offline game**. Open the HTML in Edge or Chrome and choose **Start game**. It runs this same game module and checks the four embedded WAVs. The file includes the cue title, audio, runtime settings and software license. Keep clearance and credit records with your private project. Use the ZIP layout below for integration or for more than 48 MiB of raw game audio.

## Play the exported game

Extract the adaptive game ZIP into a private working folder. For playback, copy only the browser folder, the four audio files named below, the public runtime settings and LICENSE.txt into a separate preview folder. The original ZIP, atlas-pack.json, editing recipes and native score contain private production records. Inspect the cue title before sharing any runtime settings. Keep the `browser` folder one level below `atlas-runtime.json`, `bed.wav`, `theme.wav`, `drive.wav` and `event.wav`. Start a local server from the **preview folder**. Point it only at a folder whose contents you intend to make available to local processes.

```powershell
python -m http.server 8765 --bind 127.0.0.1
```

Open [Glasswater Pass on localhost](http://127.0.0.1:8765/browser/) in a current desktop browser. Use **Start game** to authorize sound and verify the files. The page needs an HTTP origin for module loading and a secure context such as localhost for Web Crypto. Double-clicking the HTML file may prevent the game from loading. Press Ctrl+C in the server terminal when finished.

- Focus the trail and hold the left or right arrow. You can also tap the path or use the on-screen arrows. Crossing a light plays a separate pickup sound.
- The region buttons and keys **1–4** jump to checkpoints. A jump collects only the destination light. The badge shows a pending region until its beat arrives. Changing your mind before that beat replaces the request.
- Listen through two loops, try all four mixes and check the Bed, Theme and Drive meters. Press **Stop** to release audio. Starting again resets the trail. Hiding the page or interrupting audio also stops playback.

## Embed in another browser game

Import `game.css` once. A host can supply the parsed manifest and a filename-to-Uint8Array map directly. This mode makes no file requests.

```js
import { mountGame } from './atlas.js';
const game = mountGame(document.querySelector('#trail'), { manifest, files });
// Invoke this from your scene's cleanup handler.
const leaveTrail = () => game.destroy();
```

The game accepts the studio's fixed stereo PCM16 WAV layout. It checks file sizes, SHA-256, the sample rate, loop metadata, gain bounds, tempo and meter before starting. Missing or changed files require a complete fresh export. Check the source and rights separately. An editable manifest cannot authenticate who made the pack.

Web Audio starts all three pre-rendered stems at one scheduled time. A region change schedules gain automation on a beat with a small scheduling margin. The gain ramp lasts up to 190 ms. The progress indicator follows the audio clock. It does not report device latency or listener preference.

## Inspect a running session

Read the following attributes on the host's `.atlas-game` element. The animation frame updates active values.

| Attributes | Interpretation |
| --- | --- |
| `data-phase`, `data-error` | Ready, loading, running, stopped or error in lowercase, with a failure message where applicable. |
| `data-state`, `data-queued` | Committed mix and the next requested mix. A committed change can still be fading. |
| `data-beat`, `data-last-transition-beat`, `data-transitions` | Zero-based audio beat, most recent scheduled transition beat and committed change count. |
| `data-loop-seconds`, `data-position`, `data-wraps` | Loop duration, cursor in seconds and completed cycles calculated from the Web Audio clock. |
| `data-bed`, `data-theme`, `data-drive` | Current gain parameters before the shared output trim. |
| `data-signal`, `data-max-rms`, `data-pickup-signal` | Current music RMS, highest observed music RMS and highest observed pickup RMS from analyser snapshots. |
| `data-x`, `data-pickups` | Fractional horizontal position across the entire trail and number of lights collected. |

A useful negative check is to serve a disposable pack copy with a single changed byte in a WAV. Starting it should report an error before any music starts. To check scheduling, request a region and then return to the previous one before its queued beat. No extra transition should commit.
