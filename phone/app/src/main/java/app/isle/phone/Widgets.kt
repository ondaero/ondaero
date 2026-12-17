// SPDX-License-Identifier: GPL-3.0-or-later
package app.isle.phone

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.SystemClock
import android.view.View
import android.widget.RemoteViews

/** The home screen's widgets: the shared timer, and the open tasks. Drawn again only when what they show changes. */
object Widgets {
    const val ACTION_TOGGLE_TASK = "app.isle.phone.TOGGLE_TASK"
    const val EXTRA_TASK = "task"

    fun refresh(context: Context) {
        val manager = AppWidgetManager.getInstance(context)
        val timers = manager.getAppWidgetIds(ComponentName(context, TimerWidget::class.java))
        if (timers.isNotEmpty()) manager.updateAppWidget(timers, timer(context))
        val lists = manager.getAppWidgetIds(ComponentName(context, TasksWidget::class.java))
        if (lists.isNotEmpty()) manager.updateAppWidget(lists, tasks(context))
    }

    private fun broadcast(context: Context, action: String, code: Int, task: String? = null) =
        PendingIntent.getBroadcast(
            context, code,
            Intent(context, ShadeReceiver::class.java).setAction(action).apply { task?.let { putExtra(EXTRA_TASK, it) } },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

    private fun app(context: Context, action: String? = null) = PendingIntent.getActivity(
        context, (action ?: "").hashCode(),
        Intent(context, MainActivity::class.java).setAction(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        PendingIntent.FLAG_IMMUTABLE,
    )

    private fun timer(context: Context): RemoteViews {
        val views = RemoteViews(context.packageName, R.layout.widget_timer)
        val timer = Sync.timer.value
        val now = System.currentTimeMillis() + Sync.offsetMs
        views.setOnClickPendingIntent(R.id.root, app(context))
        views.setOnClickPendingIntent(R.id.toggle, broadcast(context, Shade.ACTION_TIMER, 30))
        views.setOnClickPendingIntent(R.id.skip, broadcast(context, Shade.ACTION_SKIP, 31))
        val running = timer?.running == true && timer.endsAtMs != null
        views.setTextViewText(R.id.phase, when {
            timer == null || timer.phase == "idle" -> "Таймер"
            running -> Shade.phaseName(timer.phase)
            else -> "${Shade.phaseName(timer.phase)} · пауза"
        })
        views.setImageViewResource(R.id.toggle, if (running) R.drawable.ic_pause else R.drawable.ic_play)
        views.setViewVisibility(R.id.skip, if (timer == null || timer.phase == "idle") View.GONE else View.VISIBLE)
        if (running) {
            // The widget counts down by itself, from the phone's boot clock: nothing redrawn each second.
            val left = (timer!!.endsAtMs!! - now).coerceAtLeast(0)
            views.setChronometer(R.id.clock, SystemClock.elapsedRealtime() + left, null, true)
            views.setChronometerCountDown(R.id.clock, true)
            views.setViewVisibility(R.id.clock, View.VISIBLE)
            views.setViewVisibility(R.id.still, View.GONE)
        } else {
            views.setChronometer(R.id.clock, SystemClock.elapsedRealtime(), null, false)
            views.setTextViewText(R.id.still, clock(timer?.left(Sync.offsetMs) ?: (25 * 60_000L)))
            views.setViewVisibility(R.id.clock, View.GONE)
            views.setViewVisibility(R.id.still, View.VISIBLE)
        }
        return views
    }

    private fun tasks(context: Context): RemoteViews {
        val views = RemoteViews(context.packageName, R.layout.widget_tasks)
        views.setOnClickPendingIntent(R.id.root, app(context))
        views.setOnClickPendingIntent(R.id.add, app(context, MainActivity.ACTION_NEW_TASK))
        views.removeAllViews(R.id.rows)
        val open = Sync.tasks.value.filter { !it.done }
            .sortedWith(compareBy<Sync.Task> { it.dueMs ?: Long.MAX_VALUE }.thenBy { it.createdMs }).take(6)
        for ((index, task) in open.withIndex()) {
            val row = RemoteViews(context.packageName, R.layout.widget_task_row)
            row.setTextViewText(R.id.title, task.title)
            row.setTextViewText(R.id.due, task.dueMs?.let { Due.short(it - Sync.offsetMs) } ?: "")
            row.setOnClickPendingIntent(R.id.row, broadcast(context, ACTION_TOGGLE_TASK, 40 + index, task.id))
            views.addView(R.id.rows, row)
        }
        views.setViewVisibility(R.id.empty, if (open.isEmpty()) View.VISIBLE else View.GONE)
        return views
    }

    private fun clock(ms: Long): String {
        val seconds = (ms + 999) / 1000
        return "%d:%02d".format(seconds / 60, seconds % 60)
    }
}

/** The shared timer on the home screen. */
class TimerWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        Sync.warm(context)
        if (Hub.configured(context) && Hub.on(context)) LinkService.start(context)
        Widgets.refresh(context)
    }
}

/** The open tasks on the home screen: a tap marks one done. */
class TasksWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        Sync.warm(context)
        if (Hub.configured(context) && Hub.on(context)) LinkService.start(context)
        Widgets.refresh(context)
    }
}
