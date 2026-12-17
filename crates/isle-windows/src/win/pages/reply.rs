// SPDX-License-Identifier: GPL-3.0-or-later

//! The answer to a phone's message, typed on the island itself: the alert's «Ответить» opens it, the island flowing
//! out into it as it opens on any page. Who wrote and what, a field, and the send button; Enter sends, Esc closes.

use super::{Action, Cx, Rect};
use crate::win::field::{Field, FieldLook};
use crate::win::text::Style;

/// What a click on the page asks for.
#[derive(Debug, Clone, PartialEq)]
pub enum Ask {
    Field,
    Send,
    Close,
}

/// The message being answered: its key on the phone, who wrote, what they wrote.
#[derive(Debug, Clone, PartialEq)]
pub struct Message {
    pub key: String,
    pub who: String,
    pub said: String,
}

const AVATAR: f64 = 40.0;
const SPACING: f64 = 12.0;
const FIELD: f64 = 42.0;
const GAP: f64 = 16.0;
const SIDE: f64 = 22.0;
const CLOSE: f64 = 28.0;

pub struct ReplyPage {
    pub to: Option<Message>,
    pub field: Field,
}

impl Default for ReplyPage {
    fn default() -> Self {
        Self { to: None, field: Field::new("Сообщение", 2000) }
    }
}

impl ReplyPage {
    /// Its tab shows only while a message waits for its answer.
    pub fn available(&self) -> bool {
        self.to.is_some()
    }

    pub fn field_mut(&mut self, which: u8) -> Option<&mut Field> {
        (which == 0 && self.to.is_some()).then_some(&mut self.field)
    }

    pub fn draw(&self, cx: &Cx, area: Rect) {
        let Some(to) = &self.to else {
            return;
        };
        let side = cx.px(SIDE);
        let tall = cx.px(AVATAR) + cx.px(GAP) + cx.px(FIELD);
        let top = area.y + ((area.h - tall) / 2.0).max(0.0);
        let left = area.x + side;
        let right = area.right() - side;

        // Who: a round badge with the phone, the name, and what they wrote under it.
        let badge = Rect::new(left, top, cx.px(AVATAR), cx.px(AVATAR));
        cx.pill(badge, badge.h / 2.0, cx.rgba(crate::look::accent(), 0.22));
        let icon = cx.px(20.0);
        let (mx, my) = badge.middle();
        cx.icon("isle-smartphone-symbolic", mx - icon / 2.0, my - icon / 2.0, icon, 1.0);
        let words_x = badge.right() + cx.px(SPACING);
        let words_w = right - cx.px(CLOSE) - cx.px(8.0) - words_x;
        let name = cx.fitted(&to.who, Style::PeekTitle, words_w);
        let quote = (!to.said.is_empty()).then(|| cx.fitted(&to.said, Style::PeekSubtitle, words_w)).flatten();
        let lines = name.as_ref().map_or(0.0, |t| t.height) + quote.as_ref().map_or(0.0, |t| t.height + cx.px(2.0));
        let mut y = my - lines / 2.0;
        if let Some(name) = name {
            let _ = name.draw(cx.context, words_x, y, cx.white(1.0));
            y += name.height + cx.px(2.0);
        }
        if let Some(quote) = quote {
            let _ = quote.draw(cx.context, words_x, y, cx.white(0.6));
        }
        let close = Rect::new(right - cx.px(CLOSE), my - cx.px(CLOSE) / 2.0, cx.px(CLOSE), cx.px(CLOSE));
        cx.flat_button(close, "isle-close-symbolic", 14.0, 0.6, true, Action::Reply(Ask::Close));

        // The field and, at its end, the round send button in the accent.
        let row_y = badge.bottom() + cx.px(GAP);
        let send = Rect::new(right - cx.px(FIELD), row_y, cx.px(FIELD), cx.px(FIELD));
        let field = Rect::new(left, row_y, send.x - cx.px(10.0) - left, cx.px(FIELD));
        let look = FieldLook::entry(cx.glass, Style::ReminderTitle, (16.0, 16.0));
        self.field.draw(cx, field, &look);
        cx.target(field, Action::Reply(Ask::Field));
        let typed = !self.field.edit.text().trim().is_empty();
        let lit = cx.hover(send, super::HOVER);
        let accent = crate::look::accent();
        cx.pill(send, send.h / 2.0, cx.rgba(accent, if typed { 0.9 + 0.1 * lit } else { 0.35 }));
        let icon = cx.px(18.0);
        let (sx, sy) = send.middle();
        cx.icon("isle-send-symbolic", sx - icon / 2.0, sy - icon / 2.0, icon, if typed { 1.0 } else { 0.6 });
        cx.target(send, Action::Reply(Ask::Send));
    }
}
