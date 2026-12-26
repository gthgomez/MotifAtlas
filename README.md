# Motif Atlas

Compose a soundtrack, design a family of effects and test how a game moves between musical states. Motif Atlas runs in a browser and synthesizes sound locally. You can edit every note and keep the source project with the exported assets.

![The Motif Atlas studio with a five-part exploration score and individual track controls](docs/studio.png)

## Run the studio

Use Node.js 24.22.0 and npm 11 for the tested toolchain. From the project directory run

```sh
npm ci --ignore-scripts --no-fund --no-audit
npm run dev -- --host 127.0.0.1
```

Open the local address printed by Vite, normally [127.0.0.1:5173](http://127.0.0.1:5173/). Click **Play** to enable audio. Stop the development server with Ctrl+C. For a standalone Windows x64 build, follow the [packaging guide](docs/verification.md#windows-x64).

## Try a game soundtrack

1. Choose the folder in the top right, then **Open example project**. Glasswater includes 13 editable music cues and 26 effects. Compare *The Fern Canopy*, *Tribunal of Ash* and *A Letter Home*.
2. In **Music**, choose a starting point and seed. Select **Generate music**, then **Play**. Use **Variation** to compare takes. Select a note to change pitch or timing. Use **Save to library** to keep the result.
3. Pick **Set as theme** or capture one or two bars you edited. Enable **Use game theme** for another scene. In **Library**, **Generate soundtrack** creates ten related cues.
4. In **Sound FX**, design a sound and save four related takes. In **Editor**, trim, fade, mix or resample a copy. You can return to an earlier version.
5. In **Playtest**, choose **Game with stems** and **Build game**. Collect lights in the browser game. Try keys 1–4 to hear the transitions. **Download offline game** saves a playable HTML file. The ZIP includes the engine templates and separate stems.

**Back up your work.** Libraries live in IndexedDB for one browser profile and origin. In **Library**, choose **Back up project** before clearing site data or changing ports, browsers or machines. Use **Restore a copy** to open it elsewhere. Project backups can contain original recordings and private credits.

## Develop a longer piece

In **Music → Structure options**, choose **Journey** and generate 32–96 bars. Open **Composition workshop**, select a few bars and choose **Surprise me** or a specific revision. Listen to the original and alternate takes at matched levels. Keep the one you like or discard the comparison. The [workshop guide](docs/workshop.md) covers phrase locks, harmony, dynamics, listening notes and the engine API.

## Choose the right export

| Goal | Export |
| --- | --- |
| Preserve a finished performance | PCM16 WAV or Ogg Vorbis from the library |
| Reorchestrate in another sequencer | Multitrack MIDI with tempo, programs and markers |
| Keep editable note events | Native score JSON |
| Move a whole project, including revisions | Checksummed project backup |
| Change intensity during gameplay | Adaptive pack with three synchronized layers and a separate event sound |
| Generate notes or effects in your own code | [TypeScript engine](docs/engine-package.md) |

The browser can schedule live synthesis. The downloadable game uses pre-rendered layers. Export the pack first, then follow the [browser](integrations/browser/README.md), [Godot](integrations/godot/README.md) or [Roblox Studio](integrations/roblox/README.md) guide. The [ManaNet](integrations/mananet/README.md) and [Reliquary](integrations/reliquary/README.md) soundboards demonstrate named effect packs. No Roblox assets are uploaded by the studio.

## Build and test

```sh
npm test
npm run matrix
npm run build
npm run build:engine
npm run verify:engine
```

See [verification](docs/verification.md) for browser tests, independent audio checks, local packaging, the interactive game and a listening room you can generate from scratch.

[Studio guide](docs/studio-guide.md) · [Architecture](docs/architecture.md) · [Composition](docs/composition-system.md) · [Engine API](docs/usage.md) · [Style authoring](docs/style-guide.md)

## License and audio rights

The source is licensed under [MIT](LICENSE). Keep the applicable license notices when distributing software. The engine uses procedural synthesis and requires no sample bank, cloud account or model weights. Record the rights to each imported recording. Review generated material for resemblance and confirm platform permissions before shipping. Keep the exact master alongside its score and settings because browser renders can differ slightly.
