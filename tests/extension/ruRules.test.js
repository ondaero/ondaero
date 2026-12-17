// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian

import assert from 'node:assert/strict';
import {test} from 'node:test';

import {tr} from '../../gnome-extension/src/ruRules.js';

test('whole lines, known starts, parts joined by a dot and dates are Russian; the rest stays', () => {
    assert.equal(tr('Devices'), 'Устройства');
    assert.equal(tr('Do Not Disturb'), 'Не беспокоить');
    assert.equal(tr('Updated 14:32'), 'Обновлено 14:32');
    assert.equal(tr('From your phone · on the Shelf'), 'С телефона · на Полке');
    assert.equal(tr('Wed 16 Dec'), 'Ср 16 дек');
    assert.equal(tr('Some song title'), 'Some song title');
    assert.equal(tr(''), '');
    assert.equal(tr(undefined), undefined);
});
