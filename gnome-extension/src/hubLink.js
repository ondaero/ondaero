// SPDX-License-Identifier: GPL-3.0-or-later

// Ondaero Hub, protocol 2 (docs/protocol.md in ondaero-hub): the hub makes its own TLS certificate and this computer
// pins its SHA-256 rather than asking a certificate authority. Here: which hub this computer is with (hub.json), its
// requests over pinned TLS, finding a hub on the network, joining one with an invite code, inviting another device,
// and taking one off. Shared by the island (sync.js) and Settings (prefs.js): nothing of GNOME Shell's.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';

export const CONFIG_DIR = GLib.build_filenamev([GLib.get_user_config_dir(), 'isle']);
export const TLS_PORT = 47801;
export const DISCOVERY_PORT = 47802;

export function readConfig(name) {
    try {
        const [ok, bytes] = GLib.file_get_contents(GLib.build_filenamev([CONFIG_DIR, name]));
        return ok ? new TextDecoder().decode(bytes) : '';
    } catch {
        return '';
    }
}

export function writeConfig(name, text) {
    try {
        GLib.mkdir_with_parents(CONFIG_DIR, 0o700);
        // Tokens among them: for this user's eyes only.
        GLib.file_set_contents_full(GLib.build_filenamev([CONFIG_DIR, name]), new TextEncoder().encode(text),
            GLib.FileSetContentsFlags.CONSISTENT, 0o600);
    } catch (e) {
        console.warn(`Ondaero: ${name} not saved: ${e.message}`);
    }
}

function removeConfig(name) {
    GLib.unlink(GLib.build_filenamev([CONFIG_DIR, name]));
}

/** "http://10.0.0.5:47800/x", "[fd00::1]:80", "hub.lan" → the host alone. */
export function hostOf(line) {
    let rest = (line ?? '').trim().replace(/^[a-z]+:\/\//i, '').split(/[/?]/)[0];
    if (!rest)
        return '';
    if (rest.startsWith('['))
        return rest.slice(1).split(']')[0];
    if ((rest.match(/:/g) ?? []).length === 1)
        rest = rest.split(':')[0];
    return rest;
}

/** A host as a URL has it (an IPv6 address in brackets). */
export function urlHost(host) {
    return host.includes(':') ? `[${host}]` : host;
}

/**
 * The hub this computer is with: {hosts, port, fingerprint, name, role}. Moving from the first version, the hosts of
 * hub.txt with no pin yet. Null with neither.
 */
export function loadHub() {
    try {
        const hub = JSON.parse(readConfig('hub.json'));
        if (Array.isArray(hub?.hosts) && hub.hosts.length > 0)
            return {port: TLS_PORT, fingerprint: '', name: '', role: '', ...hub};
    } catch {}
    const hosts = [...new Set(readConfig('hub.txt').split('\n')
        .filter(line => line.trim() && !line.trim().startsWith('#'))
        .map(hostOf)
        .filter(Boolean))];
    return hosts.length > 0 ? {hosts, port: TLS_PORT, fingerprint: '', name: '', role: ''} : null;
}

/**
 * Kept in hub.json. The first version's hub.txt stays: the phone's notifications and calls still come by its line
 * (phoneHub.js) until they move to protocol 2.
 */
export function saveHub(hub) {
    writeConfig('hub.json', JSON.stringify(hub, null, 2));
}

/** Out of this computer: its token and its hub. It joins again with a new code. */
export function forgetHub() {
    for (const name of ['hub.json', 'hub.txt', 'sync-token.txt', 'device-id.txt'])
        removeConfig(name);
}

export function token() {
    return readConfig('sync-token.txt').trim();
}

/** A session whose every certificate comes to `pin` (no certificate authority is asked: the hub has none). */
export function session(timeout = 10) {
    const made = new Soup.Session({timeout});
    made.set_tls_database(null);
    return made;
}

/** SHA-256 of a certificate's DER, as the hub names it. */
export function fingerprintOf(certificate) {
    const der = certificate.certificate;
    return GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA256, new GLib.Bytes(der));
}

/**
 * `message` goes through only to the hub whose fingerprint is `expected` (with none, only while joining or moving
 * over, any; `seen.fingerprint` says which it was).
 */
export function pin(message, expected, seen = {}) {
    message.connect('accept-certificate', (_message, certificate) => {
        seen.fingerprint = fingerprintOf(certificate);
        return !expected || seen.fingerprint === expected;
    });
    return message;
}

/**
 * Whether what answered `message` showed the certificate `expected` (and `seen.fingerprint`, which it was). Asked
 * again after the answer: a resumed TLS session skips 'accept-certificate'.
 */
export function pinned(message, expected, seen = {}) {
    const peer = message.get_tls_peer_certificate();
    if (!peer)
        return false;
    seen.fingerprint = fingerprintOf(peer);
    return !expected || seen.fingerprint === expected;
}

/** One request to the hub at `host`: {status, json} (json null if the body is not JSON). */
export function request(soup, host, port, expected, method, path, {auth = '', body = null, seen = {}} = {}) {
    const message = pin(Soup.Message.new(method, `https://${urlHost(host)}:${port}${path}`), expected, seen);
    if (auth)
        message.get_request_headers().append('Authorization', `Bearer ${auth}`);
    if (body !== null) {
        message.set_request_body_from_bytes('application/json',
            new GLib.Bytes(new TextEncoder().encode(JSON.stringify(body))));
    }
    return new Promise(resolve => {
        soup.send_and_read_async(message, GLib.PRIORITY_DEFAULT, null, (_soup, result) => {
            let bytes;
            try {
                bytes = soup.send_and_read_finish(result);
            } catch {
                resolve({status: 0, json: null});
                return;
            }
            if (!pinned(message, expected, seen)) {
                resolve({status: 0, json: null});
                return;
            }
            let json = null;
            try {
                json = JSON.parse(new TextDecoder().decode(bytes.toArray()));
            } catch {}
            resolve({status: message.get_status(), json});
        });
    });
}

/** An invite code as typed or scanned: letters and digits, upper case. */
export function normal(code) {
    return (code ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

/** "ABCDEFGHJKLM" → "ABCD-EFGH-JKLM", as the hub shows it. */
export function shown(code) {
    return normal(code).match(/.{1,4}/g)?.join('-') ?? '';
}

/** What proves this computer holds the invite `code`, bound to the certificate it saw (the code never travels). */
export function proof(code, fingerprint) {
    return GLib.compute_hmac_for_string(GLib.ChecksumType.SHA256, new TextEncoder().encode(normal(code)),
        `ondaero-join:${fingerprint}`, -1);
}

/**
 * Where to ask for hubs: 255.255.255.255 and each network's own broadcast address (with a VPN beside the Wi-Fi,
 * Linux sends the first out of one of them only).
 */
function broadcastAddresses() {
    const targets = new Set(['255.255.255.255']);
    try {
        const [ok, out] = GLib.spawn_command_line_sync('ip -o -4 addr show');
        if (ok) {
            for (const match of new TextDecoder().decode(out).matchAll(/ brd (\d+\.\d+\.\d+\.\d+)/g))
                targets.add(match[1]);
        }
    } catch {}
    return [...targets];
}

/** The hubs answering on this network within `waitMs`: [{host, name, port, fingerprint, setup}]. */
export function discover(waitMs = 2000) {
    return new Promise(resolve => {
        const found = new Map();
        let socket;
        try {
            socket = Gio.Socket.new(Gio.SocketFamily.IPV4, Gio.SocketType.DATAGRAM, Gio.SocketProtocol.UDP);
            socket.set_broadcast(true);
            socket.bind(Gio.InetSocketAddress.new_from_string('0.0.0.0', 0), false);
            socket.set_blocking(false);
            const ask = new TextEncoder().encode('ONDAERO?');
            for (const target of broadcastAddresses()) {
                try {
                    socket.send_to(Gio.InetSocketAddress.new_from_string(target, DISCOVERY_PORT), ask, null);
                } catch {}
            }
        } catch {
            resolve([]);
            return;
        }
        const until = GLib.get_monotonic_time() + waitMs * 1000;
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
            for (;;) {
                let from, bytes;
                try {
                    [bytes, from] = socket.receive_bytes_from(2048, 0, null);
                } catch {
                    break;
                }
                try {
                    const said = JSON.parse(new TextDecoder().decode(bytes.toArray()));
                    const host = from.get_address().to_string();
                    if (said?.ondaero === 1 && said.fingerprint && !found.has(said.fingerprint))
                        found.set(said.fingerprint, {host, ...said});
                } catch {}
            }
            if (GLib.get_monotonic_time() < until)
                return GLib.SOURCE_CONTINUE;
            socket.close();
            resolve([...found.values()]);
            return GLib.SOURCE_REMOVE;
        });
    });
}

/** What went wrong joining, in words for Settings. */
export const PROBLEMS = {
    notFound: 'No Ondaero Hub answered on this network',
    notReached: 'The hub did not answer at that address',
    wrongCode: 'That code is wrong or has expired',
    tooManyTries: 'Too many wrong codes: wait a few minutes',
    denied: 'The other device said no',
    expired: 'Nobody answered in time',
};

/**
 * This computer joins the hub at `address` (or one found on the network) with an invite `code`; `onCheck` is told
 * the number to compare with the device that answers. Kept in hub.json and sync-token.txt once let in. Resolves to
 * the hub, or throws an Error whose message is one of PROBLEMS' keys.
 */
export async function join(code, address, onCheck, name = GLib.get_host_name()) {
    let hosts;
    if (address?.trim()) {
        hosts = [hostOf(address)];
    } else {
        hosts = (await discover()).map(found => found.host);
        if (hosts.length === 0)
            throw new Error('notFound');
    }
    let last = 'notReached';
    for (const host of hosts) {
        try {
            return await joinAt(code, host, TLS_PORT, onCheck, name);
        } catch (e) {
            if (e.message !== 'notReached')
                last = e.message;
        }
    }
    throw new Error(last);
}

async function joinAt(code, host, port, onCheck, name) {
    const soup = session(40);
    // The certificate seen first: the proof binds the code to it, so a hub in between learns nothing usable.
    const seen = {};
    const info = await request(soup, host, port, '', 'GET', '/v1/info', {seen});
    const fingerprint = seen.fingerprint;
    if (info.status !== 200 || !fingerprint || info.json?.fingerprint !== fingerprint)
        throw new Error('notReached');
    const asked = await request(soup, host, port, fingerprint, 'POST', '/v1/join', {body: {
        proof: proof(code, fingerprint), name, kind: 'gnome', platform: platform(), app_version: appVersion(),
    }});
    if (asked.status === 403)
        throw new Error('wrongCode');
    if (asked.status === 429)
        throw new Error('tooManyTries');
    if (asked.status !== 200 || !asked.json?.join)
        throw new Error('notReached');
    if (asked.json.status !== 'approved')
        onCheck?.(asked.json.check ?? '');
    const until = Date.now() + (asked.json.expires_in ?? 300) * 1000;
    while (Date.now() < until) {
        const answer = await request(soup, host, port, fingerprint, 'GET', `/v1/joins/${asked.json.join}?wait=25`);
        if (answer.status === 200 && answer.json?.status === 'approved' && answer.json.token) {
            const hub = {hosts: [host], port, fingerprint, name: answer.json.server?.name ?? 'Ondaero Hub',
                role: answer.json.device?.role ?? 'member'};
            writeConfig('sync-token.txt', answer.json.token);
            saveHub(hub);
            return hub;
        }
        if (answer.status === 200 && answer.json?.status === 'denied')
            throw new Error('denied');
        if (answer.status === 404 || answer.status === 410)
            throw new Error('expired');
        if (answer.status !== 200)
            await new Promise(resolve => {
                GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 2, () => {
                    resolve();
                    return GLib.SOURCE_REMOVE;
                });
            });
    }
    throw new Error('expired');
}

/** Each of the hub's hosts in turn until one answers: the first answer. */
async function atHub(hub, work) {
    for (const host of hub.hosts) {
        const answer = await work(host);
        if (answer.status !== 0)
            return answer;
    }
    return {status: 0, json: null};
}

/** A fresh invite code (an owner's alone): {code, link, seconds}, or null. */
export async function invite(role = 'owner') {
    const hub = loadHub();
    if (!hub?.fingerprint)
        return null;
    const soup = session();
    let made = null;
    const answer = await atHub(hub, async host => {
        const said = await request(soup, host, hub.port, hub.fingerprint, 'POST', '/v1/invites',
            {auth: token(), body: {role}});
        if (said.status === 200 && said.json?.code) {
            const link = `ondaero://join?v=2&c=${normal(said.json.code)}&fp=${hub.fingerprint}` +
                `&a=${encodeURIComponent(host)}&p=${hub.port}&n=${encodeURIComponent(hub.name)}`;
            made = {code: said.json.code, link, seconds: said.json.expires_in ?? 600};
        }
        return said;
    });
    return answer.status === 200 ? made : null;
}

/** The hub's devices: [{id, name, kind, role, online, platform}], or null if it was not reached. */
export async function devices() {
    const hub = loadHub();
    if (!hub?.fingerprint)
        return null;
    const answer = await atHub(hub, host => request(session(), host, hub.port, hub.fingerprint, 'GET', '/v1/devices',
        {auth: token()}));
    return answer.status === 200 ? answer.json?.devices ?? [] : null;
}

/** The device `id` taken off the hub (this computer's own id: it leaves); whether the hub said so. */
export async function remove(id) {
    const hub = loadHub();
    if (!hub?.fingerprint)
        return false;
    const answer = await atHub(hub, host => request(session(), host, hub.port, hub.fingerprint, 'DELETE',
        `/v1/devices/${id}`, {auth: token()}));
    return answer.status === 200 || answer.status === 404;
}

/** An owner says yes or no to a device that asks to join. */
export async function answerJoin(id, allow) {
    const hub = loadHub();
    if (!hub?.fingerprint)
        return false;
    const answer = await atHub(hub, host => request(session(), host, hub.port, hub.fingerprint, 'POST',
        `/v1/joins/${id}`, {auth: token(), body: {allow}}));
    return answer.status === 200;
}

/** "GNOME 51.1 on Fedora Linux 43", for the hub's list of devices. */
export function platform() {
    let system = 'Linux';
    try {
        const [ok, bytes] = GLib.file_get_contents('/etc/os-release');
        const name = ok ? new TextDecoder().decode(bytes).match(/^PRETTY_NAME="?([^"\n]+)"?/m)?.[1] : null;
        if (name)
            system = name;
    } catch {}
    return `GNOME on ${system}`.slice(0, 60);
}

let version = '';

/** The extension's version (metadata.json's version-name), once known. */
export function setAppVersion(value) {
    version = String(value ?? '');
}

export function appVersion() {
    return version;
}
