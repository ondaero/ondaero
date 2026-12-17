// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian

// Text set on a widget, translated as it is set: the widget's construction, its property and its setter go through
// `tr` (ruRules.js). Used by GNOME Shell's side (ru.js) and by the settings window (prefs.js); undone by `undoAll`.

import GLib from 'gi://GLib';

import {tr} from './ruRules.js';

/** Whether Ondaero speaks Russian: as Settings' Language (`choice`) says, else as ISLE_LANG or the session does. */
export function wanted(choice = 'system') {
    if (choice === 'english')
        return false;
    if (choice === 'russian')
        return true;
    const forced = GLib.getenv('ISLE_LANG');
    if (forced)
        return forced.toLowerCase() === 'ru';
    return GLib.get_language_names().some(name => /^ru(_|$|\.)/i.test(name));
}

const undo = [];

export function patched() {
    return undo.length > 0;
}

function setOwn(proto, key, own) {
    if (own)
        Object.defineProperty(proto, key, own);
    else
        delete proto[key];
}

function patchProperty(proto, prop) {
    // GJS adds a GObject property to the prototype when it is first looked up.
    void (prop in proto);
    let owner = proto;
    let descriptor;
    while (owner && !(descriptor = Object.getOwnPropertyDescriptor(owner, prop)))
        owner = Object.getPrototypeOf(owner);
    if (!descriptor?.set)
        return;
    const own = Object.getOwnPropertyDescriptor(proto, prop);
    Object.defineProperty(proto, prop, {
        configurable: true,
        enumerable: descriptor.enumerable,
        get: descriptor.get,
        set(value) {
            descriptor.set.call(this, tr(value));
        },
    });
    undo.push(() => setOwn(proto, prop, own));
}

function patchMethod(proto, method) {
    const original = proto[method];
    if (typeof original !== 'function')
        return;
    const own = Object.getOwnPropertyDescriptor(proto, method);
    proto[method] = function (value, ...rest) {
        return original.call(this, tr(value), ...rest);
    };
    undo.push(() => setOwn(proto, method, own));
}

function patchInit(proto, props) {
    const original = proto._init;
    const own = Object.getOwnPropertyDescriptor(proto, '_init');
    proto._init = function (params, ...rest) {
        if (params && typeof params === 'object' && props.some(prop => typeof params[prop] === 'string')) {
            params = {...params};
            for (const prop of props) {
                if (typeof params[prop] === 'string')
                    params[prop] = tr(params[prop]);
            }
        }
        return original.call(this, params, ...rest);
    };
    undo.push(() => setOwn(proto, '_init', own));
}

/** `klass`'s text `props` translated, as given at construction, set, or through `set_<prop>`. */
export function patchClass(klass, props) {
    if (!klass?.prototype)
        return;
    const proto = klass.prototype;
    const names = props.flatMap(prop => [prop, prop.replace(/_(\w)/g, (_m, c) => c.toUpperCase())]);
    patchInit(proto, [...new Set(names)]);
    for (const prop of props) {
        patchProperty(proto, prop);
        patchMethod(proto, `set_${prop}`);
    }
}

export function undoAll() {
    while (undo.length)
        undo.pop()();
}
