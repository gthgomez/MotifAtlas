# Motif Atlas for Roblox Studio

Use `AtlasAudio.luau` as a ModuleScript named **AtlasAudio**. It plays three synchronized, pre-rendered stems and a separate pickup sound. The pack supplies tempo, length and the four gain maps. No Roblox asset IDs ship in the module. It contains no asset upload or publishing calls.

## Audition with local files

This optional path needs the owner's approval to install a local plugin. Use a blank, isolated Studio place in edit mode. The [Studio file picker](https://create.roblox.com/docs/reference/engine/classes/StudioService) returns [temporary File objects](https://create.roblox.com/docs/reference/engine/classes/File). Their IDs expire when the files are destroyed or the session ends. Studio's **Asset Manager → Import** instead uploads files. Do not use it for a local audition.

1. Create a Script containing the code below and add **AtlasAudio** beneath it as a child ModuleScript. Follow the [local plugin workflow](https://create.roblox.com/docs/studio/plugins) and choose **Save as Local Plugin** for that Script.
2. Click **Open**. Select exactly `atlas-pack.json`, `bed.wav`, `theme.wav`, `drive.wav` and `event.wav` from one extracted adaptive game bundle. The plugin checks each selected audio file against the manifest's byte count and SHA-256 via [EncodingService](https://create.roblox.com/docs/reference/engine/classes/EncodingService).
3. Select **Danger**, **Combat**, **Night** and **Explore** while the loop runs. Press **Pickup**, then **Stop** before closing. Remove the test script from the blank place if you keep it.

```luau
local Atlas = require(script.AtlasAudio)
local bar = plugin:CreateToolbar("Motif Atlas")
local controller, active
local function stop()
    Atlas.cancel(active)
    controller, active = nil, nil
end
plugin.Unloading:Connect(stop)
local function button(label, action)
    bar:CreateButton(label, label, "", label).Click:Connect(action)
end
button("Open", function()
    stop()
    local ticket = {}
    active = ticket
    local loaded = Atlas.auditionLocal(ticket)
    if ticket == active then controller = loaded end
end)
for _, label in ipairs({"Explore", "Danger", "Combat", "Night"}) do
    local state = label:lower()
    button(label, function()
        if controller then controller:setState(state) end
    end)
end
button("Pickup", function()
    if controller then controller:pickup() end
end)
button("Stop", stop)
```

This route requires Studio to decode temporary WAV IDs. The file picker can return no selection for oversized files. If an ID fails, inspect Output and stop the local audition. No automatic upload follows. A local audition cannot verify moderation, experience permissions or the transcoded result.

## Prepare assets for owner-authorized use

Roblox's [audio import requirements](https://create.roblox.com/docs/audio/assets) allow a single stream per MP3, Ogg, WAV or FLAC. Keep each file below 20 MB and seven minutes, at 48 kHz or less. Roblox lists mono, stereo, 3.0 and 5.1. This module targets four separate stereo assets. Use a conservative limit of **19,999,999 bytes** and **less than 420 seconds** per asset. A 44.1 kHz stereo PCM16 stem takes 176,400 bytes per second plus its header. Even a two-minute loop will exceed that size. Use a shorter arrangement or a supported compressed format, preserve frame alignment and retest the decoded boundaries.

Creator Hub lists 2,000 free imports per 30 days for ID-verified creators and 100 for unverified creators. The [Open Cloud guide](https://create.roblox.com/docs/cloud/guides/usage-assets) lists 100 and 10 monthly for its API. Confirm the live account and route limits before committing to a batch.

Review each master, composition, effect, contributor agreement and third-party license. The [Audio Upload License Agreement](https://en.help.roblox.com/hc/en-us/articles/23359485439124-Audio-Upload-License-Agreement) covers performance rights, royalties, platform uses and sublicensing. Keep the clearance record with the source project. Use only approved originals or fully cleared material. Reference recordings, private samples and uncertain outputs stay out. Roblox's [Terms of Use](https://en.help.roblox.com/hc/en-us/articles/115004647846-Roblox-Terms-of-Use) and Community Standards apply.

The following steps require separate authorization for uploads, publication and grants.

1. Select the correct owner or group. In Studio, use Asset Manager **Import**, confirm each file and wait for transcoding and moderation. Copy each resulting asset ID. Confirm which versions are published for player use. Under [Draft Status beta](https://create.roblox.com/docs/projects/assets/draft-status), sharing or cross-owner insertion can publish a draft, and publishing a place can leave script-loaded IDs unpublished. Dashboard uploads publish immediately. Check song-page visibility on eligible tracks.
2. Check the target game's access. For a needed game grant, open Creator Dashboard → Development Items → Audio → the asset → Permissions → Experiences. Add the intended **universe ID**, distinct from a place ID. Review before confirming. [Game grants are permanent](https://create.roblox.com/docs/projects/assets/privacy). Collaborator access alone does not grant the game access. Publishing an audio version and listing it in Creator Store are separate operations.
3. Keep a private mapping of source hashes to approved IDs. Studio transcodes uploads, so local checksums cannot verify the hosted audio. Recheck the duration, seam and rights for each ID.

## Play authorized assets from a game

Add a LocalScript to **StarterPlayerScripts**. Put an **AtlasAudio** ModuleScript and a **StringValue** named **AtlasPack** beneath that LocalScript. Set its Value to the text of `roblox/AtlasPack.json`. This is the small client configuration. Keep the top-level `atlas-pack.json`, the recipes, native score and archive private. The full manifest can contain review notes and contributor details. On the StringValue add four **string** attributes named `bed`, `theme`, `drive` and `event`, each containing one approved decimal asset ID. Preserve all digits. Keep private project or license details out of client code.

```luau
local HttpService = game:GetService("HttpService")
local Atlas = require(script.AtlasAudio)
local config = script.AtlasPack
local pack = HttpService:JSONDecode(config.Value)
local ticket = {}
script.Destroying:Connect(function() Atlas.cancel(ticket) end)
local audio = Atlas.start(pack, config:GetAttributes(), ticket)
if not audio then return end

-- Replace these rehearsal commands with local gameplay events.
for _, state in ipairs({"danger", "combat", "night", "explore"}) do
    task.wait(3)
    if audio:status().closed then break end
    audio:setState(state)
    if state == "combat" then audio:pickup() end
    task.wait(1)
    print(audio:status())
end
```

The module waits up to 15 seconds for all four [AudioPlayers](https://create.roblox.com/docs/reference/engine/classes/AudioPlayer) and their output [wires](https://create.roblox.com/docs/audio/objects). The stems share one future [mixer timestamp](https://create.roblox.com/docs/reference/engine/classes/SoundService) and a common loop region in seconds. A stem more than two samples short or 50 ms long fails preparation. These are local alignment checks. Audition for leading padding after transcoding. Changes start on the Heartbeat that observes the next beat, then fade at frame resolution. State requests supersede pending requests. The pickup restarts on each trigger.

Test through two wraps in Studio and, where separately approved, with a player account in the target experience. Check loading, smooth changes, event audibility and the Output panel. A missing ID, missing permission, disconnected stream or failed duration check requires correcting the source or configuration and restarting the whole group. Use `:status()` to inspect state and errors, and `:destroy()` when leaving the scene.
