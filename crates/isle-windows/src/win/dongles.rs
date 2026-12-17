// SPDX-License-Identifier: GPL-3.0-or-later

//! Devices on a 2.4G receiver of their own, whose battery Windows never hears of: each maker's software asks the
//! receiver in its own protocol. Polled off the island's thread every POLL while the page or an alert wants
//! devices; a receiver plugged in shows its device, its last battery kept while the device sleeps.

use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use hidapi::{HidApi, HidDevice};

use super::desk::switches::{self, Radio};
use crate::devices::{Device, device_icon};
use windows::Devices::Radios::RadioKind;
use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx};

/// As often as AJAZZ's own driver asks; asked more often its receiver answers "no reading".
const POLL: Duration = Duration::from_secs(15);
/// How long an answer is waited for.
const ANSWER: Duration = Duration::from_millis(600);

#[derive(Clone, Copy, PartialEq, Eq)]
enum Protocol {
    /// HATOR's (RongYuan) receiver, as HATOR Web SyncHUB speaks to it.
    Hator,
    /// AJAZZ's (Sonix) receiver, as AJAZZ's AK980 driver speaks to it.
    Ajazz,
}

struct Receiver {
    protocol: Protocol,
    vendor: u16,
    product: u16,
    name: &'static str,
    kind: &'static str,
}

const RECEIVERS: [Receiver; 2] = [
    Receiver {
        protocol: Protocol::Hator,
        vendor: 0x379a,
        product: 0x3907,
        name: "HATOR Pulsar 3 Wireless",
        kind: "input-mouse",
    },
    Receiver {
        protocol: Protocol::Ajazz,
        vendor: 0x0c45,
        product: 0xfefe,
        name: "AJAZZ AK980 PRO",
        kind: "input-keyboard",
    },
];

/// The phone tells its battery itself, over the home network: `GET /battery?token=…&level=…&charging=…` on this
/// port (an automation on the phone sends it as the level changes). Its token is kept in `phone-token.txt`.
pub const PHONE_PORT: u16 = 47800;
/// A phone not heard from this long is no longer shown.
const PHONE_STALE: Duration = Duration::from_secs(3 * 60 * 60);

/// Another computer (the laptop) not heard from this long is no longer shown: asleep, off or away.
const REMOTE_STALE: Duration = Duration::from_secs(10 * 60);

/// Other computers' batteries, as the hub told them: id, name shown, level, charging, when.
static REMOTES: Mutex<Vec<(String, String, u8, bool, Instant)>> = Mutex::new(Vec::new());

#[derive(Clone, Copy)]
struct Phone {
    level: u8,
    heard: Instant,
}

/// Wi-Fi's and Bluetooth's state (none: this PC has no such radio).
pub type Radios = [Option<bool>; 2];

pub struct Dongles {
    on: Arc<AtomicBool>,
    devices: Arc<Mutex<Vec<Device>>>,
    phone: Arc<Mutex<Option<Phone>>>,
    radios: Arc<Mutex<Radios>>,
    tell: Arc<dyn Fn() + Send + Sync>,
    /// The hub's addresses (`hub.txt`) and Isle's token: what asks the phone to decline a call.
    hub_file: PathBuf,
    token: String,
}

impl Dongles {
    /// Starts its thread; `tell` is called (from it) whenever what it shows changed.
    pub fn start(dir: &Path, tell: impl Fn() + Send + Sync + 'static) -> Self {
        let tell = Arc::new(tell);
        let on = Arc::new(AtomicBool::new(false));
        let devices = Arc::new(Mutex::new(Vec::new()));
        let phone: Arc<Mutex<Option<Phone>>> = Arc::new(Mutex::new(None));
        let radios: Arc<Mutex<Radios>> = Arc::default();
        let (thread_on, thread_devices, thread_radios, poll_tell) =
            (on.clone(), devices.clone(), radios.clone(), tell.clone());
        let _ = thread::Builder::new().name("isle-dongles".into()).spawn(move || {
            unsafe {
                let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            }
            poll(&thread_on, &thread_devices, &thread_radios, &*poll_tell)
        });
        let token = phone_token(dir);
        let own_token = token.clone();
        let (listen_phone, listen_on, listen_tell, listen_token) =
            (phone.clone(), on.clone(), tell.clone(), token.clone());
        let _ = thread::Builder::new().name("isle-phone".into()).spawn(move || {
            let Ok(listener) = TcpListener::bind(("0.0.0.0", PHONE_PORT)) else {
                return;
            };
            for stream in listener.incoming().flatten() {
                if let Some(pushed) = phone_request(stream, &listen_token) {
                    deliver(pushed, &listen_phone, &listen_on, &*listen_tell);
                }
            }
        });
        // The hub (an Isle hub on the home server, `hub.txt`): the phone tells it, it tells every Isle.
        let (hub_file, hub_phone, hub_on, hub_tell) =
            (dir.join("hub.txt"), phone.clone(), on.clone(), tell.clone());
        let _ = thread::Builder::new().name("isle-hub".into()).spawn(move || {
            listen_to_hub(&hub_file, &token, &hub_phone, &hub_on, &*hub_tell);
        });
        let tell: Arc<dyn Fn() + Send + Sync> = tell;
        Self { on, devices, phone, radios, tell, hub_file: dir.join("hub.txt"), token: own_token }
    }

    /// Asks the hub to have the phone decline the call ringing (`/reject`), off the window's thread. Once the phone
    /// has, the hub tells every Isle the call ended; until then its alert stays.
    pub fn reject_call(&self) {
        let (file, token) = (self.hub_file.clone(), self.token.clone());
        let _ = thread::Builder::new().name("isle-reject".into()).spawn(move || {
            for address in hub_addresses(&file) {
                if hub_ask(&address, &format!("/reject?token={token}")) {
                    return;
                }
            }
        });
    }

    /// Wi-Fi's and Bluetooth's state, as last read.
    pub fn radios(&self) -> Radios {
        self.radios.lock().map(|r| *r).unwrap_or_default()
    }

    /// Turns `which` the other way, off the island's thread; the page is told once it is read again.
    pub fn toggle(&self, which: Radio) {
        let index = radio_index(which);
        let Some(now) = self.radios()[index] else {
            return;
        };
        let (radios, tell) = (self.radios.clone(), self.tell.clone());
        let _ = thread::Builder::new().name("isle-radio".into()).spawn(move || {
            unsafe {
                let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            }
            let _ = switches::radio(which, !now);
            if let Ok(mut radios) = radios.lock() {
                *radios = read_radios();
            }
            tell();
        });
    }

    /// Polled only while `on`; off, it shows nothing.
    pub fn set_on(&self, on: bool) {
        let was = self.on.swap(on, Ordering::Relaxed);
        // Other computers the hub told of before anyone looked: shown now.
        if on && !was && REMOTES.lock().is_ok_and(|remotes| !remotes.is_empty()) {
            (self.tell)();
        }
        if !on && let Ok(mut devices) = self.devices.lock() {
            devices.clear();
        }
    }

    pub fn is_on(&self) -> bool {
        self.on.load(Ordering::Relaxed)
    }

    /// The receivers' devices now.
    pub fn devices(&self) -> Vec<Device> {
        let mut devices = self.devices.lock().map(|d| d.clone()).unwrap_or_default();
        if let Ok(phone) = self.phone.lock()
            && let Some(phone) = *phone
            && phone.heard.elapsed() < PHONE_STALE
        {
            devices.push(Device {
                id: "phone-network".into(),
                name: "Телефон".into(),
                icon: device_icon("phone"),
                battery: Some(phone.level),
            });
        }
        if let Ok(remotes) = REMOTES.lock() {
            for (id, name, level, charging, heard) in remotes.iter() {
                if heard.elapsed() < REMOTE_STALE {
                    devices.push(Device {
                        id: format!("hub-{id}"),
                        name: if *charging { format!("{name} \u{26a1}") } else { name.clone() },
                        icon: device_icon("computer"),
                        battery: Some(*level),
                    });
                }
            }
        }
        devices
    }
}

fn radio_index(which: Radio) -> usize {
    match which {
        Radio::WiFi => 0,
        Radio::Bluetooth => 1,
    }
}

fn read_radios() -> Radios {
    let mut radios = [None, None];
    for (kind, _, on) in switches::radios() {
        let index = if kind == RadioKind::WiFi {
            0
        } else if kind == RadioKind::Bluetooth {
            1
        } else {
            continue;
        };
        radios[index] = Some(radios[index].unwrap_or(false) || on);
    }
    radios
}

fn poll(on: &AtomicBool, shown: &Mutex<Vec<Device>>, radios: &Mutex<Radios>, tell: &dyn Fn()) {
    let mut api: Option<HidApi> = None;
    let mut last: [Option<u8>; RECEIVERS.len()] = [None; RECEIVERS.len()];
    let mut adb: Option<Option<PathBuf>> = None;
    loop {
        let started = Instant::now();
        if on.load(Ordering::Relaxed) {
            if api.is_none() {
                api = HidApi::new().ok();
            }
            let mut now = Vec::new();
            if let Some(api) = api.as_mut() {
                let _ = api.refresh_devices();
                for (index, receiver) in RECEIVERS.iter().enumerate() {
                    let Some(level) = read(api, receiver) else {
                        last[index] = None;
                        continue;
                    };
                    if level.is_some() {
                        last[index] = level;
                    }
                    now.push(Device {
                        id: format!("dongle-{:04x}-{:04x}", receiver.vendor, receiver.product),
                        name: receiver.name.to_owned(),
                        icon: device_icon(receiver.kind),
                        battery: last[index],
                    });
                }
            }
            if adb.is_none() {
                adb = Some(find_adb());
            }
            if let Some(Some(adb)) = &adb {
                now.extend(phones(adb));
            }
            if let Some(phone) = phone_link() {
                if !now.iter().any(|d| d.id.starts_with("adb-")) {
                    now.push(phone);
                }
            }
            let read = read_radios();
            let radios_changed = radios.lock().is_ok_and(|mut radios| {
                *radios != read && {
                    *radios = read;
                    true
                }
            });
            let changed = radios_changed | shown.lock().is_ok_and(|mut shown| {
                on.load(Ordering::Relaxed) && *shown != now && {
                    *shown = now;
                    true
                }
            });
            if changed {
                tell();
            }
        }
        thread::sleep(POLL.saturating_sub(started.elapsed()).max(Duration::from_secs(1)));
    }
}

/// None: its receiver is not plugged in. Some(None): plugged in, its device asleep or not saying.
fn read(api: &HidApi, receiver: &Receiver) -> Option<Option<u8>> {
    let infos: Vec<_> = api
        .device_list()
        .filter(|info| info.vendor_id() == receiver.vendor && info.product_id() == receiver.product)
        .collect();
    if infos.is_empty() {
        return None;
    }
    let info = infos.iter().find(|info| match receiver.protocol {
        Protocol::Hator => info.usage_page() == 0xff02,
        Protocol::Ajazz => info.interface_number() == 3,
    })?;
    let Ok(device) = info.open_device(api) else {
        return Some(None);
    };
    Some(match receiver.protocol {
        Protocol::Hator => hator(&device),
        Protocol::Ajazz => ajazz(&device),
    })
}

/// Report 8, 16 bytes: the command first, the last byte 85 less the sum of the others, less the report's id.
/// 3: whether the mouse is connected (answer[5] 1); 4: its battery (answer[5] %, [6] charging, [7..8] mV).
fn hator(device: &HidDevice) -> Option<u8> {
    const REPORT: u8 = 8;
    let ask = |command: u8| -> Option<[u8; 16]> {
        let mut packet = [0u8; 17];
        packet[0] = REPORT;
        packet[1] = command;
        let sum = packet[1..16].iter().fold(0u8, |sum, b| sum.wrapping_add(*b));
        packet[16] = 85u8.wrapping_sub(sum).wrapping_sub(REPORT);
        device.write(&packet).ok()?;
        answer(device, |r| r.len() >= 17 && r[0] == REPORT && r[1] == command).map(|r| {
            let mut out = [0u8; 16];
            out.copy_from_slice(&r[1..17]);
            out
        })
    };
    let online = ask(3)?;
    if online[5] != 1 {
        return None;
    }
    ask(4).map(|r| r[5]).filter(|level| *level <= 100)
}

/// Report 0, 32 bytes, the last the sum of the others. 20 01: the keyboard's battery (answer[3] %, 0xff none).
fn ajazz(device: &HidDevice) -> Option<u8> {
    let mut packet = [0u8; 33];
    packet[1] = 0x20;
    packet[2] = 0x01;
    packet[32] = packet[1..32].iter().fold(0u8, |sum, b| sum.wrapping_add(*b));
    device.write(&packet).ok()?;
    answer(device, |r| r.len() >= 4 && r[0] == 0x20 && r[1] == 0x01)
        .map(|r| r[3])
        .filter(|level| *level <= 100)
}

fn answer(device: &HidDevice, matches: impl Fn(&[u8]) -> bool) -> Option<Vec<u8>> {
    let until = Instant::now() + ANSWER;
    let mut buffer = [0u8; 65];
    while Instant::now() < until {
        let read = device.read_timeout(&mut buffer, 50).ok()?;
        if read > 0 && matches(&buffer[..read]) {
            return Some(buffer[..read].to_vec());
        }
    }
    None
}

/// The phone's secret, made once and kept beside Settings.
fn phone_token(dir: &Path) -> String {
    let path = dir.join("phone-token.txt");
    if let Ok(token) = std::fs::read_to_string(&path) {
        let token = token.trim().to_owned();
        if token.len() >= 16 {
            return token;
        }
    }
    let part = || {
        let mut hasher = RandomState::new().build_hasher();
        hasher.write_u128(Instant::now().elapsed().as_nanos() ^ u128::from(std::process::id()));
        hasher.finish()
    };
    let token = format!("{:016x}{:016x}", part(), part());
    let _ = std::fs::write(&path, &token);
    token
}

/// `%D0%90+b` read as "А b": a query's value as the phone sent it.
fn decoded(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        match bytes[at] {
            b'+' => out.push(b' '),
            b'%' if at + 2 < bytes.len() => {
                match std::str::from_utf8(&bytes[at + 1..at + 3])
                    .ok()
                    .and_then(|hex| u8::from_str_radix(hex, 16).ok())
                {
                    Some(byte) => {
                        out.push(byte);
                        at += 2;
                    }
                    None => out.push(b'%'),
                }
            }
            byte => out.push(byte),
        }
        at += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// One request from the phone with the right token: its battery, a notification or a call.
fn phone_request(mut stream: TcpStream, token: &str) -> Option<super::phonecall::Pushed> {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let mut buffer = [0u8; 4096];
    let mut read = 0;
    let answer = |stream: &mut TcpStream, status: &str| {
        let _ = stream.write_all(
            format!("HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").as_bytes(),
        );
    };
    let target = loop {
        let n = stream.read(&mut buffer[read..]).ok()?;
        if n == 0 {
            return None;
        }
        read += n;
        let mut headers = [httparse::EMPTY_HEADER; 32];
        let mut request = httparse::Request::new(&mut headers);
        match request.parse(&buffer[..read]) {
            Ok(httparse::Status::Complete(_)) => break request.path?.to_owned(),
            Ok(httparse::Status::Partial) if read < buffer.len() => continue,
            _ => {
                answer(&mut stream, "400 Bad Request");
                return None;
            }
        }
    };
    match pushed_of(&target, Some(token)) {
        Ok(pushed) => {
            answer(&mut stream, "204 No Content");
            Some(pushed)
        }
        Err(status) => {
            answer(&mut stream, status);
            None
        }
    }
}

/// What a request from the phone (`/note?…`, `/call?…`, `/battery?…`) tells; with `token`, only when it carries
/// it (the hub's lines come without). Else the status to answer.
fn pushed_of(target: &str, token: Option<&str>) -> Result<super::phonecall::Pushed, &'static str> {
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    let value = |key: &str| {
        query
            .split('&')
            .filter_map(|pair| pair.split_once('='))
            .find(|(k, _)| *k == key)
            .map(|(_, v)| decoded(v))
    };
    let right = token.is_none_or(|token| {
        let given = value("token").unwrap_or_default();
        given.len() == token.len()
            && bool::from(subtle::ConstantTimeEq::ct_eq(given.as_bytes(), token.as_bytes()))
    });
    if !right || !["/battery", "/note", "/call", "/device"].contains(&path) {
        return Err("403 Forbidden");
    }
    // MacroDroid's magic text left as it was where it has no value ("[notification]"): nothing.
    let text = |key: &str| {
        value(key)
            .map(|v| v.trim().to_owned())
            .filter(|v| {
                !(v.starts_with('[') && v.ends_with(']'))
                    && !(v.starts_with('{') && v.ends_with('}'))
                    && v != "null"
            })
            .unwrap_or_default()
    };
    if path == "/note" {
        return Ok(super::phonecall::Pushed::Note {
            app: text("app"),
            title: text("title"),
            text: text("text"),
            key: text("key"),
            reply: text("reply") == "1",
        });
    }
    if path == "/device" {
        let id = text("id");
        let level = value("level").and_then(|v| v.trim().parse::<u8>().ok()).filter(|l| *l <= 100);
        return match level {
            Some(level) if !id.is_empty() => Ok(super::phonecall::Pushed::Device {
                name: Some(text("name")).filter(|n| !n.is_empty()).unwrap_or_else(|| id.clone()),
                id,
                level,
                charging: matches!(text("charging").as_str(), "1" | "true" | "yes"),
            }),
            _ => Err("400 Bad Request"),
        };
    }
    if path == "/call" {
        return Ok(super::phonecall::Pushed::Call {
            state: text("state"),
            app: text("app"),
            name: text("name"),
            number: text("number"),
        });
    }
    value("level")
        .and_then(|v| v.trim().trim_end_matches('%').parse::<u8>().ok())
        .filter(|level| *level <= 100)
        .map(super::phonecall::Pushed::Battery)
        .ok_or("400 Bad Request")
}

/// What the phone told, where it goes: its battery to the Devices page, the rest to the island.
fn deliver(
    pushed: super::phonecall::Pushed,
    phone: &Mutex<Option<Phone>>,
    on: &AtomicBool,
    tell: &(dyn Fn() + Send + Sync),
) {
    if let super::phonecall::Pushed::Device { id, name, level, charging } = pushed {
        let changed = REMOTES.lock().is_ok_and(|mut remotes| {
            let now = Instant::now();
            match remotes.iter_mut().find(|r| r.0 == id) {
                Some(r) => {
                    let changed = (r.2, r.3, &r.1) != (level, charging, &name);
                    *r = (id, name, level, charging, now);
                    changed
                }
                None => {
                    remotes.push((id, name, level, charging, now));
                    true
                }
            }
        });
        if changed && on.load(Ordering::Relaxed) {
            tell();
        }
        return;
    }
    let super::phonecall::Pushed::Battery(level) = pushed else {
        super::phonecall::push(pushed);
        return;
    };
    let changed = phone.lock().is_ok_and(|mut phone| {
        let was = phone.map(|p| p.level);
        *phone = Some(Phone { level, heard: Instant::now() });
        was != Some(level)
    });
    if changed && on.load(Ordering::Relaxed) {
        tell();
    }
}

/// The hubs' addresses in `file` ("http://192.168.1.20:47800" or "host:port", a line each, `#` for notes), tried
/// in turn; none while the file is missing.
fn hub_addresses(file: &Path) -> Vec<String> {
    std::fs::read_to_string(file)
        .unwrap_or_default()
        .lines()
        .map(|line| line.trim())
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
        .map(|line| {
            let line = line.trim_start_matches("http://").trim_end_matches('/');
            line.split('/').next().unwrap_or(line).to_owned()
        })
        .collect()
}

/// Listens to the hub for as long as Isle runs: one open request (`/events`), a line for each thing the phone told;
/// another address, or the same again in a moment, when the line drops.
fn listen_to_hub(
    file: &Path,
    token: &str,
    phone: &Mutex<Option<Phone>>,
    on: &AtomicBool,
    tell: &(dyn Fn() + Send + Sync),
) {
    let client: String = std::env::var("COMPUTERNAME")
        .unwrap_or_else(|_| "isle".into())
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .take(30)
        .collect();
    loop {
        let addresses = hub_addresses(file);
        if addresses.is_empty() {
            thread::sleep(Duration::from_secs(30));
            continue;
        }
        for address in &addresses {
            let _ = hub_session(address, token, &client, phone, on, tell);
        }
        thread::sleep(Duration::from_secs(5));
    }
}

/// One request to the hub at `address`; whether it answered 2xx.
fn hub_ask(address: &str, target: &str) -> bool {
    use std::net::ToSocketAddrs;
    let Some(at) = address.to_socket_addrs().ok().and_then(|mut all| all.next()) else {
        return false;
    };
    let Ok(mut stream) = TcpStream::connect_timeout(&at, Duration::from_secs(3)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let request = format!("GET {target} HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n");
    if stream.write_all(request.as_bytes()).is_err() {
        return false;
    }
    let mut status = [0u8; 12];
    stream.read_exact(&mut status).is_ok() && status.starts_with(b"HTTP/1.1 2")
}

/// One stay on the hub at `address`, until its line drops.
fn hub_session(
    address: &str,
    token: &str,
    client: &str,
    phone: &Mutex<Option<Phone>>,
    on: &AtomicBool,
    tell: &(dyn Fn() + Send + Sync),
) -> Option<()> {
    use std::io::BufRead;
    use std::net::ToSocketAddrs;
    let at = address.to_socket_addrs().ok()?.next()?;
    let mut stream = TcpStream::connect_timeout(&at, Duration::from_secs(3)).ok()?;
    // The hub says something every 25 s: a minute's silence is a line gone.
    stream.set_read_timeout(Some(Duration::from_secs(70))).ok()?;
    stream
        .write_all(
            format!(
                "GET /events?token={token}&client={client} HTTP/1.1\r\nHost: {address}\r\nConnection: keep-alive\r\n\r\n"
            )
            .as_bytes(),
        )
        .ok()?;
    let mut lines = std::io::BufReader::new(stream).lines();
    let status = lines.next()?.ok()?;
    if !status.contains(" 200 ") {
        return None;
    }
    // Its headers, up to the empty line.
    for line in lines.by_ref() {
        if line.ok()?.trim().is_empty() {
            break;
        }
    }
    for line in lines {
        let line = line.ok()?;
        if line.starts_with('/')
            && let Ok(pushed) = pushed_of(line.trim(), None)
        {
            deliver(pushed, phone, on, tell);
        }
    }
    Some(())
}

/// A console program's window kept hidden.
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
/// How long adb is waited for.
const ADB_WAIT: Duration = Duration::from_secs(5);

/// scrcpy's adb (or one on PATH): phones with USB or wireless debugging on tell their battery through it.
pub(crate) fn find_adb() -> Option<PathBuf> {
    if let Some(path) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path) {
            let adb = dir.join("adb.exe");
            if adb.is_file() {
                return Some(adb);
            }
        }
    }
    let local = PathBuf::from(std::env::var_os("LOCALAPPDATA")?);
    let packages = local.join("Microsoft").join("WinGet").join("Packages");
    for package in std::fs::read_dir(packages).ok()?.flatten() {
        if !package.file_name().to_string_lossy().starts_with("Genymobile.scrcpy") {
            continue;
        }
        for inner in std::fs::read_dir(package.path()).into_iter().flatten().flatten() {
            let adb = inner.path().join("adb.exe");
            if adb.is_file() {
                return Some(adb);
            }
        }
    }
    let scoop = PathBuf::from(std::env::var_os("USERPROFILE")?).join("scoop").join("apps").join("scrcpy").join("current").join("adb.exe");
    scoop.is_file().then_some(scoop)
}

/// adb's output, or none if it failed or took longer than ADB_WAIT.
fn adb_run(adb: &Path, args: &[&str]) -> Option<String> {
    let mut child = Command::new(adb)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .ok()?;
    let until = Instant::now() + ADB_WAIT;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                let mut out = String::new();
                child.stdout.take()?.read_to_string(&mut out).ok()?;
                return status.success().then_some(out);
            }
            Ok(None) if Instant::now() < until => thread::sleep(Duration::from_millis(50)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    }
}

/// The phones adb sees, each with its battery.
fn phones(adb: &Path) -> Vec<Device> {
    let Some(list) = adb_run(adb, &["devices", "-l"]) else {
        return Vec::new();
    };
    let mut found = Vec::new();
    for line in list.lines().skip(1) {
        let mut parts = line.split_whitespace();
        let (Some(serial), Some("device")) = (parts.next(), parts.next()) else {
            continue;
        };
        // Wireless debugging shows a phone twice (by address and by its mDNS name): once is enough.
        let model = parts
            .find_map(|p| p.strip_prefix("model:"))
            .map(|m| m.replace('_', " "))
            .unwrap_or_else(|| "Android".to_owned());
        // The phone's own name ("S23 Ultra пользователя IVAN"), its owner left out.
        let model = adb_run(adb, &["-s", serial, "shell", "settings", "get", "global", "device_name"])
            .map(|name| short_name(name.trim()))
            .filter(|name| !name.is_empty() && name != "null")
            .unwrap_or(model);
        let Some(battery) = adb_run(adb, &["-s", serial, "shell", "dumpsys", "battery"]) else {
            continue;
        };
        let value = |key: &str| {
            battery.lines().find_map(|l| l.trim().strip_prefix(key).map(|v| v.trim().to_owned()))
        };
        let level = value("level:").and_then(|v| v.parse::<u8>().ok()).filter(|l| *l <= 100);
        let charging = value("status:").is_some_and(|s| s == "2");
        let name = if charging { format!("{model} ⚡") } else { model };
        if found.iter().any(|d: &Device| d.name == name) {
            continue;
        }
        found.push(Device {
            id: format!("adb-{}", name.to_lowercase().replace(' ', "-")),
            name,
            icon: device_icon("phone"),
            battery: level,
        });
    }
    found
}

/// How old Phone Link's card may be and still count: it is written again as the phone's state changes.
const PHONE_LINK_STALE: Duration = Duration::from_secs(6 * 60 * 60);

/// The phone Phone Link (Связь с телефоном) is connected to, with its battery, as Phone Link's Start menu card
/// says ("Battery 59% remaining").
fn phone_link() -> Option<Device> {
    let path = PathBuf::from(std::env::var_os("LOCALAPPDATA")?)
        .join(r"Packages\Microsoft.YourPhone_8wekyb3d8bbwe\LocalState\StartMenu\StartMenuCompanion.json");
    let age = std::fs::metadata(&path).ok()?.modified().ok()?.elapsed().unwrap_or_default();
    if age > PHONE_LINK_STALE {
        return None;
    }
    let card: serde_json::Value = serde_json::from_slice(&std::fs::read(&path).ok()?).ok()?;
    let speak = card.get("speak")?.as_str()?;
    let (name, state) = speak.rsplit_once(" - ")?;
    if !state.contains("Connected") {
        return None;
    }
    let text = card.to_string();
    let at = text.find("Battery ")? + "Battery ".len();
    let level = text[at..].split('%').next()?.parse::<u8>().ok().filter(|l| *l <= 100)?;
    let charging = text.contains("harging");
    let model = short_name(name);
    Some(Device {
        id: "phone-link".into(),
        name: if charging { format!("{model} ⚡") } else { model },
        icon: device_icon("phone"),
        battery: Some(level),
    })
}

/// "S23 Ultra пользователя IVAN": the phone's own part.
fn short_name(name: &str) -> String {
    let model = name
        .split(' ')
        .take_while(|word| !matches!(*word, "пользователя" | "користувача"))
        .collect::<Vec<_>>()
        .join(" ");
    if model.is_empty() { name.to_owned() } else { model }
}

#[cfg(test)]
mod hub_tests {
    use super::super::phonecall::Pushed;
    use super::pushed_of;

    #[test]
    fn reads_another_computers_battery() {
        let Ok(Pushed::Device { id, name, level, charging }) =
            pushed_of("/device?id=fedora&name=%D0%9D%D0%BE%D1%83%D1%82%D0%B1%D1%83%D0%BA&level=81&charging=1", None)
        else {
            panic!("not a device");
        };
        assert_eq!((id.as_str(), name.as_str(), level, charging), ("fedora", "Ноутбук", 81, true));
        assert!(pushed_of("/device?id=fedora&level=101", None).is_err());
        assert!(pushed_of("/device?level=50", None).is_err());
        assert!(pushed_of("/device?id=x&level=5", Some("secret")).is_err());
    }
}
