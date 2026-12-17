// SPDX-License-Identifier: GPL-3.0-or-later
package app.isle.phone

import android.content.Context
import android.content.Intent
import android.graphics.Color as AndroidColor
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Computer
import androidx.compose.material.icons.rounded.Laptop
import androidx.compose.material.icons.rounded.PhoneAndroid
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.isle.phone.ui.GlassCard
import app.isle.phone.ui.GlassRow
import app.isle.phone.ui.IconTile
import app.isle.phone.ui.IsleTheme
import app.isle.phone.ui.LocalPalette
import app.isle.phone.ui.LookStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okio.BufferedSink
import okio.source
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * «Отправить через Ondaero» in the share sheet: a link opens on the device, text lands on its clipboard, a photo or file
 * is saved in its Downloads. The device (a computer or another phone) is picked on a glass sheet over what was shared
 * from.
 */
class ShareActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        LookStore.load(this)
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.auto(AndroidColor.TRANSPARENT, AndroidColor.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.auto(AndroidColor.TRANSPARENT, AndroidColor.TRANSPARENT),
        )
        Sync.warm(this)
        if (Hub.configured(this) && Hub.on(this)) LinkService.start(this)
        val given = Shared.of(intent)
        if (given == null) {
            finish()
            return
        }
        setContent { IsleTheme { Sheet(given) { finish() } } }
    }
}

/** What was shared: a link, words, or files. */
data class Shared(val text: String?, val files: List<Uri>) {
    val what: String
        get() = when {
            files.size > 1 -> "${files.size} файла"
            files.size == 1 -> "Файл"
            text != null && Asks.link(text) -> "Ссылка"
            else -> "Текст"
        }

    companion object {
        fun of(intent: Intent): Shared? {
            val text = intent.getStringExtra(Intent.EXTRA_TEXT)?.trim()?.takeIf { it.isNotEmpty() }
            @Suppress("DEPRECATION")
            val files = when (intent.action) {
                Intent.ACTION_SEND -> listOfNotNull(intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
                Intent.ACTION_SEND_MULTIPLE -> intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
                else -> emptyList()
            }
            return if (text == null && files.isEmpty()) null else Shared(text, files)
        }
    }
}

/** Sending, off the main thread: files first to the server, then the computer told. */
object Sender {
    private val client = OkHttpClient.Builder().connectTimeout(5, TimeUnit.SECONDS)
        .writeTimeout(5, TimeUnit.MINUTES).readTimeout(60, TimeUnit.SECONDS).build()

    suspend fun send(context: Context, to: String, shared: Shared): Boolean = withContext(Dispatchers.IO) {
        // The line may be coming up (the sheet opened with the app closed).
        repeat(40) { if (Sync.status.value != Sync.Status.Online) delay(200) }
        if (Sync.status.value != Sync.Status.Online) return@withContext false
        for (uri in shared.files) {
            val sent = upload(context, uri) ?: return@withContext false
            Sync.command(to, "file", mapOf("id" to sent.getString("id"), "name" to sent.getString("name"),
                "size" to sent.getLong("size")))
        }
        val text = shared.text
        if (text != null) {
            // A link alone opens; any other text goes to the clipboard.
            if (Asks.link(text)) Sync.command(to, "open", mapOf("url" to text))
            else Sync.command(to, "clip", mapOf("text" to text))
        }
        true
    }

    /** The file put on the server, at the first of its addresses that takes it. */
    private fun upload(context: Context, uri: Uri): JSONObject? =
        Hub.ordered(context).firstNotNullOfOrNull { upload(context, uri, it) }

    private fun upload(context: Context, uri: Uri, address: String): JSONObject? {
        val resolver = context.contentResolver
        var name = "file"
        var size = -1L
        resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use {
            if (it.moveToFirst()) {
                name = it.getString(0) ?: name
                if (!it.isNull(1)) size = it.getLong(1)
            }
        }
        val body = object : RequestBody() {
            override fun contentType() = resolver.getType(uri)?.toMediaTypeOrNull()
            override fun contentLength() = size
            override fun writeTo(sink: BufferedSink) {
                resolver.openInputStream(uri)?.use { sink.writeAll(it.source()) }
            }
        }
        val request = Request.Builder().url("$address/v1/files?name=${Uri.encode(name)}")
            .header("Authorization", "Bearer ${Hub.deviceToken(context)}").post(body).build()
        return try {
            client.newCall(request).execute().use { response ->
                if (response.isSuccessful) JSONObject(response.body?.string() ?: "") else null
            }
        } catch (error: Exception) {
            null
        }
    }
}

@Composable
private fun Sheet(shared: Shared, done: () -> Unit) {
    val palette = LocalPalette.current
    val devices by Sync.devices.collectAsStateWithLifecycle()
    val status by Sync.status.collectAsStateWithLifecycle()
    // Every device but this phone (and the old hub's, which can't fetch anything): computers and other phones.
    val computers = devices.filter { !it.legacy && it.id != Sync.me }
        .sortedWith(compareBy({ !it.online }, { !it.computer }, { it.name }))
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf<String?>(null) }
    var shown by remember { mutableStateOf(false) }
    val context = androidx.compose.ui.platform.LocalContext.current
    LaunchedEffect(Unit) { shown = true }
    Box(
        Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.35f))
            .clickable(remember { MutableInteractionSource() }, null) { done() },
        contentAlignment = Alignment.BottomCenter,
    ) {
        AnimatedVisibility(shown, enter = slideInVertically { it / 2 } + fadeIn()) {
            GlassCard(
                Modifier.windowInsetsPadding(WindowInsets.navigationBars).padding(12.dp)
                    .clickable(remember { MutableInteractionSource() }, null) {},
            ) {
                Text("Отправить на устройство", style = MaterialTheme.typography.titleLarge)
                Text(
                    state ?: listOfNotNull(shared.what, shared.text?.take(80)).joinToString(" · "),
                    color = palette.secondary, maxLines = 2,
                    modifier = Modifier.padding(top = 2.dp, bottom = 8.dp),
                )
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    if (computers.isEmpty()) {
                        Text(
                            if (status == Sync.Status.Online) "Других устройств пока нет" else "Подключаюсь к серверу…",
                            color = palette.secondary, modifier = Modifier.padding(vertical = 12.dp),
                        )
                    }
                    computers.forEach { computer ->
                        GlassRow(
                            computer.name,
                            if (computer.online) "в сети" else "не в сети",
                            leading = {
                                IconTile(when (computer.kind) {
                                    "phone" -> Icons.Rounded.PhoneAndroid
                                    "gnome" -> Icons.Rounded.Laptop
                                    else -> Icons.Rounded.Computer
                                },
                                    if (computer.online) palette.accent else palette.secondary)
                            },
                            onClick = {
                                if (state != null || !computer.online) return@GlassRow
                                state = "Отправляю на «${computer.name}»…"
                                scope.launch {
                                    val ok = Sender.send(context, computer.id, shared)
                                    state = if (ok) "Отправлено на «${computer.name}»" else "Не получилось отправить"
                                    // Kept in the shade too: the sheet closes in a moment.
                                    Shade.note(context, if (ok) "Отправлено на «${computer.name}»"
                                        else "Не отправлено на «${computer.name}»",
                                        if (ok) "Ждёт там в «Загрузках»" else "Сервер не принял — попробуйте ещё раз",
                                        Shade.SHARE_CHANNEL, null)
                                    delay(if (ok) 700 else 1600)
                                    done()
                                }
                            },
                        )
                    }
                }
            }
        }
    }
}
