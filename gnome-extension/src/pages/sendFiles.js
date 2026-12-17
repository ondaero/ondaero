// SPDX-License-Identifier: GPL-3.0-or-later

/* The Shelf's strip for sending its files to another device (Isle Sync): the files to choose from, then a pill for
 * each device online; a click on one sends the file chosen there. Signals: `send` (uri, device id), `closed`. */

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {VERTICAL, iconSize} from '../compat.js';
import {icon, iconButton, label} from '../widgets.js';

/** A device's icon by its kind. */
function deviceIcon(kind) {
    if (kind === 'phone')
        return 'isle-smartphone-symbolic';
    if (kind === 'tablet')
        return 'isle-tablet-symbolic';
    return ['laptop', 'computer', 'linux', 'windows'].includes(kind) ? 'isle-laptop-symbolic' : 'isle-display-symbolic';
}

export const SendView = GObject.registerClass({
    Signals: {
        'send': {param_types: [GObject.TYPE_STRING, GObject.TYPE_STRING]},
        'closed': {},
    },
}, class SendView extends St.BoxLayout {
    _init() {
        super._init({
            ...VERTICAL, style_class: 'isle-send', reactive: true, x_expand: true, y_expand: true,
            y_align: Clutter.ActorAlign.FILL, visible: false,
        });
        this._uri = null;
        const head = new St.BoxLayout({style_class: 'isle-send-head'});
        head.add_child(label('Отправить на другое устройство', 'isle-send-title', {x_expand: true, y_align: Clutter.ActorAlign.CENTER}));
        head.add_child(iconButton('isle-close-symbolic', 'isle-button-round isle-button-small', () => this.close(),
            {size: 12, accessibleName: 'Закрыть'}));
        this.add_child(head);
        this._files = new St.BoxLayout({style_class: 'isle-send-files'});
        this.add_child(this._files);
        this._devices = new St.BoxLayout({style_class: 'isle-send-devices', y_expand: true, y_align: Clutter.ActorAlign.CENTER});
        this.add_child(this._devices);
    }

    /** Shown with `items` (the shelf's files, `uri` among them chosen) and `peers` ({id, name, kind}). */
    open(items, peers, uri = null) {
        this._uri = uri ?? items[0]?.uri ?? null;
        this._files.destroy_all_children();
        for (const item of items) {
            const chip = new St.Button({style_class: 'isle-send-file', can_focus: true, accessible_name: item.name});
            const text = label(item.name, 'isle-send-file-name');
            text.clutter_text.ellipsize = Pango.EllipsizeMode.MIDDLE;
            chip.child = text;
            chip._uri = item.uri;
            chip.connect('clicked', () => {
                this._uri = item.uri;
                this._syncFiles();
            });
            this._files.add_child(chip);
        }
        this._files.visible = items.length > 1;
        this._syncFiles();
        this._devices.destroy_all_children();
        if (peers.length === 0)
            this._devices.add_child(label('Других устройств сейчас нет в сети', 'isle-send-none'));
        for (const peer of peers) {
            const box = new St.BoxLayout({style_class: 'isle-send-device-box'});
            box.add_child(new St.Icon({gicon: icon(deviceIcon(peer.kind)), icon_size: iconSize(16), y_align: Clutter.ActorAlign.CENTER}));
            box.add_child(label(peer.name, 'isle-send-device-name', {y_align: Clutter.ActorAlign.CENTER}));
            const pill = new St.Button({style_class: 'isle-send-device', child: box, can_focus: true, accessible_name: peer.name});
            pill.connect('clicked', () => {
                if (this._uri)
                    this.emit('send', this._uri, peer.id);
                this.close();
            });
            this._devices.add_child(pill);
        }
        this.opacity = 0;
        this.show();
        this.ease({opacity: 255, duration: 150, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
    }

    get shown() {
        return this.visible;
    }

    close() {
        if (!this.visible)
            return;
        this.hide();
        this.emit('closed');
    }

    _syncFiles() {
        for (const chip of this._files.get_children()) {
            if (chip._uri === this._uri)
                chip.add_style_pseudo_class('checked');
            else
                chip.remove_style_pseudo_class('checked');
        }
    }
});
