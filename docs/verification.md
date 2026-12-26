# Build and verify Motif Atlas

Run these commands from a fresh checkout. The application and the example packs build locally. Keep generated projects and any third-party recordings outside the repository.

## Source and browser checks

Use Node.js 24.22.0, npm 11 and a recent Edge or Chromium browser. An npm install requires access to the public registry or a populated cache. This example uses PowerShell 7.

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$run = Join-Path ([IO.Path]::GetTempPath()) ('atlas-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $run
npm.cmd ci --ignore-scripts --no-fund --no-audit
npm.cmd test
npm.cmd run matrix -- "$run/matrix.json"
npm.cmd run build
npm.cmd run build:engine
npm.cmd run verify:engine
npm.cmd run test:browser
```

On macOS or Linux, use `npm` instead of `npm.cmd`. Before the first browser test, install Playwright Chromium with `npx playwright install chromium`. On Windows the browser scripts default to Microsoft Edge. Set `PLAYWRIGHT_CHANNEL` to `chrome` to test an installed Chrome instead.

Leave `ATLAS_URL` unset for development checks. Playwright uses a dedicated context, one worker and loopback port 5178. The tests include editing, storage failures, export integrity, keyboard use, Web Audio, playback cancellation and game transitions. Several development tests start the audio context programmatically. Use the installed app checks below to exercise the normal user gesture policy.

The matrix checks each style and mood with three seeds. It compares note streams, independently parses MIDI and validates native score round trips. The fixed scores under `tests/fixtures` check compatibility with earlier versions. They contain synthesized project data only. The optional `npm run samples` and `npm run samples:audio` commands regenerate the separate development galleries in ignored directories.

## Exercise the composition workshop

Use the local development checks above with `npm.cmd run test:browser -- workshop.spec.ts` to focus on the new tools. Check that loopback port 5178 is free before launching. Playwright starts and stops its own server. The first test selects Journey, compares an excerpt, starts both previews, keeps a take, checks Undo and Redo, locks the passage and checks phone-width layout and accessibility. The second test decodes comparison WAVs and measures their loudness. Copy the workshop screenshot and browser report out of `test-results` before another run replaces them. For a listening check, follow [the workshop guide](workshop.md) and compare the full mix before and after a change.

## Generate a listening collection

```powershell
npm.cmd run showcase -- "$run/Glasswater"
```

The exporter opens an isolated browser on loopback port 5186 and runs Web Audio. It writes a project backup, separate music and effect collections, an adaptive game, two game-specific kits and a variation study. It verifies file receipts and expands the archives. To generate a subset, add the desired file names after the destination, for example `Music.zip Effects.zip`. Use a new output directory for another run.

The analysis scripts use an independent Python environment. An example with Python 3.10 on Windows follows. Set `$py` to the virtual environment's executable on your platform.

```powershell
python -m venv "$run/analysis"
$py = Join-Path $run 'analysis/Scripts/python.exe'
& $py -m pip install numpy==2.2.6 scipy==1.15.3 soundfile==0.14.0 pyloudnorm==0.2.0 mido==1.3.3
$env:OPENBLAS_NUM_THREADS = '1'
& $py -I scripts/audit-delivery.py "$run/Glasswater"
& $py -I scripts/score-report.py "$run/Glasswater" "$run/scores.json"
& $py -I scripts/audition-clips.py "$run/Glasswater" "$run/Listening"
node.exe scripts/verify-web-kits.mjs "$run/Glasswater" "$run/BrowserKit" "$run/Listening"
```

Open `Listening/Listen.html` with the adjacent audio folder in place. The five level-matched comparisons use the generated music. The 39 individual trials include both music and effects. Ask listeners to score the clips before revealing the labels. Listen through at least two loops and check timing in the target game. The six-second excerpts around loop joins are in `Listening/snippets`.

The independent checks cover WAV loop bounds, PCM and Ogg decoding, MIDI routing and note timing, level estimates, clipping, seam changes and variation across takes. They include a deliberately broken loop. A clean report cannot rule out audible fatigue, poor fit or unintended musical resemblance.

## Windows x64

Use the official Windows x64 Node.js 24.22.0 executable. The packager verifies the runtime hash and retrieves two pinned license texts. You can pass a previously verified build's `notices` directory as the second argument for offline packaging. Start from the studio build above.

```powershell
npm.cmd run package:windows -- "$run/Studio"
& "$run/Studio/Motif Atlas.cmd" --check
```

Open `Studio/Motif Atlas.cmd` or extract the complete `Studio.zip` into a new folder and launch it there. The launcher verifies files and serves the program on `http://127.0.0.1:46127/`. The studio database is tied to that origin. Closing all tabs lets the server exit after twenty minutes of inactivity. Back up projects before changing profiles.

For an optional per-user install, compare the ZIP and installer to a trusted build record before running the script. Supply the expected ZIP digest independently. The installer refuses occupied destinations and shortcuts.

```powershell
$expected = Read-Host 'Expected SHA-256 of the verified ZIP'
& ./scripts/windows/Install-MotifAtlas.ps1 -Archive "$run/Studio.zip" -ExpectedSha256 $expected
```

To check the portable copy, use a free port 46127 and launch only your own build with `--no-open`. The following commands expect that instance to remain running. Close its test browser tabs and stop only the instance you started. Keep other local sessions intact.

```powershell
& "$run/Studio/Motif Atlas.cmd" --no-open
npm.cmd run verify:windows -- "$run/Studio"
$env:ATLAS_URL = 'http://127.0.0.1:46127'
try {
  npm.cmd run test:browser -- journey.spec.ts access.spec.ts
} finally {
  Remove-Item Env:ATLAS_URL
}
node.exe scripts/windows/verify-game.mjs "$run/Studio" "$run/Game" "$run/Glasswater/Glasswater.atlas.json"
& "$run/Studio/Motif Atlas.cmd" --stop
```

For a persistence check run `node scripts/windows/exercise.mjs first <program> <new-test-directory>`, stop that instance, restart it and use `reopen` with the same test directory. This creates a dedicated browser profile. Protect the saved evidence like any other project backup.

## Engine package

Build the engine first. The local npm package takes the license inventory from the verified Windows build. In the staging directory, the offline install needs the dependency cache used for the original install. The resulting tarball bundles the dependency needed for declarations.

```powershell
node.exe scripts/prepare-engine.mjs "$run/Studio" "$run/Engine"
Push-Location "$run/Engine"
try {
  npm.cmd ci --offline --ignore-scripts --no-fund --no-audit
  npm.cmd pack --ignore-scripts --offline
} finally {
  Pop-Location
}
```

Test the tarball from a separate project using [the engine guide](engine-package.md). Compile [the consumer example](../examples/sdk/consume.mts) using strict TypeScript with NodeNext module resolution. Run its output from the consumer project with no dependency on this checkout.

## Game integration

- [Browser playback](../integrations/browser/README.md) uses synchronized layers, a scheduled gain change and a separate event sound. Listen across state changes without resetting the transport.
- [Godot](../integrations/godot/README.md) includes a test scene and a bus capture check. Import a copy of the extracted game. A dummy driver cannot establish physical playback.
- [Roblox Studio](../integrations/roblox/README.md) has a local audition path and a separate workflow for owned audio IDs. For a standalone check run `node scripts/verify-luau.mjs <extracted-adaptive-folder> <new-test-directory> <luau-tools-directory>`. The Luau test uses doubles. Verify Studio playback, permissions, moderation and transcoding separately.
- The [Godot effects](../integrations/mananet/README.md) and [browser effects](../integrations/reliquary/README.md) adapters use named sound mappings. Verify the target game's mix and voice limits before integrating them.
