// SPDX-License-Identifier: GPL-3.0-or-later

// The Tasks window's own line to the hub (ondaero-hub docs/protocol.md): a second socket with this computer's device
// token, beside the island's (the hub keeps every socket of a device). It sends no hello, so the commands this
// computer runs stay the island's to say. What it knows is kept in ~/.config/isle/tasks-cache.json with the changes
// the hub has not confirmed: the window opens with them offline and sends them once the hub is reached. Files go
// over HTTP with the same token. Settings' process only: nothing of GNOME Shell's.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';

import * as HubLink from './hubLink.js';
import * as Rules from './taskRules.js';

const CACHE = 'tasks-cache.json';
const RETRY_SECONDS = 5;

/** A UUID, as the hub's ids are. */
export function newId() {
    return GLib.uuid_string_random();
}

export class TasksLink {
    /** `onChange(what)`: told after anything changes ('state', 'status', 'comments:<task>'). */
    constructor(onChange) {
        this._onChange = onChange;
        let json = null;
        try {
            json = JSON.parse(HubLink.readConfig(CACHE) || 'null');
        } catch {}
        this.state = Rules.stateOf(json);
        this.state.online = false;
        /** 'none' (not joined), 'connecting', 'online', 'removed'. */
        this.status = 'connecting';
        this._session = HubLink.session(10);
        this._files = HubLink.session(600);
        this._connection = null;
        this._next = 0;
        this._retry = 0;
        this._saveSource = 0;
        this._host = null;
        this._hub = null;
        this._connect();
    }

    destroy() {
        this._destroyed = true;
        for (const source of [this._retry, this._saveSource]) {
            if (source)
                GLib.source_remove(source);
        }
        this._saveNow();
        this._cancellable?.cancel();
        this._connection?.close(Soup.WebsocketCloseCode.GOING_AWAY, null);
        this._connection = null;
        this._session.abort();
    }

    get online() {
        return this.status === 'online';
    }

    now() {
        return Date.now() + (this.state.offset ?? 0);
    }

    // What the window asks

    /** A task changed or made here (every field it has; the hub merges). */
    put(task) {
        this._send(Rules.changeHere(this.state, task, this.now()));
        this._changed('state');
    }

    delete(id) {
        this._send(Rules.deleteHere(this.state, id, this.now()));
        this._changed('state');
    }

    /** A list made (no id) or renamed; online only, the hub's word comes back as a list put. */
    putList({id = newId(), name, spaceId = null}) {
        if (!this.online)
            return false;
        const old = this.state.lists.find(l => l.id === id);
        const list = {id, name, updated_ms: this.now(), ...(spaceId && !old ? {space_id: spaceId} : {})};
        this._send({t: 'list', op: 'put', list});
        Rules.heardList(this.state, {position: old?.position ?? 1e9, default: false,
            space_id: old?.space_id ?? spaceId ?? this.state.lists.find(l => l.default)?.space_id, ...old, ...list});
        this._changed('state');
        return true;
    }

    /** The thread of a task, asked of the hub (its answer comes as 'comments:<task>'). */
    askComments(taskId) {
        this._send({t: 'comments', task_id: taskId});
    }

    comment(taskId, text) {
        const now = this.now();
        this._send({t: 'comment', op: 'put', comment: {id: newId(), task_id: taskId, text, created_ms: now,
            updated_ms: now}});
    }

    uncomment(id) {
        this._send({t: 'comment', op: 'delete', id});
    }

    /** The file at `file` (a Gio.File) put on task `taskId`: null when it went, else what went wrong. */
    async attach(taskId, file) {
        const base = this._base();
        if (!base)
            return 'offline';
        let bytes, mime;
        try {
            [bytes] = await new Promise((resolve, reject) => {
                file.load_bytes_async(null, (_f, result) => {
                    try {
                        resolve(file.load_bytes_finish(result));
                    } catch (e) {
                        reject(e);
                    }
                });
            });
            const info = file.query_info('standard::content-type', Gio.FileQueryInfoFlags.NONE, null);
            mime = Gio.content_type_get_mime_type(info.get_content_type() ?? '') ?? 'application/octet-stream';
        } catch {
            return 'unreadable';
        }
        const name = encodeURIComponent(file.get_basename() ?? 'file');
        const message = this._message('POST', `${base}/v1/tasks/${encodeURIComponent(taskId)}/attachments?name=${name}`);
        message.set_request_body_from_bytes(mime, bytes);
        const answer = await this._ask(message);
        if (answer.status === 201 && answer.json?.id) {
            const task = this.state.tasks[taskId];
            if (task && !task.attachments.some(a => a.id === answer.json.id)) {
                task.attachments = [...task.attachments, Rules.taskOf({id: taskId, attachments: [answer.json]})
                    .attachments[0]];
                this._changed('state');
            }
            return null;
        }
        return {403: 'viewer', 404: 'gone', 413: 'too big'}[answer.status] ?? 'not reached';
    }

    /** The file removed from its task; whether the hub said so. */
    async detach(taskId, fileId) {
        const base = this._base();
        if (!base)
            return false;
        const answer = await this._ask(this._message('DELETE', `${base}/v1/attachments/${encodeURIComponent(fileId)}`));
        if (answer.status < 200 || answer.status >= 300)
            return false;
        const task = this.state.tasks[taskId];
        if (task) {
            task.attachments = task.attachments.filter(a => a.id !== fileId);
            this._changed('state');
        }
        return true;
    }

    /** The file fetched into the cache and opened with its app; null when done, else what went wrong. */
    async open(file) {
        const base = this._base();
        if (!base)
            return 'offline';
        const dir = GLib.build_filenamev([GLib.get_user_cache_dir(), 'ondaero', 'files', file.id.replace(/[^\w-]/g, '')]);
        const safe = (file.name || 'file').replace(/[/\\]/g, '_').replace(/^\.+/, '_');
        const path = GLib.build_filenamev([dir, safe]);
        const answer = await this._ask(this._message('GET', `${base}/v1/attachments/${encodeURIComponent(file.id)}`),
            true);
        if (answer.status !== 200 || !answer.bytes)
            return 'not reached';
        try {
            GLib.mkdir_with_parents(dir, 0o700);
            GLib.file_set_contents(path, answer.bytes.toArray());
            Gio.AppInfo.launch_default_for_uri(Gio.File.new_for_path(path).get_uri(), null);
        } catch {
            return 'no app';
        }
        return null;
    }

    // The line

    _base() {
        if (!this.online || !this._host || !this._hub)
            return null;
        return `https://${HubLink.urlHost(this._host)}:${this._hub.port}`;
    }

    _message(method, url) {
        const message = HubLink.pin(Soup.Message.new(method, url), this._hub.fingerprint);
        message.get_request_headers().append('Authorization', `Bearer ${HubLink.token()}`);
        return message;
    }

    _ask(message, raw = false) {
        return new Promise(resolve => {
            this._files.send_and_read_async(message, GLib.PRIORITY_DEFAULT, null, (session, result) => {
                let bytes;
                try {
                    bytes = session.send_and_read_finish(result);
                } catch {
                    resolve({status: 0});
                    return;
                }
                if (!HubLink.pinned(message, this._hub.fingerprint)) {
                    resolve({status: 0});
                    return;
                }
                let json = null;
                if (!raw) {
                    try {
                        json = JSON.parse(new TextDecoder().decode(bytes.toArray()));
                    } catch {}
                }
                resolve({status: message.get_status(), json, bytes});
            });
        });
    }

    _setStatus(status) {
        if (this.status === status)
            return;
        this.status = status;
        this.state.online = status === 'online';
        this._onChange?.('status');
    }

    _later() {
        if (this._destroyed || this._retry)
            return;
        this._retry = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, RETRY_SECONDS, () => {
            this._retry = 0;
            this._connect();
            return GLib.SOURCE_REMOVE;
        });
    }

    _connect() {
        const hub = HubLink.loadHub();
        const token = HubLink.token();
        if (!hub?.fingerprint || !token) {
            // Joined through Settings → Devices; until then (or while the island moves over) nothing to reach.
            this._setStatus('none');
            this._later();
            return;
        }
        this._hub = hub;
        if (this.status !== 'online')
            this._setStatus('connecting');
        const host = hub.hosts[this._next++ % hub.hosts.length];
        const seen = {};
        const message = HubLink.pin(Soup.Message.new('GET', `https://${HubLink.urlHost(host)}:${hub.port}/v1/ws`),
            hub.fingerprint, seen);
        message.get_request_headers().append('Authorization', `Bearer ${token}`);
        this._cancellable = new Gio.Cancellable();
        this._session.websocket_connect_async(message, null, null, GLib.PRIORITY_DEFAULT, this._cancellable,
            (session, result) => {
                if (this._destroyed)
                    return;
                let connection;
                try {
                    connection = session.websocket_connect_finish(result);
                } catch {
                    this._setStatus(message.get_status() === 401 ? 'removed' : 'connecting');
                    this._later();
                    return;
                }
                if (!HubLink.pinned(message, hub.fingerprint, seen)) {
                    connection.close(Soup.WebsocketCloseCode.POLICY_VIOLATION, null);
                    this._later();
                    return;
                }
                this._host = host;
                this._opened(connection);
            });
    }

    _opened(connection) {
        this._connection = connection;
        connection.max_incoming_payload_size = 16 * 1024 * 1024;
        connection.connect('message', (_c, type, bytes) => {
            if (type !== Soup.WebsocketDataType.TEXT)
                return;
            try {
                this._received(JSON.parse(new TextDecoder().decode(bytes.toArray())));
            } catch (e) {
                console.warn(`Ondaero tasks: ${e.message}`);
            }
        });
        connection.connect('closed', () => {
            if (this._connection !== connection)
                return;
            this._connection = null;
            this._setStatus('connecting');
            this._later();
        });
    }

    _send(message) {
        // Offline, a task's change waits in `unsent` (sent again with the next welcome); the rest needs the line.
        if (!this._connection || !this.online)
            return;
        try {
            this._connection.send_text(JSON.stringify(message));
        } catch (e) {
            console.warn(`Ondaero tasks: send: ${e.message}`);
        }
    }

    _received(message) {
        const state = this.state;
        switch (message.t) {
        case 'welcome':
            state.offset = (message.server_ms ?? Date.now()) - Date.now();
            Rules.heardWelcome(state, message);
            this._setStatus('online');
            for (const out of Rules.unsentMessages(state))
                this._send(out);
            break;
        case 'task':
            if (message.op === 'delete')
                Rules.heardDelete(state, message.id, message.updated_ms ?? 0);
            else if (message.task?.id)
                Rules.heardPut(state, message.task);
            break;
        case 'list':
            if (message.op === 'put' && message.list?.id)
                Rules.heardList(state, message.list);
            break;
        case 'space':
            if (message.op === 'put' && message.space?.id)
                Rules.heardSpace(state, message.space);
            break;
        case 'member':
            if (message.op === 'put' && message.member)
                Rules.heardMember(state, message.member);
            else if (message.op === 'delete')
                Rules.heardLeave(state, message.space_id, message.person_id);
            break;
        case 'comment':
            if (message.op === 'put' && message.comment?.task_id)
                Rules.heardComment(state, message.comment);
            else if (message.op === 'delete')
                Rules.heardUncomment(state, message.id, message.task_id);
            this._onChange?.(`comments:${message.comment?.task_id ?? message.task_id ?? ''}`);
            return;
        case 'comments':
            if (message.task_id) {
                state.comments[message.task_id] = (message.items ?? []).slice()
                    .sort((a, b) => a.created_ms - b.created_ms);
                this._onChange?.(`comments:${message.task_id}`);
            }
            return;
        default:
            return;
        }
        this._changed('state');
    }

    _changed(what) {
        if (!this._saveSource) {
            this._saveSource = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => {
                this._saveSource = 0;
                this._saveNow();
                return GLib.SOURCE_REMOVE;
            });
        }
        this._onChange?.(what);
    }

    _saveNow() {
        const {comments: _thread, online: _o, ...kept} = this.state;
        HubLink.writeConfig(CACHE, JSON.stringify(kept));
    }
}
