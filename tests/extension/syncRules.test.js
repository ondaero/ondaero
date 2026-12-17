// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {localId, newId, remoteNowPlaying, remoteOnShow, shownNowPlaying, taskActions, taskChanges, timerActions,
    timerKey, timerMessage} from '../../gnome-extension/src/syncRules.js';

const config = {focus_minutes: 25, short_break_minutes: 5, long_break_minutes: 15, sessions_before_long_break: 4,
    auto_start_breaks: true, auto_start_focus: false};

test('the timer here follows the server', () => {
    const idle = {phase: 'idle', running: false};
    assert.deepEqual(timerActions(idle, config, {phase: 'focus', running: true, config}), [['StartPhase', 'focus']]);
    assert.deepEqual(timerActions(idle, config, {phase: 'short_break', running: false, config}),
        [['StartPhase', 'short_break'], ['Pause']]);
    assert.deepEqual(timerActions({phase: 'focus', running: true}, config, {phase: 'focus', running: false, config}),
        [['Pause']]);
    assert.deepEqual(timerActions({phase: 'focus', running: true}, config, {phase: 'idle', config}), [['Stop']]);
    const longer = {...config, focus_minutes: 50};
    assert.equal(timerActions(idle, config, {phase: 'idle', config: longer})[0][0], 'SetConfig');
    assert.deepEqual(timerActions(idle, config, {phase: 'idle', config}), []);
    assert.equal(timerKey({phase: 'focus', running: true, ends_at_ms: 1}, config),
        timerKey({phase: 'focus', running: true, ends_at_ms: 2}, {...config}));
    const sent = timerMessage({phase: 'focus', running: true, ends_at_ms: 5, today_sessions: 3}, config);
    assert.equal(sent.action, 'set');
    assert.equal(sent.args.ends_at_ms, 5);
    assert.equal(sent.args.today_sessions, undefined);
    assert.equal(sent.args.config.focus_minutes, 25);
});

test('tasks are shared both ways', () => {
    const book = {shared: {}, known: {}};
    let n = 0;
    const make = () => `id-${++n}`;
    const items = [{id: 1, title: 'Milk', done: false}];
    const out = taskChanges(items, book, 10, make);
    assert.equal(out.length, 1);
    assert.equal(out[0].task.id, 'id-1');
    assert.deepEqual(taskChanges(items, book, 11, make), []);
    // Another device's comes, and Milk was deleted there.
    const actions = taskActions(items, book, [{id: 'x', title: 'Bread', done: true}], true);
    assert.deepEqual(actions, [['Add', 'Bread', 'x', true], ['Remove', 1]]);
    // isled did so: the new one mapped; nothing to tell back.
    book.shared[2] = 'x';
    const now = [{id: 2, title: 'Bread', done: true}];
    assert.deepEqual(taskChanges(now, book, 12, make), []);
    assert.equal(localId(book, 'x'), 2);
    assert.deepEqual(taskActions(now, book, [{id: 'x', title: 'Rye', done: false}], false),
        [['Rename', 2, 'Rye'], ['SetDone', 2, false]]);
    // Deleted here: deleted there.
    const gone = taskChanges([], book, 13, make);
    assert.deepEqual(gone, [{t: 'task', op: 'delete', id: 'x', updated_ms: 13}]);
    assert.match(newId(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('the song shown is the one playing', () => {
    const media = {
        phone: {title: 'A', playing: true, at_ms: 1},
        pc: {title: 'B', playing: false, at_ms: 9},
        me: {title: 'C', playing: true, at_ms: 10},
    };
    const [device, data] = remoteOnShow(media, 'me');
    assert.equal(device, 'phone');
    const remote = remoteNowPlaying(device, {...data, artist: 'X', position_ms: 1000}, 'S23', 100, 0);
    assert.equal(remote.artist, 'X · на S23');
    assert.equal(remote.status, 'Playing');
    const paused = {available: true, title: 'Here', status: 'Paused'};
    assert.equal(shownNowPlaying(paused, remote), remote);
    assert.equal(shownNowPlaying({...paused, status: 'Playing'}, remote).title, 'Here');
    assert.equal(shownNowPlaying(paused, {...remote, status: 'Paused'}), paused);
    assert.equal(shownNowPlaying(null, null), null);
});

test('links, file names and quiet focus', async () => {
    const {isLink, fileName, focusQuiet} = await import('../../gnome-extension/src/syncRules.js');
    assert.equal(isLink('https://example.com/a'), true);
    assert.equal(isLink('see https://example.com'), false);
    assert.equal(fileName('a/b.txt'), 'a_b.txt');
    assert.equal(fileName('..'), 'file');
    assert.equal(focusQuiet({phase: 'focus', running: true}, {}), true);
    assert.equal(focusQuiet({phase: 'focus', running: true}, {focus_quiet: false}), false);
    assert.equal(focusQuiet({phase: 'short_break', running: true}, {}), false);
});
