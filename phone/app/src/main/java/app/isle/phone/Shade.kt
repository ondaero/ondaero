// SPDX-License-Identifier: GPL-3.0-or-later
package app.isle.phone

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.RemoteInput
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import app.isle.phone.ui.LookStore
import app.isle.phone.ui.QuickAction
import java.text.DateFormat
import java.util.Date

/**
 * Isle Phone in the system's own places (no imitation of them): the ongoing notification with the timer and the
 * music playing elsewhere and the person's quick actions, a notification as a timer phase ends, and the Quick
 * Settings tiles.
 */
object Shade {
    const val CHANNEL = "isle"
    const val PHASE_CHANNEL = "phase"
    const val NOTE_CHANNEL = "notes"
    const val SHARE_CHANNEL = "shared"
    const val NOTE_ID = 1
    private const val PHASE_ID = 3
    const val TASK_KEY = "task"

    const val ACTION_TIMER = "app.isle.phone.TIMER"
    const val ACTION_SKIP = "app.isle.phone.SKIP"
    const val ACTION_MUSIC = "app.isle.phone.MUSIC"
    const val ACTION_NEXT = "app.isle.phone.NEXT"
    const val ACTION_TASK = "app.isle.phone.TASK"

    fun channels(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL, "Ondaero в шторке", NotificationManager.IMPORTANCE_LOW).apply {
                description = "Таймер, музыка на других устройствах и быстрые действия"
                setShowBadge(false)
            }
        )
        manager.createNotificationChannel(
            NotificationChannel(PHASE_CHANNEL, "Конец фазы таймера", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Когда кончается фокус или перерыв"
            }
        )
        manager.createNotificationChannel(
            NotificationChannel(NOTE_CHANNEL, "Напоминания и батарея", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Напоминания задач и батарея других устройств"
            }
        )
        manager.createNotificationChannel(
            NotificationChannel(SHARE_CHANNEL, "С компьютера", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Ссылки, текст и файлы, отправленные с компьютера"
            }
        )
    }

    /** The song another device plays, the one told last: (device id, its name, the song). */
    fun remoteSong(): Triple<String, String, Sync.Media>? {
        val names = Sync.devices.value.associate { it.id to it.name }
        return Sync.media.value.entries
            .filter { it.key != Sync.me }
            .maxByOrNull { (if (it.value.playing) 1L shl 50 else 0L) + it.value.atMs }
            ?.let { Triple(it.key, names[it.key] ?: "другом устройстве", it.value) }
    }

    /** The ongoing notification, as things stand. */
    fun ongoing(context: Context, status: Sync.Status): Notification {
        val look = LookStore.load(context)
        val timer = Sync.timer.value?.takeIf { look.notifyTimer && it.phase != "idle" }
        val song = remoteSong()?.takeIf { look.notifyMusic }
        val open = PendingIntent.getActivity(
            context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE
        )
        val builder = Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_island)
            .setContentIntent(open)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setCategory(Notification.CATEGORY_STATUS)
            .setColor(0xFF0A84FF.toInt())
        val music = song?.let { (_, where, media) ->
            "${if (media.playing) "♪" else "❚❚"} ${media.title}${if (media.artist.isNotEmpty()) " — ${media.artist}" else ""} · $where"
        }
        when {
            timer != null -> {
                val name = phaseName(timer.phase)
                if (timer.running && timer.endsAtMs != null) {
                    // The system counts down by itself: no update each second.
                    builder.setContentTitle(name)
                        .setUsesChronometer(true)
                        .setChronometerCountDown(true)
                        .setWhen(timer.endsAtMs - Sync.offsetMs)
                        .setShowWhen(true)
                    builder.setSubText("до ${DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(timer.endsAtMs - Sync.offsetMs))}")
                } else {
                    builder.setContentTitle("$name · пауза").setSubText("осталось ${clock(timer.remainingMs)}")
                }
                builder.setContentText(music ?: "Общий таймер на всех устройствах")
            }
            music != null -> builder.setContentTitle(song.third.title)
                .setContentText("${song.third.artist.ifEmpty { song.third.app }} · на ${song.second}")
            else -> builder.setContentTitle(statusWords(status))
                .setContentText(devicesWords())
        }
        if (timer?.running == true && timer.endsAtMs != null) {
            // A Live Update (Android 16+): the countdown as a chip in the status bar and on the lock screen. Only while
            // a phase runs, as the system asks of them.
            builder.setStyle(Notification.BigTextStyle().bigText(music ?: "Общий таймер на всех устройствах"))
            builder.addExtras(android.os.Bundle().apply {
                putBoolean("android.requestPromotedOngoing", true)
                putString("android.shortCriticalText", shortName(timer.phase))
            })
        }
        // The lock screen shows the timer, not what plays.
        builder.setVisibility(Notification.VISIBILITY_PRIVATE)
        builder.setPublicVersion(
            Notification.Builder(context, CHANNEL).setSmallIcon(R.drawable.ic_island)
                .setContentTitle(timer?.let { phaseName(it.phase) } ?: "Ondaero")
                .apply {
                    if (timer?.running == true && timer.endsAtMs != null) {
                        setUsesChronometer(true).setChronometerCountDown(true).setWhen(timer.endsAtMs - Sync.offsetMs)
                            .setShowWhen(true)
                    }
                }
                .build()
        )
        for (action in look.actions.sortedBy { it.ordinal }) {
            val built = action(context, action, Sync.timer.value, song?.third) ?: continue
            builder.addAction(built)
            if (builder.build().actions.size >= 3) break
        }
        return builder.build()
    }

    private fun action(context: Context, action: QuickAction, timer: Sync.Timer?, song: Sync.Media?): Notification.Action? {
        fun pending(name: String, code: Int, mutable: Boolean = false) = PendingIntent.getBroadcast(
            context, code, Intent(context, ShadeReceiver::class.java).setAction(name),
            if (mutable) PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            else PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        fun icon(id: Int) = Icon.createWithResource(context, id)
        return when (action) {
            QuickAction.Timer -> Notification.Action.Builder(
                icon(if (timer?.running == true) R.drawable.ic_pause else R.drawable.ic_play),
                if (timer?.running == true) "Пауза" else "Таймер", pending(ACTION_TIMER, 10),
            ).build()
            QuickAction.Skip -> timer?.takeIf { it.phase != "idle" }?.let {
                Notification.Action.Builder(icon(R.drawable.ic_skip), "Дальше", pending(ACTION_SKIP, 11)).build()
            }
            QuickAction.Music -> song?.let {
                Notification.Action.Builder(icon(if (it.playing) R.drawable.ic_pause else R.drawable.ic_play),
                    if (it.playing) "Пауза ♪" else "Играть ♪", pending(ACTION_MUSIC, 12)).build()
            }
            QuickAction.Next -> song?.let {
                Notification.Action.Builder(icon(R.drawable.ic_skip), "Следующий", pending(ACTION_NEXT, 13)).build()
            }
            QuickAction.Task -> Notification.Action.Builder(icon(R.drawable.ic_add), "Задача",
                pending(ACTION_TASK, 14, mutable = true))
                .addRemoteInput(RemoteInput.Builder(TASK_KEY).setLabel("Новая задача").build())
                .setAllowGeneratedReplies(false)
                .build()
        }
    }

    /** A phase of the timer has ended. */
    fun phaseEnded(context: Context, finished: String, next: Sync.Timer) {
        if (!LookStore.load(context).phaseAlerts) return
        val title = when (finished) {
            "focus" -> "Фокус окончен"
            else -> "Перерыв окончен"
        }
        val text = when {
            next.running -> "${phaseName(next.phase)} уже идёт"
            next.phase == "idle" -> "Таймер остановлен"
            else -> "Дальше — ${phaseName(next.phase).lowercase()}"
        }
        val open = PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val builder = Notification.Builder(context, PHASE_CHANNEL)
            .setSmallIcon(R.drawable.ic_island)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(open)
            .setAutoCancel(true)
            .setCategory(Notification.CATEGORY_REMINDER)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
        if (!next.running && next.phase != "idle") {
            builder.addAction(Notification.Action.Builder(Icon.createWithResource(context, R.drawable.ic_play), "Начать",
                PendingIntent.getBroadcast(context, 20, Intent(context, ShadeReceiver::class.java).setAction(ACTION_TIMER),
                    PendingIntent.FLAG_IMMUTABLE)).build())
        }
        try {
            context.getSystemService(NotificationManager::class.java).notify(PHASE_ID, builder.build())
        } catch (error: SecurityException) {
            // Notifications not allowed.
        }
    }

    /** The notes of the phone's own channel put away (the service starting: what was told before is old). */
    fun clearNotes(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.activeNotifications.filter { it.notification.channelId == NOTE_CHANNEL }.forEach { manager.cancel(it.id) }
    }

    /** A note for the phone itself: a reminder, another device's battery, what came from a computer. */
    fun note(context: Context, title: String, text: String, channel: String = NOTE_CHANNEL, tap: PendingIntent? = null) {
        val builder = Notification.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_island)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setAutoCancel(true)
            .setContentIntent(tap ?: PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java),
                PendingIntent.FLAG_IMMUTABLE))
        try {
            context.getSystemService(NotificationManager::class.java)
                // The same words replace the note before, never pile up.
                .notify(1000 + ("$title\u001f$text".hashCode() and 0xFFFFF), builder.build())
        } catch (error: SecurityException) {
            // Notifications not allowed.
        }
    }

    private fun shortName(phase: String) = when (phase) {
        "focus" -> "Фокус"
        "long_break", "short_break" -> "Отдых"
        else -> "Ondaero"
    }

    fun phaseName(phase: String) = when (phase) {
        "focus" -> "Фокус"
        "short_break" -> "Перерыв"
        "long_break" -> "Длинный перерыв"
        else -> "Таймер"
    }

    private fun clock(ms: Long): String {
        val seconds = (ms + 999) / 1000
        return "%d:%02d".format(seconds / 60, seconds % 60)
    }

    private fun statusWords(status: Sync.Status) = when (status) {
        Sync.Status.Online -> "На связи"
        Sync.Status.Connecting -> "Подключаюсь к серверу…"
        Sync.Status.NoServer -> "Укажите адрес сервера"
        Sync.Status.Refused -> "Сервер не пускает: проверьте токен"
        Sync.Status.Off -> "Выключено"
    }

    private fun devicesWords(): String {
        val online = Sync.devices.value.filter { it.online && it.id != Sync.me }.map { it.name }
        return if (online.isEmpty()) "Других устройств в сети нет" else online.joinToString(" · ")
    }

    /** What a quick action asks, wherever it was pressed (the notification, a tile). */
    fun act(context: Context, action: String, task: String? = null) {
        if (Sync.status.value != Sync.Status.Online) LinkService.start(context)
        when (action) {
            ACTION_TIMER -> Sync.timer(if (Sync.timer.value?.running == true) "pause" else "start")
            ACTION_SKIP -> Sync.timer("skip")
            ACTION_MUSIC -> remoteSong()?.let { Sync.command(it.first, "media", mapOf("action" to "play_pause")) }
            ACTION_NEXT -> remoteSong()?.let { Sync.command(it.first, "media", mapOf("action" to "next")) }
            ACTION_TASK -> if (!task.isNullOrBlank()) Sync.addTask(task)
        }
    }
}

/** The notification's buttons. */
class ShadeReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        Sync.warm(context)
        if (intent.action == Widgets.ACTION_TOGGLE_TASK) {
            if (Sync.status.value != Sync.Status.Online) LinkService.start(context)
            val id = intent.getStringExtra(Widgets.EXTRA_TASK)
            Sync.tasks.value.firstOrNull { it.id == id }?.let { Sync.setDone(it, true) }
            Widgets.refresh(context)
            return
        }
        val task = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(Shade.TASK_KEY)?.toString()
        Shade.act(context, intent.action ?: return, task)
        Widgets.refresh(context)
        // The reply field put back, the notification as it now is.
        LinkService.instance?.refresh()
    }
}

/** The Quick Settings tiles, told to look again. */
object Tiles {
    /** The system's own offer to add a tile to the panel (Android 13+). */
    fun offer(context: Context, timer: Boolean) {
        if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.TIRAMISU) return
        val bar = context.getSystemService(android.app.StatusBarManager::class.java)
        val (tile, label, icon) = if (timer) Triple(TimerTile::class.java, "Таймер", R.drawable.ic_timer)
        else Triple(MusicTile::class.java, "Музыка", R.drawable.ic_music)
        bar.requestAddTileService(ComponentName(context, tile), label, Icon.createWithResource(context, icon),
            context.mainExecutor) { }
    }

    fun refresh(context: Context) {
        for (tile in listOf(TimerTile::class.java, MusicTile::class.java)) {
            try {
                TileService.requestListeningState(context, ComponentName(context, tile))
            } catch (error: Exception) {
                // Not added to the panel.
            }
        }
    }
}

/** The shared timer: start and pause from the panel; when it ends, by the clock. */
class TimerTile : TileService() {
    override fun onStartListening() {
        val tile = qsTile ?: return
        val timer = Sync.timer.value
        tile.icon = Icon.createWithResource(this, R.drawable.ic_timer)
        when {
            timer == null || Sync.status.value != Sync.Status.Online && timer.phase == "idle" -> {
                tile.label = "Таймер"
                tile.subtitle = if (timer == null) "Нет связи" else "Не запущен"
                tile.state = Tile.STATE_INACTIVE
            }
            timer.running && timer.endsAtMs != null -> {
                tile.label = Shade.phaseName(timer.phase)
                tile.subtitle = "до " + DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(timer.endsAtMs - Sync.offsetMs))
                tile.state = Tile.STATE_ACTIVE
            }
            timer.phase == "idle" -> {
                tile.label = "Таймер"
                tile.subtitle = "${timer.config.focus} мин фокуса"
                tile.state = Tile.STATE_INACTIVE
            }
            else -> {
                tile.label = Shade.phaseName(timer.phase)
                tile.subtitle = "Пауза"
                tile.state = Tile.STATE_INACTIVE
            }
        }
        tile.updateTile()
    }

    override fun onClick() {
        Shade.act(this, Shade.ACTION_TIMER)
    }
}

/** What plays on another device: play and pause from the panel. */
class MusicTile : TileService() {
    override fun onStartListening() {
        val tile = qsTile ?: return
        val song = Shade.remoteSong()
        tile.icon = Icon.createWithResource(this, R.drawable.ic_music)
        if (song == null) {
            tile.label = "Музыка"
            tile.subtitle = "Нигде не играет"
            tile.state = Tile.STATE_UNAVAILABLE
        } else {
            tile.label = song.third.title
            tile.subtitle = "на ${song.second}"
            tile.state = if (song.third.playing) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
        }
        tile.updateTile()
    }

    override fun onClick() {
        Shade.act(this, Shade.ACTION_MUSIC)
    }
}
