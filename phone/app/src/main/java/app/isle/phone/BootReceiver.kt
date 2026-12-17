// SPDX-License-Identifier: GPL-3.0-or-later
package app.isle.phone

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** On again after the phone restarts, or after Isle Phone is updated. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        if (Hub.configured(context) && Hub.prefs(context).getBoolean("on", true)) LinkService.start(context)
    }
}
