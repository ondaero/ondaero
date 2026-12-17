// SPDX-License-Identifier: GPL-3.0-or-later

//! Calls on the phone, shown in the island: the phone's own and WhatsApp's, Telegram's, Viber's, Signal's. Read
//! through adb (wireless or USB debugging): one shell kept open on the phone lists, every second, its
//! notifications of the call category (Android's CATEGORY_CALL and CATEGORY_MISSED_CALL), with their title (who
//! calls) and text ("Входящий видеозвонок").

use std::collections::HashSet;
use std::io::{BufRead, BufReader};
use std::os::windows::process::CommandExt;
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
use windows::Win32::UI::WindowsAndMessaging::{PostMessageW, WM_APP};

use super::App;
use super::pages::Action;
use super::alert::{Alert, Lead};
use crate::layout::State;

/// Calls changed on the phone.
pub const MESSAGE: u32 = WM_APP + 80;

const KEY: &str = "phone-call";
const MISSED_KEY: &str = "phone-missed";
const NOTE_KEY: &str = "phone-note";
/// Between batches of the shell on the phone.
const MARK: &str = "===ISLE===";
/// The shell on the phone: its call notifications, each second.
const SCRIPT: &str = "while true; do echo ===ISLE===; dumpsys notification --noredact | \
grep -E 'NotificationRecord\\(|android\\.title=|android\\.text='; sleep 1; done";

#[derive(Debug, Clone, PartialEq)]
pub struct PhoneCall {
    pub key: String,
    pub app: &'static str,
    pub name: String,
    pub text: String,
    pub missed: bool,
}

/// What the phone sent by itself (MacroDroid, over the home network: win/dongles.rs' listener).
#[derive(Debug, Clone, PartialEq)]
pub enum Pushed {
    Battery(u8),
    /// A notification: its app's name, its title (who), its text; its key on the phone and whether it can be
    /// answered (Isle Phone's, through the hub).
    Note { app: String, title: String, text: String, key: String, reply: bool },
    /// A call: "ring", "answered", "end" or "missed"; its app (empty: the phone's own), who and their number.
    Call { state: String, app: String, name: String, number: String },
    /// Another computer's battery, through the hub: its id (host name), the name shown, its level, charging.
    Device { id: String, name: String, level: u8, charging: bool },
}

/// What the phone sent, waiting for the island; and the island's window, told of it.
static INBOX: Mutex<Vec<Pushed>> = Mutex::new(Vec::new());
static WINDOW: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

/// `pushed` handed to the island (from the listener's thread).
pub fn push(pushed: Pushed) {
    if let Ok(mut inbox) = INBOX.lock() {
        if inbox.len() < 64 {
            inbox.push(pushed);
        }
    }
    let window = WINDOW.load(std::sync::atomic::Ordering::Relaxed);
    if window != 0 {
        unsafe {
            let _ = PostMessageW(Some(HWND(window as *mut _)), MESSAGE, WPARAM(1), LPARAM(0));
        }
    }
}

/// A call's state as the phone named it: "ring", "missed" or "end" (MacroDroid sends its trigger's name,
/// "Входящий вызов", "Вызов пропущен", "Call Ended").
fn call_state(state: &str) -> &'static str {
    let state = state.to_lowercase();
    if ["пропущ", "пропущен", "missed", "пропущений"].iter().any(|w| state.contains(w)) {
        "missed"
    } else if ["ring", "incoming", "входящ", "вхідн"].iter().any(|w| state.contains(w)) {
        "ring"
    } else {
        "end"
    }
}

/// "Входящий видеозвонок", "Incoming voice call": a messenger's call, told as a notification.
fn ringing(text: &str) -> bool {
    let text = text.to_lowercase();
    (text.contains("входящ") || text.contains("incoming") || text.contains("вхідн"))
        && (text.contains("звон") || text.contains("call") || text.contains("дзвін"))
}

#[derive(Default)]
struct Shared {
    calls: Vec<PhoneCall>,
    /// The first list read: missed calls already there are not news.
    first: bool,
}

pub struct Service {
    shared: Arc<Mutex<Shared>>,
    /// The calls shown, by key.
    shown: HashSet<String>,
    missed_seen: HashSet<String>,
    /// The last notification the phone sent itself, and when (MacroDroid may send one twice).
    last_pushed: Option<(String, std::time::Instant)>,
    started: bool,
}

impl Service {
    pub fn start(hwnd: HWND) -> Self {
        WINDOW.store(hwnd.0 as usize, std::sync::atomic::Ordering::Relaxed);
        let shared = Arc::new(Mutex::new(Shared::default()));
        let window = hwnd.0 as usize;
        let thread_shared = shared.clone();
        let _ = thread::Builder::new()
            .name("isle-phone-calls".into())
            .spawn(move || watch(&thread_shared, window));
        Self {
            shared,
            shown: HashSet::new(),
            missed_seen: HashSet::new(),
            last_pushed: None,
            started: false,
        }
    }
}

fn watch(shared: &Mutex<Shared>, window: usize) {
    let tell = || unsafe {
        let _ = PostMessageW(Some(HWND(window as *mut _)), MESSAGE, WPARAM(0), LPARAM(0));
    };
    loop {
        if let Some(adb) = super::dongles::find_adb()
            && let Some(serial) = first_phone(&adb)
            && let Ok(mut child) = Command::new(&adb)
                .args(["-s", &serial, "shell", SCRIPT])
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .creation_flags(0x0800_0000)
                .spawn()
        {
            if let Some(out) = child.stdout.take() {
                let mut batch: Vec<String> = Vec::new();
                for line in BufReader::new(out).lines() {
                    let Ok(line) = line else {
                        break;
                    };
                    if line.trim() != MARK {
                        batch.push(line);
                        continue;
                    }
                    let calls = parse(&batch);
                    batch.clear();
                    let changed = shared.lock().is_ok_and(|mut shared| {
                        let changed = shared.calls != calls || !shared.first;
                        shared.calls = calls;
                        shared.first = true;
                        changed
                    });
                    if changed {
                        tell();
                    }
                }
            }
            let _ = child.kill();
            let _ = child.wait();
            // The phone gone: its calls with it.
            if let Ok(mut shared) = shared.lock()
                && !shared.calls.is_empty()
            {
                shared.calls.clear();
                tell();
            }
        }
        thread::sleep(Duration::from_secs(10));
    }
}

/// The first phone adb has, ready; a paired phone with wireless debugging on is connected first.
fn first_phone(adb: &std::path::Path) -> Option<String> {
    if let Some(found) = ready_phone(adb) {
        return Some(found);
    }
    reconnect(adb);
    ready_phone(adb)
}

/// Phones paired before and seen on the network now (their wireless debugging on): connected.
fn reconnect(adb: &std::path::Path) {
    let Ok(out) = Command::new(adb)
        .args(["mdns", "services"])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(0x0800_0000)
        .output()
    else {
        return;
    };
    for line in String::from_utf8_lossy(&out.stdout).lines() {
        if !line.contains("_adb-tls-connect") {
            continue;
        }
        let Some(address) = line.split_whitespace().find(|part| {
            part.rsplit_once(':')
                .is_some_and(|(host, port)| host.contains('.') && port.parse::<u16>().is_ok())
        }) else {
            continue;
        };
        let _ = Command::new(adb)
            .args(["connect", address])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(0x0800_0000)
            .status();
    }
}

fn ready_phone(adb: &std::path::Path) -> Option<String> {
    let out = Command::new(adb)
        .args(["devices"])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(0x0800_0000)
        .output()
        .ok()?;
    String::from_utf8_lossy(&out.stdout).lines().skip(1).find_map(|line| {
        let mut parts = line.split_whitespace();
        match (parts.next(), parts.next()) {
            (Some(serial), Some("device")) => Some(serial.to_owned()),
            _ => None,
        }
    })
}

/// "String (Иван)" or "SpannableString (Иван)": what is inside.
fn value(text: &str) -> String {
    match (text.find('('), text.rfind(')')) {
        (Some(open), Some(close)) if close > open => text[open + 1..close].trim().to_owned(),
        _ => text.trim().to_owned(),
    }
}

fn app_of(package: &str) -> &'static str {
    match package {
        "com.whatsapp" | "com.whatsapp.w4b" => "WhatsApp",
        "org.telegram.messenger" | "org.telegram.messenger.web" | "org.thunderdog.challegram" => "Telegram",
        "com.viber.voip" => "Viber",
        "org.thoughtcrime.securesms" => "Signal",
        "com.discord" => "Discord",
        "com.skype.raider" => "Skype",
        "com.google.android.apps.tachyon" => "Google Meet",
        "com.microsoft.teams" => "Teams",
        "com.facebook.orca" => "Messenger",
        "com.instagram.android" => "Instagram",
        _ => "Телефон",
    }
}

/// The call notifications in one batch of the phone's list.
fn parse(lines: &[String]) -> Vec<PhoneCall> {
    let mut out: Vec<PhoneCall> = Vec::new();
    let mut current: Option<PhoneCall> = None;
    let finish = |call: Option<PhoneCall>, out: &mut Vec<PhoneCall>| {
        if let Some(call) = call
            && !out.iter().any(|c| c.key == call.key)
        {
            out.push(call);
        }
    };
    for line in lines {
        let line = line.trim();
        if let Some(at) = line.find("NotificationRecord(") {
            finish(current.take(), &mut out);
            let record = &line[at..];
            let missed = record.contains("category=missed_call");
            if !missed && !record.contains("category=call") {
                continue;
            }
            let package = record
                .split_whitespace()
                .find_map(|p| p.strip_prefix("pkg="))
                .unwrap_or_default();
            let key = record
                .split_whitespace()
                .find_map(|p| p.strip_prefix("key="))
                .map(|k| k.trim_end_matches(':').to_owned())
                .unwrap_or_else(|| package.to_owned());
            current = Some(PhoneCall {
                key,
                app: app_of(package),
                name: String::new(),
                text: String::new(),
                missed,
            });
        } else if let Some(call) = current.as_mut() {
            if let Some(rest) = line.strip_prefix("android.title=") {
                call.name = value(rest);
            } else if let Some(rest) = line.strip_prefix("android.text=") {
                call.text = value(rest);
            }
        }
    }
    finish(current, &mut out);
    out.retain(|call| !call.name.is_empty() && call.name != "null");
    out
}

impl App {
    /// What the phone sent by itself: each notification and call shown.
    fn phone_pushed(&mut self) {
        let pushed: Vec<Pushed> = INBOX.lock().map(|mut inbox| std::mem::take(&mut *inbox)).unwrap_or_default();
        for pushed in pushed {
            match pushed {
                Pushed::Battery(_) | Pushed::Device { .. } => {}
                Pushed::Note { app, title, text, key, reply } => {
                    let said = format!("{app}\u{1f}{title}\u{1f}{text}");
                    if self
                        .phonecall
                        .last_pushed
                        .as_ref()
                        .is_some_and(|(last, at)| *last == said && at.elapsed().as_secs() < 15)
                    {
                        continue;
                    }
                    self.phonecall.last_pushed = Some((said, std::time::Instant::now()));
                    if title.is_empty() && text.is_empty() {
                        continue;
                    }
                    let app = if app.is_empty() { "Телефон".to_owned() } else { app };
                    // Quiet while the shared timer is on a focus, as the shared settings say (Isle's own notes, a
                    // reminder or a battery, still come).
                    if app != "Isle" && app != "Ondaero" && self.focus_quiet() {
                        continue;
                    }
                    if ringing(&text) {
                        self.show_call(format!("pushed-{app}-{title}"), &app, title, text);
                        continue;
                    }
                    let said = text.clone();
                    let (title, subtitle) = if title.is_empty() {
                        (app, text)
                    } else if text.is_empty() {
                        (title, app)
                    } else {
                        (title, format!("{app}: {text}"))
                    };
                    // A chat's message can be answered from here (Isle Phone types it into the chat's own reply).
                    let action = (reply && !key.is_empty())
                        .then(|| ("Ответить", Action::PhoneReply(key, title.clone(), said)));
                    self.post(Alert {
                        key: NOTE_KEY,
                        id: format!("pushed-{subtitle}"),
                        lead: Lead::Icon("isle-phone-symbolic"),
                        title,
                        subtitle,
                        millis: if action.is_some() { 10_000 } else { 6000 },
                        action,
                        ..Default::default()
                    });
                }
                Pushed::Call { state, app, name, number } => {
                    let app = if app.is_empty() { "Телефон".to_owned() } else { app };
                    let who = if name.is_empty() { number.clone() } else { name };
                    let who = if who.is_empty() { "Неизвестный номер".to_owned() } else { who };
                    let id = "pushed-call".to_owned();
                    match call_state(&state) {
                        "ring" => {
                            let detail = if number.is_empty() || who == number { String::new() } else { number };
                            self.show_call(id, &app, who, detail);
                        }
                        "missed" => {
                            self.end_call(&id);
                            self.post(Alert {
                                key: MISSED_KEY,
                                id: format!("pushed-missed-{who}"),
                                lead: Lead::Icon("isle-phone-symbolic"),
                                title: who,
                                subtitle: format!("{app}: пропущенный звонок"),
                                tone: Some([1.0, 0.27, 0.23]),
                                millis: 8000,
                                ..Default::default()
                            });
                        }
                        _ => self.end_call(&id),
                    }
                }
            }
        }
    }

    /// A call ringing, in green, until it ends (45 s at most).
    fn show_call(&mut self, id: String, app: &str, who: String, text: String) {
        let video = text.to_lowercase().contains("видео") || text.to_lowercase().contains("video");
        let subtitle = if text.is_empty() { format!("{app}: звонок") } else { format!("{app}: {text}") };
        self.phonecall.shown.insert(id.clone());
        self.post(Alert {
            key: KEY,
            id,
            lead: Lead::Icon(if video { "isle-video-symbolic" } else { "isle-phone-symbolic" }),
            motion: Some(crate::motion::IconMotion::Bounce),
            title: who,
            subtitle,
            tone: Some([0.2, 0.78, 0.35]),
            // Answered, quietened or declined on the phone, through the hub.
            decision: Some(Box::new(super::decision::Decision {
                buttons: vec![
                    super::decision::Button { primary: true, ..super::decision::Button::new("Принять", Action::PhoneAnswer) },
                    super::decision::Button::new("Без звука", Action::PhoneSilence),
                    super::decision::Button::new("Отклонить", Action::PhoneReject),
                ],
                ..Default::default()
            })),
            millis: 45_000,
            ..Default::default()
        });
    }

    fn end_call(&mut self, id: &str) {
        self.phonecall.shown.remove(id);
        if self.island.alerts.remove(KEY, id) && self.island.state == State::Alert {
            self.alert_done();
        }
    }

    /// The phone's calls as they are now: a new one shows, one that ended goes.
    pub(super) fn phonecall_message(&mut self) {
        self.phone_pushed();
        let calls = self
            .phonecall
            .shared
            .lock()
            .map(|shared| shared.calls.clone())
            .unwrap_or_default();
        let first = !self.phonecall.started;
        self.phonecall.started = true;
        let live: HashSet<String> = calls.iter().filter(|c| !c.missed).map(|c| c.key.clone()).collect();
        let gone: Vec<String> = self
            .phonecall
            .shown
            .difference(&live)
            .filter(|key| !key.starts_with("pushed-"))
            .cloned()
            .collect();
        for key in gone {
            self.phonecall.shown.remove(&key);
            if self.island.alerts.remove(KEY, &key) && self.island.state == State::Alert {
                self.alert_done();
            }
        }
        for call in calls {
            if call.missed {
                // Missed calls already on the phone when Isle started are old news.
                if self.phonecall.missed_seen.insert(call.key.clone()) && !first {
                    self.post(Alert {
                        key: MISSED_KEY,
                        id: call.key,
                        lead: Lead::Icon("isle-phone-symbolic"),
                        title: call.name,
                        subtitle: format!("{}: пропущенный звонок", call.app),
                        tone: Some([1.0, 0.27, 0.23]),
                        millis: 8000,
                        ..Default::default()
                    });
                }
                continue;
            }
            if !self.phonecall.shown.insert(call.key.clone()) {
                continue;
            }
            let video = call.text.to_lowercase().contains("видео") || call.text.to_lowercase().contains("video");
            let subtitle = if call.text.is_empty() {
                format!("{}: звонок", call.app)
            } else {
                format!("{}: {}", call.app, call.text)
            };
            self.post(Alert {
                key: KEY,
                id: call.key,
                lead: Lead::Icon(if video { "isle-video-symbolic" } else { "isle-phone-symbolic" }),
                motion: Some(crate::motion::IconMotion::Bounce),
                title: call.name,
                subtitle,
                tone: Some([0.2, 0.78, 0.35]),
                millis: 45_000,
                ..Default::default()
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_calls_and_missed_calls() {
        let lines: Vec<String> = [
            "  NotificationRecord(0x1: pkg=com.whatsapp user=UserHandle{0} id=7 tag=null importance=5 key=0|com.whatsapp|7|null|10200: Notification(channel=voip_notification_11 category=call flags=ONGOING_EVENT))",
            "      android.title=String (Иван Петров)",
            "      android.text=String (Входящий видеозвонок)",
            "  NotificationRecord(0x2: pkg=com.viber.voip user=UserHandle{0} id=1 tag=m importance=2 key=0|com.viber.voip|1|m|10335: Notification(channel=x category=msg))",
            "      android.title=String (Чат)",
            "  NotificationRecord(0x3: pkg=com.samsung.android.dialer user=UserHandle{0} id=2 tag=null importance=4 key=0|com.samsung.android.dialer|2|null|1001: Notification(channel=m category=missed_call))",
            "      android.title=SpannableString (Мама)",
            "  NotificationRecord(0x1: pkg=com.whatsapp user=UserHandle{0} id=7 tag=null importance=5 key=0|com.whatsapp|7|null|10200: Notification(channel=voip_notification_11 category=call flags=ONGOING_EVENT))",
            "      android.title=String (Иван Петров)",
        ]
        .map(String::from)
        .to_vec();
        let calls = parse(&lines);
        assert_eq!(calls.len(), 2);
        assert_eq!(calls[0].app, "WhatsApp");
        assert_eq!(calls[0].name, "Иван Петров");
        assert_eq!(calls[0].text, "Входящий видеозвонок");
        assert!(!calls[0].missed);
        assert_eq!(calls[1].app, "Телефон");
        assert_eq!(calls[1].name, "Мама");
        assert!(calls[1].missed);
    }

    #[test]
    fn reads_macrodroid_trigger_names() {
        assert_eq!(call_state("Входящий вызов"), "ring");
        assert_eq!(call_state("Вызов завершён"), "end");
        assert_eq!(call_state("Вызов пропущен"), "missed");
        assert_eq!(call_state("Call Incoming"), "ring");
        assert_eq!(call_state("ring"), "ring");
        assert_eq!(call_state("end"), "end");
    }
}
