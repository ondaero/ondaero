// SPDX-License-Identifier: GPL-3.0-or-later
package app.isle.phone

import app.isle.phone.ui.focusWeek
import app.isle.phone.ui.minutesWords
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime

class TimerMathTest {
    private val config = Sync.TimerConfig(focus = 25, shortBreak = 5, longBreak = 15, sessions = 2)

    @Test
    fun startsAFocusFromIdle() {
        val started = TimerMath.apply(TimerMath.idle(config), "start", 1_000)
        assertEquals("focus", started.phase)
        assertTrue(started.running)
        assertEquals(1_000 + 25 * 60_000L, started.endsAtMs)
    }

    @Test
    fun pausesAndResumesWithTheTimeLeft() {
        val started = TimerMath.apply(TimerMath.idle(config), "start", 0)
        val paused = TimerMath.apply(started, "pause", 10 * 60_000L)
        assertFalse(paused.running)
        assertEquals(15 * 60_000L, paused.remainingMs)
        val resumed = TimerMath.apply(paused, "start", 20 * 60_000L)
        assertEquals(35 * 60_000L, resumed.endsAtMs)
    }

    @Test
    fun aFinishedFocusGoesToABreakAndEverySecondToALongOne() {
        var timer = TimerMath.apply(TimerMath.idle(config), "start", 0)
        timer = TimerMath.tick(timer, 25 * 60_000L)
        assertEquals("short_break", timer.phase)
        assertTrue("breaks start by themselves", timer.running)
        assertEquals(1, timer.completed)
        timer = TimerMath.tick(timer, 30 * 60_000L)
        assertEquals("focus", timer.phase)
        assertFalse("a focus waits for the person", timer.running)
        timer = TimerMath.apply(timer, "start", 31 * 60_000L)
        timer = TimerMath.tick(timer, 56 * 60_000L)
        assertEquals("long_break", timer.phase)
    }

    @Test
    fun aSkippedFocusDoesNotCount() {
        val timer = TimerMath.apply(TimerMath.apply(TimerMath.idle(config), "start", 0), "skip", 60_000)
        assertEquals("short_break", timer.phase)
        assertEquals(0, timer.completed)
    }

    @Test
    fun theDumpIsWhatTheServerTakes() {
        val timer = TimerMath.apply(TimerMath.idle(config), "start", 0)
        val dump = TimerMath.dump(timer, 60_000)
        assertEquals("focus", dump["phase"])
        assertEquals(24 * 60_000L, dump["remaining_ms"])
        @Suppress("UNCHECKED_CAST")
        assertEquals(2, (dump["config"] as Map<String, Any>)["sessions_before_long_break"])
    }
}

class WordsTest {
    private val zone = ZoneId.of("Europe/Kyiv")
    private val today = LocalDate.of(2026, 12, 16)

    private fun at(day: Int, hour: Int, minute: Int) =
        ZonedDateTime.of(2026, 12, day, hour, minute, 0, 0, zone).toInstant().toEpochMilli()

    @Test
    fun dueTimesInWords() {
        assertEquals("18:00", Due.short(at(16, 18, 0), zone, today))
        assertEquals("сегодня 18:00", Due.long(at(16, 18, 0), zone, today))
        assertEquals("завтра 9:30", Due.short(at(17, 9, 30), zone, today))
        assertTrue(Due.short(at(19, 14, 0), zone, today).endsWith("14:00"))
        assertEquals("31 дек", Due.short(at(31, 10, 0), zone, today))
    }

    @Test
    fun focusMinutesByDay() {
        val log = listOf(Sync.Focus(at(16, 10, 0), 25), Sync.Focus(at(16, 11, 0), 25), Sync.Focus(at(14, 9, 0), 50))
        val week = focusWeek(log, 0, zone, today)
        assertEquals(listOf(0, 0, 0, 0, 50, 0, 50), week)
        assertEquals("50 мин", minutesWords(50))
        assertEquals("1 ч 40 мин", minutesWords(100))
        assertEquals("2 ч", minutesWords(120))
    }

    @Test
    fun linksAndFileNames() {
        assertTrue(Asks.link("https://example.com/a?b=c"))
        assertFalse(Asks.link("see https://example.com"))
        assertEquals("a_b_.txt", Asks.safeName("a/b:.txt"))
        assertNull(null)
    }
}
