// SPDX-License-Identifier: GPL-3.0-or-later
package app.isle.phone.ui

import android.Manifest
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.BatteryChargingFull
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Dns
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.MusicNote
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.Palette
import androidx.compose.material.icons.rounded.PowerSettingsNew
import androidx.compose.material.icons.rounded.Security
import androidx.compose.material.icons.rounded.DoNotDisturbOn
import androidx.compose.material.icons.rounded.Timer
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.isle.phone.Hub
import app.isle.phone.LinkService
import app.isle.phone.NoteListener
import app.isle.phone.Sync
import app.isle.phone.Tiles

@Composable
fun SettingsScreen(state: LazyListState, padding: PaddingValues) {
    val look = LocalLook.current
    var page by rememberSaveable { mutableStateOf("main") }
    BackHandler(page != "main") { page = "main" }
    val lookState = rememberLazyListState()
    AnimatedContent(
        page,
        transitionSpec = {
            val forward = targetState != "main"
            (slideInHorizontally(Motion.spring(look)) { if (forward) it / 3 else -it / 3 } + fadeIn(Motion.spring(look)))
                .togetherWith(slideOutHorizontally(Motion.spring(look)) { if (forward) -it / 3 else it / 3 } +
                    fadeOut(Motion.spring(look)))
        },
        label = "settings",
    ) { shown ->
        when (shown) {
            "look" -> LookScreen(lookState, padding) { page = "main" }
            else -> MainSettings(state, padding) { page = "look" }
        }
    }
}

@Composable
private fun MainSettings(state: LazyListState, padding: PaddingValues, openLook: () -> Unit) {
    val context = LocalContext.current
    val palette = LocalPalette.current
    val prefs = Hub.prefs(context)
    var hubs by remember { mutableStateOf(prefs.getString("hubs", "") ?: "") }
    var token by remember { mutableStateOf(Hub.setupToken(context)) }
    var name by remember { mutableStateOf(Hub.deviceName(context)) }
    var code by remember { mutableStateOf("") }
    var said by remember { mutableStateOf<String?>(null) }
    var resumed by remember { mutableIntStateOf(0) }
    val pairing by Sync.pairing.collectAsStateWithLifecycle()
    val haptics = rememberHaptics()
    LifecycleResumeEffect(Unit) {
        resumed++
        onPauseOrDispose { }
    }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { resumed++ }
    val approve = { given: String ->
        said = "Проверяю…"
        Thread {
            val error = Hub.approve(context, given)
            said = error?.let { "Не вышло: $it" } ?: "Устройство подключено"
        }.start()
    }
    Page("Настройки", state, padding) {
        item(key = "look") {
            GlassCard(onClick = openLook) {
                GlassRow("Внешний вид", "Тема, цвет, стекло, размер, анимации",
                    leading = { IconTile(Icons.Rounded.Palette, palette.accent) }) {
                    Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = palette.secondary)
                }
            }
        }
        item(key = "all-title") { SectionTitle("На всех устройствах") }
        item(key = "all") { SharedSettings(resumed) }
        item(key = "update-title") { SectionTitle("Обновление") }
        item(key = "update") { UpdateCard() }
        item(key = "server-title") { SectionTitle("Сервер") }
        item(key = "server") {
            GlassCard {
                Field("Адреса сервера, по одному в строке", hubs, { hubs = it }, lines = 2,
                    keyboard = KeyboardType.Uri)
                Field("Токен настройки", token, { token = it }, secret = true)
                Field("Имя телефона", name, { name = it })
                Spacer(Modifier.height(12.dp))
                GlassButton("Сохранить и подключить", Icons.Rounded.Dns, prominent = true, feel = Feel.Confirm) {
                    prefs.edit().putString("hubs", hubs.trim()).putString("token", token.trim())
                        .putString("name", name.trim()).putBoolean("on", true).apply()
                    LinkService.start(context)
                    Sync.restart(context)
                }
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            item(key = "tiles-title") { SectionTitle("Плитки в быстрых настройках") }
            item(key = "tiles") {
                GlassCard(padding = 14.dp) {
                    Text("Система спросит, добавить ли плитку в шторку.", color = palette.secondary,
                        modifier = Modifier.padding(start = 4.dp, bottom = 8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        GlassButton("Таймер", Icons.Rounded.Timer) { Tiles.offer(context, timer = true) }
                        GlassButton("Музыка", Icons.Rounded.MusicNote) { Tiles.offer(context, timer = false) }
                    }
                }
            }
        }
        item(key = "pair-title") { SectionTitle("Подключить компьютер") }
        item(key = "pair") {
            GlassCard {
                pairing?.let { request ->
                    Text("Просит подключиться: $request", style = MaterialTheme.typography.titleMedium)
                    Spacer(Modifier.height(8.dp))
                    GlassButton("Разрешить", Icons.Rounded.Check, prominent = true, feel = Feel.Confirm) {
                        approve(request.substringAfterLast("· "))
                    }
                    Spacer(Modifier.height(12.dp))
                }
                Text("Введите код, который показывает компьютер.", color = palette.secondary)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.weight(1f)) { Field("ABCD-EFGH", code, { code = it.uppercase() }) }
                    Spacer(Modifier.width(10.dp))
                    GlassButton(null, Icons.Rounded.Link, prominent = code.isNotBlank()) { approve(code) }
                }
                said?.let { Text(it, color = palette.secondary, modifier = Modifier.padding(top = 8.dp)) }
            }
        }
        item(key = "tell-title") { SectionTitle("Что передавать") }
        item(key = "tell") {
            GlassCard(padding = 14.dp) {
                FeatureRow(Hub.Feature.Notes, "Уведомления", Icons.Rounded.Notifications, palette.danger)
                FeatureRow(Hub.Feature.Calls, "Звонки", Icons.Rounded.Call, palette.good)
                FeatureRow(Hub.Feature.Battery, "Заряд", Icons.Rounded.BatteryChargingFull, Color(0xFFFFD60A))
                FeatureRow(Hub.Feature.Media, "Музыка", Icons.Rounded.MusicNote, palette.accent)
            }
        }
        item(key = "allow-title") { SectionTitle("Разрешения") }
        item(key = "allow") {
            @Suppress("UNUSED_EXPRESSION") resumed
            GlassCard(padding = 14.dp) {
                Permission("Доступ к уведомлениям", notesAllowed(context)) {
                    context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
                }
                val phone = phonePermissions()
                Permission("Звонки, контакты, уведомления", phone.all {
                    context.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED
                }) { ask.launch(phone) }
                val power = context.getSystemService(PowerManager::class.java)
                Permission("Работа в фоне без ограничений", power.isIgnoringBatteryOptimizations(context.packageName)) {
                    context.startActivity(
                        Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${context.packageName}"))
                    )
                }
            }
        }
        item(key = "off") {
            GlassCard(onClick = {
                haptics(Feel.Reject)
                prefs.edit().putBoolean("on", false).apply()
                LinkService.stop(context)
            }) {
                GlassRow("Выключить Ondaero", "Связь с сервером и шторка остановятся",
                    leading = { IconTile(Icons.Rounded.PowerSettingsNew, palette.danger) })
            }
        }
    }
}

/** A field on glass: its label above, what is typed under. */
@Composable
fun Field(
    label: String,
    value: String,
    onChange: (String) -> Unit,
    lines: Int = 1,
    secret: Boolean = false,
    keyboard: KeyboardType = KeyboardType.Text,
) {
    val palette = LocalPalette.current
    Column(Modifier.padding(vertical = 6.dp)) {
        Text(label, style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(start = 4.dp, bottom = 6.dp))
        BasicTextField(
            value, onChange,
            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp))
                .background(palette.text.copy(alpha = if (palette.dark) 0.08f else 0.05f))
                .padding(horizontal = 14.dp, vertical = 12.dp),
            textStyle = MaterialTheme.typography.bodyLarge,
            cursorBrush = SolidColor(palette.accent),
            singleLine = lines == 1,
            minLines = lines,
            visualTransformation = if (secret) PasswordVisualTransformation() else VisualTransformation.None,
            keyboardOptions = KeyboardOptions(keyboardType = keyboard),
        )
    }
}

@Composable
private fun FeatureRow(feature: Hub.Feature, label: String, icon: ImageVector, color: Color) {
    val context = LocalContext.current
    var on by remember { mutableStateOf(Hub.has(context, feature)) }
    Toggle(label, on, icon, color) {
        on = it
        Hub.prefs(context).edit().putBoolean(feature.key, it).apply()
    }
}

@Composable
fun Toggle(label: String, on: Boolean, icon: ImageVector? = null, color: Color? = null, subtitle: String? = null,
    change: (Boolean) -> Unit) {
    val palette = LocalPalette.current
    val haptics = rememberHaptics()
    GlassRow(label, subtitle, leading = icon?.let { { IconTile(it, color ?: palette.accent) } },
        onClick = { change(!on) }) {
        Switch(
            checked = on,
            onCheckedChange = {
                haptics(Feel.Tick)
                change(it)
            },
            colors = SwitchDefaults.colors(checkedTrackColor = palette.good, checkedThumbColor = Color.White,
                uncheckedBorderColor = Color.Transparent,
                uncheckedTrackColor = palette.text.copy(alpha = 0.12f), uncheckedThumbColor = Color.White),
        )
    }
}

/** What every device of the person shares: quiet while focusing, the battery's news. */
@Composable
private fun SharedSettings(resumed: Int) {
    val context = LocalContext.current
    val palette = LocalPalette.current
    val shared by Sync.shared.collectAsStateWithLifecycle()
    val quiet = remember(resumed) { app.isle.phone.Asks.canQuiet(context) }
    GlassCard(padding = 14.dp) {
        Toggle("Тишина во время фокуса", shared.focusQuiet, Icons.Rounded.DoNotDisturbOn, palette.accent,
            "«Не беспокоить» на телефоне, на компьютерах — без всплывающих уведомлений") {
            Sync.setShared("focus_quiet", it)
        }
        if (shared.focusQuiet && !quiet) {
            Permission("Разрешить телефону включать «Не беспокоить»", false) {
                context.startActivity(android.content.Intent(android.provider.Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS))
            }
        }
        Level("Сказать, когда батарея ниже", shared.batteryLow.toFloat() / 50f,
            if (shared.batteryLow == 0) "никогда" else "${shared.batteryLow}%") { value ->
            val step = (value * 10).toInt() * 5
            if (step != shared.batteryLow) Sync.setShared("battery_low", step)
        }
        Level("Сказать, когда заряд дошёл до", if (shared.batteryFull == 0) 0f else (shared.batteryFull - 50) / 50f,
            if (shared.batteryFull == 0) "никогда" else "${shared.batteryFull}%") { value ->
            val step = if (value < 0.05f) 0 else 50 + (value * 10).toInt() * 5
            if (step != shared.batteryFull) Sync.setShared("battery_full", step)
        }
        Text("Предупреждение приходит на остальные устройства.", style = MaterialTheme.typography.bodyMedium,
            color = palette.secondary, modifier = Modifier.padding(start = 4.dp, top = 4.dp))
    }
}

@Composable
private fun Permission(label: String, done: Boolean, allow: () -> Unit) {
    val palette = LocalPalette.current
    GlassRow(label, leading = { IconTile(Icons.Rounded.Security, if (done) palette.good else palette.secondary) },
        onClick = if (done) null else allow) {
        Text(if (done) "Есть" else "Разрешить",
            style = MaterialTheme.typography.labelLarge.copy(color = if (done) palette.good else palette.accent))
    }
}

private fun phonePermissions(): Array<String> = listOfNotNull(
    Manifest.permission.READ_PHONE_STATE,
    Manifest.permission.READ_CALL_LOG,
    Manifest.permission.READ_CONTACTS,
    Manifest.permission.ANSWER_PHONE_CALLS,
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) Manifest.permission.POST_NOTIFICATIONS else null,
).toTypedArray()

private fun notesAllowed(context: Context): Boolean {
    val enabled = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners").orEmpty()
    val own = ComponentName(context, NoteListener::class.java).flattenToString()
    return enabled.split(':').any { it == own }
}

// Look

@Composable
private fun LookScreen(state: LazyListState, padding: PaddingValues, back: () -> Unit) {
    val context = LocalContext.current
    val look = LocalLook.current
    val palette = LocalPalette.current
    val set = { change: (Look) -> Look ->
        LookStore.update(context, change = change)
        LinkService.instance?.refresh()
        Tiles.refresh(context)
    }
    Page("Внешний вид", state, padding) {
        item(key = "back") {
            Row(Modifier.clip(CircleShape).clickable(onClick = back).padding(6.dp),
                verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.AutoMirrored.Rounded.ArrowBack, null, tint = palette.accent)
                Spacer(Modifier.width(6.dp))
                Text("Настройки", style = MaterialTheme.typography.labelLarge.copy(color = palette.accent))
            }
        }
        item(key = "theme-title") { SectionTitle("Тема") }
        item(key = "theme") {
            GlassCard(padding = 8.dp) {
                Segmented(ThemeMode.entries.map { it.label }, ThemeMode.entries.indexOf(look.theme)) { index ->
                    set { it.copy(theme = ThemeMode.entries[index]) }
                }
            }
        }
        item(key = "accent-title") { SectionTitle("Цвет") }
        item(key = "accent") {
            GlassCard {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Accent.entries.forEach { accent ->
                        val color = if (accent == Accent.Wallpaper) MaterialTheme.colorScheme.primary.takeIf {
                            look.accent == Accent.Wallpaper
                        } ?: Color(accent.argb) else Color(accent.argb)
                        val chosen = look.accent == accent
                        Box(
                            Modifier.size(38.dp).clip(CircleShape)
                                .border(if (chosen) 2.5.dp else 0.dp, palette.text, CircleShape)
                                .padding(if (chosen) 4.dp else 0.dp).clip(CircleShape)
                                .background(
                                    if (accent == Accent.Wallpaper) androidx.compose.ui.graphics.Brush.sweepGradient(
                                        listOf(Color(0xFFFF375F), Color(0xFFFF9F0A), Color(0xFF30D158),
                                            Color(0xFF0A84FF), Color(0xFF5E5CE6), Color(0xFFFF375F)),
                                    ) else SolidColor(color),
                                )
                                .springPress({ set { it.copy(accent = accent) } }, Feel.Tick),
                        )
                    }
                }
                Spacer(Modifier.height(8.dp))
                Text(
                    if (look.accent == Accent.Wallpaper) "Цвет берётся из обоев (Android 12+)" else look.accent.label,
                    style = MaterialTheme.typography.labelMedium,
                )
            }
        }
        item(key = "glass-title") { SectionTitle("Стекло") }
        item(key = "glass") {
            GlassCard {
                Level("Прозрачность", look.transparency, "${(look.transparency * 100).toInt()}%") { v ->
                    set { it.copy(transparency = v) }
                }
                Level("Размытие", look.blur, "${look.blurDp.toInt()} dp", enabled = !look.simple) { v ->
                    set { it.copy(blur = v) }
                }
                Level("Скругление", (look.radius - 8f) / 32f, "${look.radius.toInt()} dp") { v ->
                    set { it.copy(radius = 8f + v * 32f) }
                }
                Toggle("Упрощённые эффекты", look.simple, subtitle = "Без размытия: бережёт заряд на слабых телефонах") {
                    v -> set { it.copy(simple = v) }
                }
            }
        }
        item(key = "size-title") { SectionTitle("Размер и движение") }
        item(key = "size") {
            GlassCard {
                Level("Размер элементов", (look.scale - 0.85f) / 0.35f, "${(look.scale * 100).toInt()}%") { v ->
                    set { it.copy(scale = 0.85f + v * 0.35f) }
                }
                Level("Скорость анимаций", (look.speed - 0.5f) / 1.5f, "×%.1f".format(look.speed)) { v ->
                    set { it.copy(speed = 0.5f + v * 1.5f) }
                }
                Toggle("Тактильная отдача", look.haptics) { v -> set { it.copy(haptics = v) } }
            }
        }
        item(key = "shade-title") { SectionTitle("Шторка и уведомления") }
        item(key = "shade") {
            GlassCard {
                Toggle("Таймер в уведомлении", look.notifyTimer) { v -> set { it.copy(notifyTimer = v) } }
                Toggle("Музыка в уведомлении", look.notifyMusic) { v -> set { it.copy(notifyMusic = v) } }
                Toggle("Сигнал о конце фазы таймера", look.phaseAlerts) { v -> set { it.copy(phaseAlerts = v) } }
            }
        }
        item(key = "actions-title") { SectionTitle("Быстрые действия в шторке") }
        item(key = "actions") {
            GlassCard {
                QuickAction.entries.forEach { action ->
                    Toggle(action.label, action in look.actions) { v ->
                        set { it.copy(actions = if (v) it.actions + action else it.actions - action) }
                    }
                }
                Text("В уведомлении помещаются три кнопки: первые три включённых.",
                    style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(top = 6.dp))
            }
        }
        item(key = "reset") {
            GlassButton("Как было", danger = true, feel = Feel.Reject) {
                LookStore.reset(context)
                LinkService.instance?.refresh()
            }
        }
    }
}

/** A level with a slider, its value at its end. */
@Composable
private fun Level(label: String, value: Float, shown: String, enabled: Boolean = true, change: (Float) -> Unit) {
    val palette = LocalPalette.current
    val haptics = rememberHaptics()
    Column(Modifier.padding(vertical = 4.dp)) {
        Row {
            Text(label, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
            Text(shown, style = MaterialTheme.typography.labelMedium)
        }
        Slider(
            value = value.coerceIn(0f, 1f),
            onValueChange = change,
            onValueChangeFinished = { haptics(Feel.Tick) },
            enabled = enabled,
            colors = SliderDefaults.colors(thumbColor = Color.White, activeTrackColor = palette.accent,
                inactiveTrackColor = palette.text.copy(alpha = 0.12f)),
        )
    }
}

/** A segmented control: the chosen one under a light that slides on a spring. */
@Composable
fun Segmented(options: List<String>, selected: Int, choose: (Int) -> Unit) {
    val palette = LocalPalette.current
    val look = LocalLook.current
    val haptics = rememberHaptics()
    BoxWithConstraints(Modifier.fillMaxWidth().height(40.dp).clip(RoundedCornerShape(12.dp))
        .background(palette.text.copy(alpha = 0.06f)).padding(3.dp)) {
        val width = maxWidth / options.size
        val x by androidx.compose.animation.core.animateDpAsState(width * selected, Motion.spring(look, bouncy = true),
            label = "segment")
        Box(Modifier.offset { androidx.compose.ui.unit.IntOffset(x.roundToPx(), 0) }.width(width).fillMaxHeight().clip(RoundedCornerShape(10.dp))
            .background(if (palette.dark) Color(0xFF636366) else Color.White))
        Row(Modifier.fillMaxWidth().fillMaxHeight()) {
            options.forEachIndexed { index, option ->
                Box(
                    Modifier.weight(1f).fillMaxHeight().clickable(
                        remember { androidx.compose.foundation.interaction.MutableInteractionSource() }, indication = null,
                    ) {
                        if (index != selected) haptics(Feel.Tick)
                        choose(index)
                    },
                    contentAlignment = Alignment.Center,
                ) { Text(option, style = MaterialTheme.typography.labelLarge) }
            }
        }
    }
}
