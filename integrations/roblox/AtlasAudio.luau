-- Client playback of a Motif Atlas game bundle, or local Studio plugin audition.
-- No upload, publishing, permission changes or third-party packages.
local RunService = game:GetService("RunService")
local SoundService = game:GetService("SoundService")
local AtlasAudio = {}

local stems = {"bed", "theme", "drive"}
local roles = {"bed", "theme", "drive", "event"}
local states = {"explore", "danger", "combat", "night"}
local musicGain, pickupGain = 0.64, 0.33

local function settings(pack)
    assert(type(pack) == "table" and pack.format == "motif-atlas-pack" and pack.version == 1,
        "Expected a Motif Atlas v1 game bundle")
    assert(type(pack.bpm) == "number" and pack.bpm >= 20 and pack.bpm <= 400
        and (pack.beatsPerBar == 3 or pack.beatsPerBar == 4), "Invalid meter or tempo")
    assert(pack.sampleRate == 44100 and type(pack.frames) == "number" and pack.frames >= 2
        and pack.frames <= 44100 * 600 and pack.frames % 1 == 0 and type(pack.loop) == "table"
        and pack.loop.start == 0 and pack.loop.endExclusive == pack.frames,
        "The three stems must cover one entire 44.1 kHz loop")
    assert(type(pack.gains) == "table", "Missing state gains")
    local gains = {}
    for _, state in ipairs(states) do
        assert(type(pack.gains[state]) == "table", "Missing gains for " .. state)
        gains[state] = {}
        for _, role in ipairs(stems) do
            local v = pack.gains[state][role]
            assert(type(v) == "number" and v >= 0 and v <= 1, "Invalid stem gain for " .. state)
            gains[state][role] = v
        end
    end
    local framesPerBar = pack.sampleRate * 60 * pack.beatsPerBar / pack.bpm
    local bars = math.round(pack.frames / framesPerBar)
    assert(bars >= 1 and math.abs(pack.frames - framesPerBar * bars) <= 0.5001, "Expected whole bars")
    return gains, bars * pack.beatsPerBar, pack.frames / pack.sampleRate
end

-- One fresh ticket per asynchronous load. Attach teardown before the first yield
-- so an unload during preparation also releases partially constructed players.
function AtlasAudio.cancel(ticket)
    if not ticket then return end
    ticket.cancelled = true
    if ticket.release then ticket.release() end
end

local function group(pack, urls, files, ticket)
    if ticket and ticket.cancelled then
        for _, file in ipairs(files) do file:Destroy() end
        return nil
    end
    assert(not ticket or not ticket.release, "Use a fresh ticket for each load")
    local gains, beats, seconds = settings(pack)
    local root = Instance.new("Folder")
    root.Name = "AtlasAudio"
    root.Archivable = false
    root.Parent = SoundService
    local players = {}
    local wires = {}
    local pending = nil
    local active = "explore"
    local transition = nil
    local heartbeat
    local closed = false
    local failure
    local controller = {}

    function controller:destroy()
        if closed then return end
        closed = true
        if ticket then ticket.release = nil end
        if heartbeat then heartbeat:Disconnect() end
        root:Destroy()
        -- A temporary ID stays valid only while its File and Studio session live.
        for _, file in ipairs(files) do file:Destroy() end
        table.clear(files)
    end

    if ticket then ticket.release = function() controller:destroy() end end

    local function prepare()
        local output = Instance.new("AudioDeviceOutput")
        output.Parent = root
        for _, role in ipairs(roles) do
            local player = Instance.new("AudioPlayer")
            player.Name = role
            player.AutoLoad = true
            player.Volume = role == "event" and pickupGain or musicGain * gains[active][role]
            player.Parent = root
            player.Asset = urls[role]
            local wire = Instance.new("Wire")
            wire.Parent = root
            wire.SourceInstance = player
            wire.TargetInstance = output
            players[role], wires[role] = player, wire
        end
        local deadline = os.clock() + 15
        while true do
            if closed then return nil end
            local missing = nil
            for _, role in ipairs(roles) do
                if not wires[role].Connected or not players[role].IsReady or players[role].TimeLength <= 0 then
                    missing = role
                    break
                end
            end
            if not missing then break end
            if os.clock() >= deadline then
                error("Could not load " .. missing .. ". Check temporary decoding, IDs, moderation and game permissions.")
            end
            task.wait(0.05)
        end

        -- Detect a wrong track or shortened transcode before it drifts out of step.
        -- Keep a common loop boundary even if an encoder added a little trailing padding.
        local common = seconds
        for _, role in ipairs(stems) do
            local actual = players[role].TimeLength
            assert(actual >= seconds - 2 / pack.sampleRate and actual <= seconds + 0.05,
                "Check the transcoded length of " .. role .. " against the manifest")
            common = math.min(common, actual)
        end
        seconds = common
        for _, role in ipairs(stems) do
            local player = players[role]
            player.Looping = true
            player.LoopRegion = NumberRange.new(0, seconds)
        end
        local origin = SoundService:GetMixerTime() + 0.25
        for _, role in ipairs(stems) do players[role]:Play(origin) end
        return origin
    end

    local ok, origin = pcall(prepare)
    if not ok then
        controller:destroy()
        error(origin, 0)
    end

    if closed then return nil end
    -- Lock the beat grid to the decoded cycle including fractional-frame rounding.
    local beat = seconds / beats

    function controller:setState(state)
        assert(not closed, "Audio controller is closed")
        assert(gains[state], "Unknown sound state")
        if state == active then
            pending = nil
            return
        end
        if pending and pending.state == state then return end
        local elapsed = SoundService:GetMixerTime() - origin
        local nextBeat = math.max(0, math.floor(elapsed / beat) + 1)
        pending = {state = state, at = origin + nextBeat * beat}
    end

    function controller:pickup()
        assert(not closed and players.event.IsReady, "Pickup is not ready")
        players.event:Stop()
        players.event.TimePosition = 0
        players.event:Play()
    end

    function controller:status()
        local position = nil
        if not closed then position = players.bed.TimePosition end
        return {
            state = active, queued = pending and pending.state, loopSeconds = seconds,
            seconds = position, closed = closed, error = failure,
        }
    end

    local fadeSeconds = math.min(0.19, beat * 0.65)
    heartbeat = RunService.Heartbeat:Connect(function()
        if closed then return end
        for _, role in ipairs(roles) do
            if not players[role].IsReady or not wires[role].Connected then
                failure = role .. " disconnected. Restart the whole group to regain sync."
                controller:destroy()
                warn(failure)
                return
            end
        end
        local now = SoundService:GetMixerTime()
        if pending and now >= pending.at then
            local volumes = {}
            for _, role in ipairs(stems) do volumes[role] = players[role].Volume end
            transition = {at = pending.at, from = volumes}
            active = pending.state
            pending = nil
        end
        if transition then
            local t = math.clamp((now - transition.at) / fadeSeconds, 0, 1)
            local curve = t * t * (3 - 2 * t)
            for _, role in ipairs(stems) do
                local before = transition.from[role]
                players[role].Volume = before + (musicGain * gains[active][role] - before) * curve
            end
            if t >= 1 then transition = nil end
        end
    end)
    return controller
end

-- Call from a LocalScript. Use decimal strings to preserve all ID digits.
function AtlasAudio.start(pack, ids, ticket)
    assert(RunService:IsClient() and RunService:IsRunning(), "Start from a running LocalScript")
    local urls, seen = {}, {}
    for _, role in ipairs(roles) do
        local id = ids[role]
        assert(type(id) == "string" and #id <= 20 and string.match(id, "^[1-9]%d*$"),
            "Supply a decimal asset ID string for " .. role)
        assert(not seen[id], "Use a separate asset for each role")
        seen[id] = true
        urls[role] = "rbxassetid://" .. id
    end
    return group(pack, urls, {}, ticket)
end

local function sha256(data)
    local bytes = game:GetService("EncodingService"):ComputeStringHash(data, Enum.HashAlgorithm.Sha256)
    local hex = {}
    for i = 1, #bytes do hex[i] = string.format("%02x", string.byte(bytes, i)) end
    return table.concat(hex)
end

-- Local plugin only. The File picker and temporary IDs do not import assets into Roblox.
function AtlasAudio.auditionLocal(ticket)
    assert(RunService:IsStudio() and not RunService:IsRunning(), "Use a local plugin in Studio edit mode")
    local files = game:GetService("StudioService"):PromptImportFilesAsync({"wav", "json"})
    if not files or #files == 0 then return nil end
    if ticket and ticket.cancelled then
        for _, file in ipairs(files) do file:Destroy() end
        return nil
    end

    local ok, result = pcall(function()
        assert(#files == 5, "Choose atlas-pack.json and the bed, theme, drive and event WAVs")
        local selected = {}
        for _, file in ipairs(files) do
            assert(not selected[file.Name], "Duplicate filename")
            selected[file.Name] = file
        end
        local manifest = selected["atlas-pack.json"]
        assert(manifest and manifest.Size <= 1048576, "Missing or oversized atlas-pack.json")
        local pack = game:GetService("HttpService"):JSONDecode(manifest:GetBinaryContents())
        settings(pack)
        local urls = {}
        for _, role in ipairs(roles) do
            local filename = role .. ".wav"
            local file = assert(selected[filename], "Missing " .. filename)
            local record = nil
            for _, item in ipairs(pack.files) do
                if item.path == filename then
                    assert(not record, "Duplicate record for " .. filename)
                    record = item
                end
            end
            assert(record and record.bytes == file.Size and file.Size > 44, "Incorrect size for " .. filename)
            assert(sha256(file:GetBinaryContents()) == string.lower(record.sha256), "Hash mismatch for " .. filename)
            urls[role] = file:GetTemporaryId()
            assert(string.match(urls[role], "^rbxtemp://"), "A temporary Studio ID is required")
        end
        return group(pack, urls, files, ticket)
    end)
    if not ok then
        for _, file in ipairs(files) do file:Destroy() end
        error(result, 0)
    end
    return result
end

return AtlasAudio
