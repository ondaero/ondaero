// SPDX-License-Identifier: GPL-3.0-or-later
package app.isle.phone

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.Ringtone
import android.media.RingtoneManager
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.ContactsContract
import android.telecom.TelecomManager
import android.telephony.TelephonyManager
import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import app.isle.phone.ui.LookStore
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * Isle Phone's lasting part, in the foreground while it is on: the line to Isle Sync ([Sync]), the battery, the
 * phone's own calls, what plays ([MediaWatcher]), and what the computers ask (decline a call, ring to be found,
 * play or skip). Notifications are told by [NoteListener], which Android runs by itself once it is allowed.
 */
class LinkService : Service() {
    private val main = Handler(Looper.getMainLooper())
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var lastBattery: Pair<Int, Boolean>? = null
    private var callState = TelephonyManager.EXTRA_STATE_IDLE
    private var ringingNumber: String? = null
    private var told: String? = null
    @Volatile private var declined = false
    private var ringtone: Ringtone? = null
    private lateinit var media: MediaWatcher

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        instance = this
        Shade.channels(this)
        Shade.clearNotes(this)
        // The first version's channel, its importance fixed at "min": gone for the new one.
        getSystemService(NotificationManager::class.java).deleteNotificationChannel("link")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(Shade.NOTE_ID, Shade.ongoing(this, Sync.status.value), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(Shade.NOTE_ID, Shade.ongoing(this, Sync.status.value))
        }
        media = MediaWatcher(this)
        Sync.onCommand = { name, args -> main.post { asked(name, args) } }
        Sync.onNote = { title, text -> main.post { Shade.note(this, title, text) } }
        // The look travels between the person's phones in the shared settings.
        LookStore.onChange = { Sync.setShared("look", it) }
        scope.launch {
            Sync.shared.collect { shared -> shared.look?.let { LookStore.take(this@LinkService, it) } }
        }
        Sync.start(this)
        registerReceiver(battery, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        registerReceiver(phoneState, IntentFilter(TelephonyManager.ACTION_PHONE_STATE_CHANGED))
        media.start()
        scope.launch {
            // The shade follows what changes there: not each second (the system counts the timer down itself).
            combine(Sync.status, Sync.timer, Sync.media, Sync.devices, LookStore.look) { status, timer, _, devices, _ ->
                val song = Shade.remoteSong()
                listOf(status, timer?.phase, timer?.running, timer?.endsAtMs, timer?.remainingMs?.takeIf { timer.running.not() },
                    song?.first, song?.third?.title, song?.third?.playing, devices.count { it.online })
            }.distinctUntilChanged().collect {
                refresh()
                Tiles.refresh(this@LinkService)
            }
        }
        scope.launch {
            // Quiet while the shared timer is on a focus, as the shared settings say.
            combine(Sync.timer, Sync.shared) { timer, shared ->
                shared.focusQuiet && timer?.phase == "focus" && timer.running
            }.distinctUntilChanged().collect { on -> Asks.focus(this@LinkService, on) }
        }
        scope.launch {
            // The widgets follow the timer and the tasks.
            combine(Sync.timer, Sync.tasks, Sync.status) { timer, tasks, _ -> timer to tasks }
                .distinctUntilChanged().collect { Widgets.refresh(this@LinkService) }
        }
        scope.launch {
            // The server away: the timer still moves from phase to phase here.
            while (true) {
                kotlinx.coroutines.delay(5_000)
                Sync.tickAway()
            }
        }
        scope.launch {
            Updates.check(this@LinkService)
        }
        scope.launch {
            var before: Sync.Timer? = null
            Sync.timer.collect { timer ->
                val was = before
                before = timer
                // A phase ended by itself (not moved here a moment ago): said, as the person wants.
                if (was != null && timer != null && was.running && was.phase != "idle" && timer.phase != was.phase &&
                    System.currentTimeMillis() - Sync.timerTouchedAt > 3000
                ) Shade.phaseEnded(this@LinkService, was.phase, timer)
            }
        }
    }

    /** The ongoing notification redrawn as things now are. */
    fun refresh() {
        main.post {
            try {
                getSystemService(NotificationManager::class.java)
                    .notify(Shade.NOTE_ID, Shade.ongoing(this, Sync.status.value))
            } catch (error: SecurityException) {
                // Notifications not allowed.
            }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP_RING) stopRing()
        return START_STICKY
    }

    override fun onDestroy() {
        instance = null
        Sync.onCommand = null
        Sync.onNote = null
        LookStore.onChange = null
        Asks.focus(this, false)
        Sync.stop()
        media.stop()
        unregisterReceiver(battery)
        unregisterReceiver(phoneState)
        stopRing()
        scope.cancel()
        super.onDestroy()
    }

    /** The line is back: the battery and what plays told again, for devices that came meanwhile. */
    fun welcomed() {
        main.post {
            lastBattery?.let { (level, charging) -> tellBattery(level, charging) }
            media.retell()
        }
    }

    /** The battery: told as its level or charging changes. */
    private val battery = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
            val scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, 100).coerceAtLeast(1)
            if (level < 0) return
            val percent = level * 100 / scale
            val status = intent.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
            val charging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL
            if (percent to charging == lastBattery) return
            lastBattery = percent to charging
            tellBattery(percent, charging)
        }
    }

    private fun tellBattery(level: Int, charging: Boolean) {
        if (Hub.has(this, Hub.Feature.Battery)) Sync.event("battery", mapOf("level" to level, "charging" to charging))
    }

    /** The phone's own calls. Android tells each state twice (with the number, once it may be read): once is told. */
    private val phoneState = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val state = intent.getStringExtra(TelephonyManager.EXTRA_STATE) ?: return
            @Suppress("DEPRECATION")
            val number = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER)
            val before = callState
            callState = state
            when (state) {
                TelephonyManager.EXTRA_STATE_RINGING -> {
                    if (!number.isNullOrEmpty()) ringingNumber = number
                    val key = "ring:${ringingNumber.orEmpty()}"
                    if (told == key || (told?.startsWith("ring:") == true && ringingNumber.isNullOrEmpty())) return
                    told = key
                    tellCall("ringing", ringingNumber)
                }
                TelephonyManager.EXTRA_STATE_OFFHOOK -> {
                    if (before == TelephonyManager.EXTRA_STATE_RINGING) tellCall("end", ringingNumber)
                    told = "offhook"
                }
                TelephonyManager.EXTRA_STATE_IDLE -> {
                    if (told == "idle") return
                    when {
                        before == TelephonyManager.EXTRA_STATE_RINGING && !declined -> tellCall("missed", ringingNumber)
                        before != TelephonyManager.EXTRA_STATE_IDLE || declined -> tellCall("end", ringingNumber)
                    }
                    declined = false
                    ringingNumber = null
                    told = "idle"
                    Asks.callEnded(this@LinkService)
                }
            }
        }
    }

    private fun tellCall(state: String, number: String?) {
        if (!Hub.has(this, Hub.Feature.Calls)) return
        val values = mutableMapOf<String, Any?>("state" to state, "app" to getString(R.string.phone_app))
        if (!number.isNullOrEmpty()) {
            values["number"] = number
            values["name"] = contactName(number)
        }
        Sync.event("call", values)
    }

    private fun contactName(number: String): String? {
        if (checkSelfPermission(Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) return null
        val uri = Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(number))
        return try {
            contentResolver.query(uri, arrayOf(ContactsContract.PhoneLookup.DISPLAY_NAME), null, null, null)?.use {
                if (it.moveToFirst()) it.getString(0) else null
            }
        } catch (error: Exception) {
            null
        }
    }

    /** What a computer asks of this phone. */
    private fun asked(name: String, args: JSONObject) {
        if (Asks.asked(this, name, args, callState == TelephonyManager.EXTRA_STATE_RINGING)) return
        when (name) {
            "reject" -> reject()
            "find" -> ring()
            "media" -> media.control(args.optString("action"))
        }
    }

    /** The call ringing declined: the phone's own, or a messenger's through its notification's "Decline". */
    private fun reject() {
        if (callState == TelephonyManager.EXTRA_STATE_RINGING &&
            checkSelfPermission(Manifest.permission.ANSWER_PHONE_CALLS) == PackageManager.PERMISSION_GRANTED
        ) {
            declined = true
            try {
                @Suppress("DEPRECATION")
                if (getSystemService(TelecomManager::class.java).endCall()) return
            } catch (error: Exception) {
                Log.w(TAG, "endCall: ${error.message}")
            }
        }
        NoteListener.declineCall()
    }

    /** The phone rings as an alarm does, at the alarm's full volume, for half a minute or until stopped. */
    fun ring() {
        stopRing()
        val audio = getSystemService(AudioManager::class.java)
        audio.setStreamVolume(AudioManager.STREAM_ALARM, audio.getStreamMaxVolume(AudioManager.STREAM_ALARM), 0)
        val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
        ringtone = RingtoneManager.getRingtone(this, uri)?.apply {
            audioAttributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build()
            isLooping = true
            play()
        }
        val stop = PendingIntent.getService(
            this, 1, Intent(this, LinkService::class.java).setAction(ACTION_STOP_RING), PendingIntent.FLAG_IMMUTABLE
        )
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
            NotificationChannel(FIND_CHANNEL, getString(R.string.find_channel), NotificationManager.IMPORTANCE_HIGH)
        )
        manager.notify(
            FIND_ID,
            Notification.Builder(this, FIND_CHANNEL)
                .setSmallIcon(R.drawable.ic_island)
                .setContentTitle(getString(R.string.find_title))
                .setContentText(getString(R.string.find_text))
                .setContentIntent(stop)
                .setDeleteIntent(stop)
                .addAction(Notification.Action.Builder(null, getString(R.string.find_stop), stop).build())
                .build()
        )
        main.postDelayed(stopper, 30_000)
    }

    private val stopper = Runnable { stopRing() }

    private fun stopRing() {
        main.removeCallbacks(stopper)
        ringtone?.stop()
        ringtone = null
        getSystemService(NotificationManager::class.java).cancel(FIND_ID)
    }

    /** The phone's own player, from its Home screen. */
    fun controlOwnMedia(action: String) = media.control(action)

    companion object {
        private const val TAG = "IslePhone"
        private const val FIND_CHANNEL = "find"
        private const val FIND_ID = 2
        private const val ACTION_STOP_RING = "app.isle.phone.STOP_RING"

        @Volatile var instance: LinkService? = null
            private set

        fun start(context: Context) {
            try {
                context.startForegroundService(Intent(context, LinkService::class.java))
            } catch (error: Exception) {
                Log.w(TAG, "not started: ${error.message}")
            }
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, LinkService::class.java))
        }
    }
}
