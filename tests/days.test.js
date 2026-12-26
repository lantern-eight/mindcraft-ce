// SPDX-License-Identifier: CC0-1.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { dateOf, dayOf, daysAgo } from '../src/utils/days.js';

test('days are counted from midnight to midnight, not by the hours between', () => {
    const at = (day, hour) => new Date(2026, 0, day, hour).getTime();
    assert.equal(dayOf(at(6, 0)) - dayOf(at(5, 23)), 1);
    assert.equal(daysAgo(at(5, 1), at(5, 23)), 'today');
    assert.equal(daysAgo(at(5, 23), at(6, 1)), 'yesterday');
    assert.equal(daysAgo(at(5, 12), at(17, 1)), '12 days ago');
    assert.equal(daysAgo(at(9, 1), at(5, 1)), 'today', 'a clock set back');
});

test('a date is the one where the bot runs, not the one in Greenwich', () => {
    for (const hour of [0, 1, 12, 23]) {
        const at = new Date(2026, 0, 5, hour, 30).getTime();
        assert.equal(dateOf(at), '2026-01-05', `${hour}:30`);
    }
});
