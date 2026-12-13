extends Control
## Echo Crossing. All sound comes from the four files in the unpacked game bundle.

const STEMS := ["bed", "theme", "drive"]
const STATES := ["explore", "danger", "combat", "night"]
const WAVS := ["bed.wav", "theme.wav", "drive.wav", "event.wav"]
const RATE := 44100
const MAX_FRAMES := RATE * 600
const STOPS := [132.0, 526.0, 894.0]
const LIGHTS := [252.0, 472.0, 793.0]
const FIELD := Rect2(32, 94, 976, 284)
const INK := Color("173537")
const GRAY := Color("526868")
const ACCENT := Color("14665d")

@onready var music: AudioStreamPlayer = $Music
@onready var pickup: AudioStreamPlayer = $Pickup
var sync_mix := AudioStreamSynchronized.new()
var music_tap := AudioEffectCapture.new()
var pickup_tap := AudioEffectCapture.new()
var pack: Dictionary
var load_error := ""
var beat_seconds := 0.0
var length_seconds := 0.0
var current := "explore"
var queued := ""
var boundary := 0.0
var fade_start := -1.0
var fade_seconds := 0.0
var fade_from := Vector3.ZERO
var previous := 0.0
var clock_seconds := 0.0
var wraps := 0
var moving_time := 0.0
var paused := false
var night := false
var walker: float = STOPS[0]
var target_x := walker
var found := [false, false, false]
var facing := 1
var zone_buttons: Array[Button] = []
var pause_button: Button
var meter := 0.0

# Verification observes the same player, pickup collisions and transitions as manual play.
var verifying := false
var finished := false
var closing := false
var managed_close := false
var started_ms := 0
var start_offset := 0.0
var stage := 0
var controls: Array[String] = []
var observed := {}
var transitions: Array[Dictionary] = []
var music_peak := 0.0
var pickup_peak := 0.0
var pickup_count := 0
var pickup_energy := 0.0
var pickup_frames := 0
var after_wrap_energy := 0.0
var after_wrap_frames := 0
var state_energy := 0.0
var state_frames := 0
var advanced := 0.0


func _ready() -> void:
    verifying = OS.get_cmdline_user_args().has("--verify")
    # A forced --quit-after skips the mixer's release cycle. Own normal
    # window closes only when this example is the entire running game.
    managed_close = get_tree().current_scene == self and get_tree().auto_accept_quit
    if managed_close:
        get_tree().auto_accept_quit = false
        get_window().close_requested.connect(_on_close)
    var problem := _load_pack()
    if not problem.is_empty():
        _finish(false, problem)
        return
    if verifying and not _negative_controls():
        _finish(false, "A malformed bundle passed validation.")
        return
    # Motif Atlas bounds any stem subset to 0.89 and the pickup to 0.86.
    _attach_bus(music, music_tap, "Atlas music", 0.64)
    _attach_bus(pickup, pickup_tap, "Atlas lights", 0.33)
    _set_gains(_target_gains(current))
    music.stream = sync_mix
    _make_buttons()
    # Long pieces start near their end in verification to exercise a real wrap promptly.
    if verifying and length_seconds > 18.0:
        start_offset = length_seconds - 8.0
    started_ms = Time.get_ticks_msec()
    music.play(start_offset)


func _release_audio() -> void:
    # A player and its bus taps must not survive scene replacement. Remove
    # only buses still owned by this scene and let the mixer drain on exit.
    for player in [music, pickup]:
        if is_instance_valid(player):
            player.stop()
            player.stream = null
    for tap in [music_tap, pickup_tap]:
        for index in range(AudioServer.bus_count - 1, 0, -1):
            if AudioServer.get_bus_effect_count(index) == 1 and AudioServer.get_bus_effect(index, 0) == tap:
                AudioServer.remove_bus(index)
                break


func _on_close() -> void:
    _close(1 if verifying else 0)


func _close(code: int) -> void:
    if closing:
        return
    closing = true
    set_process(false)
    set_process_input(false)
    _release_audio()
    # Let the audio server finish consuming stopped synchronized streams.
    await get_tree().create_timer(0.3, true, false, true).timeout
    get_tree().quit(code)


func _exit_tree() -> void:
    if managed_close:
        get_tree().auto_accept_quit = true
        if get_window().close_requested.is_connected(_on_close):
            get_window().close_requested.disconnect(_on_close)
    if not closing:
        _release_audio()


func _number_in(value: Variant, low: float, high: float) -> bool:
    return (typeof(value) == TYPE_INT or typeof(value) == TYPE_FLOAT) \
        and is_finite(value) and value >= low and value <= high


func _whole(value: Variant, low: int, high: int) -> bool:
    return _number_in(value, low, high) and value == floorf(value)


func _structure_error(info: Variant) -> String:
    if typeof(info) != TYPE_DICTIONARY or typeof(info.get("format")) != TYPE_STRING \
            or info.format != "motif-atlas-pack" or not _whole(info.get("version"), 1, 1):
        return "Expected a Motif Atlas v1 pack."
    if typeof(info.get("title")) != TYPE_STRING or not _number_in(info.get("bpm"), 20, 400) \
            or not _whole(info.get("beatsPerBar"), 3, 4) or not _whole(info.get("sampleRate"), RATE, RATE) \
            or not _whole(info.get("frames"), 2, MAX_FRAMES):
        return "Invalid title, tempo, meter, rate or length."
    if typeof(info.get("loop")) != TYPE_DICTIONARY or not _whole(info.loop.get("start"), 0, 0) \
            or not _whole(info.loop.get("endExclusive"), int(info.frames), int(info.frames)):
        return "Loop must cover all stem frames."
    var frames_per_bar: float = RATE * 60.0 * info.beatsPerBar / info.bpm
    var bars := roundi(float(info.frames) / frames_per_bar)
    if bars < 1 or absf(float(info.frames) - bars * frames_per_bar) > 0.5001:
        return "Music must cover whole bars."
    if typeof(info.get("gains")) != TYPE_DICTIONARY:
        return "Missing state gains."
    for state in STATES:
        if typeof(info.gains.get(state)) != TYPE_DICTIONARY:
            return "Missing state " + state
        for stem in STEMS:
            if not _number_in(info.gains[state].get(stem), 0, 1):
                return "Invalid gain in " + state
    if typeof(info.get("files")) != TYPE_ARRAY:
        return "Missing file list."
    for filename in WAVS:
        var matches := 0
        for entry in info.files:
            if typeof(entry) != TYPE_DICTIONARY or typeof(entry.get("path")) != TYPE_STRING:
                return "Invalid file record."
            if entry.path == filename:
                matches += 1
                if not _whole(entry.get("bytes"), 44, MAX_FRAMES * 4 + 112) \
                        or typeof(entry.get("sha256")) != TYPE_STRING or entry.sha256.length() != 64:
                    return "Invalid size or digest for " + filename
        if matches != 1:
            return "Expected exactly one record for " + filename
    return ""


func _load_pack() -> String:
    var file := FileAccess.open("res://atlas-runtime.json", FileAccess.READ)
    if file == null or file.get_length() > 1048576:
        return "Missing or oversized atlas-runtime.json. Extract the complete game bundle."
    var info: Variant = JSON.parse_string(file.get_as_text())
    var problem := _structure_error(info)
    if not problem.is_empty():
        return problem
    pack = info
    length_seconds = float(pack.frames) / RATE
    # Derive timing from the exact rendered frame count to avoid cumulative rounding drift.
    beat_seconds = length_seconds / roundi(length_seconds * float(pack.bpm) / 60.0)
    fade_seconds = minf(0.19, beat_seconds * 0.65)
    sync_mix.stream_count = STEMS.size()
    # Paths are constants, never resolved from the manifest.
    for i in WAVS.size():
        var filename: String = WAVS[i]
        var audio := FileAccess.open("res://" + filename, FileAccess.READ)
        if audio == null:
            return "Missing " + filename
        var record: Dictionary
        for entry in pack.files:
            if entry.path == filename:
                record = entry
        var limit := int(pack.frames) * 4 + 112 if i < STEMS.size() else 96000 * 12 * 4 + 44
        if audio.get_length() > limit or audio.get_length() != record.bytes:
            return "Size mismatch for " + filename
        var data := audio.get_buffer(audio.get_length())
        if not _matches(data, record.sha256):
            return "SHA-256 mismatch for " + filename
        var looping := i < STEMS.size()
        if not _valid_pcm(data, looping):
            return "Unexpected PCM format or loop metadata in " + filename
        var stream := AudioStreamWAV.new()
        stream.format = AudioStreamWAV.FORMAT_16_BITS
        stream.stereo = true
        stream.mix_rate = data.decode_u32(24)
        var pcm := data.slice(44, 44 + data.decode_u32(40))
        if looping:
            # Godot 4.6.2 mixes through loop_end but wraps by (end - begin).
            # Give it a real duplicate frame at N. The WAV's inclusive smpl end stays N-1.
            pcm.append_array(pcm.slice(0, 4))
            stream.loop_mode = AudioStreamWAV.LOOP_FORWARD
            stream.loop_begin = 0
            stream.loop_end = int(pack.frames)
            stream.data = pcm
            sync_mix.set_sync_stream(i, stream)
        else:
            stream.data = pcm
            pickup.stream = stream
    return ""


func _matches(data: PackedByteArray, sha: String) -> bool:
    var hash_context := HashingContext.new()
    if hash_context.start(HashingContext.HASH_SHA256) != OK or hash_context.update(data) != OK:
        return false
    return hash_context.finish().hex_encode() == sha.to_lower()


func _valid_pcm(data: PackedByteArray, looping: bool) -> bool:
    # A fixed Motif Atlas PCM16 layout, not a general WAV importer.
    if data.size() < 48 or data.slice(0, 4).get_string_from_ascii() != "RIFF" \
            or data.decode_u32(4) + 8 != data.size() or data.slice(8, 16).get_string_from_ascii() != "WAVEfmt " \
            or data.decode_u32(16) != 16 or data.decode_u16(20) != 1 or data.decode_u16(22) != 2 \
            or data.decode_u16(32) != 4 or data.decode_u16(34) != 16 or data.slice(36, 40).get_string_from_ascii() != "data":
        return false
    var rate := data.decode_u32(24)
    var payload := data.decode_u32(40)
    if data.decode_u32(28) != rate * 4 or payload < 4 or payload % 4 != 0:
        return false
    var end := 44 + payload
    if not looping:
        return rate >= 8000 and rate <= 96000 and payload <= rate * 12 * 4 and end == data.size()
    return rate == RATE and payload == pack.frames * 4 and end + 68 == data.size() \
        and data.slice(end, end + 4).get_string_from_ascii() == "smpl" and data.decode_u32(end + 4) == 60 \
        and data.decode_u32(end + 36) == 1 and data.decode_u32(end + 48) == 0 \
        and data.decode_u32(end + 52) == 0 and data.decode_u32(end + 56) == pack.frames - 1 \
        and data.decode_u32(end + 64) == 0


func _negative_controls() -> bool:
    var bad := pack.duplicate(true)
    bad.loop.endExclusive = int(pack.frames) - 1
    if _structure_error(bad).is_empty():
        return false
    controls.append("short_loop")
    bad = pack.duplicate(true)
    bad.frames -= 240
    bad.loop.endExclusive = bad.frames
    if _structure_error(bad).is_empty():
        return false
    controls.append("off_grid")
    bad = pack.duplicate(true)
    bad.gains.combat.theme = 1.1
    if _structure_error(bad).is_empty():
        return false
    controls.append("gain_out_of_range")
    bad = pack.duplicate(true)
    bad.files.append({"path": "theme.wav", "sha256": "0".repeat(64), "bytes": 48})
    if _structure_error(bad).is_empty():
        return false
    controls.append("duplicate_file")
    if _matches("altered".to_utf8_buffer(), "0".repeat(64)):
        return false
    controls.append("wrong_digest")
    if _valid_pcm("RIFF".to_ascii_buffer(), true):
        return false
    controls.append("truncated_pcm")
    return true


func _attach_bus(player: AudioStreamPlayer, tap: AudioEffectCapture, bus_name: String, volume: float) -> void:
    AudioServer.add_bus()
    var index := AudioServer.bus_count - 1
    AudioServer.set_bus_name(index, bus_name)
    AudioServer.set_bus_send(index, "Master")
    tap.buffer_length = 1.0
    AudioServer.add_bus_effect(index, tap)
    player.bus = bus_name
    player.volume_db = linear_to_db(volume)


func _target_gains(state: String) -> Vector3:
    var gains: Dictionary = pack.gains[state]
    return Vector3(gains.bed, gains.theme, gains.drive)


func _read_gains() -> Vector3:
    var gains := Vector3.ZERO
    for i in STEMS.size():
        gains[i] = db_to_linear(sync_mix.get_sync_stream_volume(i))
    return gains


func _set_gains(gains: Vector3) -> void:
    for i in STEMS.size():
        sync_mix.set_sync_stream_volume(i, linear_to_db(gains[i]) if gains[i] > 0 else -120.0)


func _update_music() -> void:
    var playhead := clampf(music.get_playback_position(), 0.0, length_seconds)
    if previous - playhead > 0.5 * length_seconds:
        wraps += 1
    var next_time := wraps * length_seconds + playhead
    if previous > 0:
        advanced += maxf(0, next_time - clock_seconds)
    previous = playhead
    clock_seconds = next_time

    var requested := "night" if night else ("explore" if walker < 357 else ("danger" if walker < 682 else "combat"))
    if requested == current:
        queued = ""
    elif queued != requested:
        queued = requested
        boundary = (floorf(clock_seconds / beat_seconds) + 1) * beat_seconds
    if queued != "" and clock_seconds >= boundary:
        current = queued
        queued = ""
        fade_from = _read_gains()
        fade_start = boundary
        state_energy = 0.0
        state_frames = 0
        if verifying:
            transitions.append({"state": current, "beat": roundi(boundary / beat_seconds),
                "lateMs": roundi((clock_seconds - boundary) * 1000)})
    if fade_start >= 0:
        var t := clampf((clock_seconds - fade_start) / fade_seconds, 0, 1)
        _set_gains(fade_from.lerp(_target_gains(current), smoothstep(0.0, 1.0, t)))
        if t >= 1:
            fade_start = -1


func _drain(tap: AudioEffectCapture, is_pickup: bool) -> void:
    var available := tap.get_frames_available()
    if available == 0:
        return
    var pairs := tap.get_buffer(available)
    if pairs.is_empty():
        return
    var energy := 0.0
    var peak := 0.0
    for pair in pairs:
        energy += pair.length_squared() * 0.5
        peak = maxf(peak, maxf(absf(pair.x), absf(pair.y)))
    if not is_finite(energy):
        _finish(false, "Nonfinite mixer signal.")
        return
    if is_pickup:
        pickup_peak = maxf(pickup_peak, peak)
        if pickup.playing or peak > 0:
            pickup_frames += pairs.size()
            pickup_energy += energy
    else:
        music_peak = maxf(music_peak, peak)
        meter = lerpf(meter, sqrt(energy / pairs.size()), 0.4)
        if verifying and wraps > 0:
            after_wrap_frames += pairs.size()
            after_wrap_energy += energy
        if fade_start < 0 and not paused:
            state_frames += pairs.size()
            state_energy += energy


func _process(delta: float) -> void:
    if finished:
        return
    _drain(music_tap, false)
    _drain(pickup_tap, true)
    if finished or paused:
        return
    moving_time += delta
    var direction := 0
    if not verifying:
        direction = int(Input.is_key_pressed(KEY_D) or Input.is_key_pressed(KEY_RIGHT)) \
            - int(Input.is_key_pressed(KEY_A) or Input.is_key_pressed(KEY_LEFT))
    if direction != 0:
        target_x = clampf(walker + direction * 290 * delta, 61, 978)
    var before := walker
    walker = move_toward(walker, target_x, 290 * delta)
    if before != walker:
        facing = 1 if walker > before else -1
    for i in LIGHTS.size():
        if not found[i] and LIGHTS[i] >= minf(before, walker) - 15 and LIGHTS[i] <= maxf(before, walker) + 15:
            found[i] = true
            pickup_count += 1
            pickup.play()
    _update_music()
    for i in zone_buttons.size():
        zone_buttons[i].set_pressed_no_signal(current == STATES[i])
    if verifying:
        _verify_play()
    queue_redraw()


func _verify_play() -> void:
    var elapsed := (Time.get_ticks_msec() - started_ms) * 0.001
    if elapsed > maxf(24.0, 11.0 + 6 * beat_seconds):
        _finish(false, "Timed out waiting for movement, stable signal or loop wrap.")
        return
    if walker != target_x or queued != "" or fade_start >= 0 or state_frames < AudioServer.get_mix_rate() * 0.18:
        return
    var signal_rms := sqrt(state_energy / state_frames)
    if signal_rms < 0.00001:
        return
    var actual := _read_gains()
    if not actual.is_finite() or actual.distance_to(_target_gains(current)) > 0.0001:
        _finish(false, "Mixer gains did not settle for " + current)
        return
    observed[current] = {"rms": signal_rms, "frames": state_frames,
        "gains": {"bed": actual.x, "theme": actual.y, "drive": actual.z}}
    match stage:
        0:
            _visit(1)
        1:
            _visit(2)
        2:
            _visit(3)
        3:
            target_x = STOPS[0]
        4:
            night = false
        5:
            if wraps < 1 or not music.playing or after_wrap_frames < AudioServer.get_mix_rate() * 0.18 \
                    or after_wrap_energy <= 0:
                return
            var passed := advanced > 1.0 and observed.size() == STATES.size() and transitions.size() == 4 \
                and pickup_count == LIGHTS.size() and pickup_peak > 0.0001 and pickup_energy > 0 \
                and music_peak > 0.0001 and music_peak + pickup_peak < 1.0 \
                and music_tap.get_discarded_frames() + pickup_tap.get_discarded_frames() == 0
            for i in transitions.size():
                var change: Dictionary = transitions[i]
                if change.state != STATES[(i + 1) % STATES.size()] or change.lateMs > minf(200, beat_seconds * 500):
                    passed = false
            _finish(passed, "" if passed else "State order, transition timing, pickup, headroom or capture check failed.")
            return
    stage += 1


func _finish(ok: bool, reason: String) -> void:
    if finished:
        return
    finished = true
    load_error = reason
    set_process(false)
    queue_redraw()
    if verifying:
        print(JSON.stringify({
            "format": "motif-atlas-verification", "ok": ok, "error": reason,
            "driver": AudioServer.get_driver_name(),
            "sampleRate": AudioServer.get_mix_rate(), "fromSeconds": start_offset,
            "advancedSeconds": advanced, "wraps": wraps, "states": observed,
            "transitions": transitions, "pickups": pickup_count, "musicPeak": music_peak,
            "pickupPeak": pickup_peak, "pickupRms": sqrt(pickup_energy / maxi(1, pickup_frames)),
            "afterWrapRms": sqrt(after_wrap_energy / maxi(1, after_wrap_frames)),
            "droppedFrames": music_tap.get_discarded_frames() + pickup_tap.get_discarded_frames(),
            "rejected": controls,
        }))
        _close(0 if ok else 1)
    elif not ok:
        music.stop()
        pickup.stop()
        push_error(reason)


func _button(caption: String, bounds: Rect2, action: Callable) -> Button:
    var button := Button.new()
    button.text = caption
    button.position = bounds.position
    button.size = bounds.size
    button.add_theme_font_size_override("font_size", 16)
    for state in ["normal", "hover", "pressed", "focus"]:
        var style := StyleBoxFlat.new()
        style.set_corner_radius_all(9)
        style.bg_color = {"normal": Color.WHITE, "hover": Color("d8eee7"),
            "pressed": ACCENT, "focus": Color.TRANSPARENT}[state]
        style.set_border_width_all(3 if state == "focus" else 1)
        style.border_color = Color("e69b39") if state == "focus" else Color("b7cdc5")
        button.add_theme_stylebox_override(state, style)
    button.add_theme_color_override("font_color", INK)
    button.add_theme_color_override("font_hover_color", INK)
    button.add_theme_color_override("font_pressed_color", Color.WHITE)
    button.add_theme_color_override("font_focus_color", INK)
    button.pressed.connect(action)
    add_child(button)
    return button


func _make_buttons() -> void:
    var captions := ["1   Explore", "2   Danger", "3   Combat", "4   Night"]
    for i in STATES.size():
        var button := _button(captions[i], Rect2(32 + 246 * i, 393, 238, 43), _visit.bind(i))
        button.toggle_mode = true
        zone_buttons.append(button)
    pause_button = _button("Pause   P", Rect2(776, 27, 108, 41), _pause)
    _button("Reset   R", Rect2(895, 27, 113, 41), _reset_walk)


func _visit(index: int) -> void:
    if paused:
        _pause()
    if index == 3:
        night = not night
    else:
        night = false
        target_x = STOPS[index]


func _reset_walk() -> void:
    found.fill(false)
    walker = STOPS[0]
    facing = 1
    _visit(0)


func _pause() -> void:
    paused = not paused
    music.stream_paused = paused
    if pickup.playing or pickup.stream_paused:
        pickup.stream_paused = paused
    pause_button.text = "Resume   P" if paused else "Pause   P"
    meter = 0
    queue_redraw()


func _input(event: InputEvent) -> void:
    if verifying or finished:
        return
    if event is InputEventKey and event.pressed and not event.echo:
        match event.keycode:
            KEY_1, KEY_2, KEY_3, KEY_4:
                _visit(event.keycode - KEY_1)
            KEY_P:
                _pause()
            KEY_R:
                _reset_walk()
            _:
                return
        get_viewport().set_input_as_handled()
    elif event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT and event.pressed:
        if FIELD.has_point(event.position) and not paused:
            target_x = clampf(event.position.x, 61, 978)


func _text(x: float, y: float, words: String, px: int, tint: Color, width: float = -1.0) -> void:
    draw_string(ThemeDB.fallback_font, Vector2(x, y), words, HORIZONTAL_ALIGNMENT_LEFT, width, px, tint)


func _draw() -> void:
    draw_rect(Rect2(0, 0, 1040, 660), Color("f6f7f2"))
    _text(32, 47, "Echo Crossing", 30, INK)
    if not load_error.is_empty():
        _text(32, 128, "Could not play this bundle", 24, INK)
        _text(32, 170, load_error, 17, Color("963c37"), 970)
        return
    if pack.is_empty():
        return
    _text(32, 73, "%s    /    %.1f BPM    /    %d/4" % [pack.title.left(47), pack.bpm, int(pack.beatsPerBar)], 15, GRAY, 595)
    var score := found.count(true)
    _text(632, 53, "All lights found" if score == 3 else "%d of 3 lights" % score, 16, ACCENT)
    _landscape()
    _walker()
    _dashboard()
    _text(32, 640, "Move with A / D or the arrow keys. Click a destination to walk there. Collect all three lights.", 16, GRAY)


func _tree(x: float, y: float, height: float) -> void:
    draw_rect(Rect2(x - 3, y - height * 0.4, 6, height * 0.4), Color("58443a"))
    for tier in 3:
        var foot := y - height * (0.12 + tier * 0.22)
        var width := height * (0.32 - tier * 0.052)
        var tint := Color("244251") if night else Color("27695e").lightened(0.055 * tier)
        draw_colored_polygon(PackedVector2Array([
            Vector2(x - width, foot), Vector2(x, foot - height * 0.47), Vector2(x + width, foot),
        ]), tint)


func _path_y(x: float) -> float:
    return 312 + 11 * sin(x * 0.013) + 5 * sin(x * 0.027)


func _landscape() -> void:
    draw_rect(FIELD, Color("253457") if night else Color("bce0dc"))
    if night:
        for i in 46:
            var point := Vector2(46 + (i * 173) % 938, 102 + (i * 53) % 104)
            draw_circle(point, 1.2 + 0.6 * sin(moving_time * 2 + i), Color("eef6dc"))
    draw_circle(Vector2(891, 145), 28, Color("fff5d8") if night else Color("fff2b1"))
    if night:
        draw_circle(Vector2(902, 137), 26, Color("253457"))
    else:
        for i in 3:
            var x := 131 + i * 279 + 8 * sin(moving_time * 0.3 + i)
            var y := 151 - i * 11
            for j in 3:
                draw_circle(Vector2(x + j * 19, y), 18 if j == 1 else 11, Color("edf4e9"))
    for i in 8:
        var x := 89.0 + i * 122
        var top := 141 + (i * 53) % 61
        draw_colored_polygon(PackedVector2Array([
            Vector2(maxf(32, x - 163), 279), Vector2(x, top), Vector2(minf(1008, x + 171), 279),
        ]), Color("394969") if night else Color("86b8b3"))
    for i in 3:
        var tint: Color = [Color("79ae80"), Color("d3a462"), Color("bf7966")][i]
        draw_rect(Rect2(32 + i * 325, 247, 326, 131), tint.darkened(0.58) if night else tint)
    for i in 6:
        _tree(65 + i * 49, 265 + (i * 17) % 12, 65 + (i * 23) % 32)
    # Broken stone waymarkers at the pass, and an open ring above the arena.
    for i in 7:
        var x := 380 + i * 44
        var h := 28 + (i * 43) % 51
        draw_rect(Rect2(x, 269 - h, 21, h), Color("615958") if night else Color("8d7659"))
        draw_rect(Rect2(x - 3, 267 - h, 27, 7), Color("b89572"))
    draw_arc(Vector2(831, 262), 72, PI, TAU, 40, Color("693f4e"), 17, true)
    draw_arc(Vector2(831, 262), 65, PI, TAU, 40, Color("f3c78d"), 4, true)
    for x in [759, 903]:
        draw_rect(Rect2(x - 15, 252, 30, 21), Color("693f4e"))
    for i in 82:
        var grain := Vector2(45 + (i * 131) % 948, 272 + (i * 17) % 98)
        draw_line(grain, grain + Vector2(6, -2), Color(0.2, 0.15, 0.18, 0.22), 2)
    var road := PackedVector2Array()
    for x in range(32, 1009, 8):
        road.append(Vector2(x, _path_y(x)))
    draw_polyline(road, Color("70514c") if night else Color("ac835e"), 41, true)
    draw_polyline(road, Color("89746e") if night else Color("f4d6a1"), 34, true)
    for x in [357, 682]:
        draw_line(Vector2(x, 248), Vector2(x, 295), INK, 5)
        draw_rect(Rect2(x - 6, 236, 12, 17), Color("fff5b3"))
    for i in LIGHTS.size():
        if not found[i]:
            var x: float = LIGHTS[i]
            var center := Vector2(x, _path_y(x) - 25 + 4 * sin(moving_time * 3.2 + i))
            draw_circle(center, 18, Color(1, 0.89, 0.39, 0.31))
            var gem := PackedVector2Array([center + Vector2(0, -12), center + Vector2(8, 0),
                center + Vector2(0, 12), center + Vector2(-8, 0)])
            draw_colored_polygon(gem, Color("fff7a3"))
            gem.append(gem[0])
            draw_polyline(gem, Color("9c520c"), 2, true)
    for i in 3:
        var label: String = ["GROVE", "PASS", "ARENA"][i]
        draw_rect(Rect2(47 + i * 325, 108, 80, 28), Color("204341"))
        _text(61 + i * 325, 127, label, 13, Color.WHITE)


func _walker() -> void:
    var y := _path_y(walker)
    var step := 4 * sin(walker * 0.15)
    draw_circle(Vector2(walker, y), 15, Color(0.2, 0.1, 0.1, 0.2))
    for side in [-1, 1]:
        var foot := Vector2(walker + side * (5 + step), y)
        draw_line(Vector2(walker, y - 15), foot, INK, 7)
    var body := Vector2(walker, y - 22 - absf(step) * 0.5)
    draw_circle(body, 15, INK)
    draw_circle(body + Vector2(0, -16), 16, Color("c05136"))
    draw_circle(body + Vector2(facing * 4, -15), 11, Color("ffe3b6"))
    draw_circle(body + Vector2(facing * 9, -16), 2.3, INK)
    draw_line(body + Vector2(-facing * 10, -4), body + Vector2(-facing * 27, 1), Color("ffb34c"), 6)
    draw_line(body + Vector2(-11, -4), body + Vector2(11, -4), Color("ffb34c"), 6)
    draw_circle(body + Vector2(facing * 16, 5), 6, Color("ffed90"))


func _dashboard() -> void:
    draw_rect(Rect2(32, 452, 976, 153), Color.WHITE)
    var status := "PAUSED" if paused else "NOW PLAYING"
    _text(54, 480, status, 13, GRAY)
    _text(54, 513, current.capitalize(), 24, INK)
    if queued != "":
        _text(187, 512, "Next beat   " + queued.capitalize(), 16, ACCENT)
    var beat := floori(previous / beat_seconds)
    var meter_beats := int(pack.beatsPerBar)
    for i in meter_beats:
        var pulse := ACCENT if i == beat % meter_beats else Color("d1e4de")
        draw_circle(Vector2(61 + 20 * i, 541), 6, pulse)
    _text(157, 547, "Bar %d     %.1f / %.1f s" % [1 + floori(float(beat) / meter_beats), previous, length_seconds], 15, GRAY)
    draw_rect(Rect2(54, 570, 342, 7), Color("dfece8"))
    draw_rect(Rect2(54, 570, 342 * previous / length_seconds, 7), ACCENT)

    _text(438, 480, "STEM GAINS", 13, GRAY)
    var levels := _read_gains()
    for i in STEMS.size():
        var y := 508 + 31 * i
        _text(438, y + 5, STEMS[i].capitalize(), 15, INK)
        draw_rect(Rect2(515, y - 6, 175, 10), Color("e5edeb"))
        draw_rect(Rect2(515, y - 6, 175 * levels[i], 10), ACCENT)
        _text(703, y + 5, "%d%%" % roundi(levels[i] * 100), 15, GRAY)
    _text(794, 480, "MUSIC OUTPUT", 13, GRAY)
    var db := linear_to_db(maxf(0.00001, meter))
    _text(794, 519, "%.1f dBFS" % db if db > -99 else "Quiet", 23, INK)
    for i in 18:
        var tint := ACCENT if db > -72 + 4 * i else Color("e5edeb")
        draw_rect(Rect2(795 + i * 10, 538, 7, 24), tint)
    _text(794, 584, "Short-term RMS", 14, GRAY)
