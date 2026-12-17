// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian

//! The mixer's page kept fresh while it shows, and its clicks.

use windows::Win32::UI::WindowsAndMessaging::{KillTimer, SetTimer};

use crate::layout::State;
use super::pages::Kind;
use super::pages::mixer::{Ask, Who};
use super::{App, audio};

/// Its timer: the apps read again while the page shows (one may start or stop playing).
pub const TIMER: usize = 121;
const EVERY_MS: u32 = 1500;

impl App {
    /// The output's volume and each app's read afresh.
    pub(super) fn mixer_read(&mut self) {
        let mixer = &mut self.island.mixer;
        mixer.master = audio::volume();
        mixer.output = audio::outputs()
            .into_iter()
            .find(|output| output.active)
            .map(|output| output.name)
            .unwrap_or_default();
        mixer.apps = audio::app_volumes();
    }

    fn mixer_showing(&self) -> bool {
        self.island.state == State::Open && self.island.page() == Kind::Mixer
    }

    /// The island opened, or turned to another page: read while the mixer shows, and every so often after.
    pub(super) fn mixer_opened(&mut self) {
        if self.mixer_showing() {
            self.mixer_read();
            if !self.island.moving() {
                let _ = self.island.draw(&self.graphics);
            }
            unsafe {
                SetTimer(Some(self.island.hwnd), TIMER, EVERY_MS, None);
            }
        }
    }

    pub(super) fn mixer_timer(&mut self) {
        if !self.mixer_showing() {
            unsafe {
                let _ = KillTimer(Some(self.island.hwnd), TIMER);
            }
            return;
        }
        let before = (
            self.island.mixer.master,
            self.island.mixer.apps.clone(),
            self.island.mixer.output.clone(),
        );
        self.mixer_read();
        let now = (
            self.island.mixer.master,
            self.island.mixer.apps.clone(),
            self.island.mixer.output.clone(),
        );
        if before != now && !self.island.moving() {
            let _ = self.island.draw(&self.graphics);
        }
    }

    /// `who`'s volume set to `level` (0 to 1).
    pub(super) fn mixer_level(&mut self, who: &Who, level: f64) {
        if !level.is_finite() {
            return;
        }
        match who {
            Who::Output => audio::set_level(level),
            Who::App(key) => audio::set_app_level(key, level),
        }
        self.mixer_read();
    }

    pub(super) fn mixer_ask(&mut self, ask: Ask) {
        match ask {
            Ask::Level(who, level) => self.mixer_level(&who, level),
            Ask::Mute(who) => {
                let muted = self.island.mixer.muted(&who);
                match &who {
                    Who::Output => audio::set_muted(!muted),
                    Who::App(key) => audio::set_app_muted(key, !muted),
                }
                self.mixer_read();
            }
        }
        if !self.island.moving() {
            let _ = self.island.draw(&self.graphics);
        }
    }

    /// The wheel at (`x`, `y`): on a slider, 5% a notch. Whether it was.
    pub(super) fn mixer_wheel(&mut self, delta: i32, x: f64, y: f64) -> bool {
        if !self.island.shows(Kind::Mixer) {
            return false;
        }
        let Some(who) = self.island.mixer.over(x, y) else {
            return false;
        };
        let level = self.island.mixer.level_of(&who) + if delta > 0 { 0.05 } else { -0.05 };
        self.mixer_level(&who, level.clamp(0.0, 1.0));
        let _ = self.island.draw(&self.graphics);
        true
    }
}
