// SPDX-License-Identifier: CC0-1.0
// The word to the Brain in the morning: to a bot that has had something to do and has nothing under way, once a night.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMorning } from '../../src/agent/nights/morning.js';

const NIGHT = 15000, DAWN = 23500, DAY = 800, LATE = 11000;
const idle = { free: true, job: false, worked: true, order: null, last: null, helper: false };
const look = (morning, time, now = {}) => morning.due({ ...idle, ...now, time });

test('a bot with nothing under way is told when the night is over and the morning clear, once', () => {
    const morning = createMorning();
    assert.equal(look(morning, DAY), false, 'no night went by');
    assert.equal(look(morning, NIGHT), false);
    for (const time of [DAWN, 300]) assert.equal(look(morning, time), false, 'the night\'s mobs are still about');
    assert.equal(look(morning, DAY), true);
    assert.equal(look(morning, DAY), false);
});

test('one that nobody ever gave anything to do is not', () => {
    const morning = createMorning();
    look(morning, NIGHT, { worked: false });
    assert.equal(look(morning, DAY, { worked: false }), false);
});

test('one at a job hears from the job, and one at a short order for the night hears when it ends', () => {
    const morning = createMorning();
    look(morning, NIGHT, { job: true, free: false });
    assert.equal(look(morning, DAY, { job: true, free: false }), false);
    assert.equal(look(morning, DAY + 100), false);
    look(morning, NIGHT, { order: 'a', free: false });
    assert.equal(look(morning, DAWN, { order: 'a', free: false }), false);
    assert.equal(look(morning, DAY, { last: 'a' }), true);
    look(morning, NIGHT, { free: false });
    assert.equal(look(morning, LATE, { free: false }), false);
    assert.equal(look(morning, LATE), false, 'the morning is long over');
});

test('a Brain that was asked something since is not told again', () => {
    const morning = createMorning();
    look(morning, NIGHT);
    morning.asked();
    assert.equal(look(morning, DAY), false);
});

test('a helper is told only when it spent the night as it was ordered to', () => {
    const morning = createMorning();
    look(morning, NIGHT, { helper: true });
    assert.equal(look(morning, DAY, { helper: true }), false);
    look(morning, NIGHT, { helper: true, order: 'a', free: false });
    assert.equal(look(morning, DAY, { helper: true, last: 'a' }), true);
});
