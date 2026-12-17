// SPDX-License-Identifier: GPL-3.0-or-later

//! Google Calendar, read only: its secret address in iCal format (Settings → the calendar → "Secret address in
//! iCal format"), one per line in `google-calendar.txt` beside Settings. Read here: events, their repeats
//! (RRULE's DAILY, WEEKLY, MONTHLY and YEARLY, with INTERVAL, COUNT, UNTIL, BYDAY and BYMONTHDAY), the days left
//! out (EXDATE) and the occurrences moved or called off (RECURRENCE-ID).

use std::collections::{HashMap, HashSet};

use crate::calendar::{self as rules, DAY_MS, Day, Wall};

/// When an event's time is, as the feed says it.
#[derive(Debug, Clone, PartialEq)]
pub enum Stamp {
    /// Universal time (…Z), as a wall time in UTC.
    Utc(Wall),
    /// On the wall clock of a named zone (TZID=Europe/Kyiv).
    Zoned(String, Wall),
    /// On the wall clock here.
    Floating(Wall),
    /// A whole day.
    Date(Day),
}

impl Stamp {
    /// Its wall time in its own zone, for counting repeats.
    fn wall(&self) -> Wall {
        match self {
            Self::Utc(at) | Self::Zoned(_, at) | Self::Floating(at) => *at,
            Self::Date(day) => day.start(),
        }
    }

    fn at(&self, wall: Wall) -> Self {
        match self {
            Self::Utc(_) => Self::Utc(wall),
            Self::Zoned(zone, _) => Self::Zoned(zone.clone(), wall),
            Self::Floating(_) => Self::Floating(wall),
            Self::Date(_) => Self::Date(Day::of(wall)),
        }
    }
}

/// One occurrence, its times still in its own zone.
#[derive(Debug, Clone, PartialEq)]
pub struct Occurrence {
    pub id: String,
    pub title: String,
    pub start: Stamp,
    pub end: Stamp,
    pub texts: Vec<String>,
    pub cancelled: bool,
}

#[derive(Debug, Default, Clone)]
struct Event {
    uid: String,
    title: String,
    start: Option<Stamp>,
    end: Option<Stamp>,
    duration: Option<i64>,
    rule: Option<String>,
    except: Vec<Wall>,
    moved_from: Option<Wall>,
    texts: Vec<String>,
    cancelled: bool,
}

/// Lines unfolded (a line starting with a space or tab goes on the one before).
fn lines(text: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for raw in text.split('\n') {
        let line = raw.strip_suffix('\r').unwrap_or(raw);
        if let Some(rest) = line.strip_prefix([' ', '\t'])
            && let Some(last) = out.last_mut()
        {
            last.push_str(rest);
        } else {
            out.push(line.to_owned());
        }
    }
    out
}

fn unescape(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    let mut chars = value.chars();
    while let Some(c) = chars.next() {
        if c == '\\' {
            match chars.next() {
                Some('n' | 'N') => out.push('\n'),
                Some(other) => out.push(other),
                None => {}
            }
        } else {
            out.push(c);
        }
    }
    out
}

/// "20261216T100000Z", "20261216T100000" with its TZID, or "20261216" (VALUE=DATE).
fn stamp(params: &str, value: &str) -> Option<Stamp> {
    let value = value.trim();
    let digits = |from: usize, to: usize| value.get(from..to)?.parse::<u32>().ok();
    let day = Day::new(i32::try_from(digits(0, 4)?).ok()?, digits(4, 6)?, digits(6, 8)?)?;
    if value.len() == 8 {
        return Some(Stamp::Date(day));
    }
    if value.as_bytes().get(8) != Some(&b'T') {
        return None;
    }
    let wall = rules::wall(day, digits(9, 11)?, digits(11, 13)?, digits(13, 15)?, 0);
    if value.ends_with('Z') {
        return Some(Stamp::Utc(wall));
    }
    let zone = params
        .split(';')
        .find_map(|p| p.strip_prefix("TZID="))
        .map(|z| z.trim_matches('"').to_owned());
    Some(match zone {
        Some(zone) => Stamp::Zoned(zone, wall),
        None => Stamp::Floating(wall),
    })
}

/// "PT1H30M", "P1D": milliseconds.
fn duration(value: &str) -> Option<i64> {
    let (sign, rest) = match value.strip_prefix('-') {
        Some(rest) => (-1, rest),
        None => (1, value.strip_prefix('+').unwrap_or(value)),
    };
    let rest = rest.strip_prefix('P')?;
    let mut total = 0i64;
    let mut number = 0i64;
    for c in rest.chars() {
        match c {
            '0'..='9' => number = number * 10 + i64::from(c as u8 - b'0'),
            'T' => {}
            'W' => (total, number) = (total + number * 7 * DAY_MS, 0),
            'D' => (total, number) = (total + number * DAY_MS, 0),
            'H' => (total, number) = (total + number * 3_600_000, 0),
            'M' => (total, number) = (total + number * 60_000, 0),
            'S' => (total, number) = (total + number * 1000, 0),
            _ => return None,
        }
    }
    Some(sign * total)
}

fn events(text: &str) -> Vec<Event> {
    let mut found = Vec::new();
    let mut current: Option<Event> = None;
    let mut depth = 0usize;
    for line in lines(text) {
        let Some((head, value)) = line.split_once(':') else {
            continue;
        };
        let (name, params) = head.split_once(';').unwrap_or((head, ""));
        let name = name.to_ascii_uppercase();
        match (name.as_str(), value) {
            ("BEGIN", "VEVENT") => current = Some(Event::default()),
            ("END", "VEVENT") => {
                if let Some(event) = current.take()
                    && event.start.is_some()
                {
                    found.push(event);
                }
            }
            ("BEGIN", _) if current.is_some() => depth += 1,
            ("END", _) if current.is_some() => depth = depth.saturating_sub(1),
            _ => {}
        }
        // Inside a VALARM, its lines are its own.
        let Some(event) = current.as_mut().filter(|_| depth == 0) else {
            continue;
        };
        match name.as_str() {
            "UID" => event.uid = value.to_owned(),
            "SUMMARY" => event.title = unescape(value),
            "DTSTART" => event.start = stamp(params, value),
            "DTEND" => event.end = stamp(params, value),
            "DURATION" => event.duration = duration(value),
            "RRULE" => event.rule = Some(value.to_owned()),
            "EXDATE" => event
                .except
                .extend(value.split(',').filter_map(|v| stamp(params, v)).map(|s| s.wall())),
            "RECURRENCE-ID" => event.moved_from = stamp(params, value).map(|s| s.wall()),
            "STATUS" => event.cancelled = value.eq_ignore_ascii_case("CANCELLED"),
            "LOCATION" | "DESCRIPTION" | "URL" | "X-GOOGLE-CONFERENCE" => {
                event.texts.push(unescape(value));
            }
            _ => {}
        }
    }
    found
}

const WEEKDAYS: [&str; 7] = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

/// "2TU", "-1FR", "MO": which in the month (0: every one) and the weekday (0 Sunday).
fn by_day(part: &str) -> Option<(i32, u32)> {
    let code = part.get(part.len().checked_sub(2)?..)?;
    let weekday = WEEKDAYS.iter().position(|d| *d == code)? as u32;
    let nth = part[..part.len() - 2].parse::<i32>().unwrap_or(0);
    Some((nth, weekday))
}

/// The starts of an event's repeats (its own included), on its own wall clock, up to `until`.
fn repeats(start: &Stamp, rule: &str, until: Wall) -> Vec<Wall> {
    let mut freq = "";
    let (mut interval, mut count, mut last) = (1i64, None::<usize>, None::<Wall>);
    let (mut days, mut month_days) = (Vec::new(), Vec::new());
    for part in rule.split(';') {
        let Some((key, value)) = part.split_once('=') else {
            continue;
        };
        match key {
            "FREQ" => freq = value,
            "INTERVAL" => interval = value.parse().unwrap_or(1).max(1),
            "COUNT" => count = value.parse().ok(),
            "UNTIL" => last = stamp("", value).map(|s| s.wall()),
            "BYDAY" => days = value.split(',').filter_map(by_day).collect(),
            "BYMONTHDAY" => month_days = value.split(',').filter_map(|d| d.parse::<i32>().ok()).collect(),
            _ => {}
        }
    }
    let first = start.wall();
    let (day0, time) = (Day::of(first), first - Day::of(first).start());
    let limit = last.map_or(until, |l| l.min(until));
    let mut out = Vec::new();
    let push = |day: Day, out: &mut Vec<Wall>| -> bool {
        let at = day.start() + time;
        if at < first {
            return true;
        }
        if count.is_some_and(|c| out.len() >= c) || at > limit {
            return false;
        }
        out.push(at);
        true
    };
    // A guard against a rule that never ends early: about thirty years of days.
    const MOST: i64 = 11_000;
    match freq {
        "DAILY" => {
            for step in 0..MOST {
                if !push(day0.add(step * interval), &mut out) {
                    break;
                }
            }
        }
        "WEEKLY" => {
            let weekdays: Vec<u32> = if days.is_empty() {
                vec![day0.weekday()]
            } else {
                days.iter().map(|(_, d)| *d).collect()
            };
            // Weeks counted from the week's Monday (WKST=MO, Google's).
            let monday = day0.add(-i64::from((day0.weekday() + 6) % 7));
            'weeks: for week in 0..MOST / 7 {
                let base = monday.add(week * 7 * interval);
                for offset in 0..7 {
                    let day = base.add(offset);
                    if weekdays.contains(&day.weekday()) && !push(day, &mut out) {
                        break 'weeks;
                    }
                }
            }
        }
        "MONTHLY" | "YEARLY" => {
            let step = if freq == "YEARLY" { 12 * interval } else { interval };
            for index in 0..MOST / 28 {
                let (year, month) = rules::add_months(day0.year, day0.month, (index * step) as i32);
                let length = rules::days_in_month(year, month);
                let mut chosen: Vec<Day> = Vec::new();
                if !days.is_empty() {
                    for &(nth, weekday) in &days {
                        let all: Vec<Day> = (1..=length)
                            .filter_map(|d| Day::new(year, month, d))
                            .filter(|d| d.weekday() == weekday)
                            .collect();
                        match nth {
                            0 => chosen.extend(all),
                            n if n > 0 => chosen.extend(all.get(n as usize - 1)),
                            n => chosen.extend(all.len().checked_sub(n.unsigned_abs() as usize).and_then(|i| all.get(i))),
                        }
                    }
                } else if !month_days.is_empty() {
                    for &d in &month_days {
                        let d = if d < 0 { length as i32 + 1 + d } else { d };
                        chosen.extend(u32::try_from(d).ok().and_then(|d| Day::new(year, month, d)));
                    }
                } else {
                    chosen.extend(Day::new(year, month, day0.day));
                }
                chosen.sort();
                chosen.dedup();
                if chosen.iter().any(|day| !push(*day, &mut out)) {
                    break;
                }
                if Day::first(year, month).start() > limit {
                    break;
                }
            }
        }
        _ => {
            out.push(first);
        }
    }
    out
}

/// The feed's occurrences that may fall between `from` and `to` (on any wall clock: a day is added each side).
pub fn occurrences(text: &str, from: Wall, to: Wall) -> Vec<Occurrence> {
    let (from, to) = (from - DAY_MS, to + DAY_MS);
    let all = events(text);
    let mut moved: HashMap<&str, HashSet<Wall>> = HashMap::new();
    for event in &all {
        if let Some(at) = event.moved_from {
            moved.entry(event.uid.as_str()).or_default().insert(at);
        }
    }
    let mut out = Vec::new();
    for event in &all {
        let Some(start) = &event.start else {
            continue;
        };
        let length = match (&event.end, event.duration) {
            (Some(end), _) => (end.wall() - start.wall()).max(0),
            (None, Some(length)) => length.max(0),
            (None, None) if matches!(start, Stamp::Date(_)) => DAY_MS,
            (None, None) => 0,
        };
        let starts = match (&event.rule, event.moved_from) {
            (Some(rule), None) => repeats(start, rule, to),
            _ => vec![start.wall()],
        };
        let skipped = moved.get(event.uid.as_str());
        for at in starts {
            if event.moved_from.is_none()
                && (event.except.contains(&at) || skipped.is_some_and(|s| s.contains(&at)))
            {
                continue;
            }
            if at + length < from || at > to || event.cancelled {
                continue;
            }
            out.push(Occurrence {
                id: format!("google\n{}\n{at}", event.uid),
                title: event.title.clone(),
                start: start.at(at),
                end: start.at(at + length),
                texts: event.texts.clone(),
                cancelled: false,
            });
        }
    }
    out
}

/// The feeds' addresses: each line of the file that is an address.
pub fn addresses(text: &str) -> Vec<String> {
    text.lines()
        .map(str::trim)
        .filter(|line| line.starts_with("https://") || line.starts_with("webcal://"))
        .map(|line| line.replacen("webcal://", "https://", 1))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(y: i32, m: u32, d: u32, h: u32, min: u32) -> Wall {
        rules::wall(Day::new(y, m, d).unwrap(), h, min, 0, 0)
    }

    const FEED: &str = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;TZID=Europe/Kyiv:20261201T100000\r\n\
DTEND;TZID=Europe/Kyiv:20261201T110000\r\nRRULE:FREQ=WEEKLY;BYDAY=TU,TH\r\nEXDATE;TZID=Europe/Kyiv:20261203T100000\r\n\
UID:abc\r\nSUMMARY:Stand\\, up\r\nBEGIN:VALARM\r\nSUMMARY:alarm\r\nEND:VALARM\r\nEND:VEVENT\r\n\
BEGIN:VEVENT\r\nDTSTART;TZID=Europe/Kyiv:20261208T120000\r\nDTEND;TZID=Europe/Kyiv:20261208T130000\r\n\
RECURRENCE-ID;TZID=Europe/Kyiv:20261208T100000\r\nUID:abc\r\nSUMMARY:Stand up moved\r\nEND:VEVENT\r\n\
BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20261216\r\nDTEND;VALUE=DATE:20261217\r\nUID:day\r\nSUMMARY:Birthday of a\r\n\x20 friend\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nDTSTART:20261215T080000Z\r\nDURATION:PT30M\r\nUID:z\r\nSUMMARY:Call\r\n\
LOCATION:https://meet.google.com/abc-defg-hij\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";

    #[test]
    fn reads_repeats_exceptions_and_moves() {
        let found = occurrences(FEED, at(2026, 12, 1, 0, 0), at(2026, 12, 11, 0, 0));
        let stand: Vec<Wall> = found
            .iter()
            .filter(|o| o.title == "Stand, up")
            .map(|o| o.start.wall())
            .collect();
        // Tue 1st, (Thu 3rd left out), Tue 8th moved, Thu 10th; the day before and after the span count too.
        assert_eq!(stand, vec![at(2026, 12, 1, 10, 0), at(2026, 12, 10, 10, 0)]);
        let moved = found.iter().find(|o| o.title == "Stand up moved").unwrap();
        assert_eq!(moved.start, Stamp::Zoned("Europe/Kyiv".into(), at(2026, 12, 8, 12, 0)));
    }

    #[test]
    fn reads_whole_days_utc_and_folded_lines() {
        let found = occurrences(FEED, at(2026, 12, 14, 0, 0), at(2026, 12, 20, 0, 0));
        let day = found.iter().find(|o| o.title == "Birthday of a friend").unwrap();
        assert_eq!(day.start, Stamp::Date(Day::new(2026, 12, 16).unwrap()));
        assert_eq!(day.end, Stamp::Date(Day::new(2026, 12, 17).unwrap()));
        let call = found.iter().find(|o| o.title == "Call").unwrap();
        assert_eq!(call.end, Stamp::Utc(at(2026, 12, 15, 8, 30)));
        assert_eq!(call.texts, vec!["https://meet.google.com/abc-defg-hij".to_owned()]);
    }

    #[test]
    fn monthly_by_weekday_and_count() {
        let start = Stamp::Floating(at(2026, 1, 13, 9, 0));
        let got = repeats(&start, "FREQ=MONTHLY;BYDAY=2TU;COUNT=3", at(2027, 1, 1, 0, 0));
        assert_eq!(got, vec![at(2026, 1, 13, 9, 0), at(2026, 2, 10, 9, 0), at(2026, 3, 10, 9, 0)]);
    }
}

#[cfg(test)]
mod real_feeds {
    /// `ISLE_GCAL_FILES=a.ics;b.ics cargo test real_feeds -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn reads_real_feeds() {
        use crate::calendar::{self as rules, Day};
        let files = std::env::var("ISLE_GCAL_FILES").unwrap_or_default();
        let from = Day::new(2026, 12, 1).unwrap().start();
        let to = Day::new(2027, 1, 31).unwrap().start();
        for file in files.split(';').filter(|f| !f.is_empty()) {
            let text = std::fs::read_to_string(file).unwrap();
            let found = super::occurrences(&text, from, to);
            let repeating = text.matches("RRULE:").count();
            println!("{file}: {} occurrences in Dec–Jan, {repeating} repeating events", found.len());
            let _ = rules::DAY_MS;
        }
    }
}
