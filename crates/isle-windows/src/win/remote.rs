// SPDX-License-Identifier: GPL-3.0-or-later

//! What the phone asks of this computer beyond music and volume (docs/sync-protocol.md's commands): a link opened,
//! text on the clipboard, a file saved in Downloads, the slides turned, sleep or power off; and the answer to a
//! phone's message, typed on the island's reply page.

use std::io::{Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::time::Duration;

use windows::Win32::UI::Input::KeyboardAndMouse::{
    INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, SendInput, VIRTUAL_KEY,
    VK_LEFT, VK_RIGHT,
};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
use windows::core::{HSTRING, PCWSTR, w};

/// A web link opened in the default browser (only http and https: nothing else is run).
pub fn open(url: &str) {
    if !(url.starts_with("https://") || url.starts_with("http://")) || url.chars().any(char::is_whitespace) {
        return;
    }
    unsafe {
        let _ = ShellExecuteW(None, w!("open"), &HSTRING::from(url), PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL);
    }
}

/// The next or previous slide: the arrow keys every presentation program takes.
pub fn key(which: &str) {
    let key = match which {
        "next" => VK_RIGHT,
        "previous" => VK_LEFT,
        _ => return,
    };
    let press = |key: VIRTUAL_KEY, up: bool| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: key,
                dwFlags: KEYEVENTF_EXTENDEDKEY | if up { KEYEVENTF_KEYUP } else { Default::default() },
                ..Default::default()
            },
        },
    };
    unsafe {
        SendInput(&[press(key, false), press(key, true)], std::mem::size_of::<INPUT>() as i32);
    }
}

/// Sleep, or power off at once (as the Start menu's own buttons would).
pub fn power(action: &str) {
    match action {
        "sleep" => unsafe {
            let _ = windows::Win32::System::Power::SetSuspendState(0, 0, 0);
        },
        "shutdown" => {
            use std::os::windows::process::CommandExt;
            let _ = std::process::Command::new("shutdown.exe")
                .args(["/s", "/t", "0"])
                .creation_flags(0x0800_0000)
                .spawn();
        }
        _ => {}
    }
}

/// A file name made safe for this disk: no folders, none of Windows' forbidden characters.
pub fn safe_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if c.is_control() || "\\/:*?\"<>|".contains(c) { '_' } else { c })
        .collect();
    let cleaned = cleaned.trim().trim_matches('.').to_owned();
    if cleaned.is_empty() { "file".to_owned() } else { cleaned.chars().take(120).collect() }
}

/// `name` in `folder`, numbered if one of that name is there already: "photo.jpg", "photo (2).jpg".
pub fn free_path(folder: &Path, name: &str) -> PathBuf {
    let first = folder.join(name);
    if !first.exists() {
        return first;
    }
    let (stem, extension) = match name.rsplit_once('.') {
        Some((stem, extension)) if !stem.is_empty() => (stem.to_owned(), format!(".{extension}")),
        _ => (name.to_owned(), String::new()),
    };
    (2..1000)
        .map(|n| folder.join(format!("{stem} ({n}){extension}")))
        .find(|path| !path.exists())
        .unwrap_or(first)
}

/// The file `id` fetched from the server at `address` (with this computer's token) into Downloads; where it went.
pub fn download(address: &str, token: &str, id: &str, name: &str) -> Option<PathBuf> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return None;
    }
    let folder = PathBuf::from(std::env::var_os("USERPROFILE")?).join("Downloads");
    let at = address.to_socket_addrs().ok()?.next()?;
    let mut stream = TcpStream::connect_timeout(&at, Duration::from_secs(5)).ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(60))).ok()?;
    let request = format!(
        "GET /v1/files/{id} HTTP/1.0\r\nHost: {address}\r\nAuthorization: Bearer {token}\r\n\r\n"
    );
    stream.write_all(request.as_bytes()).ok()?;
    // The headers, read up to their end; then the body, straight into the file.
    let mut head = Vec::new();
    let mut byte = [0u8; 1];
    while !head.ends_with(b"\r\n\r\n") {
        if stream.read(&mut byte).ok()? == 0 || head.len() > 16 * 1024 {
            return None;
        }
        head.push(byte[0]);
    }
    if !head.starts_with(b"HTTP/1.1 200") && !head.starts_with(b"HTTP/1.0 200") {
        return None;
    }
    let path = free_path(&folder, &safe_name(name));
    let mut file = std::fs::File::create(&path).ok()?;
    if std::io::copy(&mut stream, &mut file).is_err() {
        drop(file);
        let _ = std::fs::remove_file(&path);
        return None;
    }
    Some(path)
}

/// `path` put on the server at `address` (`POST /v1/files`, with this computer's token): its id there, name and size.
pub fn upload(address: &str, token: &str, path: &Path) -> Option<(String, String, u64)> {
    let mut file = std::fs::File::open(path).ok()?;
    let size = file.metadata().ok()?.len();
    let name = path.file_name()?.to_string_lossy().into_owned();
    let at = address.to_socket_addrs().ok()?.next()?;
    let mut stream = TcpStream::connect_timeout(&at, Duration::from_secs(5)).ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(120))).ok()?;
    stream.set_write_timeout(Some(Duration::from_secs(120))).ok()?;
    let request = format!(
        "POST /v1/files?name={} HTTP/1.0\r\nHost: {address}\r\nAuthorization: Bearer {token}\r\n\
         Content-Type: application/octet-stream\r\nContent-Length: {size}\r\n\r\n",
        query_escaped(&name)
    );
    stream.write_all(request.as_bytes()).ok()?;
    std::io::copy(&mut file, &mut stream).ok()?;
    let mut answer = Vec::new();
    stream.read_to_end(&mut answer).ok()?;
    let answer = String::from_utf8_lossy(&answer);
    if !answer.starts_with("HTTP/1.1 200") && !answer.starts_with("HTTP/1.0 200") {
        return None;
    }
    let body: serde_json::Value = serde_json::from_str(answer.split("\r\n\r\n").nth(1)?).ok()?;
    Some((body["id"].as_str()?.to_owned(), body["name"].as_str().unwrap_or(&name).to_owned(), size))
}

/// `text` safe in a URL's query: letters, digits and `-_.~` as they are, every other byte as %XX.
fn query_escaped(text: &str) -> String {
    text.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => char::from(b).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

// The answer to a phone's message: a page of the island (pages/reply.rs).

impl super::App {
    /// «Ответить» on a phone's message: the island opens on the reply page, the field typed in at once.
    pub(super) fn reply_open(&mut self, key: String, who: String, said: String) {
        use super::pages::reply::Message;
        let who = if who.is_empty() { "Телефон".to_owned() } else { who };
        let same = self.island.reply.to.as_ref().is_some_and(|to| to.key == key);
        if !same {
            self.island.reply.field.edit.clear();
        }
        self.island.reply.to = Some(Message { key, who, said });
        self.open_on(super::pages::Kind::Reply);
        // Opened by a click, not by the pointer coming: it stays open until the pointer moves away.
        self.still_at = Self::cursor();
        self.focus_field((super::pages::Kind::Reply, 0));
    }

    pub(super) fn reply_ask(&mut self, ask: super::pages::reply::Ask) {
        use super::pages::reply::Ask;
        match ask {
            Ask::Field => {}
            Ask::Send => {
                self.reply_send();
            }
            Ask::Close => self.reply_close(),
        }
    }

    /// What the field said; whether typing in it goes on.
    pub(super) fn reply_field(&mut self, said: super::field::Said) -> bool {
        use super::field::Said;
        match said {
            Said::Enter => !self.reply_send(),
            Said::Escape => {
                self.reply_close();
                false
            }
            _ => false,
        }
    }

    /// The words go to the phone, and the island closes; false if nothing is typed.
    fn reply_send(&mut self) -> bool {
        let words = self.island.reply.field.edit.text().trim().to_owned();
        let Some(to) = self.island.reply.to.as_ref() else {
            return false;
        };
        if words.is_empty() {
            return false;
        }
        super::sync::send(&serde_json::json!({"t": "command", "to": "phones", "name": "reply",
            "args": {"key": to.key, "text": words}}));
        self.reply_close();
        true
    }

    /// The message let go, and the island back closed (its tab gone with it).
    fn reply_close(&mut self) {
        self.island.reply.to = None;
        self.island.reply.field.edit.clear();
        self.stop_typing(true);
        self.island.go(&self.graphics, crate::layout::State::Closed, &self.settings);
        self.follow_ticks();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn query_escapes_what_a_url_cannot_hold() {
        assert_eq!(super::query_escaped("a b/ё.txt"), "a%20b%2F%D1%91.txt");
    }

    #[test]
    fn file_names_are_made_safe() {
        assert_eq!(safe_name("photo.jpg"), "photo.jpg");
        assert_eq!(safe_name("a/b\\c:d.txt"), "a_b_c_d.txt");
        assert_eq!(safe_name("  ..  "), "file");
    }

    #[test]
    fn a_taken_name_is_numbered() {
        let folder = std::env::temp_dir().join(format!("isle-free-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join("a.txt"), b"").unwrap();
        assert_eq!(free_path(&folder, "a.txt"), folder.join("a (2).txt"));
        assert_eq!(free_path(&folder, "b.txt"), folder.join("b.txt"));
        let _ = std::fs::remove_dir_all(&folder);
    }
}

