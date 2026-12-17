// SPDX-License-Identifier: GPL-3.0-or-later

/* The answer to a phone's message, typed on the island itself: the alert's «Ответить» opens it, the island flowing
 * out into it as it opens on any page. Who wrote and what, a field, and the send button; Enter sends, Esc closes. */

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {VERTICAL, iconSize} from '../compat.js';
import {icon, label} from '../widgets.js';
import {Page} from './page.js';

export const ReplyPage = GObject.registerClass(
class ReplyPage extends Page {
    _init(daemon, {height}) {
        super._init(daemon, {
            style_class: 'isle-page isle-reply',
            layout_manager: new Clutter.BinLayout(),
            height,
        });
        this.name = 'reply';
        /** The message answered ({key, who, said}) and what takes the words; none: no tab. */
        this._message = null;
        this._send = null;

        const column = new St.BoxLayout({
            ...VERTICAL, x_expand: true, y_expand: true, y_align: Clutter.ActorAlign.CENTER,
            style_class: 'isle-reply-column',
        });
        const head = new St.BoxLayout({style_class: 'isle-reply-head'});
        const badge = new St.Bin({
            style_class: 'isle-reply-badge', y_align: Clutter.ActorAlign.CENTER,
            child: new St.Icon({gicon: icon('isle-smartphone-symbolic'), icon_size: iconSize(20)}),
        });
        head.add_child(badge);
        const words = new St.BoxLayout({...VERTICAL, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        this._who = label('', 'isle-reply-who');
        this._said = label('', 'isle-reply-said');
        for (const line of [this._who, this._said]) {
            line.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            words.add_child(line);
        }
        head.add_child(words);
        const close = new St.Button({
            style_class: 'isle-button isle-button-flat isle-button-small', can_focus: true,
            y_align: Clutter.ActorAlign.CENTER, accessible_name: 'Закрыть',
            child: new St.Icon({gicon: icon('isle-close-symbolic'), icon_size: iconSize(14)}),
        });
        close.connect('clicked', () => this.dismiss());
        head.add_child(close);
        column.add_child(head);

        const row = new St.BoxLayout({style_class: 'isle-reply-row'});
        this._entry = new St.Entry({
            style_class: 'isle-entry isle-reply-field', hint_text: 'Сообщение', can_focus: true, x_expand: true,
        });
        this._entry.clutter_text.connect('activate', () => this._submit());
        this._entry.clutter_text.connect('text-changed', () => this._syncSend());
        this._entry.clutter_text.connect('key-press-event', (_text, event) => {
            if (event.get_key_symbol() !== Clutter.KEY_Escape)
                return Clutter.EVENT_PROPAGATE;
            this.dismiss();
            return Clutter.EVENT_STOP;
        });
        this._entry.connect('button-press-event', () => {
            this.emit('request-keyboard', true);
            return Clutter.EVENT_PROPAGATE;
        });
        row.add_child(this._entry);
        this._sendButton = new St.Button({
            style_class: 'isle-reply-send', can_focus: true, y_align: Clutter.ActorAlign.CENTER,
            accessible_name: 'Отправить',
            child: new St.Icon({gicon: icon('isle-send-symbolic'), icon_size: iconSize(18)}),
        });
        this._sendButton.connect('clicked', () => this._submit());
        row.add_child(this._sendButton);
        column.add_child(row);
        this.add_child(column);
        this._syncSend();
    }

    get available() {
        return this._message !== null && !this.hidden;
    }

    get relevant() {
        return this._message !== null;
    }

    /** `message` ({key, who, said}) to be answered; `send` gets the words. The same message keeps what is typed. */
    ask(message, send) {
        if (this._message?.key !== message.key)
            this._entry.text = '';
        const had = this._message !== null;
        this._message = message;
        this._send = send;
        this._who.text = message.who || 'Телефон';
        this._said.text = message.said ?? '';
        this._said.visible = Boolean(message.said);
        if (!had)
            this.emit('availability-changed');
        this.markCold();
    }

    onActivate() {
        if (!this._message)
            return;
        // Typed in at once: the island takes the keyboard, the field gets it.
        this.emit('request-keyboard', true);
        this._entry.grab_key_focus();
    }

    /** The message let go: the field cleared, the keyboard given back, the tab gone and the island closed. */
    dismiss() {
        if (this._message === null)
            return;
        this._message = null;
        this._send = null;
        this._entry.text = '';
        if (this._entry.clutter_text.has_key_focus())
            global.stage.set_key_focus(null);
        this.emit('request-keyboard', false);
        this.emit('request-close');
        this.emit('availability-changed');
    }

    _submit() {
        const words = this._entry.text.trim();
        if (!words || !this._send)
            return;
        this._send(words);
        this.dismiss();
    }

    _syncSend() {
        const typed = this._entry.text.trim().length > 0;
        if (typed)
            this._sendButton.add_style_pseudo_class('checked');
        else
            this._sendButton.remove_style_pseudo_class('checked');
    }
});
