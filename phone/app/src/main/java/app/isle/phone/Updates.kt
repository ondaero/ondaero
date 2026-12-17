// SPDX-License-Identifier: GPL-3.0-or-later
package app.isle.phone

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.provider.Settings
import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * Isle Phone updating itself from the person's own server: phone/release.ps1 puts each new build there, the phone
 * looks every few hours, and Android asks the person before it installs (as for any app from outside a store).
 */
object Updates {
    private const val TAG = "IslePhone"

    data class Version(val code: Long, val name: String)

    enum class Step { Idle, Downloading, Installing, Failed }

    private val _available = MutableStateFlow<Version?>(null)
    private val _step = MutableStateFlow(Step.Idle)
    val available: StateFlow<Version?> = _available
    val step: StateFlow<Step> = _step

    private val client = OkHttpClient.Builder().connectTimeout(5, TimeUnit.SECONDS).readTimeout(60, TimeUnit.SECONDS)
        .build()

    fun installed(context: Context): Long =
        context.packageManager.getPackageInfo(context.packageName, 0).longVersionCode

    /** Looks now, and then every six hours, while the service runs. */
    suspend fun check(context: Context) {
        while (true) {
            look(context)
            delay(6 * 3600_000L)
        }
    }

    /** Whether the server answered (at any of its addresses, the first that does). */
    suspend fun look(context: Context): Boolean = withContext(Dispatchers.IO) {
        for (address in Hub.ordered(context)) {
            try {
                val request = Request.Builder().url("$address/v1/app")
                    .header("Authorization", "Bearer ${Hub.deviceToken(context)}").build()
                client.newCall(request).execute().use { response ->
                    if (!response.isSuccessful) {
                        Log.w(TAG, "update: $address answered ${response.code}")
                        return@use
                    }
                    val json = JSONObject(response.body?.string().orEmpty())
                    val version = Version(json.optLong("version_code"), json.optString("version_name"))
                    _available.value = version.takeIf { it.code > installed(context) }
                    working = address
                    return@withContext true
                }
            } catch (error: Exception) {
                Log.w(TAG, "update: $address: ${error.message}")
            }
        }
        false
    }

    /** The address that answered last, for the download. */
    @Volatile private var working: String? = null

    /** Whether Android lets Isle Phone install (the person turns it on once, in the system's settings). */
    fun allowed(context: Context) = context.packageManager.canRequestPackageInstalls()

    fun allow(context: Context) {
        context.startActivity(
            Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        )
    }

    /** The new build fetched and handed to Android's installer, which asks the person. */
    suspend fun install(context: Context) = withContext(Dispatchers.IO) {
        val address = working ?: Hub.addresses(context).firstOrNull() ?: return@withContext
        _step.value = Step.Downloading
        try {
            val request = Request.Builder().url("$address/v1/app/apk")
                .header("Authorization", "Bearer ${Hub.deviceToken(context)}").build()
            val installer = context.packageManager.packageInstaller
            val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
                .apply { setAppPackageName(context.packageName) }
            val id = installer.createSession(params)
            installer.openSession(id).use { session ->
                client.newCall(request).execute().use { response ->
                    if (!response.isSuccessful) error("HTTP ${response.code}")
                    val body = response.body ?: error("empty")
                    session.openWrite("isle-phone.apk", 0, body.contentLength()).use { out ->
                        body.byteStream().copyTo(out)
                        session.fsync(out)
                    }
                }
                _step.value = Step.Installing
                val done = PendingIntent.getBroadcast(
                    context, 7, Intent(context, UpdateReceiver::class.java),
                    PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
                )
                session.commit(done.intentSender)
            }
        } catch (error: Exception) {
            Log.w(TAG, "install: ${error.message}")
            _step.value = Step.Failed
        }
    }

    internal fun finished(ok: Boolean) {
        _step.value = if (ok) Step.Idle else Step.Failed
    }
}

/** Android's installer answering: it needs the person's yes (shown), or it is done. */
class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION")
                val ask = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
                context.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
            PackageInstaller.STATUS_SUCCESS -> Updates.finished(true)
            else -> Updates.finished(false)
        }
    }
}
