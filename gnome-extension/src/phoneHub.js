// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian

// The phone's news through the Isle hub (hub/isle_hub, on the home server): the phone (MacroDroid) tells the hub,
// the hub tells every Isle. Its addresses are in ~/.config/isle/hub.txt (a line each, tried in turn), the shared token
// in ~/.config/isle/phone-token.txt; without either nothing is done.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {alertFor, deviceFor, hubAddresses, parseLine} from './phoneRules.js';
import * as RemoteDevices from './remoteDevices.js';
import {askReply} from './phoneAsks.js';
import {askPhone, onPhone, protocol2, quietNow} from './sync.js';

/** How soon a dropped line is tried again; how long without a word (the hub says ":" every 25 s) is a line gone. */
const RETRY_SECONDS = 5;
const CONNECT_SECONDS = 5;
const SILENCE_SECONDS = 70;
/** How long the same notification sent again (MacroDroid may send one twice) is not shown again. */
const REPEAT_SECONDS = 15;

const CONFIG_DIR = GLib.build_filenamev([GLib.get_user_config_dir(), 'isle']);

function readConfig(name) {
    try {
        const [ok, bytes] = GLib.file_get_contents(GLib.build_filenamev([CONFIG_DIR, name]));
        return ok ? new TextDecoder().decode(bytes) : '';
    } catch {
        return '';
    }
}

/** Listens to the hub for as long as it lives; `post(alert)` shows an alert, `withdraw(key)` takes one away. */
export class PhoneHub {
    constructor(post, withdraw) {
        this._post = post;
        this._withdraw = withdraw;
        // No timeout here: Gio's would end every read too, and the hub speaks only every 25 s.
        this._client = new Gio.SocketClient();
        this._cancellable = null;
        this._retry = 0;
        this._silence = 0;
        this._connecting = 0;
        this._next = 0;
        this._lastNote = null;
        // Over protocol 2 the same news comes by the hub's own socket; this line is only for a hub of the first
        // version, and rests while protocol 2 is up.
        onPhone(parsed => this.heard(parsed));
        this._connect();
    }

    _connect() {
        this._retry = 0;
        if (protocol2()) {
            this._later(10);
            return;
        }
        const token = readConfig('phone-token.txt').trim();
        const addresses = hubAddresses(readConfig('hub.txt'));
        if (!token || addresses.length === 0) {
            this._later(30);
            return;
        }
        const [host, port] = addresses[this._next % addresses.length];
        this._next++;
        this._cancellable = new Gio.Cancellable();
        // A hub that doesn't answer is given up on after a few seconds.
        const cancellable = this._cancellable;
        this._connecting = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, CONNECT_SECONDS, () => {
            this._connecting = 0;
            cancellable.cancel();
            return GLib.SOURCE_REMOVE;
        });
        const client = encodeURIComponent(GLib.get_host_name().replace(/[^A-Za-z0-9-]/g, '').slice(0, 30) || 'isle');
        this._client.connect_to_host_async(`${host}:${port}`, port, this._cancellable, (source, result) => {
            if (this._connecting) {
                GLib.source_remove(this._connecting);
                this._connecting = 0;
            }
            let connection;
            try {
                connection = source.connect_to_host_finish(result);
            } catch (error) {
                console.log(`Isle hub: ${host}:${port} not reached (${error.message})`);
                this._later(RETRY_SECONDS);
                return;
            }
            this._connection = connection;
            console.log(`Isle hub: connected to ${host}:${port}`);
            const request = `GET /events?token=${token}&client=${client} HTTP/1.1\r\nHost: ${host}\r\n` +
                'Connection: keep-alive\r\n\r\n';
            connection.get_output_stream().write_all(new TextEncoder().encode(request), null);
            this._lines = new Gio.DataInputStream({base_stream: connection.get_input_stream()});
            this._status = null;
            this._inBody = false;
            this._read();
        });
    }

    _read() {
        this._watchSilence();
        this._lines.read_line_async(GLib.PRIORITY_DEFAULT, this._cancellable, (stream, result) => {
            let line;
            try {
                [line] = stream.read_line_finish_utf8(result);
            } catch (error) {
                if (!this._destroyed)
                    console.log(`Isle hub: line dropped (${error.message})`);
                this._drop();
                return;
            }
            if (line === null) {
                this._drop();
                return;
            }
            line = line.replace(/\r$/, '');
            if (this._status === null) {
                this._status = line;
                if (!line.includes(' 200 ')) {
                    this._drop();
                    return;
                }
            } else if (!this._inBody) {
                this._inBody = line === '';
            } else if (protocol2()) {
                this._drop();
                return;
            } else {
                this._heard(line);
            }
            this._read();
        });
    }

    _heard(line) {
        const parsed = parseLine(line);
        if (parsed)
            this.heard(parsed);
    }

    /** What the hub told ({path, values}), over either line: the island's alert or the Devices page's battery. */
    heard(parsed) {
        if (parsed.path === '/note') {
            const said = `${parsed.values.app}|${parsed.values.title}|${parsed.values.text}`;
            const now = GLib.get_monotonic_time() / 1e6;
            if (this._lastNote && this._lastNote[0] === said && now - this._lastNote[1] < REPEAT_SECONDS)
                return;
            this._lastNote = [said, now];
        }
        const device = deviceFor(parsed, GLib.get_host_name());
        if (device) {
            RemoteDevices.heard(device);
            return;
        }
        const alert = alertFor(parsed);
        console.log(`Isle hub: ${parsed.path} → ${alert ? alert.key ?? 'end' : 'nothing'}`);
        if (alert?.end) {
            this._withdraw('phone-call');
        } else if (alert?.key === 'phone-call') {
            // Answered, quietened or declined on the phone through the server; it then says the call ended.
            this._post({...alert, actions: [
                {label: 'Принять', primary: true, callback: () => askPhone('answer')},
                {label: 'Без звука', callback: () => askPhone('silence')},
                {label: 'Отклонить', callback: () => this._reject()},
            ]});
        } else if (alert?.key === 'phone-note') {
            // Quiet while the shared timer is on a focus (Isle's own notes, a reminder or a battery, still come).
            if (parsed.values.app !== 'Isle' && parsed.values.app !== 'Ondaero' && quietNow())
                return;
            const {key, reply, title, text} = parsed.values;
            this._post(key && reply === '1'
                ? {...alert, duration: 10000, action: {label: 'Ответить', callback: () =>
                    askReply(title || alert.title, text ?? '', words => askPhone('reply', {key, text: words}), key)}}
                : alert);
        } else if (alert) {
            this._post(alert);
        }
    }

    /** Asks the hub to have the phone decline the call ringing (`/reject`): each address in turn until one takes
     * it. */
    _reject(addresses = hubAddresses(readConfig('hub.txt'))) {
        if (protocol2()) {
            askPhone('reject');
            return;
        }
        const token = readConfig('phone-token.txt').trim();
        const [first, ...rest] = addresses;
        if (!token || !first)
            return;
        const [host, port] = first;
        const tryNext = why => {
            console.log(`Isle hub: reject through ${host}:${port} failed (${why})`);
            this._reject(rest);
        };
        const client = new Gio.SocketClient({timeout: 10});
        client.connect_to_host_async(`${host}:${port}`, port, null, (source, result) => {
            let connection;
            try {
                connection = source.connect_to_host_finish(result);
                const request = `GET /reject?token=${token} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`;
                connection.get_output_stream().write_all(new TextEncoder().encode(request), null);
            } catch (error) {
                tryNext(error.message);
                return;
            }
            const lines = new Gio.DataInputStream({base_stream: connection.get_input_stream()});
            lines.read_line_async(GLib.PRIORITY_DEFAULT, null, (stream, done) => {
                let status;
                try {
                    const [bytes] = stream.read_line_finish_utf8(done);
                    status = bytes ?? '';
                } catch (error) {
                    status = error.message;
                }
                connection.close(null);
                if (/^HTTP\/1\.[01] 2/.test(status))
                    console.log('Isle hub: call declined');
                else
                    tryNext(status.trim());
            });
        });
    }

    _watchSilence() {
        if (this._silence)
            GLib.source_remove(this._silence);
        this._silence = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, SILENCE_SECONDS, () => {
            this._silence = 0;
            this._drop();
            return GLib.SOURCE_REMOVE;
        });
    }

    _drop() {
        if (this._silence) {
            GLib.source_remove(this._silence);
            this._silence = 0;
        }
        this._cancellable?.cancel();
        this._cancellable = null;
        try {
            this._connection?.close(null);
        } catch {
            // Already closed.
        }
        this._connection = null;
        this._later(RETRY_SECONDS);
    }

    _later(seconds) {
        if (this._destroyed || this._retry)
            return;
        this._retry = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => {
            this._retry = 0;
            this._connect();
            return GLib.SOURCE_REMOVE;
        });
    }

    destroy() {
        this._destroyed = true;
        onPhone(null);
        if (this._retry)
            GLib.source_remove(this._retry);
        if (this._silence)
            GLib.source_remove(this._silence);
        if (this._connecting)
            GLib.source_remove(this._connecting);
        this._retry = this._silence = this._connecting = 0;
        this._cancellable?.cancel();
        try {
            this._connection?.close(null);
        } catch {
            // Already closed.
        }
    }
}
