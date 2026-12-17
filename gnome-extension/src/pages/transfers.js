// SPDX-License-Identifier: GPL-3.0-or-later

/* The Shelf's Transfers tab: a card per file sent to or received from another device, the newest at the left; while
 * one goes, a bar with its share done and rate; a received one shows its folder when clicked. */

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {VERTICAL, iconSize} from '../compat.js';
import {showFile} from '../phoneAsks.js';
import * as Transfers from '../transfers.js';
import {icon, label} from '../widgets.js';

export const TransfersView = GObject.registerClass(
class TransfersView extends St.BoxLayout {
    _init() {
        super._init({...VERTICAL, style_class: 'isle-transfers', x_expand: true, y_expand: true});
        this._scroll = new St.ScrollView({
            style_class: 'isle-transfers-scroll',
            hscrollbar_policy: St.PolicyType.AUTOMATIC,
            vscrollbar_policy: St.PolicyType.NEVER,
            overlay_scrollbars: true,
            x_expand: true,
            y_expand: true,
        });
        this._cards = new St.BoxLayout({style_class: 'isle-transfers-cards', y_align: Clutter.ActorAlign.CENTER});
        this._scroll.set_child(this._cards);
        this.add_child(this._scroll);
        this._empty = new St.BoxLayout({...VERTICAL, style_class: 'isle-empty', x_expand: true, y_expand: true,
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER});
        this._empty.add_child(new St.Icon({gicon: icon('isle-send-symbolic'), icon_size: iconSize(24),
            style_class: 'isle-empty-icon', x_align: Clutter.ActorAlign.CENTER}));
        this._empty.add_child(label('No transfers yet', 'isle-empty-title', {x_align: Clutter.ActorAlign.CENTER}));
        this._empty.add_child(label('Send a file from the Files tab, or share one from your phone', 'isle-empty-hint',
            {x_align: Clutter.ActorAlign.CENTER}));
        this.add_child(this._empty);
        /** The card of each transfer shown, by its key: updated in place while it goes. */
        this._shown = new Map();
        const stop = Transfers.watch(() => this._refresh());
        this.connect('destroy', stop);
        this._refresh();
    }

    _refresh() {
        const list = Transfers.transfers();
        this._empty.visible = list.length === 0;
        this._scroll.visible = list.length > 0;
        const keys = list.map(transfer => transfer.key);
        const order = [...this._shown.keys()];
        // The same ones in the same order: only their words and bars change.
        if (keys.length === order.length && keys.every((key, i) => key === order[i])) {
            list.forEach(transfer => this._fill(this._shown.get(transfer.key), transfer));
            return;
        }
        this._cards.destroy_all_children();
        this._shown.clear();
        for (const transfer of list) {
            const card = this._card();
            this._fill(card, transfer);
            this._shown.set(transfer.key, card);
            this._cards.add_child(card);
        }
    }

    /** A card's parts, filled by `_fill`. */
    _card() {
        const card = new St.Button({style_class: 'isle-transfer', can_focus: true, y_align: Clutter.ActorAlign.CENTER});
        const box = new St.BoxLayout({...VERTICAL, style_class: 'isle-transfer-box', x_expand: true});
        const head = new St.BoxLayout({style_class: 'isle-transfer-head'});
        card._disc = new St.Bin({style_class: 'isle-transfer-disc', y_align: Clutter.ActorAlign.CENTER});
        card._glyph = new St.Icon({icon_size: iconSize(12)});
        card._disc.child = card._glyph;
        head.add_child(card._disc);
        card._peer = label('', 'isle-transfer-peer', {x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        card._peer.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        head.add_child(card._peer);
        card._when = label('', 'isle-transfer-when', {y_align: Clutter.ActorAlign.CENTER});
        head.add_child(card._when);
        box.add_child(head);
        card._name = label('', 'isle-transfer-name');
        card._name.clutter_text.ellipsize = Pango.EllipsizeMode.MIDDLE;
        box.add_child(card._name);
        box.add_child(new St.Widget({y_expand: true}));
        const foot = new St.BoxLayout({style_class: 'isle-transfer-foot'});
        card._size = label('', 'isle-transfer-size', {x_expand: true});
        foot.add_child(card._size);
        card._end = label('', 'isle-transfer-end');
        foot.add_child(card._end);
        box.add_child(foot);
        card._track = new St.Widget({style_class: 'isle-transfer-track', layout_manager: new Clutter.BinLayout()});
        card._fill = new St.Widget({style_class: 'isle-transfer-fill', x_align: Clutter.ActorAlign.START});
        card._track.add_child(card._fill);
        box.add_child(card._track);
        card.child = box;
        card.connect('clicked', () => {
            if (card._path)
                showFile(card._path);
        });
        // The fill's width follows the track's as it is laid out.
        card._track.connect('notify::width', () => this._sizeFill(card));
        return card;
    }

    _sizeFill(card) {
        card._fill.width = Math.round(card._track.width * (card._fraction ?? 0));
    }

    _fill(card, transfer) {
        const out = transfer.way === 'out';
        const state = transfer.state;
        for (const name of ['out', 'in', 'failed'])
            card._disc.remove_style_class_name(name);
        card._disc.add_style_class_name(state === 'failed' ? 'failed' : transfer.way);
        card._glyph.gicon = icon(out ? 'isle-send-symbolic' : 'isle-file');
        card._peer.text = `${out ? '→' : '←'} ${transfer.peer}`;
        card._when.text = Transfers.timeText(transfer.at);
        card._name.text = transfer.name;
        card._path = !out && state === 'done' ? transfer.path : '';
        card.reactive = Boolean(card._path);
        card.can_focus = card.reactive;
        if (card.reactive)
            card.add_style_class_name('openable');
        else
            card.remove_style_class_name('openable');
        card._track.visible = state === 'going';
        card._fraction = Transfers.fraction(transfer);
        this._sizeFill(card);
        card._end.remove_style_class_name('bad');
        card._end.remove_style_class_name('good');
        if (state === 'going') {
            card._size.text = Transfers.percent(transfer);
            card._end.text = transfer.rate >= 1 ? `${Transfers.sizeText(transfer.rate)}/s` : Transfers.sizeText(transfer.size);
        } else {
            card._size.text = Transfers.sizeText(transfer.size);
            if (state === 'failed') {
                card._end.text = out ? 'Not sent' : 'Not received';
                card._end.add_style_class_name('bad');
            } else if (out) {
                card._end.text = 'Sent';
            } else {
                card._end.text = 'Show in folder';
                card._end.add_style_class_name('good');
            }
        }
    }
});
