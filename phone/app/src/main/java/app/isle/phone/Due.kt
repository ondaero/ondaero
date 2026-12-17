// SPDX-License-Identifier: GPL-3.0-or-later
package app.isle.phone

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** A task's due time in words, by this phone's own day: "сегодня 18:00", "завтра 9:30", "пт 14:00", "12 мар". */
object Due {
    private val time = DateTimeFormatter.ofPattern("H:mm")
    private val weekday = DateTimeFormatter.ofPattern("EE", Locale.forLanguageTag("ru"))
    private val date = DateTimeFormatter.ofPattern("d MMM", Locale.forLanguageTag("ru"))

    fun short(ms: Long, zone: ZoneId = ZoneId.systemDefault(), today: LocalDate = LocalDate.now(zone)): String {
        val at = Instant.ofEpochMilli(ms).atZone(zone)
        val day = at.toLocalDate()
        val clock = at.format(time)
        return when {
            day == today -> clock
            day == today.plusDays(1) -> "завтра $clock"
            day == today.minusDays(1) -> "вчера $clock"
            day.isAfter(today) && day.isBefore(today.plusDays(7)) -> "${at.format(weekday)} $clock"
            else -> at.format(date).trimEnd('.')
        }
    }

    fun long(ms: Long, zone: ZoneId = ZoneId.systemDefault(), today: LocalDate = LocalDate.now(zone)): String {
        val words = short(ms, zone, today)
        return if (Instant.ofEpochMilli(ms).atZone(zone).toLocalDate() == today) "сегодня $words" else words
    }

    /** Whether the time has passed. */
    fun late(ms: Long, now: Long) = ms < now
}
