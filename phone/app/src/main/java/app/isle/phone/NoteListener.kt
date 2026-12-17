// SPDX-License-Identifier: GPL-3.0-or-later
package app.isle.phone

import android.app.Notification
import android.app.RemoteInput
import android.content.Intent
import android.os.SystemClock
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

/**
 * The phone's notifications, told to the hub (`/note`) as they come; a messenger's call (WhatsApp, Telegram…)
 * told as a call (`/call`) while its notification shows. Android runs it by itself once Isle Phone is allowed to
 * read notifications.
 */
class NoteListener : NotificationListenerService() {
    /** What was last told of each notification, and when: an update that says the same is not told again. */
    private val told = HashMap<String, Pair<String, Long>>()
    /** Messengers' calls ringing, by their notification's key. */
    private val calls = HashMap<String, String>()

    override fun onListenerConnected() {
        instance = this
        if (Hub.configured(this) && Hub.on(this)) LinkService.start(this)
    }

    override fun onListenerDisconnected() {
        instance = null
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        val notification = sbn.notification
        if (sbn.packageName == packageName || sbn.packageName in QUIET_PACKAGES) return
        if (notification.flags and Notification.FLAG_GROUP_SUMMARY != 0) return
        val extras = notification.extras
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val text = lastText(notification).take(300)
        val app = appName(sbn.packageName)
        if (notification.category == Notification.CATEGORY_CALL) {
            // A messenger's incoming call: only while it rings (it has a button to decline it).
            if (sbn.key !in calls && declineAction(notification) != null && Hub.has(this, Hub.Feature.Calls)) {
                calls[sbn.key] = title
                Sync.event("call", mapOf("state" to "ringing", "app" to app, "name" to title))
            }
            return
        }
        if (sbn.isOngoing || notification.category in QUIET_CATEGORIES) return
        if (!Hub.has(this, Hub.Feature.Notes)) return
        if (title.isEmpty() && text.isEmpty()) return
        val said = "$title\u001f$text"
        val now = SystemClock.elapsedRealtime()
        val last = told[sbn.key]
        if (last != null && last.first == said) return
        if (last != null && notification.flags and Notification.FLAG_ONLY_ALERT_ONCE != 0 && now - last.second < 60_000) return
        told[sbn.key] = said to now
        if (told.size > 200) told.keys.take(100).forEach(told::remove)
        // Its key, so a computer can answer it; and whether it can be answered (a chat's "Reply" field).
        Sync.event("note", mapOf("app" to app, "title" to title, "text" to text, "key" to sbn.key,
            "reply" to if (replyAction(notification) != null) "1" else null))
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification) {
        told.remove(sbn.key)
        val caller = calls.remove(sbn.key) ?: return
        Sync.event("call", mapOf("state" to "end", "app" to appName(sbn.packageName), "name" to caller))
    }

    /** A message's words: the last one of a chat, or the whole text, or its one line. */
    private fun lastText(notification: Notification): String {
        val extras = notification.extras
        @Suppress("DEPRECATION")
        val messages = extras.getParcelableArray(Notification.EXTRA_MESSAGES)
        // Each message a Bundle with its "text" (as MessagingStyle keeps them).
        val last = (messages?.lastOrNull() as? android.os.Bundle)?.getCharSequence("text")
        if (!last.isNullOrBlank()) return last.toString().trim()
        return (extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: extras.getCharSequence(Notification.EXTRA_TEXT))
            ?.toString()?.trim().orEmpty()
    }

    private fun appName(packageName: String): String = try {
        packageManager.getApplicationLabel(packageManager.getApplicationInfo(packageName, 0)).toString()
    } catch (error: Exception) {
        packageName
    }

    /** The decline button of a ringing messenger call, by its words. */
    private fun declineAction(notification: Notification): Notification.Action? =
        notification.actions?.firstOrNull { action ->
            val label = action.title?.toString()?.lowercase().orEmpty()
            DECLINE_WORDS.any { label.contains(it) }
        }

    /** A chat's reply button: an action with a field to type into. */
    private fun replyAction(notification: Notification): Notification.Action? =
        notification.actions?.firstOrNull { action -> action.remoteInputs?.any { it.allowFreeFormInput } == true }

    /** `text` sent as the answer to the notification `key`, through the app's own reply field. */
    private fun replied(key: String, text: String): Boolean {
        val sbn = getActiveNotifications(arrayOf(key))?.firstOrNull() ?: return false
        val action = replyAction(sbn.notification) ?: return false
        val inputs = action.remoteInputs ?: return false
        val results = android.os.Bundle()
        for (input in inputs) if (input.allowFreeFormInput) results.putCharSequence(input.resultKey, text)
        val intent = Intent().addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
        RemoteInput.addResultsToIntent(inputs, intent, results)
        return try {
            action.actionIntent.send(this, 0, intent)
            true
        } catch (error: Exception) {
            false
        }
    }

    /** A ringing messenger call's "Answer" button, by its words. */
    private fun answerRinging(): Boolean {
        for (sbn in activeNotifications ?: return false) {
            if (sbn.notification.category != Notification.CATEGORY_CALL) continue
            val action = sbn.notification.actions?.firstOrNull { action ->
                val label = action.title?.toString()?.lowercase().orEmpty()
                ANSWER_WORDS.any { label.contains(it) }
            } ?: continue
            return try {
                action.actionIntent.send()
                true
            } catch (error: Exception) {
                false
            }
        }
        return false
    }

    private fun declineRinging(): Boolean {
        for (sbn in activeNotifications ?: return false) {
            if (sbn.notification.category != Notification.CATEGORY_CALL) continue
            val action = declineAction(sbn.notification) ?: continue
            return try {
                action.actionIntent.send()
                true
            } catch (error: Exception) {
                false
            }
        }
        return false
    }

    companion object {
        @Volatile private var instance: NoteListener? = null

        /** A messenger's ringing call declined through its own button; whether there was one. */
        fun declineCall(): Boolean = instance?.declineRinging() ?: false

        fun answerCall(): Boolean = instance?.answerRinging() ?: false

        fun reply(key: String, text: String): Boolean =
            key.isNotEmpty() && text.isNotBlank() && instance?.replied(key, text) == true

        private val ANSWER_WORDS = listOf("ответ", "принять", "answer", "accept", "відпов", "прийняти")

        private val DECLINE_WORDS = listOf("отклон", "сбросить", "decline", "reject", "hang up", "відхил")

        /** The phone's own call screens and system: their calls are told by [LinkService]. */
        private val QUIET_PACKAGES = setOf(
            "android",
            "com.android.systemui",
            "com.android.server.telecom",
            "com.samsung.android.incallui",
            "com.samsung.android.dialer",
            "com.google.android.dialer",
            "com.android.dialer",
            "com.android.incallui",
            "com.android.phone",
        )

        private val QUIET_CATEGORIES = setOf(
            Notification.CATEGORY_TRANSPORT,
            Notification.CATEGORY_PROGRESS,
            Notification.CATEGORY_SERVICE,
            Notification.CATEGORY_SYSTEM,
            Notification.CATEGORY_STATUS,
            Notification.CATEGORY_NAVIGATION,
        )
    }
}
