// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian

use std::cell::Cell;

use super::apps::{Glass, PAGE_TOP, faded, scroll_by};
use super::{Cx, Rect};
use crate::battery::Place;
use crate::devices::{Device, LOW_BATTERY};
use crate::look;
use crate::win::text::Style;
use crate::win::desk::switches::Radio;
use crate::win::dongles::Radios;
use crate::win::{battery, paint};
use super::{Action, HOVER};

/// The room between cards, and a card's height (GAP, CARD_HEIGHT); three rows of them show at once (ROWS_SHOWN).
const GAP: f64 = 8.0;
const CARD_HEIGHT: f64 = 52.0;
const ROWS_SHOWN: usize = 3;
/// A card: its corners, and its paddings, gap between parts, tile, tile's corners, icon, the room between its name and
/// status, as it is and denser with three rows.
const CARD_RADIUS: f64 = 12.0;
struct Card {
    left: f64,
    right: f64,
    spacing: f64,
    tile: f64,
    tile_radius: f64,
    icon: f64,
    texts: f64,
    name: Style,
    status: Style,
}
const CARD: Card = Card {
    left: 10.0,
    right: 14.0,
    spacing: 12.0,
    tile: 32.0,
    tile_radius: 8.0,
    icon: 16.0,
    texts: 2.0,
    name: Style::DeviceName,
    status: Style::DeviceStatus,
};
const DENSE: Card = Card {
    left: 7.0,
    right: 12.0,
    spacing: 10.0,
    tile: 28.0,
    tile_radius: 7.0,
    icon: 14.0,
    texts: 0.0,
    name: Style::DeviceNameDense,
    status: Style::DeviceStatusDense,
};
/// The status's dot (6 px, 6 before its word) (`.isle-device-dot`, `.isle-device-status`).
const DOT: f64 = 6.0;
const STATUS_SPACING: f64 = 6.0;
/// Green and red, and on glass their lighter tones (`#isleIsland.isle-translucent .isle-device-...`).
const GREEN_GLASS: [f64; 3] = [
    0x6f as f64 / 255.0,
    0xe0 as f64 / 255.0,
    0x8f as f64 / 255.0,
];
const RED_GLASS: [f64; 3] = [1.0, 0x96 as f64 / 255.0, 0x8d as f64 / 255.0];

#[derive(Default)]
pub struct DevicesPage {
    /// Settings → Pages → Devices.
    pub on: bool,
    /// The glass's tint (Settings): dark glass makes the cards' fill its own.
    pub tint: u8,
    /// The connected devices, in the order they came.
    pub devices: Vec<Device>,
    /// Wi-Fi's and Bluetooth's switches.
    pub radios: Radios,
    /// How far the cards are scrolled, the most they can be, and how tall they show, in pixels (as last drawn).
    scrolled: Cell<f64>,
    most: Cell<f64>,
    view: Cell<f64>,
}

impl DevicesPage {
    /// Whether its tab shows: once turned on, and only while a device is connected.
    pub fn available(&self) -> bool {
        self.on
    }

    /// Whether its tab has the dot: never.
    pub fn news(&self) -> bool {
        false
    }

    /// It changes only as a device or its battery does.
    pub fn ticks(&self) -> bool {
        false
    }

    /// The wheel over the cards: up or down by a step. Whether they moved.
    pub fn scroll(&mut self, delta: i32) -> bool {
        scroll_by(&self.scrolled, self.most.get(), self.view.get(), delta)
    }

    pub fn draw(&self, cx: &Cx, area: Rect) {
        let glass = Glass::of(cx, self.tint);
        // The radios' switches along the top, the cards under them.
        let switches = cx.px(SWITCH_HEIGHT);
        let top = area.y + cx.px(PAGE_TOP);
        draw_switches(cx, self.radios, Rect::new(area.x, top, area.w, switches), &glass);
        let count = self.devices.len();
        if count == 0 {
            return;
        }
        let below = switches + cx.px(GAP);
        let view = Rect::new(
            area.x,
            top + below,
            area.w,
            (area.h - cx.px(PAGE_TOP) - below).max(0.0),
        );
        // Up to three a row each, then two side by side; three rows to the page share its height, 52 px at most.
        let columns = if count <= 3 { 1 } else { 2 };
        let rows = count.div_ceil(columns);
        let gap = cx.px(GAP);
        let row = if rows < ROWS_SHOWN {
            cx.px(CARD_HEIGHT)
        } else {
            cx.px(CARD_HEIGHT)
                .min(((view.h - gap * (ROWS_SHOWN - 1) as f64) / ROWS_SHOWN as f64).floor())
        };
        let card = if rows >= ROWS_SHOWN { &DENSE } else { &CARD };
        let content = rows as f64 * row + (rows - 1) as f64 * gap;
        let most = (content - view.h).max(0.0);
        self.most.set(most);
        self.view.set(view.h);
        let scrolled = self.scrolled.get().clamp(0.0, most);
        self.scrolled.set(scrolled);
        let full = count / columns * columns;
        faded(cx, view, scrolled > 0.0, scrolled < most, || {
            for (index, device) in self.devices.iter().enumerate() {
                // An odd last one has the row to itself.
                let mates = if index < full { columns } else { count - full };
                let cell = (view.w - gap * (mates - 1) as f64) / mates as f64;
                let x = (view.x + (index % columns) as f64 * (cell + gap)).round();
                let y = view.y + (index / columns) as f64 * (row + gap) - scrolled;
                if y + row < view.y || y > view.bottom() {
                    continue;
                }
                let right = (view.x + (index % columns) as f64 * (cell + gap) + cell).round();
                draw_card(cx, device, Rect::new(x, y, right - x, row), card, &glass);
            }
        });
    }
}

/// One device's card in `rect`: its tile and icon, its name and status, its battery at the right.
fn draw_card(cx: &Cx, device: &Device, rect: Rect, card: &Card, glass: &Glass) {
    let flat = cx.white(match (glass.on, glass.dark) {
        (true, true) => 0.1,
        (true, false) => 0.08,
        (false, _) => 0.07,
    });
    cx.pill(rect, cx.px(CARD_RADIUS), flat);
    let middle = rect.y + rect.h / 2.0;
    let percent = device.battery;
    let low = percent.is_some_and(|level| level <= LOW_BATTERY);
    let tone = |black: [f64; 3], glass_tone: [f64; 3]| if glass.on { glass_tone } else { black };
    let green = tone(look::GREEN, GREEN_GLASS);
    let red = tone(look::RED, RED_GLASS);

    // The tile and the device's icon on it.
    let tile = cx.px(card.tile);
    let tile_rect = Rect::new(rect.x + cx.px(card.left), middle - tile / 2.0, tile, tile);
    let flat = cx.white(if glass.dark { 0.1 } else { 0.14 });
    cx.pill(tile_rect, cx.px(card.tile_radius), flat);
    let icon = cx.px(card.icon);
    let (tx, ty) = tile_rect.middle();
    cx.icon(device.icon, tx - icon / 2.0, ty - icon / 2.0, icon, 1.0);

    // The battery at the right end (or "No battery info" in its place); the name gives way.
    let end = rect.right() - cx.px(card.right);
    let quiet = cx.white(glass.quiet(0.55, 0.7));
    let power_left = match percent {
        Some(level) => {
            let left = end - battery::width(cx, Place::Card);
            battery::draw(cx, Place::Card, f64::from(level), false, left, middle);
            left
        }
        None => match cx.line("No battery info", card.status) {
            Some(none) => {
                let _ = none.draw(
                    cx.context,
                    end - none.width,
                    middle - none.height / 2.0,
                    quiet,
                );
                end - none.width
            }
            None => end,
        },
    };

    // Its name, and "Connected" (or "Low battery" in red) after a dot.
    let texts_x = tile_rect.right() + cx.px(card.spacing);
    let texts_w = (power_left - cx.px(card.spacing) - texts_x).max(0.0);
    let name = cx.fitted(&device.name, card.name, texts_w);
    let status = cx.line(if low { "Low battery" } else { "Connected" }, card.status);
    let (Some(name), Some(status)) = (name, status) else {
        return;
    };
    let status_h = status.height.max(cx.px(DOT));
    let top = middle - (name.height + cx.px(card.texts) + status_h) / 2.0;
    let _ = name.draw(cx.context, texts_x, top, cx.white(1.0));
    let status_middle = top + name.height + cx.px(card.texts) + status_h / 2.0;
    let dot = cx.px(DOT);
    let _ = paint::circle(
        cx.context,
        texts_x + dot / 2.0,
        status_middle,
        dot / 2.0,
        cx.rgba(if low { red } else { green }, 1.0),
    );
    let status_x = texts_x + dot + cx.px(STATUS_SPACING);
    let _ = status.draw(
        cx.context,
        status_x,
        status_middle - status.height / 2.0,
        if low { cx.rgba(red, 1.0) } else { quiet },
    );
}

/// The radios' switches' height.
const SWITCH_HEIGHT: f64 = 34.0;

/// Wi-Fi's and Bluetooth's switches side by side in `rect`: each lit while on, pressed to turn it the other way.
fn draw_switches(cx: &Cx, radios: Radios, rect: Rect, glass: &Glass) {
    let gap = cx.px(GAP);
    let half = ((rect.w - gap) / 2.0).floor();
    let items = [
        (Radio::WiFi, "isle-wifi-symbolic", "Wi-Fi", radios[0]),
        (Radio::Bluetooth, "isle-bluetooth-symbolic", "Bluetooth", radios[1]),
    ];
    for (index, (radio, icon, name, state)) in items.into_iter().enumerate() {
        let x = rect.x + index as f64 * (half + gap);
        let button = Rect::new(x, rect.y, half, rect.h);
        let on = state == Some(true);
        let lit = cx.hover(button, HOVER);
        let fill = if on {
            cx.rgba(if glass.on { GREEN_GLASS } else { look::GREEN }, 0.35 + 0.1 * lit)
        } else {
            cx.white(0.07 + 0.05 * lit)
        };
        cx.pill(button, button.h / 2.0, fill);
        let size = cx.px(16.0);
        let icon_x = button.x + cx.px(14.0);
        let middle = button.y + button.h / 2.0;
        cx.icon(icon, icon_x, middle - size / 2.0, size, if state.is_some() { 1.0 } else { 0.4 });
        let label = match state {
            Some(true) => format!("{name}: on"),
            Some(false) => format!("{name}: off"),
            None => format!("{name}: none"),
        };
        if let Some(text) = cx.fitted(&label, Style::DeviceName, button.w - cx.px(44.0)) {
            let _ = text.draw(
                cx.context,
                icon_x + size + cx.px(10.0),
                middle - text.height / 2.0,
                cx.white(if state.is_some() { 1.0 } else { 0.5 }),
            );
        }
        if state.is_some() {
            cx.target(button, Action::Devices(Ask::Radio(radio)));
        }
    }
}

/// What a click on the page asks for: Wi-Fi or Bluetooth turned the other way.
#[derive(Debug, Clone, PartialEq)]
pub enum Ask {
    Radio(Radio),
}
