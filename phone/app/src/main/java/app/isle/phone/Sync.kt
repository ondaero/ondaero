// SPDX-License-Identifier: GPL-3.0-or-later
package app.isle.phone

import android.content.Context
import android.os.SystemClock
import android.util.Log
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * The phone's line to Isle Sync (docs/sync-protocol.md): one WebSocket while [LinkService] runs, and what every
 * device shares, as the screens draw it.
 */
object Sync {
    private const val TAG = "IslePhone"

    enum class Status { Off, Connecting, Online, NoServer, Refused }

    data class Device(
        val id: String, val name: String, val kind: String, val battery: Int?, val charging: Boolean,
        val online: Boolean,
        /** Known through the old hub (MacroDroid): told things, never sent any. */
        val legacy: Boolean = false,
    ) {
        val computer get() = kind != "phone"
    }

    data class Media(
        val title: String, val artist: String, val app: String, val playing: Boolean,
        val positionMs: Long, val durationMs: Long, val atMs: Long,
    )

    data class TimerConfig(
        val focus: Int = 25, val shortBreak: Int = 5, val longBreak: Int = 15, val sessions: Int = 4,
        val autoBreaks: Boolean = true, val autoFocus: Boolean = false,
    )

    data class Timer(
        val phase: String, val running: Boolean, val endsAtMs: Long?, val remainingMs: Long, val durationMs: Long,
        val completed: Int, val config: TimerConfig,
    ) {
        /** Time left now, by this phone's clock put right by the server's. */
        fun left(offsetMs: Long): Long =
            if (running && endsAtMs != null) (endsAtMs - (System.currentTimeMillis() + offsetMs)).coerceAtLeast(0)
            else remainingMs
    }

    data class Task(
        val id: String, val title: String, val done: Boolean, val createdMs: Long, val updatedMs: Long,
        val dueMs: Long? = null,
    )

    /** What every device shares as settings (the server's SETTINGS): quiet while focusing, the battery's news. */
    data class Shared(
        val focusQuiet: Boolean = true, val batteryLow: Int = 20, val batteryFull: Int = 80, val look: String? = null,
    )

    /** A finished focus session: when it ended (the server's clock) and how long it lasted. */
    data class Focus(val endMs: Long, val minutes: Int)

    /** One app's sound on a computer (its mixer). */
    data class Sound(val id: String, val name: String, val level: Int, val muted: Boolean)

    private val _status = MutableStateFlow(Status.Off)
    private val _devices = MutableStateFlow<List<Device>>(emptyList())
    private val _media = MutableStateFlow<Map<String, Media>>(emptyMap())
    private val _timer = MutableStateFlow<Timer?>(null)
    private val _tasks = MutableStateFlow<List<Task>>(emptyList())
    private val _pairing = MutableStateFlow<String?>(null)
    private val _shared = MutableStateFlow(Shared())
    private val _focusLog = MutableStateFlow<List<Focus>>(emptyList())
    private val _mixers = MutableStateFlow<Map<String, List<Sound>>>(emptyMap())
    val shared: StateFlow<Shared> = _shared
    val focusLog: StateFlow<List<Focus>> = _focusLog
    /** Each computer's apps and their sound, as it last told (asked by [askMixer]). */
    val mixers: StateFlow<Map<String, List<Sound>>> = _mixers
    val status: StateFlow<Status> = _status
    val devices: StateFlow<List<Device>> = _devices
    val media: StateFlow<Map<String, Media>> = _media
    val timer: StateFlow<Timer?> = _timer
    val tasks: StateFlow<List<Task>> = _tasks
    /** A device asking to join, by the code it shows ("Ноутбук · ABCD-EFGH"). */
    val pairing: StateFlow<String?> = _pairing

    /** This phone's id at the server; server time minus this phone's. */
    @Volatile var me: String? = null
        private set

    /** The address being tried, and the one the line is up on now (the files go there first). */
    @Volatile private var trying: String? = null
    @Volatile var reached: String? = null
        private set
    @Volatile var offsetMs = 0L
        private set

    /** What a computer asks of this phone: (name, args). */
    @Volatile var onCommand: ((String, JSONObject) -> Unit)? = null

    /** A note for this phone (from the server: a low battery, a reminder): (title, text). */
    @Volatile var onNote: ((String, String) -> Unit)? = null

    /** The timer was moved here while the server was away: given to it whole once back. */
    @Volatile private var timerMovedAway = false

    private val client = OkHttpClient.Builder()
        .pingInterval(25, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .connectTimeout(5, TimeUnit.SECONDS)
        .build()
    private val worker = Executors.newSingleThreadScheduledExecutor()
    private var socket: WebSocket? = null
    private var wanted = false
    private var next = 0
    private lateinit var app: Context
    /** Changes made while away (tasks, the timer): sent once back. */
    private val waiting = ArrayDeque<String>()

    /** What was last known, read back (for a widget drawn before the line is up). */
    fun warm(context: Context) {
        if (!::app.isInitialized) app = context.applicationContext
        restore()
    }

    fun start(context: Context) {
        app = context.applicationContext
        restore()
        worker.execute {
            if (wanted) return@execute
            wanted = true
            connect()
        }
    }

    fun stop() {
        worker.execute {
            wanted = false
            socket?.close(1000, "off")
            socket = null
            _status.value = Status.Off
        }
    }

    /** Connected again now (the settings changed). */
    fun restart(context: Context) {
        app = context.applicationContext
        worker.execute {
            socket?.close(1000, "again")
            socket = null
            wanted = true
            next = 0
            connect()
        }
    }

    private fun connect() {
        if (!wanted) return
        val addresses = Hub.addresses(app)
        if (addresses.isEmpty()) {
            _status.value = Status.NoServer
            return
        }
        if (Hub.deviceToken(app).isEmpty() && !Hub.register(app)) {
            _status.value = if (Hub.setupToken(app).isEmpty()) Status.NoServer else Status.Refused
            later(30)
            return
        }
        _status.value = Status.Connecting
        val address = addresses[next++ % addresses.size]
        trying = address
        val url = address.replaceFirst("http", "ws") + "/v1/ws"
        val request = Request.Builder().url(url)
            .header("Authorization", "Bearer ${Hub.deviceToken(app)}")
            .build()
        socket = client.newWebSocket(request, Listener())
    }

    private fun later(seconds: Long) {
        worker.schedule({ if (wanted && socket == null) connect() }, seconds, TimeUnit.SECONDS)
    }

    private class Listener : WebSocketListener() {
        override fun onMessage(webSocket: WebSocket, text: String) {
            try {
                received(JSONObject(text))
            } catch (error: Exception) {
                Log.w(TAG, "message: ${error.message}")
            }
        }

        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
            dropped(webSocket, response?.code)
        }

        override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
            dropped(webSocket, code)
        }
    }

    private fun dropped(webSocket: WebSocket, code: Int?) {
        worker.execute {
            if (socket !== webSocket) return@execute
            socket = null
            if (code == 401 || code == 4001) {
                // The server no longer knows this phone: joins again with the setup token.
                Hub.prefs(app).edit().remove("device_token").apply()
            }
            if (wanted) {
                _status.value = Status.Connecting
                later(5)
            }
        }
    }

    private fun received(message: JSONObject) {
        when (message.optString("t")) {
            "welcome" -> {
                reached = trying
                me = message.getJSONObject("you").getString("id")
                offsetMs = message.getLong("server_ms") - System.currentTimeMillis()
                _devices.value = devicesOf(message.getJSONArray("devices"))
                val server = timerOf(message.getJSONObject("timer"))
                val now = System.currentTimeMillis() + offsetMs
                val mine = _timer.value
                if (timerMovedAway && mine != null) {
                    // Moved here while away: the phone's timer, whole, is the last word.
                    timerMovedAway = false
                    send(JSONObject().put("t", "timer").put("action", "set")
                        .put("args", JSONObject(TimerMath.dump(TimerMath.tick(mine, now), now))))
                } else {
                    _timer.value = server
                }
                _tasks.value = tasksOf(message.getJSONArray("tasks"))
                message.optJSONObject("settings")?.let { _shared.value = sharedOf(it) }
                message.optJSONArray("focus_log")?.let { log ->
                    _focusLog.value = (0 until log.length()).map { focusOf(log.getJSONObject(it)) }
                }
                val media = message.getJSONObject("media")
                _media.value = media.keys().asSequence().associateWith { mediaOf(media.getJSONObject(it)) }
                _status.value = Status.Online
                worker.execute {
                    while (waiting.isNotEmpty()) socket?.send(waiting.removeFirst())
                }
                LinkService.instance?.welcomed()
                keep()
            }
            "settings" -> {
                _shared.value = sharedOf(message.getJSONObject("data"))
                keep()
            }
            "focus_log" -> {
                _focusLog.value = _focusLog.value + focusOf(message.getJSONObject("entry"))
                keep()
            }
            "event" -> {
                val data = message.optJSONObject("data") ?: JSONObject()
                when (message.optString("kind")) {
                    // Only the server's own notes (a battery, a reminder): another device's are not news here, and a
                    // phone's own shown back to it would go round (MacroDroid tells every notification).
                    "note" -> if (message.optString("from") == "hub") {
                        onNote?.invoke(data.optString("title"), data.optString("text"))
                    }
                    "mixer" -> {
                        val apps = data.optJSONArray("apps") ?: JSONArray()
                        _mixers.value = _mixers.value + (message.optString("from") to (0 until apps.length()).map {
                            val sound = apps.getJSONObject(it)
                            Sound(sound.optString("id"), sound.optString("name"), sound.optInt("level"),
                                sound.optBoolean("muted"))
                        })
                    }
                }
            }
            "device" -> {
                val device = deviceOf(message.getJSONObject("device"))
                _devices.value = _devices.value.filter { it.id != device.id } + device
            }
            "device_removed" -> _devices.value = _devices.value.filter { it.id != message.getString("id") }
            "media" -> {
                val device = message.getString("device")
                val data = message.optJSONObject("data")
                _media.value = if (data == null) _media.value - device else _media.value + (device to mediaOf(data))
            }
            "timer" -> {
                _timer.value = timerOf(message.getJSONObject("state"))
                keep()
            }
            "task" -> {
                if (message.getString("op") == "delete") {
                    _tasks.value = _tasks.value.filter { it.id != message.getString("id") }
                } else {
                    val task = taskOf(message.getJSONObject("task"))
                    val kept = _tasks.value.filter { it.id != task.id }
                    _tasks.value = (kept + task).sortedBy { it.createdMs }
                }
                keep()
            }
            "command" -> {
                // Who asked, by name, for what is said of it ("Файл от «Ноутбук»").
                val from = _devices.value.firstOrNull { it.id == message.optString("from") }?.name ?: "компьютера"
                val args = (message.optJSONObject("args") ?: JSONObject()).put("_from", from)
                onCommand?.invoke(message.getString("name"), args)
            }
            "pairing" -> {
                _pairing.value = "${message.optString("name")} · ${message.optString("code")}"
                worker.schedule({ _pairing.value = null }, 10, TimeUnit.MINUTES)
            }
        }
    }

    // What the phone says

    private fun send(message: JSONObject, keep: Boolean = false) {
        val text = message.toString()
        worker.execute {
            val sent = socket?.send(text) ?: false
            if (!sent && keep && waiting.size < 200) waiting.addLast(text)
        }
    }

    fun event(kind: String, data: Map<String, Any?>) {
        val values = JSONObject()
        data.forEach { (key, value) -> if (value != null) values.put(key, value) }
        send(JSONObject().put("t", "event").put("kind", kind).put("data", values))
    }

    fun command(to: String, name: String, args: Map<String, Any> = emptyMap()) {
        send(JSONObject().put("t", "command").put("to", to).put("name", name).put("args", JSONObject(args)))
    }

    fun publishMedia(media: Media?) {
        val data = media?.let {
            JSONObject().put("title", it.title).put("artist", it.artist).put("app", it.app)
                .put("playing", it.playing).put("position_ms", it.positionMs).put("duration_ms", it.durationMs)
                .put("at_ms", System.currentTimeMillis() + offsetMs)
        }
        send(JSONObject().put("t", "media").put("data", data ?: JSONObject.NULL))
    }

    /** When this phone last moved the timer itself: its phase changing then is no news to tell. */
    @Volatile var timerTouchedAt = 0L
        private set

    fun timer(action: String, args: Map<String, Any> = emptyMap()) {
        timerTouchedAt = System.currentTimeMillis()
        if (_status.value != Status.Online) {
            // The server away: the phone counts by itself, and tells it once back.
            val now = System.currentTimeMillis() + offsetMs
            _timer.value = TimerMath.apply(_timer.value ?: TimerMath.idle(), action, now)
            timerMovedAway = true
            keep()
            return
        }
        send(JSONObject().put("t", "timer").put("action", action).put("args", JSONObject(args)), keep = true)
    }

    /** While the server is away, a phase that ran out ends here too. */
    fun tickAway() {
        val timer = _timer.value ?: return
        if (_status.value == Status.Online || !timer.running) return
        val now = System.currentTimeMillis() + offsetMs
        val ticked = TimerMath.tick(timer, now)
        if (ticked != timer) {
            _timer.value = ticked
            timerMovedAway = true
            keep()
        }
    }

    /** A shared setting changed here: kept at once, and told to every device. */
    fun setShared(key: String, value: Any) {
        val now = _shared.value
        _shared.value = when (key) {
            "focus_quiet" -> now.copy(focusQuiet = value as Boolean)
            "battery_low" -> now.copy(batteryLow = value as Int)
            "battery_full" -> now.copy(batteryFull = value as Int)
            "look" -> now.copy(look = value as String)
            else -> now
        }
        send(JSONObject().put("t", "settings").put("data", JSONObject().put(key, value)), keep = true)
        keep()
    }

    /** A computer asked for its apps' sound (it answers with a "mixer" event). */
    fun askMixer(device: String) = command(device, "mixer", mapOf("action" to "list"))

    fun setDue(task: Task, dueMs: Long?) = putTask(task.copy(dueMs = dueMs, updatedMs = stamp(task)))

    fun addTask(title: String) {
        val now = System.currentTimeMillis() + offsetMs
        putTask(Task(UUID.randomUUID().toString(), title.trim(), false, now, now))
    }

    fun setDone(task: Task, done: Boolean) = putTask(task.copy(done = done, updatedMs = stamp(task)))

    fun rename(task: Task, title: String) = putTask(task.copy(title = title.trim(), updatedMs = stamp(task)))

    fun deleteTask(task: Task) {
        _tasks.value = _tasks.value.filter { it.id != task.id }
        send(JSONObject().put("t", "task").put("op", "delete").put("id", task.id).put("updated_ms", stamp(task)),
            keep = true)
    }

    private fun stamp(task: Task) = maxOf(System.currentTimeMillis() + offsetMs, task.updatedMs + 1)

    private fun putTask(task: Task) {
        _tasks.value = (_tasks.value.filter { it.id != task.id } + task).sortedBy { it.createdMs }
        val json = JSONObject().put("id", task.id).put("title", task.title).put("done", task.done)
            .put("done_at_ms", if (task.done) task.updatedMs else JSONObject.NULL)
            .put("created_ms", task.createdMs).put("updated_ms", task.updatedMs)
            .put("due_ms", task.dueMs ?: JSONObject.NULL)
        send(JSONObject().put("t", "task").put("op", "put").put("task", json), keep = true)
    }

    // Reading the server's JSON

    private fun devicesOf(array: JSONArray) = (0 until array.length()).map { deviceOf(array.getJSONObject(it)) }

    private fun deviceOf(json: JSONObject) = Device(
        id = json.getString("id"), name = json.optString("name"), kind = json.optString("kind"),
        battery = if (json.isNull("battery")) null else json.optInt("battery"),
        charging = json.optBoolean("charging"), online = json.optBoolean("online"),
        legacy = json.optBoolean("legacy"),
    )

    private fun mediaOf(json: JSONObject) = Media(
        title = json.optString("title"), artist = json.optString("artist"), app = json.optString("app"),
        playing = json.optBoolean("playing"), positionMs = json.optLong("position_ms"),
        durationMs = json.optLong("duration_ms"), atMs = json.optLong("at_ms"),
    )

    private fun timerOf(json: JSONObject): Timer {
        val config = json.optJSONObject("config") ?: JSONObject()
        return Timer(
            phase = json.optString("phase", "idle"), running = json.optBoolean("running"),
            endsAtMs = if (json.isNull("ends_at_ms")) null else json.getLong("ends_at_ms"),
            remainingMs = json.optLong("remaining_ms"), durationMs = json.optLong("duration_ms"),
            completed = json.optInt("completed_sessions"),
            config = TimerConfig(
                config.optInt("focus_minutes", 25), config.optInt("short_break_minutes", 5),
                config.optInt("long_break_minutes", 15), config.optInt("sessions_before_long_break", 4),
                config.optBoolean("auto_start_breaks", true), config.optBoolean("auto_start_focus", false),
            ),
        )
    }

    private fun tasksOf(array: JSONArray) = (0 until array.length()).map { taskOf(array.getJSONObject(it)) }

    private fun taskOf(json: JSONObject) = Task(
        id = json.getString("id"), title = json.optString("title"), done = json.optBoolean("done"),
        createdMs = json.optLong("created_ms"), updatedMs = json.optLong("updated_ms"),
        dueMs = if (json.isNull("due_ms")) null else json.optLong("due_ms").takeIf { it > 0 },
    )

    private fun sharedOf(json: JSONObject) = Shared(
        focusQuiet = json.optBoolean("focus_quiet", true), batteryLow = json.optInt("battery_low", 20),
        batteryFull = json.optInt("battery_full", 80),
        look = json.opt("look")?.takeIf { it != JSONObject.NULL }?.toString(),
    )

    private fun focusOf(json: JSONObject) = Focus(json.optLong("end_ms"), json.optInt("minutes"))

    // What was last known, kept on the phone: the screens and the timer work while the server is away.

    private fun keep() {
        if (!::app.isInitialized) return
        worker.execute {
            val timer = _timer.value
            val json = JSONObject()
                .put("devices", JSONArray(_devices.value.map {
                    JSONObject().put("id", it.id).put("name", it.name).put("kind", it.kind)
                        .put("battery", it.battery ?: JSONObject.NULL).put("charging", it.charging)
                }))
                .put("tasks", JSONArray(_tasks.value.map {
                    JSONObject().put("id", it.id).put("title", it.title).put("done", it.done)
                        .put("created_ms", it.createdMs).put("updated_ms", it.updatedMs)
                        .put("due_ms", it.dueMs ?: JSONObject.NULL)
                }))
                .put("settings", JSONObject().put("focus_quiet", _shared.value.focusQuiet)
                    .put("battery_low", _shared.value.batteryLow).put("battery_full", _shared.value.batteryFull)
                    .put("look", _shared.value.look ?: JSONObject.NULL))
                .put("focus_log", JSONArray(_focusLog.value.map {
                    JSONObject().put("end_ms", it.endMs).put("minutes", it.minutes)
                }))
                .put("moved", timerMovedAway)
                .put("offset", offsetMs)
            if (timer != null) {
                json.put("timer", JSONObject(TimerMath.dump(timer, System.currentTimeMillis() + offsetMs))
                    .put("running", timer.running))
            }
            app.getSharedPreferences("sync-cache", Context.MODE_PRIVATE).edit().putString("last", json.toString())
                .apply()
        }
    }

    private fun restore() {
        if (_timer.value != null || _devices.value.isNotEmpty()) return
        val text = app.getSharedPreferences("sync-cache", Context.MODE_PRIVATE).getString("last", null) ?: return
        try {
            val json = JSONObject(text)
            offsetMs = json.optLong("offset")
            _devices.value = devicesOf(json.getJSONArray("devices")).map { it.copy(online = false) }
            _tasks.value = tasksOf(json.getJSONArray("tasks"))
            _shared.value = sharedOf(json.getJSONObject("settings"))
            val log = json.getJSONArray("focus_log")
            _focusLog.value = (0 until log.length()).map { focusOf(log.getJSONObject(it)) }
            json.optJSONObject("timer")?.let { _timer.value = timerOf(it) }
            timerMovedAway = json.optBoolean("moved")
        } catch (error: Exception) {
            Log.w(TAG, "cache: ${error.message}")
        }
    }

    /** For the screens' clocks: time since boot, ticking. */
    fun uptime() = SystemClock.elapsedRealtime()
}
