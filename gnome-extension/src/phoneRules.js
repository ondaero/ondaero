// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian

// What a line from the Isle hub (hub/isle_hub) tells, and the alert it makes; no GNOME here, so tests run in Node.

/** "http://100.64.0.10:47800/" → ["100.64.0.10", 47800]. */
export function hubAddresses(text) {
    return text.split('\n')
        .map(line => line.trim())
        .filter(line => line && !line.startsWith('#'))
        .map(line => line.replace(/^https?:\/\//, '').split('/')[0])
        .map(hostPort => {
            const at = hostPort.lastIndexOf(':');
            return at > 0 ? [hostPort.slice(0, at), Number(hostPort.slice(at + 1)) || 47800] : [hostPort, 47800];
        });
}

/** MacroDroid's magic text left as it was where it has no value ("[notification]", "{call_name}"): nothing. */
function said(value) {
    const text = (value ?? '').trim();
    if ((text.startsWith('[') && text.endsWith(']')) || (text.startsWith('{') && text.endsWith('}')) || text === 'null')
        return '';
    return text;
}

/** A hub line ("/note?app=…&title=…") as {path, values}, or null. */
export function parseLine(line) {
    if (!line.startsWith('/'))
        return null;
    const [path, query = ''] = line.trim().split('?', 2);
    const values = {};
    for (const pair of query.split('&')) {
        const at = pair.indexOf('=');
        if (at < 0)
            continue;
        try {
            values[decodeURIComponent(pair.slice(0, at))] = said(decodeURIComponent(pair.slice(at + 1).replace(/\+/g, ' ')));
        } catch {
            // A broken escape: that value left out.
        }
    }
    return {path, values};
}

/** A MacroDroid trigger's name as missed, ring or end. */
export function callState(state) {
    const text = (state ?? '').toLowerCase();
    if (['пропущ', 'missed'].some(word => text.includes(word)))
        return 'missed';
    if (['ring', 'incoming', 'входящ', 'вхідн'].some(word => text.includes(word)))
        return 'ring';
    return 'end';
}

/** "Входящий видеозвонок", "Incoming voice call": a messenger's call, told as a notification. */
export function ringing(text) {
    const lower = (text ?? '').toLowerCase();
    return ['входящ', 'incoming', 'вхідн'].some(word => lower.includes(word)) &&
        ['звон', 'call', 'дзвін'].some(word => lower.includes(word));
}

/** The alert for a hub line, and whether it ends a call shown (`{end: true}`); null for nothing to show. */
export function alertFor({path, values}) {
    if (path === '/note') {
        const app = values.app || 'Телефон';
        const title = values.title || app;
        const text = values.text && values.text !== title ? values.text : '';
        if (ringing(`${title} ${text}`))
            return callAlert(app, values.title || text);
        return {
            key: 'phone-note',
            icon: 'isle-smartphone-symbolic',
            motion: 'bounce',
            title,
            subtitle: text ? `${app} · ${text}` : app,
            tone: 'neutral',
            duration: 6000,
        };
    }
    if (path === '/call') {
        const who = values.name || values.number || 'Неизвестный номер';
        const state = callState(values.state);
        if (state === 'ring')
            return callAlert(values.app || 'Телефон', who);
        if (state === 'missed') {
            return {
                key: 'phone-missed',
                icon: 'isle-phone-symbolic',
                title: who,
                subtitle: 'Пропущенный звонок',
                tone: 'bad',
                duration: 8000,
            };
        }
        return {end: true};
    }
    return null;
}

function callAlert(app, who) {
    return {
        key: 'phone-call',
        icon: app === 'Телефон' ? 'isle-phone-symbolic' : 'isle-video-symbolic',
        motion: 'bounce',
        title: who || app,
        subtitle: `Входящий звонок · ${app}`,
        tone: 'good',
        priority: 'instant',
        duration: 45000,
    };
}

/** The Devices page's entry for a hub line: the phone's battery, or another computer's (`/device`, this one's own
 * left out: `host` is this computer's name); null for anything else. */
export function deviceFor({path, values}, host = '') {
    const level = Number.parseInt(values.level, 10);
    if (!Number.isInteger(level) || level < 0 || level > 100)
        return null;
    if (path === '/battery')
        return {id: 'phone', name: 'Телефон', icon: 'phone', battery: level, charging: false};
    if (path === '/device' && values.id) {
        const own = host.replace(/[^A-Za-z0-9-]/g, '').split('.')[0].toLowerCase();
        if (values.id.toLowerCase() === own)
            return null;
        const charging = ['1', 'true', 'yes'].includes(values.charging);
        return {id: values.id, name: values.name || values.id, icon: 'computer', battery: level, charging};
    }
    return null;
}
