// SPDX-License-Identifier: GPL-3.0-or-later

/* What the phone asks of this computer beyond music and volume (docs/sync-protocol.md's commands): a link opened,
 * text on the clipboard, a file saved in Downloads, the slides turned, sleep or power off, the apps' sound; and the
 * small dialog in which a phone's message is answered. */

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import Soup from 'gi://Soup?version=3.0';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {getMixerControl} from 'resource:///org/gnome/shell/ui/status/volume.js';

import {HAS_ACCENT, VERTICAL} from './compat.js';
import * as HubLink from './hubLink.js';
import {fileName, isLink} from './syncRules.js';
import * as Transfers from './transfers.js';

/** A transfer's bar is redrawn at most this often. */
const TICK_MS = 150;

/** The island's alerts (controller.js), for what is sent and received; GNOME's own banner until it is built. */
let telling = null;

export function setTelling(post) {
    telling = post;
}

/** Said on the island: `title` over `subtitle`, with a button (`action`: {label, callback}) if given. */
export function tell(title, subtitle, {icon = 'isle-send-symbolic', action = null, tone = null} = {}) {
    if (telling)
        telling({key: 'isle-file', icon, title, subtitle, tone: tone ?? 'neutral', duration: action ? 8000 : 5000, ...action ? {actions: [{...action, primary: true}]} : {}});
    else
        Main.notify(title, subtitle);
}

/** How `transfer` (transfers.js) stands, on the island: a bar while it goes, then how it ended. */
export function tellTransfer(transfer) {
    if (!telling)
        return;
    const out = transfer.way === 'out';
    const key = `isle-transfer-${transfer.key}`;
    const icon = out ? 'isle-send-symbolic' : 'isle-file';
    if (transfer.state === 'going') {
        telling({key, icon, tone: 'neutral', duration: 60_000,
            title: out ? `Sending to ${transfer.peer}` : `Receiving from ${transfer.peer}`,
            subtitle: `${transfer.name} \u00b7 ${Transfers.progressText(transfer)}`,
            level: Transfers.fraction(transfer), levelText: Transfers.percent(transfer)});
    } else if (transfer.state === 'done') {
        const open = !out && transfer.path
            ? {actions: [{label: 'Show', primary: true, callback: () => showFile(transfer.path)}]} : {};
        telling({key, icon, tone: 'good', duration: out ? 5000 : 8000,
            title: out ? `Sent to ${transfer.peer}` : `Received from ${transfer.peer}`,
            subtitle: `${transfer.name} \u00b7 ${Transfers.sizeText(transfer.size)}`, ...open});
    } else {
        telling({key, icon: 'isle-warning-symbolic', tone: 'bad', duration: 6000,
            title: out ? `Not sent to ${transfer.peer}` : `Not received from ${transfer.peer}`,
            subtitle: transfer.name});
    }
}

/** The file at `path` shown in the file manager, chosen in its folder. */
export function showFile(path) {
    const uri = Gio.File.new_for_path(path).get_uri();
    Gio.DBus.session.call('org.freedesktop.FileManager1', '/org/freedesktop/FileManager1',
        'org.freedesktop.FileManager1', 'ShowItems', new GLib.Variant('(ass)', [[uri], '']),
        null, Gio.DBusCallFlags.NONE, -1, null, (_bus, result) => {
            try {
                Gio.DBus.session.call_finish(result);
            } catch {
                Gio.AppInfo.launch_default_for_uri(Gio.File.new_for_path(path).get_parent().get_uri(), null);
            }
        });
}

/** A web link opened in the default browser (only http and https: nothing else is run). */
export function open(url) {
    if (isLink(url))
        Gio.AppInfo.launch_default_for_uri(url, null);
}

export function clip(text, from = 'телефона') {
    if (!text)
        return;
    St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text);
    tell(`Текст от «${from}» — в буфере обмена`, text.slice(0, 120), {icon: 'isle-clipboard'});
}

/** The file `id` fetched from the server (with this computer's token) into Downloads; `from` is who sent it. */
export function download(session, address, token, id, name, from = 'phone', fingerprint = '', size = 0) {
    if (!/^[A-Za-z0-9_-]+$/.test(id ?? ''))
        return;
    const folder = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOWNLOAD) ??
        GLib.build_filenamev([GLib.get_home_dir(), 'Downloads']);
    GLib.mkdir_with_parents(folder, 0o755);
    const safe = fileName(name);
    let file = Gio.File.new_for_path(GLib.build_filenamev([folder, safe]));
    for (let n = 2; file.query_exists(null) && n < 1000; n++) {
        const dot = safe.lastIndexOf('.');
        const numbered = dot > 0 ? `${safe.slice(0, dot)} (${n})${safe.slice(dot)}` : `${safe} (${n})`;
        file = Gio.File.new_for_path(GLib.build_filenamev([folder, numbered]));
    }
    const transfer = Transfers.start({way: 'in', name, peer: from, size});
    tellTransfer(transfer);
    const message = HubLink.pin(Soup.Message.new('GET', `${address}/v1/files/${id}`), fingerprint);
    message.request_headers.append('Authorization', `Bearer ${token}`);
    // How far, as its body comes: at most every TICK_MS, so the island isn't redrawn for every chunk.
    let received = 0;
    let told = 0;
    message.connect('got-body-data', (_message, length) => {
        received += length;
        const now = Date.now();
        if (now - told < TICK_MS)
            return;
        told = now;
        const total = message.get_response_headers().get_content_length() || transfer.size;
        Transfers.progress(transfer, received, total);
        tellTransfer(transfer);
    });
    session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, null, (source, result) => {
        try {
            const bytes = session.send_and_read_finish(result);
            if (!HubLink.pinned(message, fingerprint))
                throw new Error('not the hub this computer is with');
            if (message.get_status() !== Soup.Status.OK)
                throw new Error(`HTTP ${message.get_status()}`);
            file.replace_contents(bytes.toArray(), null, false, Gio.FileCreateFlags.NONE, null);
            transfer.name = file.get_basename();
            transfer.size = bytes.get_size();
            Transfers.finish(transfer, true, file.get_path());
        } catch (e) {
            console.warn(`Ondaero: file not saved: ${e.message}`);
            Transfers.finish(transfer, false);
        }
        tellTransfer(transfer);
    });
}

let keyboard = null;

/** The next or previous slide: the arrow keys every presentation program takes. */
export function key(which) {
    const symbol = {next: Clutter.KEY_Right, previous: Clutter.KEY_Left}[which];
    if (!symbol)
        return;
    keyboard ??= Clutter.get_default_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const time = GLib.get_monotonic_time();
    keyboard.notify_keyval(time, symbol, Clutter.KeyState.PRESSED);
    keyboard.notify_keyval(time + 1000, symbol, Clutter.KeyState.RELEASED);
}

export function forget() {
    panel?.close();
    replying = null;
    keyboard?.run_dispose?.();
    keyboard = null;
}

/** Sleep, or power off (systemd-logind, as the system menu's own buttons). */
export function power(action) {
    const call = (method, args) => Gio.DBus.system.call('org.freedesktop.login1', '/org/freedesktop/login1',
        'org.freedesktop.login1.Manager', method, args, null, Gio.DBusCallFlags.NONE, -1, null, null);
    if (action === 'sleep') {
        call('Suspend', new GLib.Variant('(b)', [true]));
    } else if (action === 'shutdown') {
        // A minute to save work; `shutdown -c` (or the phone) can still stop it.
        call('ScheduleShutdown', new GLib.Variant('(st)', ['poweroff', (Date.now() + 60_000) * 1000]));
        tell('Shutting down in a minute', 'Asked from another device \u2022 shutdown -c cancels',
            {icon: 'isle-warning-symbolic', tone: 'bad'});
    }
}

/** The apps playing sound now, as the phone's list shows them. */
export function apps() {
    const mixer = getMixerControl();
    const max = mixer.get_vol_max_norm();
    return mixer.get_sink_inputs()
        .filter(stream => !stream.is_event_stream)
        .map(stream => ({
            id: String(stream.get_id()),
            name: stream.get_name() || stream.get_description() || 'Приложение',
            level: Math.round(stream.volume / max * 100),
            muted: stream.is_muted,
        }));
}

export function setApp(args) {
    const mixer = getMixerControl();
    const stream = mixer.get_sink_inputs().find(each => String(each.get_id()) === args.id);
    if (!stream)
        return;
    if (args.action === 'set' && typeof args.level === 'number') {
        stream.volume = Math.min(1, Math.max(0, args.level / 100)) * mixer.get_vol_max_norm();
        if (stream.is_muted && args.level > 0)
            stream.change_is_muted(false);
        stream.push_volume();
    } else if (args.action === 'mute') {
        stream.change_is_muted(args.muted !== false);
    }
}

let panel = null;
/** The island's own reply page, once built (controller.js); the card below until then. */
let replying = null;

export function setReplying(open) {
    replying = open;
}

/** A card at the top of the screen, under the island, with who wrote, what they wrote and a field: Enter sends the
 * words (to `send`), Esc or ✕ closes, and a click elsewhere closes it while nothing is typed. */
export function askReply(who, quote, send, key = '') {
    if (replying) {
        replying({key, who, said: quote}, send);
        return;
    }
    panel?.close();
    const accent = HAS_ACCENT ? '-st-accent-color' : '#4cc2ff';
    const card = new St.BoxLayout({
        ...VERTICAL, reactive: true, opacity: 0, translation_y: -14,
        style: 'background-color: rgba(28,28,30,0.97); border-radius: 22px; padding: 14px 16px 16px 16px; ' +
            'spacing: 10px; width: 460px; box-shadow: 0 8px 28px rgba(0,0,0,0.45); ' +
            'border: 1px solid rgba(255,255,255,0.07);',
    });
    const head = new St.BoxLayout({style: 'spacing: 8px;'});
    const words = new St.BoxLayout({...VERTICAL, x_expand: true, style: 'spacing: 2px;'});
    words.add_child(new St.Label({text: who, style: 'color: white; font-weight: 600; font-size: 15px;'}));
    if (quote) {
        const said = new St.Label({text: quote.slice(0, 160), style: 'color: #9f9898; font-size: 13px;'});
        said.clutter_text.ellipsize = 3; // Pango.EllipsizeMode.END
        words.add_child(said);
    }
    head.add_child(words);
    const close = new St.Button({
        label: '✕', y_align: Clutter.ActorAlign.START, can_focus: true,
        style: 'color: #9f9898; background-color: rgba(255,255,255,0.08); border-radius: 11px; ' +
            'width: 22px; height: 22px; font-size: 11px;',
    });
    head.add_child(close);
    card.add_child(head);
    const row = new St.BoxLayout({style: 'spacing: 8px;'});
    const entry = new St.Entry({
        hint_text: 'Сообщение', can_focus: true, x_expand: true,
        style: 'background-color: #2c2c2e; color: white; border: none; border-radius: 19px; ' +
            'padding: 8px 14px; min-height: 22px; font-size: 14.5px; box-shadow: none;',
    });
    row.add_child(entry);
    const go = new St.Button({
        label: '↑', can_focus: true,
        style: `background-color: ${accent}; color: white; border-radius: 19px; width: 38px; height: 38px; ` +
            'font-size: 17px; font-weight: bold;',
    });
    row.add_child(go);
    card.add_child(row);

    Main.layoutManager.addTopChrome(card);
    const monitor = Main.layoutManager.primaryMonitor;
    card.set_position(monitor.x + Math.round((monitor.width - 460) / 2),
        monitor.y + Main.panel.height + 52);
    const grab = Main.pushModal(card, {actionMode: Shell.ActionMode.POPUP});
    let closed = false;
    const shut = () => {
        if (closed)
            return;
        closed = true;
        panel = null;
        Main.popModal(grab);
        card.ease({
            opacity: 0, translation_y: -10, duration: 140, mode: Clutter.AnimationMode.EASE_IN_QUAD,
            onComplete: () => card.destroy(),
        });
    };
    const submit = () => {
        const text = entry.get_text().trim();
        if (!text)
            return;
        send(text);
        shut();
    };
    panel = {close: shut};
    entry.clutter_text.connect('activate', submit);
    go.connect('clicked', submit);
    close.connect('clicked', shut);
    card.connect('captured-event', (_card, event) => {
        const type = event.type();
        if (type === Clutter.EventType.KEY_PRESS && event.get_key_symbol() === Clutter.KEY_Escape) {
            shut();
            return Clutter.EVENT_STOP;
        }
        // Under the grab the presses elsewhere come here too: outside the card, with nothing typed, it goes.
        if ([Clutter.EventType.BUTTON_PRESS, Clutter.EventType.TOUCH_BEGIN].includes(type)) {
            const [x, y] = event.get_coords();
            const [left, top] = card.get_transformed_position();
            const [width, height] = card.get_transformed_size();
            const inside = x >= left && x <= left + width && y >= top && y <= top + height;
            if (!inside) {
                if (!entry.get_text().trim())
                    shut();
                return Clutter.EVENT_STOP;
            }
        }
        return Clutter.EVENT_PROPAGATE;
    });
    card.ease({opacity: 255, translation_y: 0, duration: 180, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
    global.stage.set_key_focus(entry.clutter_text);
}
