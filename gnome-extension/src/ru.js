// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian

// Isle in Russian in GNOME Shell: text set on its labels, buttons and entries' hints goes through ruRules.js while
// the session speaks Russian. Only lines Isle has a translation for change; GNOME's own are Russian already.

import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {patchClass, patched, undoAll, wanted} from './ruPatch.js';

export function on(choice = 'system') {
    if (patched() || !wanted(choice))
        return;
    patchClass(St.Label, ['text']);
    patchClass(Clutter.Text, ['text']);
    patchClass(St.Button, ['label']);
    patchClass(St.Entry, ['hint_text']);
}

export function off() {
    undoAll();
}
