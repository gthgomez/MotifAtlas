-- scripts/verify-luau.mjs supplies the trusted ModuleScript and validated
-- manifest data. This harness tests logic only. No Roblox client is running.
local clock, mode = 11, "client"
local heartbeat, failure, folder, wrongLength, corrupt, selection
local players, wires = {}, {}
local delayLoad = false
local onWait, onPick
local task = {wait = function()
    assert(onWait)
    onWait()
end}
local RunService = {
    IsStudio = function() return mode == "edit" end,
    IsRunning = function() return mode == "client" end,
    IsClient = function() return mode == "client" end,
    Heartbeat = {Connect = function(_, fn)
        heartbeat = fn
        return {Disconnect = function() heartbeat = nil end}
    end}
}
local SoundService = { GetMixerTime = function() return clock end }
local seconds = pack.frames / pack.sampleRate
local Instance = {}
function Instance.new(kind)
    local result = {}
    if kind == "Folder" then
        folder = result
        function result:Destroy() self.dead = true end
    elseif kind == "AudioPlayer" then
        result.IsReady = not delayLoad
        result.TimeLength = wrongLength and seconds - 0.3 or seconds
        result.TimePosition = 0
        function result:Stop() self.stopped = true end
        function result:Play(at)
            players[self.Name] = self
            self.starts = (self.starts or 0) + 1
            self.at = at
            return at
        end
    elseif kind == "Wire" then
        result.Connected = true
        table.insert(wires,result)
    else
        assert(kind == "AudioDeviceOutput")
    end
    return result
end
local NumberRange = { new = function(a,b) return {Min=a,Max=b} end }
local Enum = { HashAlgorithm = {Sha256="SHA256"} }
local StudioService = { PromptImportFilesAsync = function()
    if onPick then onPick() end
    return selection
end }
local HttpService = { JSONDecode = function(_, key) assert(key=="atlas-pack.json") return pack end }
-- The host runner has already hashed the real WAV bytes. Supply the raw
-- digest format that EncodingService returns to test the conversion in Luau.
local EncodingService = { ComputeStringHash = function(_, path, algorithm)
    assert(algorithm=="SHA256")
    for _, entry in ipairs(pack.files) do
        if entry.path == path then
            if corrupt == path then return string.rep("x",32) end
            return (string.gsub(entry.sha256, "..", function(part)
                return string.char(tonumber(part,16))
            end))
        end
    end
    error("Unknown file")
end }
local services = {RunService=RunService, SoundService=SoundService, StudioService=StudioService,
    HttpService=HttpService, EncodingService=EncodingService}
local game = {GetService = function(_,key) return assert(services[key],key) end }
local function warn(msg) failure = msg end
local Atlas = (function()
-- MODULE HERE
end)()

local rejects = 0
local function rejectsWith(word,fn)
    local ok,msg = pcall(fn)
    assert(not ok and string.find(tostring(msg),word,1,true), tostring(msg))
    rejects += 1
end
local function near(a,b) assert(math.abs(a-b)<1e-6) end
local ids = {bed="101",theme="102",drive="103",event="104"}
local function go() return Atlas.start(pack,ids) end
rejectsWith("edit mode",Atlas.auditionLocal)
ids.bed = "rbxassetid://123"
rejectsWith("decimal",go)
ids.bed = "102"
rejectsWith("separate",go)
ids.bed = "101"
local original = pack.gains.night.bed
pack.gains.night.bed = 1.8
rejectsWith("stem gain",go)
pack.gains.night.bed = original
pack.loop.endExclusive -= 1
rejectsWith("entire",go)
pack.loop.endExclusive += 1
pack.frames -= 240
pack.loop.endExclusive = pack.frames
rejectsWith("whole bars",go)
pack.frames += 240
pack.loop.endExclusive = pack.frames
wrongLength = true
rejectsWith("transcoded length",go)
assert(folder.dead)
wrongLength = false

local ticket = {}
delayLoad = true
onWait = function() Atlas.cancel(ticket) end
assert(Atlas.start(pack,ids,ticket)==nil)
assert(folder.dead and heartbeat==nil and ticket.release==nil and players.bed==nil)
Atlas.cancel(ticket)
delayLoad = false
onWait = nil
local c = go()
local start=clock+.25
for _, key in ipairs({"bed","theme","drive"}) do
    local p=players[key]
    assert(p.starts==1 and p.at==start and p.Looping)
    assert(p.LoopRegion.Min==0 and p.LoopRegion.Max==seconds)
    assert(p.Asset=="rbxassetid://"..ids[key])
end
rejectsWith("Unknown sound state",function() c:setState("invalid") end)
clock=start+.01
c:setState("combat")
c:setState("explore")
assert(c:status().queued==nil)
local beat=60/pack.bpm
for n,state in ipairs({"danger","combat","night","explore"}) do
    c:setState(state)
    local target=start+beat*n
    clock=target-.001
    heartbeat()
    assert(c:status().state~=state and c:status().queued==state)
    clock=target+.001
    heartbeat()
    assert(c:status().state==state and c:status().queued==nil)
    clock=target+math.min(.21,.73*beat)
    heartbeat()
    for _, key in ipairs({"bed","theme","drive"}) do
        near(players[key].Volume,.64*pack.gains[state][key])
        assert(players[key].starts==1)
    end
end
c:pickup()
c:pickup()
assert(players.event.stopped and players.event.starts==2 and players.event.TimePosition==0)
wires[#wires].Connected=false
heartbeat()
assert(failure and c:status().closed and folder.dead and heartbeat==nil)
rejectsWith("closed", function() c:setState("combat") end)
c:destroy()
mode="edit"
rejectsWith("LocalScript",go)
assert(Atlas.auditionLocal()==nil)
local function file(name,size)
    return {Name=name,Size=size, Destroy=function(self) self.dead=true end,
        GetBinaryContents=function(self) return self.Name end,
        GetTemporaryId=function(self) return "rbxtemp://"..self.Name end}
end
local function selectFiles()
    selection = {file("atlas-pack.json",927)}
    for _,entry in ipairs(pack.files) do
        table.insert(selection,file(entry.path,entry.bytes))
    end
end
selectFiles()
corrupt = "drive.wav"
rejectsWith("Hash mismatch", Atlas.auditionLocal)
for _, f in ipairs(selection) do assert(f.dead) end
selectFiles()
selection[3].Size -= 1
rejectsWith("Incorrect size", Atlas.auditionLocal)
corrupt = nil
selectFiles()
local waiting = {}
onPick = function() Atlas.cancel(waiting) end
assert(Atlas.auditionLocal(waiting)==nil)
for _, f in ipairs(selection) do assert(f.dead) end
onPick = nil
selectFiles()
local loading = {}
delayLoad = true
onWait = function() Atlas.cancel(loading) end
assert(Atlas.auditionLocal(loading)==nil)
assert(folder.dead and heartbeat==nil and loading.release==nil)
for _, f in ipairs(selection) do assert(f.dead) end
delayLoad = false
onWait = nil
selectFiles()
local active = {}
local localPlay = Atlas.auditionLocal(active)
assert(players.bed.Asset=="rbxtemp://bed.wav" and players.theme.Asset=="rbxtemp://theme.wav")
local retained=selection[2]
Atlas.cancel(active)
assert(localPlay:status().closed and retained.dead and heartbeat==nil)
print("PASS cancellation during client load, plugin picker, plugin load and running plugin")
print("PASS standalone Luau with Roblox test doubles. 4 transitions, 2 pickups, disconnect and", rejects,
    "expected rejections. Studio playback untested.")
