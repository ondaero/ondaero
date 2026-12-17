// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import {test} from 'node:test';

import * as R from '../../gnome-extension/src/taskRules.js';

/** A hub as far as tasks go: the newer put wins, a key left out keeps its value, every device hears it back. */
class FakeHub {
    constructor() {
        this.tasks = {};
        this.devices = [];
        this.viewers = new Set();
    }

    join(state) {
        const device = {state, online: true};
        this.devices.push(device);
        return device;
    }

    welcome(device) {
        R.heardWelcome(device.state, {me: {person_id: 'p1'}, spaces: [{id: 's1', name: 'Personal', role: 'owner'}],
            members: [], lists: [{id: 'l1', space_id: 's1', name: 'Tasks', position: 0, default: true}],
            tasks: Object.values(this.tasks)});
        for (const message of R.unsentMessages(device.state))
            this.take(device, message);
    }

    take(from, message) {
        if (!from.online || this.viewers.has(from))
            return;
        const old = this.tasks[message.task?.id ?? message.id];
        if (message.op === 'delete') {
            if (old && old.updated_ms > message.updated_ms)
                return;
            delete this.tasks[message.id];
        } else {
            if (old && old.updated_ms > message.task.updated_ms)
                return;
            this.tasks[message.task.id] = {...old, ...message.task, attachments: old?.attachments ?? []};
        }
        for (const device of this.devices.filter(d => d.online)) {
            if (message.op === 'delete')
                R.heardDelete(device.state, message.id, message.updated_ms);
            else
                R.heardPut(device.state, this.tasks[message.task.id]);
        }
    }
}

const task = (id, more = {}) => ({id, title: id, done: false, list_id: 'l1', ...more});

test('a change here reaches the other device with every field, and the echo settles it', () => {
    const hub = new FakeHub();
    const a = hub.join(R.emptyState());
    const b = hub.join(R.emptyState());
    hub.welcome(a);
    hub.welcome(b);
    hub.take(a, R.changeHere(a.state, task('t1', {pinned: true, tags: ['home'], plan_day: '2026-12-17',
        due_date: '2026-12-18', due_time: '10:00', remind_at_ms: 5, remind_repeat: 'weekly',
        subtasks: [{id: 's', title: 'step', done: false, position: 0}], assignee_ids: ['p1']}), 1000));
    const there = b.state.tasks.t1;
    assert.equal(there.pinned, true);
    assert.deepEqual(there.tags, ['home']);
    assert.equal(there.due_date, '2026-12-18');
    assert.equal(there.remind_repeat, 'weekly');
    assert.equal(there.subtasks[0].title, 'step');
    assert.deepEqual(a.state.unsent, {});
});

test('offline changes wait, then win over older ones and lose to newer ones', () => {
    const hub = new FakeHub();
    const a = hub.join(R.emptyState());
    const b = hub.join(R.emptyState());
    hub.welcome(a);
    hub.welcome(b);
    hub.take(a, R.changeHere(a.state, task('t1'), 1000));
    hub.take(a, R.changeHere(a.state, task('t2'), 1000));
    a.online = false;
    R.changeHere(a.state, {...a.state.tasks.t1, done: true}, 2000);
    R.changeHere(a.state, {...a.state.tasks.t2, title: 'mine'}, 2000);
    hub.take(b, R.changeHere(b.state, {...b.state.tasks.t2, title: 'theirs'}, 3000));
    R.deleteHere(a.state, 'gone-before', 2000);
    assert.equal(Object.keys(a.state.unsent).length, 3);
    a.online = true;
    hub.welcome(a);
    assert.equal(hub.tasks.t1.done, true);
    assert.equal(b.state.tasks.t1.done, true);
    assert.equal(a.state.tasks.t2.title, 'theirs');
    assert.equal(hub.tasks.t2.title, 'theirs');
    assert.deepEqual(a.state.unsent, {});
});

test('an old echo never undoes a newer change waiting here', () => {
    const state = R.emptyState();
    R.changeHere(state, task('t1', {title: 'new'}), 5000);
    R.heardPut(state, {...task('t1', {title: 'old'}), updated_ms: 4000});
    assert.equal(state.tasks.t1.title, 'new');
    assert.ok('t1' in state.unsent);
    R.heardPut(state, {...task('t1', {title: 'new'}), updated_ms: 5000});
    assert.ok(!('t1' in state.unsent));
});

test('a deletion waiting here is not undone by an older put', () => {
    const state = R.emptyState();
    R.heardPut(state, {...task('t1'), updated_ms: 100});
    R.deleteHere(state, 't1', 200);
    R.heardPut(state, {...task('t1'), updated_ms: 150});
    assert.equal(state.tasks.t1, undefined);
});

test('a put that leaves a key out keeps it; files are the hub\'s', () => {
    const state = R.emptyState();
    R.heardPut(state, {...task('t1', {tags: ['a'], pinned: true}), updated_ms: 1,
        attachments: [{id: 'f', name: 'x.pdf', size: 3}]});
    R.heardPut(state, {id: 't1', title: 't1', done: true, updated_ms: 2});
    assert.deepEqual(state.tasks.t1.tags, ['a']);
    assert.equal(state.tasks.t1.pinned, true);
    assert.equal(state.tasks.t1.attachments[0].name, 'x.pdf');
    assert.equal(R.putOf(state.tasks.t1).task.attachments, undefined);
});

test('a viewer\'s changes do not stick at the hub, and the window knows it may only look', () => {
    const hub = new FakeHub();
    const owner = hub.join(R.emptyState());
    const viewer = hub.join(R.emptyState());
    hub.welcome(owner);
    hub.welcome(viewer);
    hub.viewers.add(viewer);
    hub.take(owner, R.changeHere(owner.state, task('t1'), 10));
    hub.take(viewer, R.changeHere(viewer.state, {...viewer.state.tasks.t1, title: 'changed'}, 20));
    assert.equal(hub.tasks.t1.title, 't1');
    viewer.state.spaces = [{id: 's1', name: 'Shared', role: 'viewer'}];
    assert.equal(R.viewOnly(viewer.state, viewer.state.tasks.t1), true);
    assert.equal(R.viewOnly(owner.state, owner.state.tasks.t1), false);
});

test('My day: today\'s and pinned ones from before, pinned first; the week puts late ones on today', () => {
    const state = R.emptyState();
    for (const t of [task('a', {plan_day: '2026-12-17'}), task('b', {plan_day: '2026-12-10', pinned: true}),
        task('c', {plan_day: '2026-12-10'}), task('d', {plan_day: '2026-12-17', done: true}),
        task('e', {due_date: '2026-12-01'}), task('f', {due_date: '2026-12-20'}), task('g', {due_date: '2027-01-30'})])
        R.heardPut(state, {...t, updated_ms: 1});
    assert.deepEqual(R.myDay(state, '2026-12-17').map(t => t.id), ['b', 'a']);
    assert.deepEqual(R.myDay(state, '2026-12-17', true).map(t => t.id).sort(), ['a', 'b', 'd']);
    const week = R.week(state, '2026-12-17');
    assert.equal(week.length, 7);
    assert.deepEqual(week[0][1].map(t => t.id), ['e']);
    assert.deepEqual(week.find(([day]) => day === '2026-12-20')[1].map(t => t.id), ['f']);
});

test('who may be given a task, whether comments show, and leaving a space', () => {
    const state = R.emptyState();
    R.heardWelcome(state, {me: {person_id: 'p1', name: 'Me'},
        spaces: [{id: 's1', role: 'owner'}, {id: 's2', role: 'editor'}],
        members: [{space_id: 's1', person_id: 'p1', role: 'owner'}, {space_id: 's2', person_id: 'p1', role: 'editor'},
            {space_id: 's2', person_id: 'p2', name: 'Anna', role: 'owner'},
            {space_id: 's2', person_id: 'p3', name: 'Guest', role: 'viewer'}],
        lists: [{id: 'l1', space_id: 's1', default: true}, {id: 'l2', space_id: 's2'}],
        tasks: [{...task('t1'), updated_ms: 1}, {...task('t2', {list_id: 'l2'}), updated_ms: 1}]});
    assert.equal(R.shared(state, state.tasks.t1), false);
    assert.equal(R.shared(state, state.tasks.t2), true);
    assert.deepEqual(R.assignable(state, state.tasks.t2).map(m => m.person_id), ['p1', 'p2']);
    R.heardComment(state, {id: 'c2', task_id: 't2', text: 'later', created_ms: 2});
    R.heardComment(state, {id: 'c1', task_id: 't2', text: 'first', created_ms: 1});
    assert.deepEqual(state.comments.t2.map(c => c.id), ['c1', 'c2']);
    R.heardUncomment(state, 'c1', 't2');
    assert.deepEqual(state.comments.t2.map(c => c.id), ['c2']);
    R.heardLeave(state, 's2', 'p1');
    assert.equal(state.tasks.t2, undefined);
    assert.deepEqual(state.lists.map(l => l.id), ['l1']);
});

test('typed tags, steps, times and dates', () => {
    assert.deepEqual(R.withTag(['Home'], ' #home '), ['Home']);
    assert.deepEqual(R.withTag(['Home'], '#work'), ['Home', 'work']);
    assert.equal(R.withTag([], 'x'.repeat(40))[0].length, 32);
    let n = 0;
    const steps = R.withSubtask([{id: 'a', title: 'a', done: false, position: 4}], ' b ', () => `id${n++}`);
    assert.deepEqual(steps[1], {id: 'id0', title: 'b', done: false, position: 5});
    assert.equal(R.withSubtask([], '  ', () => 'x').length, 0);
    assert.equal(R.timeOf('9'), '09:00');
    assert.equal(R.timeOf('930'), null);
    assert.equal(R.timeOf('9:5'), '09:05');
    assert.equal(R.timeOf('24:00'), null);
    assert.equal(R.dateOf('17.12.2026'), '2026-12-17');
    assert.equal(R.dateOf('12/17/2026'), '2026-12-17');
    assert.equal(R.dateOf('2026-02-30'), null);
    assert.equal(R.addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(R.sizeText(2048), '2 KB');
});

test('a kept state read back fills what is missing', () => {
    const state = R.stateOf({tasks: {t: {id: 't'}}, lists: 'bad'});
    assert.deepEqual(state.lists, []);
    assert.deepEqual(state.unsent, {});
    assert.ok(state.tasks.t);
});
