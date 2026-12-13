# Reliquary event sampler

Extract the ZIP into a private working folder. Create a separate preview folder with only `index.html`, `soundboard.js`, `effects.js`, `atlas-effects.json`, `LICENSE.txt` and the `audio` folder. Keep recipes and the full receipt outside the preview. From the preview folder run `python -m http.server 8766 --bind 127.0.0.1`. Open [the sampler](http://127.0.0.1:8766/) and select **Enable sound**. Stop the server with Ctrl+C. The project needs a secure context for local checksum validation. Keep it on localhost or 127.0.0.1 while testing.

This demonstration maps 15 event names to the `sfxPlay` methods in the Reliquary profile. Each sound is decoded once. After a user gesture has resumed your AudioContext, you can reuse the module with a bus from the same context.

```ts
import { createEffects } from './effects.js';
const kit = await createEffects(context, effectsBus);
kit.sfxPlay.confirm();
kit.sfxPlay.step();
// During teardown or on a project switch
kit.dispose();
```

The full archive, atlas-library.json and recipes contain production records. Keep them private. Only the fixed sound names and hashes appear in the adapter manifest. Keep audio/, effects.js and atlas-effects.json together or supply a folder URL as the third parameter. Calls return false if the context is suspended or four voices are already playing. The adapter uses a conservative output gain for overlap. Balance it against music in your build. An unsuccessful load should keep your existing sound path available.

The example never edits the game. Review provenance, asset rights and listening levels before adopting any files. The MIT license here covers the example code. The exported sources have their own usage records.
