// SPDX-License-Identifier: GPL-3.0-or-later
package app.isle.phone

import android.content.ComponentName
import android.content.Context
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Handler
import android.os.Looper
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * What plays on the phone (any player with a media session: Spotify, YouTube Music, VK…), told to the other devices,
 * and played, paused or skipped when they ask. Reading the sessions needs the notification access the phone already
 * gave Isle Phone.
 */
class MediaWatcher(private val context: Context) {
    private val main = Handler(Looper.getMainLooper())
    private val sessions = context.getSystemService(MediaSessionManager::class.java)
    private val listenerName = ComponentName(context, NoteListener::class.java)
    private var controller: MediaController? = null
    private var told: Sync.Media? = null

    private val changed = MediaSessionManager.OnActiveSessionsChangedListener { list -> follow(list.orEmpty()) }

    private val callback = object : MediaController.Callback() {
        override fun onPlaybackStateChanged(state: PlaybackState?) = tellSoon()
        override fun onMetadataChanged(metadata: MediaMetadata?) = tellSoon()
        override fun onSessionDestroyed() = follow(activeSessions())
    }

    fun start() {
        try {
            sessions.addOnActiveSessionsChangedListener(changed, listenerName, main)
            follow(activeSessions())
        } catch (error: SecurityException) {
            // Notification access not given yet: nothing to read.
        }
    }

    fun stop() {
        try {
            sessions.removeOnActiveSessionsChangedListener(changed)
        } catch (error: Exception) {
            // Never added.
        }
        controller?.unregisterCallback(callback)
        controller = null
        main.removeCallbacks(tell)
    }

    private fun activeSessions(): List<MediaController> = try {
        sessions.getActiveSessions(listenerName)
    } catch (error: SecurityException) {
        emptyList()
    }

    /** The session to follow: the one playing, else the first (the last used). */
    private fun follow(list: List<MediaController>) {
        val chosen = list.firstOrNull { it.playbackState?.state == PlaybackState.STATE_PLAYING } ?: list.firstOrNull()
        if (chosen?.sessionToken == controller?.sessionToken) {
            tellSoon()
            return
        }
        controller?.unregisterCallback(callback)
        controller = chosen
        chosen?.registerCallback(callback, main)
        tellSoon()
    }

    private val tell = Runnable { tellNow() }

    /** Players change several things at once: told once they settle. */
    private fun tellSoon() {
        main.removeCallbacks(tell)
        main.postDelayed(tell, 400)
    }

    private fun tellNow() {
        _now.value = current()
        if (!Hub.has(context, Hub.Feature.Media)) return
        val media = _now.value
        if (media == told) return
        told = media
        Sync.publishMedia(media)
    }

    /** Told again (the line came back). */
    fun retell() {
        told = null
        tellNow()
    }

    private fun current(): Sync.Media? {
        val controller = controller ?: return null
        val metadata = controller.metadata ?: return null
        val title = metadata.getString(MediaMetadata.METADATA_KEY_TITLE)?.trim().orEmpty()
        if (title.isEmpty()) return null
        val state = controller.playbackState
        val playing = state?.state == PlaybackState.STATE_PLAYING
        if (!playing && state?.state != PlaybackState.STATE_PAUSED) return null
        val artist = metadata.getString(MediaMetadata.METADATA_KEY_ARTIST)
            ?: metadata.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST) ?: ""
        val app = try {
            val info = context.packageManager.getApplicationInfo(controller.packageName, 0)
            context.packageManager.getApplicationLabel(info).toString()
        } catch (error: Exception) {
            controller.packageName
        }
        return Sync.Media(
            title = title, artist = artist, app = app, playing = playing,
            positionMs = state?.position ?: 0, durationMs = metadata.getLong(MediaMetadata.METADATA_KEY_DURATION),
            atMs = System.currentTimeMillis(),
        )
    }

    /** A device's ask: "play_pause", "next", "previous". */
    fun control(action: String) {
        val controls = controller?.transportControls ?: return
        when (action) {
            "play_pause" ->
                if (controller?.playbackState?.state == PlaybackState.STATE_PLAYING) controls.pause() else controls.play()
            "play" -> controls.play()
            "pause" -> controls.pause()
            "next" -> controls.skipToNext()
            "previous" -> controls.skipToPrevious()
        }
    }

    companion object {
        private val _now = MutableStateFlow<Sync.Media?>(null)
        /** What plays on this phone, for its own Home screen. */
        val now: StateFlow<Sync.Media?> = _now
    }
}
