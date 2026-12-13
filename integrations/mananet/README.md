# ManaNet soundboard

Open this folder as a separate project in Godot 4.6.2. Wait for import and press F6 on Soundboard.tscn or F5. Click a sound or use Tab and Enter. The meters sample the Godot audio bus. The project needs no account.

The ManaNet profile maps 15 events to individual Ogg files under `res://assets/sfx/`. Review atlas-library.json and the recipe files. Compare levels in a copy of your game and keep backups of any assets you replace. Only the reviewed .ogg files under assets/sfx belong at these paths. Keep this test project and its .godot directory separate from the game.

For a local check, use a trusted Godot console executable from this folder. Run the first command through completion. Inspect the final JSON line of the second run for all 15 events and nonzero measured samples.

```powershell
godot --headless --path . --import
godot --display-driver headless --audio-driver WASAPI --path . -- --verify
```

The second command targets the Windows mixer. The standalone test cannot establish which events a particular ManaNet build actually calls, the game's final bus levels, or whether a particular use is licensed. The MIT license here covers the example code. The exported sources have their own usage records.
