// SPDX-License-Identifier: GPL-3.0-or-later
package app.isle.phone

import android.content.Context
import android.os.Build
import android.provider.Settings
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/** Where Isle Sync's server is and what this phone is to it, kept on the phone (docs/sync-protocol.md). */
object Hub {
    fun prefs(context: Context) = context.getSharedPreferences("isle", Context.MODE_PRIVATE)

    /** The server's addresses, a line each, tried in turn. */
    fun addresses(context: Context): List<String> =
        (prefs(context).getString("hubs", "") ?: "").lines()
            .map { it.trim().removeSuffix("/") }
            .filter { it.isNotEmpty() && !it.startsWith("#") }
            .map { if (it.startsWith("http://") || it.startsWith("https://")) it else "http://$it" }

    /** The addresses for a request now: the one the line is up on first, then the rest in turn. */
    fun ordered(context: Context): List<String> {
        val all = addresses(context)
        val up = Sync.reached?.takeIf { it in all } ?: return all
        return listOf(up) + (all - up)
    }

    /** The server's setup token (the first hub's shared one): with it the phone joins by itself. */
    fun setupToken(context: Context): String = (prefs(context).getString("token", "") ?: "").trim()

    /** This phone's own token, given by the server as it joined. */
    fun deviceToken(context: Context): String = (prefs(context).getString("device_token", "") ?: "").trim()

    fun configured(context: Context) = addresses(context).isNotEmpty() &&
        (deviceToken(context).isNotEmpty() || setupToken(context).length >= 16)

    fun on(context: Context) = prefs(context).getBoolean("on", true)

    /** What it tells and does, each one switchable in Settings. */
    enum class Feature(val key: String) {
        Notes("tell_notes"), Calls("tell_calls"), Battery("tell_battery"), Media("tell_media"), Remote("remote");
    }

    fun has(context: Context, feature: Feature) = prefs(context).getBoolean(feature.key, true)

    fun deviceName(context: Context): String =
        prefs(context).getString("name", null)
            ?: Settings.Global.getString(context.contentResolver, "device_name")
            ?: Build.MODEL

    /** This phone made a device of the server with the setup token; its own token kept. Blocking. */
    fun register(context: Context): Boolean {
        val setup = setupToken(context)
        if (setup.length < 16) return false
        val payload = JSONObject().put("name", deviceName(context)).put("kind", "phone").toString()
        for (address in addresses(context)) {
            try {
                val answer = post("$address/v1/register", payload, setup) ?: continue
                prefs(context).edit().putString("device_token", answer.getString("token")).apply()
                return true
            } catch (error: Exception) {
                continue
            }
        }
        return false
    }

    /** A computer let in by the code it shows. Blocking; the error's words, or null once done. */
    fun approve(context: Context, code: String): String? {
        val payload = JSONObject().put("code", code.trim()).toString()
        var last = "сервер не отвечает"
        for (address in addresses(context)) {
            try {
                val connection = open("$address/v1/pair/approve", deviceToken(context))
                connection.outputStream.use { it.write(payload.toByteArray()) }
                when (connection.responseCode) {
                    200 -> return null
                    404 -> return "код не найден или устарел"
                    401 -> return "телефон не подключён к серверу"
                    else -> last = "ответ ${connection.responseCode}"
                }
            } catch (error: Exception) {
                last = error.message ?: last
            }
        }
        return last
    }

    private fun post(url: String, payload: String, bearer: String): JSONObject? {
        val connection = open(url, bearer)
        connection.outputStream.use { it.write(payload.toByteArray()) }
        if (connection.responseCode != 200) return null
        return JSONObject(connection.inputStream.bufferedReader().readText())
    }

    private fun open(url: String, bearer: String): HttpURLConnection =
        (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 4000
            readTimeout = 6000
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("Authorization", "Bearer $bearer")
        }
}
