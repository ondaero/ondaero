// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian

// Devices the Isle hub tells of (phoneHub.js): the phone's battery and other computers' (`/device`), for the
// Devices page beside the Bluetooth ones. Each is forgotten once not heard from for a while.

import GLib from 'gi://GLib';

/** The phone tells its level only as it changes: kept for hours. A computer tells every 2 minutes. */
const PHONE_STALE_SECONDS = 3 * 60 * 60;
const COMPUTER_STALE_SECONDS = 10 * 60;

const devices = new Map();
const watchers = new Set();

function now() {
    return GLib.get_monotonic_time() / 1e6;
}

function changed() {
    for (const watcher of watchers)
        watcher();
}

/** A device heard of: `{id, name, icon, battery, charging}`. */
export function heard(device) {
    const before = devices.get(device.id);
    devices.set(device.id, {...device, at: now()});
    if (!before || before.battery !== device.battery || before.charging !== device.charging || before.name !== device.name)
        changed();
}

/** The devices still heard from, as the Devices page shows them. */
export function list() {
    const time = now();
    return [...devices.values()]
        .filter(device => time - device.at < (device.icon === 'phone' ? PHONE_STALE_SECONDS : COMPUTER_STALE_SECONDS))
        .map(device => ({
            path: `hub:${device.id}`,
            name: device.charging ? `${device.name} ⚡` : device.name,
            icon: device.icon,
            battery: device.battery,
        }));
}

/** `watcher` called as the list changes; returns what stops it. */
export function watch(watcher) {
    watchers.add(watcher);
    return () => watchers.delete(watcher);
}

export function clear() {
    devices.clear();
    changed();
}
