// SPDX-License-Identifier: GPL-3.0-or-later
package app.isle.phone.ui

import android.Manifest
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.Context
import android.content.pm.PackageManager
import android.provider.CalendarContract
import android.text.format.DateFormat
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.VolumeOff
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.Bedtime
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.Equalizer
import androidx.compose.material.icons.rounded.PowerSettingsNew
import androidx.compose.material.icons.rounded.Slideshow
import androidx.compose.material.icons.rounded.SystemUpdate
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.isle.phone.Due
import app.isle.phone.Sync
import app.isle.phone.Updates
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.Calendar

// Focus statistics

/** Minutes of finished focus on each of the last seven days (today last), by this phone's day. */
fun focusWeek(log: List<Sync.Focus>, offsetMs: Long, zone: ZoneId, today: LocalDate): List<Int> =
    (6 downTo 0).map { back ->
        val day = today.minusDays(back.toLong())
        log.filter { Instant.ofEpochMilli(it.endMs - offsetMs).atZone(zone).toLocalDate() == day }.sumOf { it.minutes }
    }

fun minutesWords(minutes: Int) = when {
    minutes < 60 -> "$minutes мин"
    minutes % 60 == 0 -> "${minutes / 60} ч"
    else -> "${minutes / 60} ч ${minutes % 60} мин"
}

@Composable
fun FocusCard(modifier: Modifier) {
    val palette = LocalPalette.current
    val look = LocalLook.current
    val log by Sync.focusLog.collectAsStateWithLifecycle()
    val zone = ZoneId.systemDefault()
    val week = focusWeek(log, Sync.offsetMs, zone, LocalDate.now(zone))
    val most = (week.maxOrNull() ?: 0).coerceAtLeast(25)
    val letters = listOf("пн", "вт", "ср", "чт", "пт", "сб", "вс")
    GlassCard(modifier) {
        Row(verticalAlignment = Alignment.Bottom) {
            Column(Modifier.weight(1f)) {
                Text("Фокус сегодня", style = MaterialTheme.typography.labelLarge, color = palette.secondary)
                Text(minutesWords(week.last()), style = MaterialTheme.typography.headlineMedium)
            }
            Column(horizontalAlignment = Alignment.End) {
                Text("За неделю", style = MaterialTheme.typography.labelLarge, color = palette.secondary)
                Text(minutesWords(week.sum()), style = MaterialTheme.typography.titleMedium)
            }
        }
        Spacer(Modifier.height(14.dp))
        Row(Modifier.fillMaxWidth().height(64.dp), horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.Bottom) {
            week.forEachIndexed { index, minutes ->
                val share by animateFloatAsState((minutes / most.toFloat()).coerceIn(0.04f, 1f),
                    Motion.spring(look), label = "bar")
                val day = LocalDate.now(zone).minusDays((6 - index).toLong())
                Column(Modifier.weight(1f).fillMaxHeight(), horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Bottom) {
                    Box(Modifier.fillMaxWidth().fillMaxHeight(share * 0.75f).clip(RoundedCornerShape(6.dp))
                        .background(if (index == 6) palette.accent else palette.accent.copy(alpha = 0.35f)))
                    Text(letters[day.dayOfWeek.value - 1], style = MaterialTheme.typography.labelSmall,
                        color = palette.secondary, modifier = Modifier.padding(top = 4.dp))
                }
            }
        }
    }
}

// Today's calendar, from the phone's own calendars (the Google account already on it)

data class Event(val title: String, val begin: Long, val end: Long, val allDay: Boolean)

private fun today(context: Context): List<Event> {
    val start = Calendar.getInstance().apply {
        set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
    }.timeInMillis
    val uri = CalendarContract.Instances.CONTENT_URI.buildUpon().also {
        android.content.ContentUris.appendId(it, start)
        android.content.ContentUris.appendId(it, start + 24 * 3600_000L)
    }.build()
    val events = mutableListOf<Event>()
    context.contentResolver.query(
        uri,
        arrayOf(CalendarContract.Instances.TITLE, CalendarContract.Instances.BEGIN, CalendarContract.Instances.END,
            CalendarContract.Instances.ALL_DAY),
        "${CalendarContract.Instances.VISIBLE} = 1", null, "${CalendarContract.Instances.BEGIN} ASC",
    )?.use { cursor ->
        while (cursor.moveToNext()) {
            events += Event(cursor.getString(0) ?: "Без названия", cursor.getLong(1), cursor.getLong(2),
                cursor.getInt(3) == 1)
        }
    }
    val now = System.currentTimeMillis()
    return events.filter { it.allDay || it.end > now }.take(6)
}

@Composable
fun CalendarCard(modifier: Modifier) {
    val context = LocalContext.current
    val palette = LocalPalette.current
    var allowed by remember {
        mutableStateOf(context.checkSelfPermission(Manifest.permission.READ_CALENDAR) == PackageManager.PERMISSION_GRANTED)
    }
    var events by remember { mutableStateOf<List<Event>?>(null) }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { allowed = it }
    LaunchedEffect(allowed) {
        while (allowed) {
            events = withContext(Dispatchers.IO) { runCatching { today(context) }.getOrNull() }
            delay(5 * 60_000L)
        }
    }
    GlassCard(modifier, onClick = if (allowed) null else ({ ask.launch(Manifest.permission.READ_CALENDAR) })) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(Icons.Rounded.CalendarMonth, Color(0xFFFF453A))
            Spacer(Modifier.width(12.dp))
            Text("Сегодня", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
        }
        Spacer(Modifier.height(8.dp))
        when {
            !allowed -> Text("Нажмите, чтобы показывать здесь события календаря.", color = palette.secondary)
            events == null -> Text("…", color = palette.secondary)
            events!!.isEmpty() -> Text("Событий больше нет", color = palette.secondary)
            else -> events!!.forEach { event ->
                Row(Modifier.padding(vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.width(3.dp).height(30.dp).clip(RoundedCornerShape(2.dp)).background(palette.accent))
                    Spacer(Modifier.width(10.dp))
                    Column {
                        Text(event.title, style = MaterialTheme.typography.bodyLarge, maxLines = 1,
                            overflow = TextOverflow.Ellipsis)
                        val format = DateFormat.getTimeFormat(context)
                        Text(if (event.allDay) "весь день" else
                            "${format.format(event.begin)} – ${format.format(event.end)}",
                            style = MaterialTheme.typography.bodyMedium, color = palette.secondary)
                    }
                }
            }
        }
    }
}

// A task's due time

/** The system's date and then time pickers; `chosen` gets the moment (this phone's clock), or nothing. */
fun pickDue(context: Context, from: Long?, chosen: (Long) -> Unit) {
    val calendar = Calendar.getInstance().apply {
        timeInMillis = from ?: (System.currentTimeMillis() + 3600_000L)
        if (from == null) set(Calendar.MINUTE, 0)
    }
    DatePickerDialog(context, { _, year, month, day ->
        TimePickerDialog(context, { _, hour, minute ->
            calendar.set(year, month, day, hour, minute, 0)
            chosen(calendar.timeInMillis)
        }, calendar.get(Calendar.HOUR_OF_DAY), calendar.get(Calendar.MINUTE), DateFormat.is24HourFormat(context)).show()
    }, calendar.get(Calendar.YEAR), calendar.get(Calendar.MONTH), calendar.get(Calendar.DAY_OF_MONTH)).show()
}

@Composable
fun DueChip(task: Sync.Task) {
    val context = LocalContext.current
    val palette = LocalPalette.current
    var asking by remember { mutableStateOf(false) }
    val due = task.dueMs?.let { it - Sync.offsetMs }
    val late = due != null && !task.done && Due.late(due, System.currentTimeMillis())
    val words = due?.let { Due.short(it) }
    Box(
        Modifier.clip(RoundedCornerShape(12.dp))
            .background(if (late) palette.danger.copy(alpha = 0.16f) else palette.accent.copy(alpha = 0.12f))
            .springPress({ if (due == null) pickDue(context, null) { Sync.setDue(task, it + Sync.offsetMs) } else asking = true })
            .padding(horizontal = 10.dp, vertical = 6.dp),
    ) {
        if (words == null) {
            Icon(Icons.Rounded.CalendarMonth, "Срок", tint = palette.secondary, modifier = Modifier.size(18.dp))
        } else {
            Text(words, style = MaterialTheme.typography.labelLarge, color = if (late) palette.danger else palette.accent)
        }
    }
    if (asking) {
        AlertDialog(
            onDismissRequest = { asking = false },
            title = { Text("Срок: ${due?.let { Due.long(it) }}") },
            text = { Text("Напоминание придёт на все устройства.") },
            confirmButton = {
                TextButton({
                    asking = false
                    pickDue(context, due) { Sync.setDue(task, it + Sync.offsetMs) }
                }) { Text("Изменить") }
            },
            dismissButton = {
                TextButton({
                    asking = false
                    Sync.setDue(task, null)
                }) { Text("Убрать срок") }
            },
        )
    }
}

// The remote's extras: the computer's apps' sound, its power, the presentation clicker

/** The computer the volume buttons turn pages on, while the Remote tab is open; none when off. */
object Presenter {
    val target = MutableStateFlow<String?>(null)
}

@Composable
fun RemoteExtras(computer: Sync.Device) {
    val palette = LocalPalette.current
    val mixers by Sync.mixers.collectAsStateWithLifecycle()
    val presenting by Presenter.target.collectAsStateWithLifecycle()
    var mixer by remember { mutableStateOf(false) }
    var power by remember { mutableStateOf<String?>(null) }
    val send = { name: String, args: Map<String, Any> -> Sync.command(computer.id, name, args) }
    Spacer(Modifier.height(10.dp))
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        GlassButton(null, Icons.Rounded.Equalizer, prominent = mixer) {
            mixer = !mixer
            if (mixer) Sync.askMixer(computer.id)
        }
        GlassButton(null, Icons.Rounded.Slideshow, prominent = presenting == computer.id) {
            Presenter.target.value = if (presenting == computer.id) null else computer.id
        }
        Spacer(Modifier.weight(1f))
        GlassButton(null, Icons.Rounded.Bedtime) { power = "sleep" }
        GlassButton(null, Icons.Rounded.PowerSettingsNew, danger = true) { power = "shutdown" }
    }
    if (presenting == computer.id) {
        Text("Презентация: кнопки громкости листают слайды вперёд и назад, пока открыт «Пульт».",
            style = MaterialTheme.typography.bodyMedium, color = palette.secondary, modifier = Modifier.padding(top = 8.dp))
    }
    if (mixer) {
        LaunchedEffect(computer.id) {
            // The computer tells its apps again now and then while the list is open.
            while (true) {
                delay(4000)
                Sync.askMixer(computer.id)
            }
        }
        val apps = mixers[computer.id]
        Column(Modifier.padding(top = 8.dp)) {
            when {
                apps == null -> Text("Спрашиваю компьютер…", color = palette.secondary)
                apps.isEmpty() -> Text("Звук сейчас ни у одного приложения", color = palette.secondary)
                else -> apps.forEach { app -> MixerRow(app) { level, muted ->
                    if (muted != null) send("mixer", mapOf("action" to "mute", "id" to app.id, "muted" to muted))
                    else send("mixer", mapOf("action" to "set", "id" to app.id, "level" to level))
                } }
            }
        }
    }
    power?.let { action ->
        AlertDialog(
            onDismissRequest = { power = null },
            title = { Text(if (action == "sleep") "Усыпить ${computer.name}?" else "Выключить ${computer.name}?") },
            text = { Text(if (action == "sleep") "Компьютер уйдёт в сон." else "Несохранённая работа может пропасть.") },
            confirmButton = {
                TextButton({
                    power = null
                    send("power", mapOf("action" to action))
                }) { Text(if (action == "sleep") "Усыпить" else "Выключить", color = if (action == "sleep") palette.accent else palette.danger) }
            },
            dismissButton = { TextButton({ power = null }) { Text("Отмена") } },
        )
    }
}

@Composable
private fun MixerRow(app: Sync.Sound, change: (Int, Boolean?) -> Unit) {
    val palette = LocalPalette.current
    var level by remember(app.id) { mutableFloatStateOf(app.level.toFloat()) }
    var moving by remember { mutableStateOf(false) }
    LaunchedEffect(app.level) { if (!moving) level = app.level.toFloat() }
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(vertical = 2.dp)) {
        Box(Modifier.size(36.dp).clip(RoundedCornerShape(18.dp)).springPress({ change(level.toInt(), !app.muted) }),
            contentAlignment = Alignment.Center) {
            Icon(if (app.muted) Icons.AutoMirrored.Rounded.VolumeOff else Icons.AutoMirrored.Rounded.VolumeUp, null,
                tint = if (app.muted) palette.danger else palette.secondary, modifier = Modifier.size(20.dp))
        }
        Column(Modifier.weight(1f).padding(start = 6.dp)) {
            Text(app.name, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Slider(
                level, { level = it; moving = true },
                valueRange = 0f..100f,
                onValueChangeFinished = { moving = false; change(level.toInt(), null) },
                colors = SliderDefaults.colors(thumbColor = palette.accent, activeTrackColor = palette.accent,
                    inactiveTrackColor = palette.text.copy(alpha = 0.12f)),
                modifier = Modifier.height(28.dp),
            )
        }
        Text("${level.toInt()}", style = MaterialTheme.typography.labelLarge, color = palette.secondary,
            modifier = Modifier.width(34.dp).padding(start = 6.dp))
    }
}

// The update from the person's own server

@Composable
fun UpdateCard(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val palette = LocalPalette.current
    val available by Updates.available.collectAsStateWithLifecycle()
    val step by Updates.step.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    var allowed by remember { mutableStateOf(Updates.allowed(context)) }
    var looked by remember { mutableStateOf(false) }
    var unreachable by remember { mutableStateOf(false) }
    // Looked at again each time the card shows: the service's own look may be hours old.
    LaunchedEffect(Unit) {
        unreachable = !Updates.look(context)
        looked = true
    }
    LifecycleResumeEffect(Unit) {
        allowed = Updates.allowed(context)
        onPauseOrDispose { }
    }
    val installed = remember { context.packageManager.getPackageInfo(context.packageName, 0).versionName }
    GlassCard(modifier) {
        GlassRow(
            available?.let { "Доступна версия ${it.name}" } ?: "Ondaero $installed",
            when (step) {
                Updates.Step.Downloading -> "Скачиваю…"
                Updates.Step.Installing -> "Android спросит, установить ли"
                Updates.Step.Failed -> "Не получилось — попробуйте ещё раз"
                Updates.Step.Idle -> when {
                    available != null -> "Сейчас стоит $installed"
                    unreachable -> "Сервер не ответил"
                    looked -> "Это последняя версия"
                    else -> "Проверяю…"
                }
            },
            leading = { IconTile(Icons.Rounded.SystemUpdate, if (available != null) palette.good else palette.secondary) },
        )
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.padding(top = 6.dp)) {
            if (available != null && !allowed) {
                GlassButton("Разрешить установку", prominent = true) { Updates.allow(context) }
            } else if (available != null) {
                GlassButton("Обновить", prominent = true, feel = Feel.Confirm) {
                    scope.launch { Updates.install(context) }
                }
            } else {
                GlassButton("Проверить") {
                    scope.launch {
                        unreachable = !Updates.look(context)
                        looked = true
                    }
                }
            }
        }
    }
}
