// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian

//! The mixer: the output's volume, then each app's own, as Windows' Volume mixer has them.

use std::cell::{Cell, RefCell};
use std::collections::HashMap;

use windows::Win32::Graphics::Direct2D::Common::{
    D2D_SIZE_U, D2D1_ALPHA_MODE_PREMULTIPLIED, D2D1_PIXEL_FORMAT,
};
use windows::Win32::Graphics::Direct2D::{
    D2D1_BITMAP_OPTIONS_NONE, D2D1_BITMAP_PROPERTIES1, ID2D1Bitmap1,
};
use windows::Win32::Graphics::Dxgi::Common::DXGI_FORMAT_B8G8R8A8_UNORM;
use windows::core::Interface;

use super::apps::{Glass, PAGE_TOP, faded, scroll_by};
use super::{Action, Cx, Rect};
use crate::win::audio::{AppVolume, Volume};
use crate::win::paint;
use crate::win::text::Style;

/// Whose volume: the output's, or an app's (its program's key).
#[derive(Debug, Clone, PartialEq)]
pub enum Who {
    Output,
    App(String),
}

/// What a click on the page asks for.
#[derive(Debug, Clone, PartialEq)]
pub enum Ask {
    /// A slider, at this share of the way (NaN until worked out from where it was clicked).
    Level(Who, f64),
    /// A speaker: muted, or heard again.
    Mute(Who),
}

const ROW: f64 = 44.0;
const GAP: f64 = 6.0;
const RADIUS: f64 = 12.0;
const PAD: f64 = 10.0;
const ICON: f64 = 24.0;
const SPACING: f64 = 10.0;
const NAME_SHARE: f64 = 0.32;
const PERCENT: f64 = 38.0;
const SPEAKER: f64 = 26.0;
const TRACK: f64 = 4.0;
const SLIDER: f64 = 20.0;
const KNOB: f64 = 14.0;

#[derive(Default)]
pub struct MixerPage {
    /// The glass's tint (Settings).
    pub tint: u8,
    /// The default output: its name and volume.
    pub output: String,
    pub master: Option<Volume>,
    /// Each app playing on it.
    pub apps: Vec<AppVolume>,
    /// Each slider as last drawn: whose, its ends, where it takes the pointer.
    ends: RefCell<Vec<(Who, f64, f64, Rect)>>,
    scrolled: Cell<f64>,
    most: Cell<f64>,
    view: Cell<f64>,
    /// The apps' icons on the island's device, by program.
    bitmaps: RefCell<HashMap<String, (usize, ID2D1Bitmap1)>>,
}

impl MixerPage {
    pub fn available(&self) -> bool {
        true
    }

    pub fn news(&self) -> bool {
        false
    }

    pub fn ticks(&self) -> bool {
        false
    }

    pub fn scroll(&mut self, delta: i32) -> bool {
        scroll_by(&self.scrolled, self.most.get(), self.view.get(), delta)
    }

    /// The share of the way along `who`'s slider at the window's `x`, as last drawn.
    pub fn level_at(&self, who: &Who, x: f64) -> f64 {
        self.ends
            .borrow()
            .iter()
            .find(|(w, ..)| w == who)
            .map_or(f64::NAN, |(_, x0, x1, _)| {
                ((x - x0) / (x1 - x0).max(1.0)).clamp(0.0, 1.0)
            })
    }

    /// Whose slider (`x`, `y`) is on.
    pub fn over(&self, x: f64, y: f64) -> Option<Who> {
        self.ends
            .borrow()
            .iter()
            .find(|(.., reach)| reach.contains(x, y))
            .map(|(who, ..)| who.clone())
    }

    /// `who`'s volume now (0 when muted).
    pub fn level_of(&self, who: &Who) -> f64 {
        let volume = match who {
            Who::Output => self.master,
            Who::App(key) => self.apps.iter().find(|a| &a.key == key).map(|a| Volume {
                level: a.level,
                muted: a.muted,
            }),
        };
        volume.map_or(0.0, |v| if v.muted { 0.0 } else { v.level })
    }

    /// Whether `who` is muted now.
    pub fn muted(&self, who: &Who) -> bool {
        match who {
            Who::Output => self.master.is_some_and(|v| v.muted),
            Who::App(key) => self.apps.iter().any(|a| &a.key == key && a.muted),
        }
    }

    pub fn draw(&self, cx: &Cx, area: Rect) {
        let glass = Glass::of(cx, self.tint);
        self.ends.borrow_mut().clear();
        let top = area.y + cx.px(PAGE_TOP);
        let row = cx.px(ROW);
        let gap = cx.px(GAP);
        // The output, apart, at the top.
        let output = Rect::new(area.x, top, area.w, row);
        let name = if self.output.is_empty() { "Звук" } else { &self.output };
        self.draw_row(cx, &glass, output, Who::Output, name, None, self.master.unwrap_or_default(), true);
        let view = Rect::new(
            area.x,
            output.bottom() + gap * 1.5,
            area.w,
            (area.bottom() - output.bottom() - gap * 1.5).max(0.0),
        );
        if self.apps.is_empty() {
            if let Some(none) = cx.line("No apps playing sound", Style::SmallQuiet) {
                let _ = none.draw(
                    cx.context,
                    view.x + (view.w - none.width) / 2.0,
                    view.y + (view.h - none.height) / 2.0,
                    cx.white(0.5),
                );
            }
            return;
        }
        let count = self.apps.len();
        let content = count as f64 * row + (count - 1) as f64 * gap;
        let most = (content - view.h).max(0.0);
        self.most.set(most);
        self.view.set(view.h);
        let scrolled = self.scrolled.get().clamp(0.0, most);
        self.scrolled.set(scrolled);
        faded(cx, view, scrolled > 0.0, scrolled < most, || {
            for (index, app) in self.apps.iter().enumerate() {
                let y = view.y + index as f64 * (row + gap) - scrolled;
                if y + row < view.y || y > view.bottom() {
                    continue;
                }
                let rect = Rect::new(view.x, y, view.w, row);
                let icon = app.icon.as_ref().and_then(|icon| self.bitmap(cx, &app.key, icon));
                let volume = Volume { level: app.level, muted: app.muted };
                // Only the part on show takes the pointer.
                let shown = rect.y >= view.y - 0.5 && rect.bottom() <= view.bottom() + 0.5;
                self.draw_row(cx, &glass, rect, Who::App(app.key.clone()), &app.name, Some(icon), volume, shown);
            }
        });
    }

    /// One row: its icon, its name, its slider, its level, its speaker.
    #[allow(clippy::too_many_arguments)]
    fn draw_row(
        &self,
        cx: &Cx,
        glass: &Glass,
        rect: Rect,
        who: Who,
        name: &str,
        icon: Option<Option<ID2D1Bitmap1>>,
        volume: Volume,
        live: bool,
    ) {
        let flat = cx.white(match (glass.on, glass.dark) {
            (true, true) => 0.1,
            (true, false) => 0.08,
            (false, _) => 0.07,
        });
        cx.pill(rect, cx.px(RADIUS), flat);
        let middle = rect.y + rect.h / 2.0;
        let dim = if volume.muted { 0.45 } else { 1.0 };
        // The icon: the app's own, or a speaker for the output and an app without one.
        let size = cx.px(ICON);
        let icon_x = rect.x + cx.px(PAD);
        let is_app = icon.is_some();
        match icon.flatten() {
            Some(bitmap) => {
                let _ = paint::draw_cover(cx.context, &bitmap, icon_x, middle - size / 2.0, size, cx.px(5.0), cx.alpha * dim);
            }
            None => {
                let glyph = size * 0.8;
                cx.icon(
                    if !is_app { "isle-speaker-device-symbolic" } else { "isle-apps" },
                    icon_x + (size - glyph) / 2.0,
                    middle - glyph / 2.0,
                    glyph,
                    dim,
                );
            }
        }
        let name_x = icon_x + size + cx.px(SPACING);
        let name_w = rect.w * NAME_SHARE;
        if let Some(text) = cx.fitted(name, Style::RowTitle, name_w) {
            let _ = text.draw(cx.context, name_x, middle - text.height / 2.0, cx.white(dim));
        }
        // The speaker at the right, the level before it.
        let speaker_size = cx.px(SPEAKER);
        let speaker = Rect::new(
            rect.right() - cx.px(PAD) - speaker_size,
            middle - speaker_size / 2.0,
            speaker_size,
            speaker_size,
        );
        let lit = cx.hover(speaker, super::HOVER);
        if lit > 0.0 || volume.muted {
            let fill = if volume.muted { 0.16 } else { 0.12 * lit };
            cx.pill(speaker, speaker_size / 2.0, cx.white(fill));
        }
        let glyph = cx.px(16.0);
        cx.icon(
            super::music::speaker_icon(volume),
            speaker.x + (speaker_size - glyph) / 2.0,
            middle - glyph / 2.0,
            glyph,
            1.0,
        );
        let share = if volume.muted { 0.0 } else { volume.level.clamp(0.0, 1.0) };
        let words = format!("{}%", (share * 100.0).round());
        let percent_right = speaker.x - cx.px(SPACING);
        if let Some(text) = cx.line(&words, Style::Small) {
            let _ = text.draw(
                cx.context,
                percent_right - text.width,
                middle - text.height / 2.0,
                cx.white(0.85 * dim),
            );
        }
        let x0 = name_x + name_w + cx.px(SPACING) + cx.px(KNOB) / 2.0;
        let x1 = percent_right - cx.px(PERCENT) - cx.px(SPACING) - cx.px(KNOB) / 2.0;
        if x1 > x0 {
            let line_y = middle - cx.px(TRACK) / 2.0;
            cx.pill(
                Rect::new(x0, line_y, x1 - x0, cx.px(TRACK)),
                cx.px(2.0),
                cx.white(if cx.glass { 0.24 } else { 0.2 }),
            );
            if share > 0.0 {
                cx.pill(
                    Rect::new(x0, line_y, (x1 - x0) * share, cx.px(TRACK)),
                    cx.px(2.0),
                    cx.white(dim),
                );
            }
            let knob = cx.px(KNOB);
            cx.pill(
                Rect::around(x0 + (x1 - x0) * share, middle, knob, knob),
                knob / 2.0,
                cx.white(dim),
            );
            let reach = Rect::new(
                x0 - knob / 2.0,
                middle - cx.px(SLIDER) / 2.0,
                x1 - x0 + knob,
                cx.px(SLIDER),
            );
            if live {
                cx.target(reach, Action::Mixer(Ask::Level(who.clone(), f64::NAN)));
                self.ends.borrow_mut().push((who.clone(), x0, x1, reach));
            }
        }
        if live {
            cx.target(speaker, Action::Mixer(Ask::Mute(who)));
        }
    }

    /// `icon` on the island's device, made once per program (again on another device).
    fn bitmap(&self, cx: &Cx, key: &str, icon: &crate::win::call::Icon) -> Option<ID2D1Bitmap1> {
        let device = unsafe { cx.context.GetDevice() }.ok()?.as_raw() as usize;
        if let Some((on, bitmap)) = self.bitmaps.borrow().get(key)
            && *on == device
        {
            return Some(bitmap.clone());
        }
        let properties = D2D1_BITMAP_PROPERTIES1 {
            pixelFormat: D2D1_PIXEL_FORMAT {
                format: DXGI_FORMAT_B8G8R8A8_UNORM,
                alphaMode: D2D1_ALPHA_MODE_PREMULTIPLIED,
            },
            dpiX: 96.0,
            dpiY: 96.0,
            bitmapOptions: D2D1_BITMAP_OPTIONS_NONE,
            ..Default::default()
        };
        let bitmap = unsafe {
            cx.context.CreateBitmap(
                D2D_SIZE_U { width: icon.width, height: icon.height },
                Some(icon.pixels.as_ptr().cast()),
                icon.width * 4,
                &properties,
            )
        }
        .ok()?;
        self.bitmaps.borrow_mut().insert(key.to_owned(), (device, bitmap.clone()));
        Some(bitmap)
    }
}
