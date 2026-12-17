// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian

use windows::Win32::UI::Input::KeyboardAndMouse::{GetKeyState, VK_CAPITAL};
use windows::Win32::UI::WindowsAndMessaging::{KillTimer, SetCoalescableTimer};

use super::App;
use super::alert::{Alert, Lead};
use super::osd::Trail;
use crate::osd::OSD_MS;

/// Its timer's id on the island's window, how often it looks, and how late Windows may make it to share a wake-up;
/// then the same with no input for RESTS_AFTER_MS.
pub const TIMER: usize = 60;
const EVERY_MS: u32 = 250;
const TOLERANCE_MS: u32 = 50;
const RESTING_MS: u32 = 1000;
const RESTING_TOLERANCE_MS: u32 = 250;
const RESTS_AFTER_MS: u32 = 2000;

/// What Caps Lock was at the last look, while it is looked at; and whether it is looked at at rest's pace.
#[derive(Default)]
pub struct CapsLock {
    on: Option<bool>,
    resting: bool,
    /// The window in front and its keyboard layout at the last look.
    layout: Option<(isize, isize)>,
}

/// The window in front and the keyboard layout typing into it now.
fn layout() -> Option<(isize, isize)> {
    use windows::Win32::UI::Input::KeyboardAndMouse::GetKeyboardLayout;
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};
    unsafe {
        let window = GetForegroundWindow();
        if window.is_invalid() {
            return None;
        }
        let thread = GetWindowThreadProcessId(window, None);
        let hkl = GetKeyboardLayout(thread);
        Some((window.0 as isize, hkl.0 as isize))
    }
}

/// A layout's language: its own name ("Русский", "English") and its short code ("RU", "EN").
fn language(hkl: isize) -> (String, &'static str) {
    use windows::Win32::Globalization::{GetLocaleInfoEx, LCIDToLocaleName, LOCALE_SNATIVELANGUAGENAME};
    let langid = (hkl as usize & 0xFFFF) as u32;
    let mut locale = [0u16; 85];
    let n = unsafe { LCIDToLocaleName(langid, Some(&mut locale), 0) };
    let tag = String::from_utf16_lossy(&locale[..(n.max(1) as usize - 1)]);
    let mut native = [0u16; 128];
    let m = unsafe {
        GetLocaleInfoEx(windows::core::PCWSTR(locale.as_ptr()), LOCALE_SNATIVELANGUAGENAME, Some(&mut native))
    };
    let mut name = String::from_utf16_lossy(&native[..(m.max(1) as usize - 1)]);
    if let Some(first) = name.chars().next() {
        name = first.to_uppercase().collect::<String>() + &name[first.len_utf8()..];
    }
    let code = tag.split('-').next().unwrap_or_default().to_uppercase();
    let code: &'static str = match code.as_str() {
        "RU" => "RU",
        "EN" => "EN",
        "UK" => "UA",
        "" => "?",
        // Another language: its code kept for good (there are only so many).
        _ => Box::leak(code.into_boxed_str()),
    };
    if name.is_empty() {
        name = tag;
    }
    (name, code)
}

/// Whether Caps Lock is on now.
fn on() -> bool {
    unsafe { GetKeyState(i32::from(VK_CAPITAL.0)) & 1 != 0 }
}

impl App {
    /// Looks at Caps Lock while its alert is on and the island can show it; not at all otherwise (nor on the lock
    /// screen: back at the desktop it is read afresh, a change made meanwhile not told).
    pub(super) fn follow_caps_lock(&mut self) {
        let wanted = self.settings.alert_caps_lock && !self.island.hidden && !self.session_locked;
        if wanted == self.caps_lock.on.is_some() {
            return;
        }
        let hwnd = Some(self.island.hwnd);
        unsafe {
            if wanted {
                // As it is now: only a change from here is told.
                self.caps_lock.on = Some(on());
                self.caps_lock.layout = layout();
                self.caps_lock.resting = false;
                SetCoalescableTimer(hwnd, TIMER, EVERY_MS, None, TOLERANCE_MS);
            } else {
                self.caps_lock.on = None;
                self.caps_lock.layout = None;
                let _ = KillTimer(hwnd, TIMER);
            }
        }
    }

    /// Its TIMER: a look at Caps Lock, and its alert if it changed (unless a focus session holds alerts back, as
    /// GNOME's Do Not Disturb does).
    pub(super) fn caps_lock_timer(&mut self) {
        let now = on();
        let Some(before) = self.caps_lock.on.replace(now) else {
            return;
        };
        // Nothing typed or moved for a while: looked at a quarter as often, until something is again.
        let resting = super::apps::idle_ms() >= RESTS_AFTER_MS;
        if resting != self.caps_lock.resting {
            self.caps_lock.resting = resting;
            let (every, tolerance) = if resting {
                (RESTING_MS, RESTING_TOLERANCE_MS)
            } else {
                (EVERY_MS, TOLERANCE_MS)
            };
            unsafe {
                SetCoalescableTimer(Some(self.island.hwnd), TIMER, every, None, tolerance);
            }
        }
        // The keyboard layout switched in the same window (a different window may simply have its own).
        let was = self.caps_lock.layout;
        let is = layout();
        self.caps_lock.layout = is;
        if let (Some((window, before)), Some((same, now))) = (was, is)
            && window == same
            && before != now
            && !self.quiet()
        {
            let (name, code) = language(now);
            self.post_now(Alert {
                key: "keyboard",
                lead: Lead::Icon("isle-keyboard-symbolic"),
                title: name,
                subtitle: String::new(),
                tone: None,
                action: None,
                millis: OSD_MS,
                page: None,
                trail: Trail::Status(code),
                ..Default::default()
            });
        }
        if now == before || self.quiet() {
            return;
        }
        self.post_now(Alert {
            key: "keyboard",
            motion: now.then_some(crate::motion::IconMotion::Rise),
            lead: Lead::Icon("isle-capslock-symbolic"),
            title: "Caps Lock".to_owned(),
            subtitle: String::new(),
            tone: None,
            action: None,
            millis: OSD_MS,
            page: None,
            trail: Trail::Status(crate::osd::caps_lock(now)),
            ..Default::default()
        });
    }
}
