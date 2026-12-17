// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian

import assert from 'node:assert/strict';
import {test} from 'node:test';

import {alertFor, callState, hubAddresses, parseLine, ringing} from '../../gnome-extension/src/phoneRules.js';

test('hub addresses: a line each, scheme and path dropped, 47800 when no port, notes skipped', () => {
    assert.deepEqual(hubAddresses('# hub\nhttp://100.64.0.10:47800/\n\n192.168.1.20\n'),
        [['100.64.0.10', 47800], ['192.168.1.20', 47800]]);
    assert.deepEqual(hubAddresses(''), []);
});

test('a line is decoded; MacroDroid text with no value is nothing', () => {
    assert.deepEqual(parseLine('/note?app=%D0%A2%D0%B5%D1%81%D1%82&title=Hi+there&text=%5Bnotification%5D'),
        {path: '/note', values: {app: 'Тест', title: 'Hi there', text: ''}});
    assert.equal(parseLine(':'), null);
});

test('MacroDroid trigger names are calls ringing, missed or ended', () => {
    assert.equal(callState('Входящий вызов'), 'ring');
    assert.equal(callState('Вызов пропущен'), 'missed');
    assert.equal(callState('Вызов завершён'), 'end');
    assert.ok(ringing('Входящий видеозвонок'));
    assert.ok(!ringing('Новое сообщение'));
});

test('alerts: a note, a messenger call as a call, a missed call, an ended call', () => {
    const note = alertFor({path: '/note', values: {app: 'Telegram', title: 'Анна', text: 'Привет'}});
    assert.equal(note.key, 'phone-note');
    assert.equal(note.subtitle, 'Telegram · Привет');
    const call = alertFor({path: '/note', values: {app: 'WhatsApp', title: 'Анна', text: 'Входящий видеозвонок'}});
    assert.equal(call.key, 'phone-call');
    assert.equal(alertFor({path: '/call', values: {state: 'Вызов пропущен', number: '+100'}}).title, '+100');
    assert.deepEqual(alertFor({path: '/call', values: {state: 'Вызов завершён'}}), {end: true});
    assert.equal(alertFor({path: '/battery', values: {level: '50'}}), null);
});

test('devices: the phone\'s battery, another computer\'s, never this one\'s own', async () => {
    const {deviceFor} = await import('../../gnome-extension/src/phoneRules.js');
    assert.deepEqual(deviceFor({path: '/battery', values: {level: '73'}}),
        {id: 'phone', name: 'Телефон', icon: 'phone', battery: 73, charging: false});
    assert.equal(deviceFor({path: '/device', values: {id: 'DESKTOP', name: 'ПК', level: '50', charging: '1'}}, 'fedora').charging, true);
    assert.equal(deviceFor({path: '/device', values: {id: 'fedora', level: '50'}}, 'fedora'), null);
    assert.equal(deviceFor({path: '/note', values: {}}), null);
    assert.equal(deviceFor({path: '/battery', values: {level: 'x'}}), null);
});
