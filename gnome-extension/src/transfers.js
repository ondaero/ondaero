// SPDX-License-Identifier: GPL-3.0-or-later

/* Files sent to and received from the other devices: each one's way, its progress while it goes, and the last ones
 * kept in transfers.json for the Shelf's Transfers tab. As the Windows app's transfers.rs. */

import {readConfig, writeConfig} from './hubLink.js';

/** How many finished transfers are kept. */
export const KEPT = 30;
const FILE = 'transfers.json';

let list = null;
const listeners = new Set();
let next = Date.now();

function load() {
    if (list)
        return list;
    try {
        list = JSON.parse(readConfig(FILE) || '[]');
    } catch {
        list = [];
    }
    if (!Array.isArray(list))
        list = [];
    // One still going when the shell stopped did not finish.
    for (const transfer of list) {
        if (transfer.state === 'going')
            transfer.state = 'failed';
    }
    list = list.slice(0, KEPT);
    return list;
}

function save() {
    writeConfig(FILE, JSON.stringify(load().map(({rate: _rate, ...kept}) => kept), null, 1));
}

/** The transfers, the newest first. */
export function transfers() {
    return load();
}

/** `callback()` after every change; a function that stops it. */
export function watch(callback) {
    listeners.add(callback);
    return () => listeners.delete(callback);
}

function changed() {
    for (const callback of listeners) {
        try {
            callback();
        } catch (e) {
            console.warn(`Ondaero: transfers listener: ${e.message}`);
        }
    }
}

/** A new transfer ({way: 'out'|'in', name, peer, size}); it goes. */
export function start({way, name, peer, size = 0}) {
    const transfer = {key: next++, way, name, peer, size, done: 0, state: 'going', path: '',
        at: Math.floor(Date.now() / 1000), rate: 0, started: Date.now()};
    load().unshift(transfer);
    list = list.slice(0, KEPT);
    changed();
    return transfer;
}

/** `transfer` has `done` of `size` bytes now. */
export function progress(transfer, done, size = transfer.size) {
    transfer.done = done;
    transfer.size = Math.max(size, done);
    const seconds = (Date.now() - transfer.started) / 1000;
    transfer.rate = seconds > 0.3 ? done / seconds : 0;
    changed();
}

/** `transfer` ended: `ok`, and where a received file was saved. */
export function finish(transfer, ok, path = '') {
    transfer.state = ok ? 'done' : 'failed';
    if (ok)
        transfer.done = transfer.size;
    transfer.path = path;
    transfer.rate = 0;
    save();
    changed();
}

/** Only those still going stay. */
export function clear() {
    list = load().filter(transfer => transfer.state === 'going');
    save();
    changed();
}

/** How far it is, 0 to 1. */
export function fraction(transfer) {
    if (transfer.state === 'done')
        return 1;
    return transfer.size > 0 ? Math.min(1, Math.max(0, transfer.done / transfer.size)) : 0;
}

export function percent(transfer) {
    return `${Math.floor(fraction(transfer) * 100)}%`;
}

/** A size as people read it: "512 B", "3.4 KB", "12 MB", "1.2 GB". */
export function sizeText(bytes) {
    if (bytes < 1000)
        return `${Math.round(bytes)} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let value = bytes / 1000;
    let unit = 0;
    while (value >= 1000 && unit < units.length - 1) {
        value /= 1000;
        unit++;
    }
    return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

/** "3.4 MB of 12 MB · 2.1 MB/s", while it goes. */
export function progressText(transfer) {
    let text = `${sizeText(transfer.done)} of ${sizeText(transfer.size)}`;
    if (transfer.rate >= 1)
        text += ` · ${sizeText(transfer.rate)}/s`;
    return text;
}

/** When it started: its time today, else how many days ago and the time. */
export function timeText(at, now = Date.now() / 1000) {
    const date = new Date(at * 1000);
    const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    const ago = now - at;
    return ago < 20 * 3600 ? time : `${Math.max(1, Math.floor(ago / 86400))}d · ${time}`;
}
