extends Control

# Only the file contract comes from the consumer. Load actual imported
# streams by fixed path, never a resource path supplied by a manifest.
const EVENTS := ["btn_press", "tower_place", "tower_upgrade", "tower_promote", "tower_sell",
    "enemy_death", "boss_appear", "wave_start", "wave_clear", "wave_shop",
    "game_over", "win", "integrity_lost", "error", "purchase"]
const BUS := "Atlas audition"

var verifying := false
var closing := false
var sounds: Dictionary = {}
var player := AudioStreamPlayer.new()
var monitor := AudioEffectCapture.new()
var status: Label
var meter: ProgressBar
var bus := -1
var peak := 0.0
var signal_frames := 0
var total_frames := 0
var power := 0.0
var reports: Array = []

func _ready() -> void:
    get_tree().auto_accept_quit = false
    verifying = OS.get_cmdline_user_args().has("--verify")
    _view()
    add_child(player)
    for key in EVENTS:
        var path: String = "res://assets/sfx/%s.ogg" % key
        var stream := load(path) as AudioStreamOggVorbis
        if stream == null or stream.get_length() <= 0.0 or stream.loop:
            _fail("Missing or looping one-shot: " + path)
            return
        sounds[key] = stream
    # Cold imports can take longer than the capture buffer. Start metering
    # after the last file is loaded, immediately before any playback.
    AudioServer.add_bus()
    bus = AudioServer.bus_count - 1
    AudioServer.set_bus_name(bus, BUS)
    monitor.buffer_length = 1.0
    AudioServer.add_bus_effect(bus, monitor)
    player.bus = BUS
    player.volume_db = -11.0
    if verifying:
        await _verify()

func _label(parent: Control, text: String, size: int, color: Color) -> Label:
    var line := Label.new()
    line.text = text
    line.add_theme_color_override("font_color", color)
    line.add_theme_font_size_override("font_size", size)
    parent.add_child(line)
    return line

func _view() -> void:
    var column := VBoxContainer.new()
    add_child(column)
    column.position = Vector2(56, 46)
    column.size = Vector2(788, 518)
    column.add_theme_constant_override("separation", 15)
    _label(column, "MOTIF ATLAS     /     GODOT   4.6", 14, Color("78debb"))
    _label(column, "ManaNet soundboard", 35, Color("f7faf7"))
    _label(column, "Choose a gameplay event to play its imported Ogg file.", 17, Color("c3d7d6"))
    var grid := GridContainer.new()
    grid.columns = 3
    grid.add_theme_constant_override("h_separation", 10)
    grid.add_theme_constant_override("v_separation", 10)
    column.add_child(grid)
    for i in range(EVENTS.size()):
        var key: String = EVENTS[i]
        var button := Button.new()
        button.text = "  %02d     %s" % [i + 1, key.replace("_", " ").capitalize()]
        button.alignment = HORIZONTAL_ALIGNMENT_LEFT
        button.custom_minimum_size = Vector2(256, 51)
        button.disabled = verifying
        button.pressed.connect(_trigger.bind(key))
        for state in ["normal", "hover", "pressed", "disabled"]:
            var style := StyleBoxFlat.new()
            style.bg_color = Color("1e4144") if state in ["normal", "disabled"] else Color("146650")
            style.set_corner_radius_all(8)
            button.add_theme_stylebox_override(state, style)
        grid.add_child(button)
        if i == 0 and not verifying:
            button.grab_focus()
    status = _label(column, "Ready    /    15 events", 16, Color("a3f0cf"))
    meter = ProgressBar.new()
    meter.custom_minimum_size.y = 10
    meter.show_percentage = false
    meter.max_value = 1.0
    column.add_child(meter)

func _trigger(key: String) -> void:
    if closing or bus < 0 or not sounds.has(key):
        return
    player.stop()
    player.stream = sounds[key]
    status.text = "%s.ogg     /     %.2f s" % [key, player.stream.get_length()]
    player.play()

func _process(delta: float) -> void:
    if bus < 0 or closing:
        return
    var count := monitor.get_frames_available()
    var value := 0.0
    if count > 0:
        for frame in monitor.get_buffer(count):
            var level := maxf(absf(frame.x), absf(frame.y))
            value = maxf(value, level)
            power += frame.length_squared() * 0.5
            if level > 0.00001:
                signal_frames += 1
            total_frames += 1
    peak = maxf(value, peak)
    meter.value = maxf(value * 4.0, meter.value - delta * 1.55)

func _verify() -> void:
    for key in EVENTS:
        await get_tree().create_timer(0.1).timeout
        if closing:
            return
        monitor.clear_buffer()
        peak = 0
        signal_frames = 0
        total_frames = 0
        power = 0.0
        _trigger(key)
        var start := Time.get_ticks_msec()
        var length := player.stream.get_length()
        while player.playing and Time.get_ticks_msec() - start < (length + 3.0) * 1000.0:
            await get_tree().process_frame
            if closing:
                return
        await get_tree().create_timer(0.08).timeout
        var rms := sqrt(power / maxi(1, total_frames))
        reports.append({"event":key, "seconds":length, "peak":peak, "rms":rms, "signalFrames":signal_frames})
        if player.playing or peak < 0.0001 or rms < 0.00001 or signal_frames < 32 or peak >= 1.0:
            _fail("No clean playback for " + str(key))
            return
    if monitor.get_discarded_frames() > 0:
        _fail("Capture overflow")
        return
    print(JSON.stringify({"format":"motif-soundboard", "ok":true,
        "driver":AudioServer.get_driver_name(), "rate":AudioServer.get_mix_rate(), "events":reports, "droppedFrames":monitor.get_discarded_frames()}))
    _shutdown(0)

func _fail(problem: String) -> void:
    status.text = problem
    push_error(problem)
    if verifying:
        print(JSON.stringify({"format":"motif-soundboard", "ok":false, "error":problem, "events":reports, "droppedFrames":monitor.get_discarded_frames() if bus >= 0 else 0}))
        _shutdown(1)

func _notification(what: int) -> void:
    if what == NOTIFICATION_WM_CLOSE_REQUEST:
        _shutdown(0)

func _shutdown(code: int) -> void:
    if closing:
        return
    closing = true
    player.stop()
    player.stream = null
    sounds.clear()
    if bus > 0:
        AudioServer.remove_bus(bus)
        bus = -1
    await get_tree().create_timer(0.25).timeout
    get_tree().quit(code)
