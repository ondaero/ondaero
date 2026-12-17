// SPDX-License-Identifier: GPL-3.0-or-later

//! Isle Sync's sums (docs/sync-protocol.md), apart from Windows: the WebSocket's frames, the shared timer and tasks
//! as the server says them, and what of the to-do list the other devices have yet to hear.

use std::collections::BTreeMap;

use isle_core::pomodoro::{PomodoroConfig, TimerState};
use isle_core::todo::TodoList;
use serde_json::{Value, json};

/// A frame of the WebSocket: its kind (text 1, close 8, ping 9, pong 10) and its words.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Frame {
    pub opcode: u8,
    pub payload: Vec<u8>,
}

pub const TEXT: u8 = 1;
pub const CLOSE: u8 = 8;
pub const PING: u8 = 9;
pub const PONG: u8 = 10;

/// A frame from this client: whole (FIN), masked with `mask` as a client's must be.
pub fn frame(opcode: u8, payload: &[u8], mask: [u8; 4]) -> Vec<u8> {
    let mut out = Vec::with_capacity(payload.len() + 14);
    out.push(0x80 | opcode);
    match payload.len() {
        n if n < 126 => out.push(0x80 | n as u8),
        n if n <= 0xFFFF => {
            out.push(0x80 | 126);
            out.extend_from_slice(&(n as u16).to_be_bytes());
        }
        n => {
            out.push(0x80 | 127);
            out.extend_from_slice(&(n as u64).to_be_bytes());
        }
    }
    out.extend_from_slice(&mask);
    out.extend(
        payload
            .iter()
            .enumerate()
            .map(|(i, byte)| byte ^ mask[i % 4]),
    );
    out
}

/// The first whole frame in `buffer` and the bytes it took; none until it is all in. Fragments are taken as their
/// pieces (the server never splits a message).
pub fn parse(buffer: &[u8]) -> Option<(Frame, usize)> {
    if buffer.len() < 2 {
        return None;
    }
    let opcode = buffer[0] & 0x0F;
    let masked = buffer[1] & 0x80 != 0;
    let (length, mut at) = match buffer[1] & 0x7F {
        126 => (
            u64::from(u16::from_be_bytes(buffer.get(2..4)?.try_into().ok()?)),
            4,
        ),
        127 => (u64::from_be_bytes(buffer.get(2..10)?.try_into().ok()?), 10),
        n => (u64::from(n), 2),
    };
    let mask = if masked {
        let mask: [u8; 4] = buffer.get(at..at + 4)?.try_into().ok()?;
        at += 4;
        Some(mask)
    } else {
        None
    };
    let end = at.checked_add(usize::try_from(length).ok()?)?;
    let mut payload = buffer.get(at..end)?.to_vec();
    if let Some(mask) = mask {
        payload
            .iter_mut()
            .enumerate()
            .for_each(|(i, byte)| *byte ^= mask[i % 4]);
    }
    Some((Frame { opcode, payload }, end))
}

/// Standard base64, for the handshake's key.
pub fn base64(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for chunk in bytes.chunks(3) {
        let n = chunk
            .iter()
            .enumerate()
            .fold(0u32, |n, (i, byte)| n | u32::from(*byte) << (16 - 8 * i));
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(ALPHABET[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

/// A random id as the server's are (a UUID's form).
pub fn new_id(random: u128) -> String {
    let hex = format!("{random:032x}");
    format!(
        "{}-{}-4{}-a{}-{}",
        &hex[..8],
        &hex[8..12],
        &hex[13..16],
        &hex[17..20],
        &hex[20..]
    )
}

/// The timer as the server sends it (`state`, its config within).
pub fn timer_of(state: &Value) -> Option<(PomodoroConfig, TimerState)> {
    let config = serde_json::from_value(state.get("config")?.clone()).ok()?;
    let mut state: TimerState = serde_json::from_value(state.clone()).ok()?;
    // A phase not running keeps its time left; one running is known by its end.
    if state.running {
        state.remaining_ms = 0;
    }
    Some((config, state))
}

/// The timer told whole (`{"t":"timer","action":"set"}`), as the server keeps it.
pub fn timer_message(config: &PomodoroConfig, state: &TimerState) -> Value {
    let mut args = serde_json::to_value(state).unwrap_or_else(|_| json!({}));
    args["config"] = serde_json::to_value(config).unwrap_or_else(|_| json!({}));
    json!({"t": "timer", "action": "set", "args": args})
}

/// What tells two timers apart: the time left of one running is its end, however late it is read.
pub fn timer_key(config: &PomodoroConfig, state: &TimerState) -> String {
    let left = if state.running { 0 } else { state.remaining_ms };
    format!(
        "{:?}|{:?}|{:?}|{left}|{}|{}|{config:?}",
        state.phase,
        state.ends_at_ms,
        state.started_at_ms,
        state.duration_ms,
        state.completed_sessions
    )
}

/// A task as the server sends it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SharedTask {
    pub id: String,
    pub title: String,
    pub done: bool,
    pub done_at_ms: Option<i64>,
}

pub fn task_of(task: &Value) -> Option<SharedTask> {
    Some(SharedTask {
        id: task.get("id")?.as_str()?.to_owned(),
        title: task
            .get("title")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned(),
        done: task.get("done").and_then(Value::as_bool).unwrap_or(false),
        done_at_ms: task.get("done_at_ms").and_then(Value::as_i64),
    })
}

/// The tasks as the other devices last heard them: each one's title and whether done, by its shared id.
pub type Known = BTreeMap<String, (String, bool)>;

/// The server's tasks taken into `list`; with `whole` (all of them, as one connects) those shared before and gone
/// there deleted here too. Whether the list changed. `known` is what the server now has.
pub fn take_tasks(
    list: &mut TodoList,
    tasks: &[SharedTask],
    whole: bool,
    known: &mut Known,
) -> bool {
    let before = format!("{:?}", list.items());
    for task in tasks {
        list.take_shared(&task.id, &task.title, task.done, task.done_at_ms);
        known.insert(task.id.clone(), (task.title.clone(), task.done));
    }
    if whole {
        let there: Vec<&str> = tasks.iter().map(|task| task.id.as_str()).collect();
        let gone: Vec<u64> = list
            .items()
            .iter()
            .filter(|item| {
                list.shared_id(item.id)
                    .is_some_and(|id| !there.contains(&id))
            })
            .map(|item| item.id)
            .collect();
        for id in gone {
            list.remove(id);
        }
        known.retain(|id, _| there.contains(&id.as_str()));
    }
    format!("{:?}", list.items()) != before
}

/// A task deleted on another device, deleted here; whether it was here.
pub fn drop_task(list: &mut TodoList, shared_id: &str, known: &mut Known) -> bool {
    known.remove(shared_id);
    list.local_id(shared_id).is_some_and(|id| list.remove(id))
}

/// What the other devices have yet to hear of `list`: its new tasks shared (`new_id` names each), the changed ones
/// put, the deleted ones deleted; `known` brought up to date. Times are the server's (`now`).
pub fn task_changes(
    list: &mut TodoList,
    known: &mut Known,
    now: i64,
    mut new_id: impl FnMut() -> String,
) -> Vec<Value> {
    let mut out = Vec::new();
    let items: Vec<_> = list.items().to_vec();
    let mut here = Vec::new();
    for item in items {
        let id = match list.shared_id(item.id) {
            Some(id) => id.to_owned(),
            None => {
                let id = new_id();
                list.share(item.id, &id);
                id
            }
        };
        here.push(id.clone());
        let now_known = (item.title.clone(), item.done);
        if known.get(&id) == Some(&now_known) {
            continue;
        }
        known.insert(id.clone(), now_known);
        out.push(json!({
            "t": "task", "op": "put",
            "task": {
                "id": id, "title": item.title, "done": item.done, "done_at_ms": item.done_at_ms,
                "created_ms": now, "updated_ms": now,
            },
        }));
    }
    let gone: Vec<String> = known
        .keys()
        .filter(|id| !here.contains(id))
        .cloned()
        .collect();
    for id in gone {
        known.remove(&id);
        out.push(json!({"t": "task", "op": "delete", "id": id, "updated_ms": now}));
    }
    out
}

/// Where a song from another device is: playing, its title, artist, player, and the moment it was so.
#[derive(Debug, Clone, PartialEq)]
pub struct Remote {
    pub title: String,
    pub artist: String,
    pub app: String,
    pub playing: bool,
    pub position_ms: f64,
    pub length_ms: f64,
    /// The server's time it was read at.
    pub at_ms: i64,
}

pub fn media_of(data: &Value) -> Option<Remote> {
    let title = data.get("title")?.as_str()?.trim().to_owned();
    if title.is_empty() {
        return None;
    }
    Some(Remote {
        title,
        artist: data
            .get("artist")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned(),
        app: data
            .get("app")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned(),
        playing: data
            .get("playing")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        position_ms: data
            .get("position_ms")
            .and_then(Value::as_f64)
            .unwrap_or(0.0),
        length_ms: data
            .get("duration_ms")
            .and_then(Value::as_f64)
            .unwrap_or(0.0),
        at_ms: data.get("at_ms").and_then(Value::as_i64).unwrap_or(0),
    })
}

/// The song from another device the island shows when this computer plays nothing: the one playing told last.
pub fn remote_on_show<'a>(
    media: &'a BTreeMap<String, Remote>,
    me: &str,
) -> Option<(&'a str, &'a Remote)> {
    media
        .iter()
        .filter(|(device, _)| device.as_str() != me)
        .max_by_key(|(_, remote)| (remote.playing, remote.at_ms))
        .map(|(device, remote)| (device.as_str(), remote))
}

#[cfg(test)]
mod tests {
    use super::*;
    use isle_core::pomodoro::Pomodoro;

    #[test]
    fn frames_go_out_masked_and_come_back() {
        let out = frame(TEXT, b"hello", [1, 2, 3, 4]);
        let (back, used) = parse(&out).unwrap();
        assert_eq!(used, out.len());
        assert_eq!(
            back,
            Frame {
                opcode: TEXT,
                payload: b"hello".to_vec()
            }
        );
        let long = vec![b'x'; 300];
        let (back, _) = parse(&frame(TEXT, &long, [9, 9, 9, 9])).unwrap();
        assert_eq!(back.payload, long);
        // Not all in yet.
        assert!(parse(&out[..out.len() - 1]).is_none());
        // The server's, unmasked.
        assert_eq!(parse(&[0x89, 0]).unwrap().0.opcode, PING);
    }

    #[test]
    fn base64_as_the_standard_has_it() {
        assert_eq!(base64(b"Man"), "TWFu");
        assert_eq!(base64(b"Ma"), "TWE=");
        assert_eq!(base64(b"M"), "TQ==");
        assert_eq!(base64(&[0u8; 16]), "AAAAAAAAAAAAAAAAAAAAAA==");
    }

    #[test]
    fn timer_goes_and_comes_whole() {
        let mut timer = Pomodoro::new(PomodoroConfig {
            focus_minutes: 50,
            ..PomodoroConfig::default()
        });
        timer.start(1_000);
        let sent = timer_message(timer.config(), &timer.state());
        let mut state = sent["args"].clone();
        // The server adds the time left as it reads it.
        state["remaining_ms"] = json!(123);
        let (config, back) = timer_of(&state).unwrap();
        assert_eq!(
            timer_key(&config, &back),
            timer_key(timer.config(), &timer.state())
        );
    }

    #[test]
    fn tasks_shared_both_ways() {
        let mut list = TodoList::default();
        let mut known = Known::new();
        list.add("Milk");
        let mut n = 0;
        let out = task_changes(&mut list, &mut known, 10, || {
            n += 1;
            format!("id-{n}")
        });
        assert_eq!(out.len(), 1);
        assert_eq!(out[0]["task"]["id"], "id-1");
        // Nothing new: nothing said.
        assert!(task_changes(&mut list, &mut known, 11, || unreachable!()).is_empty());
        // Another device's task comes, and Milk is deleted there while away.
        let theirs = SharedTask {
            id: "x".into(),
            title: "Bread".into(),
            done: false,
            done_at_ms: None,
        };
        assert!(take_tasks(&mut list, &[theirs], true, &mut known));
        assert_eq!(list.items().len(), 1);
        assert!(task_changes(&mut list, &mut known, 12, || unreachable!()).is_empty());
        // Ticked off here: put; deleted here: deleted.
        let id = list.items()[0].id;
        list.set_done(id, true, 13);
        let out = task_changes(&mut list, &mut known, 13, || unreachable!());
        assert_eq!(out[0]["task"]["done"], true);
        list.remove(id);
        let out = task_changes(&mut list, &mut known, 14, || unreachable!());
        assert_eq!(out[0]["op"], "delete");
        assert_eq!(out[0]["id"], "x");
    }

    #[test]
    fn the_song_on_show_is_the_one_playing() {
        let song = |playing, at_ms| Remote {
            title: "t".into(),
            artist: String::new(),
            app: String::new(),
            playing,
            position_ms: 0.0,
            length_ms: 0.0,
            at_ms,
        };
        let mut media = BTreeMap::new();
        media.insert("phone".to_owned(), song(true, 1));
        media.insert("laptop".to_owned(), song(false, 5));
        media.insert("me".to_owned(), song(true, 9));
        assert_eq!(remote_on_show(&media, "me").unwrap().0, "phone");
        assert!(media_of(&json!({"title": " "})).is_none());
    }
}
