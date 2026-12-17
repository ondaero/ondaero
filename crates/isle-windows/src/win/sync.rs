// SPDX-License-Identifier: GPL-3.0-or-later

//! Isle Sync (docs/sync-protocol.md) on Windows: one WebSocket to the server on the home server (`hub.txt`), over
//! which the timer and the to-do list are shared with the other devices, the song playing here is told and theirs
//! shown when nothing plays here, and the phone's remote is obeyed (music, volume, lock). The phone's notifications,
//! calls and battery still come by the first hub's line (win/dongles.rs).

use std::collections::BTreeMap;
use std::io::{Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::path::Path;
use std::sync::Mutex;
use std::sync::mpsc::{Receiver, Sender, TryRecvError, channel};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
use windows::Win32::UI::WindowsAndMessaging::{PostMessageW, WM_APP};

use super::App;
use crate::sync::{self as sums, Known, Remote};

/// Something came from the server.
pub const MESSAGE: u32 = WM_APP + 81;

/// What came, waiting for the island; what goes, waiting for the line.
static INBOX: Mutex<Vec<Value>> = Mutex::new(Vec::new());
static OUTBOX: Mutex<Option<Sender<String>>> = Mutex::new(None);
/// Isle's folder and the island's window, for the threads that fetch a file and say when it is saved.
static DIR: std::sync::OnceLock<std::path::PathBuf> = std::sync::OnceLock::new();
static WINDOW: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

/// What the island knows of the other devices.
#[derive(Default)]
pub struct Service {
    /// This computer's id at the server, once welcomed.
    pub me: String,
    /// The server's time less this computer's.
    pub offset_ms: i64,
    pub names: BTreeMap<String, String>,
    /// What plays on each device, by its id.
    pub media: BTreeMap<String, Remote>,
    /// The tasks as the server has them.
    known: Known,
    /// The timer as last told or heard.
    timer_key: String,
    /// The song last told, so it is told once.
    told_song: String,
    /// Taking the server's word (a timer or tasks): not to be told back.
    taking: bool,
    /// The device whose song the island shows, while it shows another's.
    pub shown: Option<String>,
    /// The shared settings turned quiet-while-focusing off (on unless they say so).
    loud_focus: bool,
    /// The devices a file can go to (the server's own, not the old hub's): name, kind, online, by id.
    pub peers: BTreeMap<String, (String, String, bool)>,
}

impl Service {
    pub fn start(hwnd: HWND, dir: &Path) -> Self {
        let (sender, receiver) = channel();
        if let Ok(mut outbox) = OUTBOX.lock() {
            *outbox = Some(sender);
        }
        let (window, dir) = (hwnd.0 as usize, dir.to_path_buf());
        let _ = DIR.set(dir.clone());
        WINDOW.store(window, std::sync::atomic::Ordering::Relaxed);
        let _ = thread::Builder::new()
            .name("isle-sync".into())
            .spawn(move || run(window, &dir, &receiver));
        Self::default()
    }

    fn now_ms(&self) -> i64 {
        now_ms() + self.offset_ms
    }

    pub fn online(&self) -> bool {
        !self.me.is_empty()
    }
}

/// A message for the island from a thread of its own (a file saved).
fn tell_island(message: Value) {
    if let Ok(mut inbox) = INBOX.lock() {
        inbox.push(message);
    }
    let window = WINDOW.load(std::sync::atomic::Ordering::Relaxed);
    unsafe {
        let _ = PostMessageW(Some(HWND(window as *mut _)), MESSAGE, WPARAM(0), LPARAM(0));
    }
}

/// To the server, once the line is up (kept until then).
pub(super) fn send(message: &Value) {
    if let Ok(outbox) = OUTBOX.lock()
        && let Some(sender) = outbox.as_ref()
    {
        let _ = sender.send(message.to_string());
    }
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |since| since.as_millis() as i64)
}

fn random() -> u128 {
    use std::hash::{BuildHasher, Hasher};
    let part = || {
        let mut hasher = std::collections::hash_map::RandomState::new().build_hasher();
        hasher.write_u128(Instant::now().elapsed().as_nanos() ^ u128::from(std::process::id()));
        hasher.write_i64(now_ms());
        hasher.finish()
    };
    u128::from(part()) << 64 | u128::from(part())
}

// The line

fn run(window: usize, dir: &Path, outbox: &Receiver<String>) {
    let tell = |message: Value| {
        if let Ok(mut inbox) = INBOX.lock() {
            inbox.push(message);
        }
        unsafe {
            let _ = PostMessageW(Some(HWND(window as *mut _)), MESSAGE, WPARAM(0), LPARAM(0));
        }
    };
    let token_file = dir.join("sync-token.txt");
    loop {
        let addresses = addresses(&dir.join("hub.txt"));
        if addresses.is_empty() {
            thread::sleep(Duration::from_secs(30));
            continue;
        }
        let mut token = std::fs::read_to_string(&token_file)
            .unwrap_or_default()
            .trim()
            .to_owned();
        if token.is_empty() {
            token = addresses
                .iter()
                .find_map(|address| register(address, dir))
                .unwrap_or_default();
            if token.is_empty() {
                thread::sleep(Duration::from_secs(60));
                continue;
            }
            let _ = std::fs::write(&token_file, &token);
        }
        for address in &addresses {
            match session(address, &token, outbox, &tell) {
                Ended::Refused => {
                    // The server no longer knows this computer: it joins again.
                    let _ = std::fs::remove_file(&token_file);
                    break;
                }
                Ended::Dropped => tell(json!({"t": "offline"})),
                Ended::Unreached => {}
            }
        }
        thread::sleep(Duration::from_secs(5));
    }
}

/// The server's addresses (`hub.txt`, "http://host:port" a line each), as "host:port".
fn addresses(file: &Path) -> Vec<String> {
    std::fs::read_to_string(file)
        .unwrap_or_default()
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
        .map(|line| {
            let line = line.trim_start_matches("http://").trim_end_matches('/');
            line.split('/').next().unwrap_or(line).to_owned()
        })
        .collect()
}

fn connect(address: &str) -> Option<TcpStream> {
    let at = address.to_socket_addrs().ok()?.next()?;
    TcpStream::connect_timeout(&at, Duration::from_secs(3)).ok()
}

/// This computer made a device of the server with its setup token (Isle's phone token, the first hub's); its own
/// token.
fn register(address: &str, dir: &Path) -> Option<String> {
    let setup = std::fs::read_to_string(dir.join("phone-token.txt"))
        .ok()?
        .trim()
        .to_owned();
    if setup.len() < 16 {
        return None;
    }
    let name = std::env::var("COMPUTERNAME").unwrap_or_else(|_| "Windows".into());
    let body = json!({"name": name, "kind": "windows"}).to_string();
    let mut stream = connect(address)?;
    stream
        .set_read_timeout(Some(Duration::from_secs(10)))
        .ok()?;
    let request = format!(
        "POST /v1/register HTTP/1.1\r\nHost: {address}\r\nAuthorization: Bearer {setup}\r\n\
         Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(request.as_bytes()).ok()?;
    let mut answer = String::new();
    stream.read_to_string(&mut answer).ok()?;
    if !answer.starts_with("HTTP/1.1 200") {
        return None;
    }
    let (_, body) = answer.split_once("\r\n\r\n")?;
    let body: Value = serde_json::from_str(body.trim()).ok()?;
    Some(body.get("token")?.as_str()?.to_owned())
}

enum Ended {
    Unreached,
    Refused,
    Dropped,
}

/// One stay on the server at `address`, until its line drops.
fn session(address: &str, token: &str, outbox: &Receiver<String>, tell: &dyn Fn(Value)) -> Ended {
    let Some(mut stream) = connect(address) else {
        return Ended::Unreached;
    };
    let key = sums::base64(&random().to_be_bytes());
    let request = format!(
        "GET /v1/ws HTTP/1.1\r\nHost: {address}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\
         Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\nAuthorization: Bearer {token}\r\n\r\n"
    );
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    if stream.write_all(request.as_bytes()).is_err() {
        return Ended::Unreached;
    }
    // The answer's head, and what came after it.
    let mut buffer = Vec::new();
    let mut chunk = [0u8; 8192];
    let head_end = loop {
        match stream.read(&mut chunk) {
            Ok(0) | Err(_) => return Ended::Unreached,
            Ok(read) => buffer.extend_from_slice(&chunk[..read]),
        }
        if let Some(at) = buffer.windows(4).position(|w| w == b"\r\n\r\n") {
            break at + 4;
        }
        if buffer.len() > 16 * 1024 {
            return Ended::Unreached;
        }
    };
    let head = String::from_utf8_lossy(&buffer[..head_end]).into_owned();
    if head.starts_with("HTTP/1.1 401") || head.starts_with("HTTP/1.1 403") {
        return Ended::Refused;
    }
    if !head.starts_with("HTTP/1.1 101") {
        return Ended::Unreached;
    }
    buffer.drain(..head_end);
    let _ = stream.set_read_timeout(Some(Duration::from_millis(200)));
    let mut heard = Instant::now();
    let write = |stream: &mut TcpStream, opcode: u8, payload: &[u8]| {
        let mask = (random() as u32).to_be_bytes();
        stream
            .write_all(&sums::frame(opcode, payload, mask))
            .is_ok()
    };
    loop {
        while let Some((frame, used)) = sums::parse(&buffer) {
            buffer.drain(..used);
            match frame.opcode {
                sums::TEXT => {
                    if let Ok(message) = serde_json::from_slice::<Value>(&frame.payload) {
                        tell(message);
                    }
                }
                sums::PING => {
                    if !write(&mut stream, sums::PONG, &frame.payload) {
                        return Ended::Dropped;
                    }
                }
                sums::CLOSE => {
                    let code = frame
                        .payload
                        .get(..2)
                        .map(|c| u16::from_be_bytes([c[0], c[1]]));
                    return if code == Some(4001) {
                        Ended::Refused
                    } else {
                        Ended::Dropped
                    };
                }
                _ => {}
            }
        }
        // What waits to go.
        loop {
            match outbox.try_recv() {
                Ok(text) => {
                    if !write(&mut stream, sums::TEXT, text.as_bytes()) {
                        return Ended::Dropped;
                    }
                }
                Err(TryRecvError::Empty) => break,
                Err(TryRecvError::Disconnected) => return Ended::Dropped,
            }
        }
        match stream.read(&mut chunk) {
            Ok(0) => return Ended::Dropped,
            Ok(read) => {
                heard = Instant::now();
                buffer.extend_from_slice(&chunk[..read]);
            }
            Err(error)
                if matches!(
                    error.kind(),
                    std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                ) =>
            {
                // The server pings every 25 s: a minute's silence is a line gone.
                if heard.elapsed() > Duration::from_secs(70) {
                    return Ended::Dropped;
                }
            }
            Err(_) => return Ended::Dropped,
        }
    }
}

// The island

impl App {
    /// What came from the server.
    pub(super) fn sync_message(&mut self) {
        let messages = INBOX
            .lock()
            .map(|mut inbox| std::mem::take(&mut *inbox))
            .unwrap_or_default();
        for message in messages {
            self.sync_one(&message);
        }
    }

    fn sync_one(&mut self, message: &Value) {
        let text = |key: &str| {
            message
                .get(key)
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned()
        };
        match message.get("t").and_then(Value::as_str).unwrap_or_default() {
            "welcome" => {
                self.sync.me = message["you"]["id"].as_str().unwrap_or_default().to_owned();
                self.sync.offset_ms = message["server_ms"]
                    .as_i64()
                    .map_or(0, |server| server - now_ms());
                self.sync.names.clear();
                self.sync.peers.clear();
                for device in message["devices"].as_array().into_iter().flatten() {
                    self.sync_device(device);
                }
                self.sync.media = message["media"]
                    .as_object()
                    .into_iter()
                    .flatten()
                    .filter_map(|(device, data)| Some((device.clone(), sums::media_of(data)?)))
                    .collect();
                self.sync_timer_came(&message["timer"]);
                self.sync_settings(&message["settings"]);
                let tasks: Vec<_> = message["tasks"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(sums::task_of)
                    .collect();
                self.sync_tasks_came(&tasks, true);
                // What is here, told.
                self.sync.told_song.clear();
                self.sync_song();
                self.sync_tasks();
                self.playing_changed();
            }
            "offline" => {
                self.sync.me.clear();
                self.sync.media.clear();
                self.playing_changed();
            }
            "device" => self.sync_device(&message["device"]),
            "device_removed" => {
                let id = text("id");
                self.sync.names.remove(&id);
                self.sync.peers.remove(&id);
                if self.sync.media.remove(&id).is_some() {
                    self.playing_changed();
                }
            }
            "media" => {
                let device = text("device");
                match sums::media_of(&message["data"]) {
                    Some(remote) => self.sync.media.insert(device, remote),
                    None => self.sync.media.remove(&device),
                };
                self.playing_changed();
            }
            "timer" => self.sync_timer_came(&message["state"]),
            "task" => {
                if text("op") == "delete" {
                    let list = &mut self.reminders.todo.value;
                    if sums::drop_task(list, &text("id"), &mut self.sync.known) {
                        self.sync_tasks_saved();
                    }
                } else if let Some(task) = sums::task_of(&message["task"]) {
                    self.sync_tasks_came(&[task], false);
                }
            }
            "command" => {
                let from = self.sync.names.get(&text("from")).cloned().unwrap_or_else(|| "другого устройства".to_owned());
                self.sync_command(&text("name"), &message["args"], &from);
            }
            "settings" => self.sync_settings(&message["data"]),
            // A file from the shelf, put on the server by its thread (or not).
            "sent" => {
                let (name, to) = (text("name"), text("to"));
                let ok = message["ok"].as_bool() == Some(true);
                let (title, subtitle) = if ok {
                    (format!("Отправлено на «{to}»"), format!("{name} · ждёт там в «Загрузках»"))
                } else {
                    (format!("Не отправлено на «{to}»"), format!("{name} · сервер не принял файл"))
                };
                self.post(super::alert::Alert {
                    key: "sent-file",
                    id: format!("sent-{name}"),
                    lead: super::alert::Lead::Icon("isle-send-symbolic"),
                    title,
                    subtitle,
                    tone: Some(if ok { crate::look::GREEN } else { crate::look::RED }),
                    millis: 6000,
                    ..Default::default()
                });
            }
            // A file from the phone, fetched by its thread: saved or not.
            "saved" => {
                let (name, from, path) = (text("name"), text("from"), text("path"));
                let ok = message["ok"].as_bool() == Some(true);
                let subtitle = if ok {
                    format!("{name} · сохранён в «Загрузках»")
                } else {
                    format!("{name} · не получилось принять")
                };
                self.post(super::alert::Alert {
                    key: "phone-file",
                    id: format!("file-{name}"),
                    lead: super::alert::Lead::Icon("isle-save-symbolic"),
                    title: format!("Файл от «{from}»"),
                    subtitle,
                    tone: Some(if ok { crate::look::GREEN } else { crate::look::RED }),
                    action: ok.then(|| ("Показать", super::pages::Action::Shelf(super::pages::shelf::Ask::Show(path)))),
                    millis: if ok { 8000 } else { 6000 },
                    ..Default::default()
                });
            }
            _ => {}
        }
    }

    fn sync_device(&mut self, device: &Value) {
        if let (Some(id), Some(name)) = (device["id"].as_str(), device["name"].as_str()) {
            self.sync.names.insert(id.to_owned(), name.to_owned());
            if device["legacy"].as_bool() != Some(true) {
                let kind = device["kind"].as_str().unwrap_or_default().to_owned();
                let online = device["online"].as_bool().unwrap_or(false);
                self.sync.peers.insert(id.to_owned(), (name.to_owned(), kind, online));
            }
        }
    }

    /// The devices online a file can be sent to, this one left out: id, name and icon.
    pub(super) fn sync_peers(&self) -> Vec<(String, String, &'static str)> {
        self.sync
            .peers
            .iter()
            .filter(|(id, (_, _, online))| *online && **id != self.sync.me)
            .map(|(id, (name, kind, _))| {
                let icon = match kind.as_str() {
                    "phone" => "isle-smartphone-symbolic",
                    "tablet" => "isle-tablet-symbolic",
                    "laptop" | "computer" | "linux" | "windows" => "isle-laptop-symbolic",
                    _ => "isle-display-symbolic",
                };
                (id.clone(), name.clone(), icon)
            })
            .collect()
    }

    /// The shelf's file `uri` sent to the device `to`: put on the server by a thread of its own, then the device
    /// told to fetch it; the island says how it went.
    pub(super) fn sync_send_file(&mut self, uri: &str, to: &str) {
        let (Some(path), Some(dir)) = (crate::shelf::path_from_uri(uri), DIR.get().cloned()) else {
            return;
        };
        let to = to.to_owned();
        let device = self.sync.names.get(&to).cloned().unwrap_or_else(|| "устройство".to_owned());
        let name = crate::shelf::file_name(&path).to_owned();
        self.post(super::alert::Alert {
            key: "sent-file",
            id: format!("sending-{name}"),
            lead: super::alert::Lead::Icon("isle-send-symbolic"),
            title: format!("Отправляю на «{device}»"),
            subtitle: format!("{name} · загружаю…"),
            millis: 60_000,
            ..Default::default()
        });
        let _ = thread::Builder::new().name("isle-send".into()).spawn(move || {
            let token = std::fs::read_to_string(dir.join("sync-token.txt")).unwrap_or_default();
            let put = addresses(&dir.join("hub.txt"))
                .iter()
                .find_map(|address| super::remote::upload(address, token.trim(), Path::new(&path)));
            if let Some((id, name, size)) = &put {
                send(&json!({"t": "command", "to": to, "name": "file",
                    "args": {"id": id, "name": name, "size": size}}));
            }
            tell_island(json!({"t": "sent", "ok": put.is_some(), "name": name, "to": device}));
        });
    }

    fn sync_settings(&mut self, settings: &Value) {
        if let Some(quiet) = settings["focus_quiet"].as_bool() {
            self.sync.loud_focus = !quiet;
        }
    }

    /// Whether the island keeps quiet: the shared timer on a focus, and the person wants quiet then.
    pub(super) fn focus_quiet(&self) -> bool {
        if self.sync.loud_focus || !self.sync.online() {
            return false;
        }
        let (_, state) = self.timer.shared();
        state.running && state.phase == isle_core::pomodoro::Phase::Focus
    }

    /// Something asked of the phone (answer or quieten its call, a reply to a message).
    pub(super) fn ask_phone(name: &str, args: Value) {
        send(&json!({"t": "command", "to": "phones", "name": name, "args": args}));
    }

    /// The clipboard's words sent to the phone: a link to open there, other text onto its clipboard.
    pub(super) fn send_clipboard_to_phone(&mut self) {
        let Some(words) = super::field::clipboard(self.island.hwnd).filter(|w| !w.trim().is_empty()) else {
            return;
        };
        let words = words.trim().to_owned();
        let link = (words.starts_with("https://") || words.starts_with("http://"))
            && !words.chars().any(char::is_whitespace);
        if link {
            Self::ask_phone("open", json!({"url": words}));
        } else {
            Self::ask_phone("clip", json!({"text": words}));
        }
        self.post(super::alert::Alert {
            key: "phone-file",
            id: "sent".into(),
            lead: super::alert::Lead::Icon("isle-phone-symbolic"),
            title: if link { "Ссылка отправлена на телефон" } else { "Текст отправлен на телефон" }.into(),
            subtitle: words.chars().take(80).collect(),
            millis: 3000,
            ..Default::default()
        });
    }

    // The timer

    fn sync_timer_came(&mut self, state: &Value) {
        let Some((config, state)) = sums::timer_of(state) else {
            return;
        };
        let key = sums::timer_key(&config, &state);
        let (here_config, here_state) = self.timer.shared();
        if key == sums::timer_key(&here_config, &here_state) {
            self.sync.timer_key = key;
            return;
        }
        self.sync.timer_key = key;
        self.timer.adopt(config, state);
        self.sync.taking = true;
        self.timer_changed();
        self.sync.taking = false;
    }

    /// The timer changed here: the other devices told.
    pub(super) fn sync_timer(&mut self) {
        if self.sync.taking {
            return;
        }
        let (config, state) = self.timer.shared();
        let key = sums::timer_key(&config, &state);
        if key != self.sync.timer_key {
            self.sync.timer_key = key;
            send(&sums::timer_message(&config, &state));
        }
    }

    // The tasks

    fn sync_tasks_came(&mut self, tasks: &[sums::SharedTask], whole: bool) {
        if sums::take_tasks(
            &mut self.reminders.todo.value,
            tasks,
            whole,
            &mut self.sync.known,
        ) {
            self.sync_tasks_saved();
        }
    }

    fn sync_tasks_saved(&mut self) {
        self.sync.taking = true;
        self.reminders_saved();
        self.sync.taking = false;
    }

    /// The to-do list changed here (or the line is back): what the other devices have yet to hear, told.
    pub(super) fn sync_tasks(&mut self) {
        if self.sync.taking || !self.sync.online() {
            return;
        }
        let now = self.sync.now_ms();
        let before = self.reminders.todo.value.items().len();
        let messages = sums::task_changes(
            &mut self.reminders.todo.value,
            &mut self.sync.known,
            now,
            || sums::new_id(random()),
        );
        if !messages.is_empty() {
            // The ids given, kept.
            debug_assert_eq!(before, self.reminders.todo.value.items().len());
            self.reminders.save_todo_now();
        }
        for message in &messages {
            send(message);
        }
    }

    // Music

    /// The song playing here, told (as it changes).
    pub(super) fn sync_song(&mut self) {
        let playing = self.media.now();
        let key = playing
            .as_ref()
            .map(|p| format!("{}|{}|{}", p.song.title, p.song.artist, p.playing))
            .unwrap_or_default();
        if key == self.sync.told_song || !self.sync.online() {
            return;
        }
        self.sync.told_song = key;
        let data = playing.filter(|p| !p.song.title.is_empty()).map(|p| {
            let app = p.song.app.rsplit(['!', '\\', '.']).next().unwrap_or_default().to_owned();
            json!({
                "title": p.song.title, "artist": p.song.artist, "app": app, "playing": p.playing,
                "position_ms": p.position_at(Instant::now()) as i64, "duration_ms": p.length_ms as i64,
                "at_ms": self.sync.now_ms(),
            })
        });
        send(&json!({"t": "media", "data": data}));
    }

    /// The song another device plays, as the island shows it, while nothing plays here: its artist says where.
    pub(super) fn remote_playing(&self) -> Option<(String, crate::media::Playing)> {
        let (device, remote) = sums::remote_on_show(&self.sync.media, &self.sync.me)?;
        let place = self
            .sync
            .names
            .get(device)
            .map_or("другом устройстве", String::as_str);
        let artist = if remote.artist.is_empty() {
            format!("на {place}")
        } else {
            format!("{} · на {place}", remote.artist)
        };
        let late = if remote.playing {
            (self.sync.now_ms() - remote.at_ms).max(0) as f64
        } else {
            0.0
        };
        let playing = crate::media::Playing {
            song: crate::media::Song {
                title: remote.title.clone(),
                artist,
                album: String::new(),
                cover: None,
                app: remote.app.clone(),
            },
            playing: remote.playing,
            position_ms: remote.position_ms + late,
            length_ms: remote.length_ms,
            rate: 1.0,
            at: Instant::now(),
        };
        Some((device.to_owned(), playing))
    }

    /// Play, pause or skip on the device whose song is on show.
    pub(super) fn remote_media(&self, device: &str, command: &super::media::Command) {
        let action = match command {
            super::media::Command::PlayPause => "play_pause",
            super::media::Command::Next => "next",
            super::media::Command::Previous => "previous",
            super::media::Command::Seek(_) => return,
        };
        send(&json!({"t": "command", "to": device, "name": "media", "args": {"action": action}}));
    }

    // The remote

    fn sync_command(&mut self, name: &str, args: &Value, from: &str) {
        match name {
            "media" => {
                let command = match args["action"].as_str().unwrap_or_default() {
                    "play_pause" | "play" | "pause" => super::media::Command::PlayPause,
                    "next" => super::media::Command::Next,
                    "previous" => super::media::Command::Previous,
                    _ => return,
                };
                self.media.ask(command);
            }
            "volume" => {
                if let Some(level) = args["level"].as_f64() {
                    super::audio::set_level(level / 100.0);
                } else if let Some(step) = args["step"].as_f64() {
                    let now = super::audio::volume().map_or(0.0, |volume| volume.level);
                    super::audio::set_level(now + step / 100.0);
                }
                if let Some(muted) = args["mute"].as_bool() {
                    super::audio::set_muted(muted);
                }
            }
            "lock" => unsafe {
                let _ = windows::Win32::System::Shutdown::LockWorkStation();
            },
            "open" => super::remote::open(args["url"].as_str().unwrap_or_default()),
            "clip" => {
                let words = args["text"].as_str().unwrap_or_default();
                if words.is_empty() {
                    return;
                }
                super::field::set_clipboard(self.island.hwnd, words);
                self.post(super::alert::Alert {
                    key: "phone-file",
                    id: "clip".into(),
                    lead: super::alert::Lead::Icon("isle-phone-symbolic"),
                    title: format!("Текст от «{from}» — в буфере обмена"),
                    subtitle: words.chars().take(80).collect(),
                    millis: 4000,
                    ..Default::default()
                });
            }
            "file" => {
                let (id, name) = (
                    args["id"].as_str().unwrap_or_default().to_owned(),
                    args["name"].as_str().unwrap_or("file").to_owned(),
                );
                let Some(dir) = DIR.get().cloned() else {
                    return;
                };
                self.post(super::alert::Alert {
                    key: "phone-file",
                    id: format!("file-{name}"),
                    lead: super::alert::Lead::Icon("isle-save-symbolic"),
                    title: format!("Файл от «{from}»"),
                    subtitle: format!("{name} · принимаю…"),
                    millis: 60_000,
                    ..Default::default()
                });
                let from = from.to_owned();
                let _ = thread::Builder::new().name("isle-file".into()).spawn(move || {
                    let token = std::fs::read_to_string(dir.join("sync-token.txt")).unwrap_or_default();
                    let saved = addresses(&dir.join("hub.txt"))
                        .iter()
                        .find_map(|address| super::remote::download(address, token.trim(), &id, &name));
                    let shown = saved
                        .as_ref()
                        .and_then(|path| path.file_name())
                        .map_or(name.clone(), |file| file.to_string_lossy().into_owned());
                    let path = saved.as_ref().map(|path| path.to_string_lossy().into_owned()).unwrap_or_default();
                    tell_island(json!({"t": "saved", "name": shown, "ok": saved.is_some(), "from": from,
                        "path": path}));
                });
            }
            "key" => super::remote::key(args["key"].as_str().unwrap_or_default()),
            "power" => super::remote::power(args["action"].as_str().unwrap_or_default()),
            "mixer" => {
                let key = args["id"].as_str().unwrap_or_default();
                match args["action"].as_str().unwrap_or_default() {
                    "set" => super::audio::set_app_level(key, args["level"].as_f64().unwrap_or(100.0) / 100.0),
                    "mute" => super::audio::set_app_muted(key, args["muted"].as_bool().unwrap_or(true)),
                    _ => {}
                }
                // The apps and their sound now, for the phone's list.
                let apps: Vec<Value> = super::audio::app_volumes()
                    .into_iter()
                    .map(|app| {
                        json!({"id": app.key, "name": app.name, "level": (app.level * 100.0).round() as i64,
                               "muted": app.muted})
                    })
                    .collect();
                send(&json!({"t": "event", "kind": "mixer", "data": {"apps": apps}}));
            }
            _ => {}
        }
    }
}
