// SPDX-License-Identifier: GPL-3.0-or-later
package app.isle.phone

import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.calculateEndPadding
import androidx.compose.foundation.layout.calculateStartPadding
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.SettingsRemote
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.isle.phone.ui.Backdrop
import app.isle.phone.ui.GlassTabBar
import app.isle.phone.ui.HomeScreen
import app.isle.phone.ui.IsleTheme
import app.isle.phone.ui.LocalLook
import app.isle.phone.ui.LookStore
import app.isle.phone.ui.Motion
import app.isle.phone.ui.RemoteScreen
import app.isle.phone.ui.SettingsScreen
import app.isle.phone.ui.TasksScreen
import kotlinx.coroutines.flow.MutableStateFlow

/**
 * Isle Phone's screens on glass: Home (the timer, what plays where, the devices), Tasks, Remote (the computers),
 * Settings. The computer may hand the settings over while setting it up:
 * `am start -n app.isle.phone/.MainActivity --es hubs "http://…" --es token "…"`.
 */
class MainActivity : ComponentActivity() {
    /** A tab asked for from outside (a launcher shortcut): its index, and whether to type a new task. */
    private val asked = MutableStateFlow<Pair<Int, Boolean>?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        LookStore.load(this)
        super.onCreate(savedInstanceState)
        // Edge to edge, the bars clear over the glass; their icons follow the theme.
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT),
        )
        takeSetup(intent)
        takeShortcut(intent)
        if (Hub.configured(this) && Hub.on(this)) LinkService.start(this)
        setContent { IsleTheme { App(asked) } }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        takeSetup(intent)
        takeShortcut(intent)
    }

    /** The presentation clicker: the volume buttons turn the computer's slides while the Remote is open. */
    override fun onKeyDown(keyCode: Int, event: android.view.KeyEvent): Boolean {
        val target = app.isle.phone.ui.Presenter.target.value
        if (target == null || !volume(keyCode)) return super.onKeyDown(keyCode, event)
        if (event.repeatCount == 0) {
            val key = if (keyCode == android.view.KeyEvent.KEYCODE_VOLUME_DOWN) "next" else "previous"
            Sync.command(target, "key", mapOf("key" to key))
        }
        return true
    }

    override fun onKeyUp(keyCode: Int, event: android.view.KeyEvent): Boolean =
        if (app.isle.phone.ui.Presenter.target.value != null && volume(keyCode)) true else super.onKeyUp(keyCode, event)

    private fun volume(keyCode: Int) =
        keyCode == android.view.KeyEvent.KEYCODE_VOLUME_UP || keyCode == android.view.KeyEvent.KEYCODE_VOLUME_DOWN

    private fun takeShortcut(intent: Intent?) {
        when (intent?.action) {
            ACTION_NEW_TASK -> asked.value = 1 to true
            ACTION_REMOTE -> asked.value = 2 to false
        }
    }

    private fun takeSetup(intent: Intent?) {
        val given = intent?.getStringExtra("hubs") ?: return
        Hub.prefs(this).edit()
            .putString("hubs", given.replace("\\n", "\n").replace(",", "\n"))
            .putString("token", intent.getStringExtra("token") ?: Hub.setupToken(this))
            .putBoolean("on", true)
            .apply()
        LinkService.start(this)
        Sync.restart(this)
    }

    companion object {
        const val ACTION_NEW_TASK = "app.isle.phone.NEW_TASK"
        const val ACTION_REMOTE = "app.isle.phone.REMOTE"
    }
}

@Composable
private fun App(asked: MutableStateFlow<Pair<Int, Boolean>?>) {
    val look = LocalLook.current
    var tab by rememberSaveable { mutableIntStateOf(0) }
    val lists = List(4) { rememberLazyListState() }
    val focus = remember { FocusRequester() }
    var typeTask by remember { mutableStateOf(false) }
    val request by asked.collectAsStateWithLifecycle()
    LaunchedEffect(request) {
        request?.let { (index, type) ->
            tab = index
            typeTask = type
            asked.value = null
        }
    }
    val tabs = listOf(
        Icons.Rounded.Home to "Главная",
        Icons.Rounded.CheckCircle to "Задачи",
        Icons.Rounded.SettingsRemote to "Пульт",
        Icons.Rounded.Settings to "Настройки",
    )
    // Clear of the status bar, the camera's cut-out and the navigation (gestures or buttons), and of the tab bar.
    val safe = WindowInsets.safeDrawing.asPaddingValues()
    val padding = PaddingValues(
        start = safe.calculateStartPadding(LayoutDirection.Ltr) + 16.dp,
        end = safe.calculateEndPadding(LayoutDirection.Ltr) + 16.dp,
        top = safe.calculateTopPadding() + 12.dp,
        bottom = safe.calculateBottomPadding() + 104.dp,
    )
    Box(Modifier.fillMaxSize()) {
        // The backdrop drifts as the page changes and the list scrolls (drawn again, not composed again).
        Backdrop(depth = tab.toFloat(), lift = {
            val list = lists[tab]
            list.firstVisibleItemIndex * 600f + list.firstVisibleItemScrollOffset
        })
        AnimatedContent(
            tab,
            transitionSpec = {
                val forward = targetState > initialState
                (slideInHorizontally(Motion.spring(look)) { width -> if (forward) width / 5 else -width / 5 } +
                    fadeIn(Motion.spring(look)) + scaleIn(Motion.spring(look), initialScale = 0.97f))
                    .togetherWith(
                        slideOutHorizontally(Motion.spring(look)) { width -> if (forward) -width / 5 else width / 5 } +
                            fadeOut(Motion.spring(look)) + scaleOut(Motion.spring(look), targetScale = 0.97f),
                    )
            },
            label = "tab",
        ) { shown ->
            when (shown) {
                0 -> HomeScreen(lists[0], padding)
                1 -> {
                    TasksScreen(lists[1], padding, focus)
                    LaunchedEffect(typeTask) {
                        if (typeTask) {
                            runCatching { focus.requestFocus() }
                            typeTask = false
                        }
                    }
                }
                2 -> RemoteScreen(lists[2], padding)
                else -> SettingsScreen(lists[3], padding)
            }
        }
        GlassTabBar(
            tabs, tab, { index -> tab = index },
            Modifier.align(Alignment.BottomCenter)
                .windowInsetsPadding(WindowInsets.navigationBars)
                .padding(horizontal = 20.dp, vertical = 12.dp),
        )
    }
}
