// SPDX-License-Identifier: GPL-3.0-or-later

// Ondaero Hub (docs/protocol.md in ondaero-hub) on GNOME: one WebSocket over TLS to the hub this computer joined
// (~/.config/isle/hub.json, its certificate pinned: hubLink.js), over which isled's timer and to-do list are shared
// with the other devices, the song playing here is told and theirs shown when nothing plays here, and the phone's
// remote is obeyed (music, volume, Do Not Disturb, lock). Moving from the first version, hub.txt's hosts are reached
// over TLS and the certificate the hub names on the first line this computer's own token opens is pinned from then
// on. The phone's notifications, calls and battery still come by the first hub's line (phoneHub.js).

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import {getMixerControl} from 'resource:///org/gnome/shell/ui/status/volume.js';

import * as Asks from './phoneAsks.js';
import * as HubLink from './hubLink.js';
import * as Transfers from './transfers.js';
import {mediaMessage, remoteNowPlaying, remoteOnShow, taskActions, taskChanges, timerActions, timerKey,
    timerMessage, focusQuiet} from './syncRules.js';

const {readConfig, writeConfig} = HubLink;
const RETRY_SECONDS = 5;
/** After isled is asked to follow the server, how long its changes are its answer, not news to tell. */
const SETTLE_MS = 400;
/** The commands this computer runs for the other devices (told to the hub: others are never sent here). */
const ACCEPTS = ['media', 'volume', 'dnd', 'lock', 'open', 'clip', 'file', 'key', 'power', 'mixer'];
/** Commands that hand this computer something or act on it: only from the person's own devices (owners). */
const OWNERS_ONLY = new Set(['open', 'clip', 'file', 'key', 'power']);
/** The hub closes a removed device's line with this. */
const REMOVED = 4001;

/** The Sync running, for the phone's line (phoneHub.js): what to ask the phone, whether to keep quiet. */
let current = null;

/** Asks the phone (`to` "phones"): answer or quieten its call, a reply to a message. */
export function askPhone(name, args = {}) {
    current?._send({t: 'command', to: 'phones', name, args});
}

/** Who hears the phone's news that comes over protocol 2, in the first version's line's shape ({path, values}). */
let phoneListener = null;

export function onPhone(listener) {
    phoneListener = listener;
}

/** Whether the hub's protocol 2 line is up: the phone's news comes by it, and the first version's line rests. */
export function protocol2() {
    return Boolean(current?._connection && current._me);
}

/** {path, values} as the first version's line said it: every value a string. */
function told(path, data) {
    const values = {};
    for (const [key, value] of Object.entries(data ?? {})) {
        if (value === null || value === undefined || typeof value === 'object')
            continue;
        values[key] = value === true ? '1' : value === false ? '0' : String(value);
    }
    phoneListener?.({path, values});
}

/** The devices online a file can go to, this one left out: {id, name, kind}. */
export function peers() {
    return current?._peerList() ?? [];
}

/** The file at `uri` sent to the device `to`: put on the server, then the device told to fetch it. */
export function sendFile(uri, to) {
    current?._sendFile(uri, to);
}

/** Whether the island keeps quiet now (a focus, and the shared settings say so). */
export function quietNow() {
    return current ? focusQuiet(current._server, current._settings) : false;
}

export class Sync {
    /** `daemon`: isled's proxy (daemon.js). */
    constructor(daemon) {
        current = this;
        this._daemon = daemon;
        this._settings = {};
        // The banners as they were before a focus turned them off (only if this turned them off).
        this._bannersWere = null;
        this._session = HubLink.session(10);
        // Files take longer than a message: their own session, minutes rather than seconds.
        this._files = HubLink.session(600);
        /** The hub as last loaded, and the host the line is up on: files go there too. */
        this._hub = null;
        this._reached = null;
        /** Commands already run, by id (one delivered twice runs once). */
        this._done = [];
        /** The join requests asked about here, by id: their notifications. */
        this._joinAsks = new Map();
        this._connection = null;
        this._cancellable = null;
        this._retry = 0;
        this._next = 0;
        this._me = '';
        this._offset = 0;
        this._names = {};
        /** The devices as the server lists them ({name, kind, online, legacy}), by id. */
        this._peers = {};
        this._media = {};
        this._server = null;
        this._toldSong = '';
        // Following the server: isled's changes meanwhile are its answer.
        this._applying = 0;
        this._settles = new Set();
        this._book = this._loadBook();
        daemon.onRemoteMedia = (device, method) => this._remoteMedia(device, method);
        this._daemonIds = [
            daemon.connect('changed', (_daemon, key) => {
                if (key === 'pomodoro' || key === 'pomodoroConfig')
                    this._timerHere();
                else if (key === 'tasks')
                    this._tasksHere();
            }),
            daemon.connect('local-now-playing', () => this._songHere()),
        ];
        this._connect();
    }

    destroy() {
        if (current === this)
            current = null;
        this._quiet(false);
        Asks.forget();
        this._destroyed = true;
        for (const id of this._daemonIds)
            this._daemon.disconnect(id);
        this._daemon.onRemoteMedia = null;
        this._daemon.setRemoteNowPlaying(null);
        for (const source of [this._retry, ...this._settles]) {
            if (source)
                GLib.source_remove(source);
        }
        this._cancellable?.cancel();
        for (const notification of this._joinAsks.values())
            notification.destroy();
        this._joinAsks.clear();
        this._connection?.close(Soup.WebsocketCloseCode.GOING_AWAY, null);
        this._connection = null;
        this._session.abort();
    }

    get _online() {
        return Boolean(this._connection && this._me);
    }

    _serverNow() {
        return Date.now() + this._offset;
    }

    // The line

    _later(seconds) {
        if (this._destroyed || this._retry)
            return;
        this._retry = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => {
            this._retry = 0;
            this._connect();
            return GLib.SOURCE_REMOVE;
        });
    }

    async _connect() {
        const hub = HubLink.loadHub();
        if (!hub) {
            // Nothing to reach until this computer joins (Settings → Devices writes hub.json).
            this._later(RETRY_SECONDS);
            return;
        }
        this._hub = hub;
        const host = hub.hosts[this._next++ % hub.hosts.length];
        const base = `https://${HubLink.urlHost(host)}:${hub.port}`;
        let token = HubLink.token();
        if (!token) {
            token = await this._register(host, hub);
            if (this._destroyed)
                return;
            if (!token) {
                this._later(60);
                return;
            }
            writeConfig('sync-token.txt', token);
        }
        const seen = {};
        const message = HubLink.pin(Soup.Message.new('GET', `${base}/v1/ws`), hub.fingerprint, seen);
        message.get_request_headers().append('Authorization', `Bearer ${token}`);
        this._cancellable = new Gio.Cancellable();
        this._session.websocket_connect_async(message, null, null, GLib.PRIORITY_DEFAULT, this._cancellable,
            (session, result) => {
                if (this._destroyed)
                    return;
                let connection;
                try {
                    connection = session.websocket_connect_finish(result);
                } catch (e) {
                    // Not known there any more: removed there (or left).
                    if (message.get_status() === 401)
                        this._removed();
                    this._later(RETRY_SECONDS);
                    return;
                }
                if (!HubLink.pinned(message, hub.fingerprint, seen)) {
                    connection.close(Soup.WebsocketCloseCode.POLICY_VIOLATION, null);
                    this._later(RETRY_SECONDS);
                    return;
                }
                this._seen = seen.fingerprint;
                this._reached = host;
                this._opened(connection);
            });
    }

    /** The hub no longer knows this computer: a joined one joins again with a new code. */
    _removed() {
        writeConfig('sync-token.txt', '');
        if (this._hub?.fingerprint)
            HubLink.forgetHub();
    }

    /** This computer made a device of the hub with the first version's setup token (the first hub's); its own. */
    async _register(host, hub) {
        const setup = readConfig('phone-token.txt').trim();
        if (setup.length < 16)
            return '';
        const name = readConfig('device-name.txt').trim() || GLib.get_host_name();
        const answer = await HubLink.request(this._session, host, hub.port, hub.fingerprint, 'POST', '/v1/register',
            {auth: setup, body: {name, kind: 'gnome'}});
        return answer.status === 200 ? answer.json?.token ?? '' : '';
    }

    _opened(connection) {
        this._connection = connection;
        connection.max_incoming_payload_size = 8 * 1024 * 1024;
        connection.connect('message', (_connection, type, bytes) => {
            if (type !== Soup.WebsocketDataType.TEXT)
                return;
            try {
                this._received(JSON.parse(new TextDecoder().decode(bytes.toArray())));
            } catch (e) {
                console.warn(`Isle: sync message: ${e.message}`);
            }
        });
        this._send({t: 'hello', platform: HubLink.platform(), app_version: HubLink.appVersion(), accepts: ACCEPTS});
        connection.connect('closed', () => {
            if (connection.get_close_code() === REMOVED)
                this._removed();
            if (this._connection !== connection)
                return;
            this._connection = null;
            this._me = '';
            this._media = {};
            this._showRemote();
            this._later(RETRY_SECONDS);
        });
    }

    /** Another device's battery, where the first version's line put it: the phone's, or a computer's. */
    _battery(device) {
        if (device.id === this._me || device.legacy || !Number.isInteger(device.battery))
            return;
        if (device.kind === 'phone')
            told('/battery', {level: device.battery});
        else
            told('/device', {id: device.id, name: device.name, level: device.battery, charging: device.charging});
    }

    _send(message) {
        if (!this._connection)
            return;
        try {
            this._connection.send_text(JSON.stringify(message));
        } catch (e) {
            console.warn(`Isle: sync send: ${e.message}`);
        }
    }

    _received(message) {
        switch (message.t) {
        case 'welcome':
            if (!this._welcomed(message))
                return;
            this._me = message.you?.id ?? '';
            this._offset = (message.server_ms ?? Date.now()) - Date.now();
            this._names = {};
            this._peers = {};
            for (const device of message.devices ?? []) {
                this._names[device.id] = device.name;
                this._peers[device.id] = device;
                this._battery(device);
            }
            this._media = message.media ?? {};
            this._toldSong = '';
            this._settings = message.settings ?? {};
            this._timerThere(message.timer);
            this._tasksThere(message.tasks ?? [], true);
            this._songHere();
            this._showRemote();
            break;
        case 'device':
            if (message.device?.id) {
                this._names[message.device.id] = message.device.name;
                this._peers[message.device.id] = message.device;
                this._battery(message.device);
            }
            break;
        // The phone's notifications and calls, and the hub's own notes (a reminder, a low battery).
        case 'event':
            if (message.kind === 'note' || message.kind === 'call')
                told(`/${message.kind}`, message.data);
            break;
        case 'device_removed':
            delete this._names[message.id];
            delete this._peers[message.id];
            delete this._media[message.id];
            this._showRemote();
            break;
        case 'media':
            if (message.data)
                this._media[message.device] = message.data;
            else
                delete this._media[message.device];
            this._showRemote();
            break;
        case 'timer':
            this._timerThere(message.state);
            break;
        case 'task':
            if (message.op === 'delete')
                this._taskDeleted(message.id);
            else if (message.task)
                this._tasksThere([message.task], false);
            break;
        case 'command': {
            if (message.id) {
                if (this._done.includes(message.id))
                    break;
                this._done.push(message.id);
                this._done.splice(0, Math.max(0, this._done.length - 200));
            }
            // A member's device (someone else's) may not hand this computer links, text, files or keys.
            const role = this._peers[message.from]?.role ?? 'owner';
            if (role !== 'owner' && OWNERS_ONLY.has(message.name))
                break;
            this._command(message.name, message.args ?? {}, this._names[message.from] ?? 'другого устройства');
            break;
        }
        case 'join_request':
            this._askJoin(message);
            break;
        case 'join_done':
            this._joinAsks.get(message.join_id)?.destroy();
            this._joinAsks.delete(message.join_id);
            break;
        case 'settings':
            this._settings = message.data ?? {};
            this._quiet(focusQuiet(this._server, this._settings));
            break;
        }
    }

    /**
     * The hub's welcome. Moved from the first version (no pin yet): pinned only if the hub names the certificate the
     * line showed; else the line is closed.
     */
    _welcomed(message) {
        const hub = this._hub;
        if (!hub)
            return false;
        let changed = false;
        if (!hub.fingerprint) {
            const named = message.tls?.fingerprint ?? '';
            if (!named || named !== this._seen) {
                this._connection?.close(Soup.WebsocketCloseCode.POLICY_VIOLATION, null);
                return false;
            }
            hub.fingerprint = named;
            hub.port = message.tls?.port ?? hub.port;
            hub.name = message.server?.name ?? 'Ondaero Hub';
            changed = true;
        }
        const role = message.you?.role ?? 'owner';
        if (hub.role !== role) {
            hub.role = role;
            changed = true;
        }
        if (changed)
            HubLink.saveHub(hub);
        // For Settings' Devices page: which one is this computer.
        if (message.you?.id && readConfig('device-id.txt').trim() !== message.you.id)
            writeConfig('device-id.txt', message.you.id);
        return true;
    }

    /** A device asks to join: this owner is asked, with the number to compare, and the answer goes to the hub. */
    _askJoin(request) {
        if (!request.join_id || this._joinAsks.has(request.join_id))
            return;
        const check = String(request.check ?? '');
        const source = MessageTray.getSystemSource();
        const notification = new MessageTray.Notification({
            source,
            title: `\u201C${request.name ?? 'A device'}\u201D asks to join your devices`,
            body: `It shows ${check.slice(0, 3)} ${check.slice(3)}. Allow it only if the number on it is the same.`,
            urgency: MessageTray.Urgency.CRITICAL,
            isTransient: false,
        });
        const answer = allow => {
            this._joinAsks.delete(request.join_id);
            HubLink.answerJoin(request.join_id, allow);
        };
        notification.addAction('Allow', () => answer(true));
        notification.addAction('Deny', () => answer(false));
        notification.connect('destroy', () => this._joinAsks.delete(request.join_id));
        this._joinAsks.set(request.join_id, notification);
        source.addNotification(notification);
    }

    // Following isled, telling the server

    /** Runs isled's calls in turn; its changes meanwhile, and a moment after, are their answer. */
    async _apply(name, actions) {
        if (actions.length === 0)
            return [];
        this._applying++;
        const results = [];
        try {
            for (const [method, ...args] of actions)
                results.push(await this._daemon.call(name, method, ...args));
        } finally {
            const source = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SETTLE_MS, () => {
                this._settles.delete(source);
                this._applying = Math.max(0, this._applying - 1);
                if (this._applying === 0) {
                    this._timerHere();
                    this._tasksHere();
                }
                return GLib.SOURCE_REMOVE;
            });
            this._settles.add(source);
        }
        return results;
    }

    // The timer

    _timerThere(state) {
        if (!state)
            return;
        this._server = state;
        this._quiet(focusQuiet(state, this._settings));
        const here = this._daemon.state.pomodoro;
        const config = this._daemon.state.pomodoroConfig;
        this._apply('pomodoro', timerActions(here, config, state));
    }

    _timerHere() {
        if (!this._online || this._applying)
            return;
        const here = this._daemon.state.pomodoro;
        const config = this._daemon.state.pomodoroConfig;
        if (!here || !config)
            return;
        if (this._server && timerKey(here, config) === timerKey(this._server, this._server.config))
            return;
        const message = timerMessage(here, config);
        this._server = {...message.args};
        this._send(message);
    }

    // The tasks

    _loadBook() {
        try {
            const book = JSON.parse(readConfig('sync-tasks.json'));
            if (book?.shared && book?.known)
                return book;
        } catch {}
        return {shared: {}, known: {}};
    }

    _saveBook() {
        writeConfig('sync-tasks.json', JSON.stringify(this._book));
    }

    async _tasksThere(tasks, whole) {
        const items = this._daemon.state.tasks ?? [];
        const actions = taskActions(items, this._book, tasks, whole);
        // Added: each new one's id is its shared one's.
        const calls = actions.map(([method, ...args]) => method === 'Add' ? ['Add', args[0]] : [method, ...args]);
        const results = await this._apply('todo', calls);
        actions.forEach(([method, , shared, done], i) => {
            if (method !== 'Add' || results[i] === null || results[i] === undefined)
                return;
            const id = Number(Array.isArray(results[i]) ? results[i][0] : results[i]);
            this._book.shared[id] = shared;
            if (done)
                this._apply('todo', [['SetDone', id, true]]);
        });
        for (const [method, local] of actions) {
            if (method === 'Remove')
                delete this._book.shared[local];
        }
        this._saveBook();
        if (whole)
            this._tasksHere();
    }

    _taskDeleted(shared) {
        delete this._book.known[shared];
        const found = Object.entries(this._book.shared).find(([, id]) => id === shared);
        if (found) {
            delete this._book.shared[found[0]];
            this._apply('todo', [['Remove', Number(found[0])]]);
        }
        this._saveBook();
    }

    _tasksHere() {
        if (!this._online || this._applying)
            return;
        const messages = taskChanges(this._daemon.state.tasks ?? [], this._book, this._serverNow());
        if (messages.length === 0)
            return;
        this._saveBook();
        for (const message of messages)
            this._send(message);
    }

    // Music

    _songHere() {
        if (!this._online)
            return;
        const data = mediaMessage(this._daemon.localNowPlaying, this._serverNow());
        const key = data ? `${data.title}|${data.artist}|${data.playing}` : '';
        if (key === this._toldSong)
            return;
        this._toldSong = key;
        this._send({t: 'media', data});
    }

    _showRemote() {
        const shown = remoteOnShow(this._media, this._me);
        this._daemon.setRemoteNowPlaying(shown
            ? remoteNowPlaying(shown[0], shown[1], this._names[shown[0]], Date.now(), this._offset)
            : null);
    }

    _remoteMedia(device, method) {
        const action = {PlayPause: 'play_pause', Next: 'next', Previous: 'previous'}[method];
        if (action)
            this._send({t: 'command', to: device, name: 'media', args: {action}});
    }

    // The remote

    _command(name, args, from = 'другого устройства') {
        switch (name) {
        case 'media': {
            const method = {play_pause: 'PlayPause', play: 'PlayPause', pause: 'PlayPause', next: 'Next',
                previous: 'Previous'}[args.action];
            if (method)
                this._daemon.callLocal('media', method);
            break;
        }
        case 'volume':
            this._volume(args);
            break;
        case 'dnd':
            new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'})
                .set_boolean('show-banners', !args.on);
            break;
        case 'lock':
            Main.screenShield?.lock(true);
            break;
        case 'open':
            Asks.open(args.url);
            break;
        case 'clip':
            Asks.clip(args.text, from);
            break;
        case 'file': {
            const hub = this._hub;
            if (this._reached && hub?.fingerprint) {
                Asks.download(this._files, `https://${HubLink.urlHost(this._reached)}:${hub.port}`, HubLink.token(),
                    args.id, args.name, from, hub.fingerprint, Number(args.size) || 0);
            }
            break;
        }
        case 'key':
            Asks.key(args.key);
            break;
        case 'power':
            Asks.power(args.action);
            break;
        case 'mixer':
            Asks.setApp(args);
            // The apps and their sound now, for the phone's list (a moment later, once a change is heard).
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => {
                this._send({t: 'event', kind: 'mixer', data: {apps: Asks.apps()}});
                return GLib.SOURCE_REMOVE;
            });
            break;
        }
    }

    _peerList() {
        return Object.values(this._peers)
            .filter(device => device.online && !device.legacy && device.id !== this._me)
            .map(({id, name, kind}) => ({id, name, kind}));
    }

    _sendFile(uri, to) {
        const file = Gio.File.new_for_uri(uri);
        const name = file.get_basename();
        const device = this._names[to] ?? 'device';
        const hub = this._hub;
        const transfer = Transfers.start({way: 'out', name, peer: device});
        const failed = why => {
            console.warn(`Ondaero: file not sent: ${why}`);
            Transfers.finish(transfer, false);
            Asks.tellTransfer(transfer);
        };
        if (!this._reached || !hub?.fingerprint || !this._online) {
            failed('no line to the hub');
            return;
        }
        Asks.tellTransfer(transfer);
        file.load_contents_async(null, (_file, result) => {
            let bytes;
            try {
                [, bytes] = file.load_contents_finish(result);
            } catch (e) {
                failed(e.message);
                return;
            }
            Transfers.progress(transfer, 0, bytes.length);
            const message = HubLink.pin(Soup.Message.new('POST',
                `https://${HubLink.urlHost(this._reached)}:${hub.port}/v1/files?name=${encodeURIComponent(name)}`),
            hub.fingerprint);
            message.request_headers.append('Authorization', `Bearer ${HubLink.token()}`);
            message.set_request_body_from_bytes('application/octet-stream', new GLib.Bytes(bytes));
            // How far, as its body goes: at most every 150 ms.
            let sent = 0;
            let told = 0;
            message.connect('wrote-body-data', (_message, length) => {
                sent += length;
                const now = Date.now();
                if (now - told < 150)
                    return;
                told = now;
                Transfers.progress(transfer, sent, bytes.length);
                Asks.tellTransfer(transfer);
            });
            this._files.send_and_read_async(message, GLib.PRIORITY_DEFAULT, null, (_session, done) => {
                try {
                    const answer = this._files.send_and_read_finish(done);
                    if (!HubLink.pinned(message, hub.fingerprint))
                        throw new Error('not the hub this computer is with');
                    if (message.get_status() !== Soup.Status.OK)
                        throw new Error(`HTTP ${message.get_status()}`);
                    const put = JSON.parse(new TextDecoder().decode(answer.toArray()));
                    this._send({t: 'command', to, name: 'file', args: {id: put.id, name: put.name ?? name, size: put.size ?? bytes.length}});
                    Transfers.finish(transfer, true);
                    Asks.tellTransfer(transfer);
                } catch (e) {
                    failed(e.message);
                }
            });
        });
    }

    /** Banners off during a focus (as the shared settings ask), and back as they were after. */
    _quiet(on) {
        const banners = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
        // What they were is kept in a file too: a session ended mid-focus gives them back at the next.
        if (this._bannersWere === null) {
            const kept = readConfig('banners-were.txt').trim();
            if (kept)
                this._bannersWere = kept === 'true';
        }
        if (on && this._bannersWere === null) {
            this._bannersWere = banners.get_boolean('show-banners');
            writeConfig('banners-were.txt', String(this._bannersWere));
            banners.set_boolean('show-banners', false);
        } else if (!on && this._bannersWere !== null) {
            banners.set_boolean('show-banners', this._bannersWere);
            this._bannersWere = null;
            writeConfig('banners-were.txt', '');
        }
    }

    _volume(args) {
        const mixer = getMixerControl();
        const sink = mixer.get_default_sink();
        if (!sink)
            return;
        const max = mixer.get_vol_max_norm();
        let level = null;
        if (typeof args.level === 'number')
            level = args.level / 100;
        else if (typeof args.step === 'number')
            level = sink.volume / max + args.step / 100;
        if (level !== null) {
            sink.volume = Math.min(1, Math.max(0, level)) * max;
            if (sink.is_muted && level > 0)
                sink.change_is_muted(false);
            sink.push_volume();
        }
        if (typeof args.mute === 'boolean')
            sink.change_is_muted(args.mute);
    }
}
