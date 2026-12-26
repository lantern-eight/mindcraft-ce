// SPDX-License-Identifier: CC0-1.0
// When a bot is in trouble it will not get out of by itself, and when that is over.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Alarms } from '../../src/agent/run_log/alarms.js';

const MINUTE = 60;

/** Alarms on a clock of the test's own: `pass(seconds, look)` lets time go by, a look each second. */
function watched() {
    let at = 0;
    const told = [];
    const alarms = new Alarms({ now: () => at, tell: alarm => told.push([alarm.kind, alarm.state]) });
    return {
        alarms, told, now: () => at,
        pass(seconds, look = {}) {
            for (let i = 0; i < seconds; i++) {
                at += 1000;
                alarms.look({ activity: 'working', ms: 1000, pos: [0, 64, 0], wanted: true, ...look });
            }
        },
    };
}

test('a bot that tries for ten minutes and gets nowhere is trapped, told once, and over when it is away', () => {
    const { alarms, told, pass } = watched();
    pass(MINUTE);
    for (let i = 0; i < 3; i++) alarms.walked(1, false);
    pass(8 * MINUTE);
    assert.deepEqual(told, []);
    pass(5 * MINUTE);
    assert.deepEqual(told, [['trapped', 'raised']]);
    pass(1, { pos: [12, 64, 0] });
    assert.deepEqual(told, [['trapped', 'raised'], ['trapped', 'cleared']]);
});

test('one that is stuck half of that time is trapped with no walk having ended', () => {
    const { told, pass } = watched();
    pass(6 * MINUTE, { activity: 'stuck' });
    pass(5 * MINUTE);
    assert.deepEqual(told, [['trapped', 'raised']]);
});

test('working in one place is not being trapped', () => {
    const { alarms, told, pass } = watched();
    pass(30 * MINUTE);
    // Walks that fail beside walks that get somewhere: it comes and goes as it likes.
    for (let i = 0; i < 10; i++) { alarms.walked(0, false); pass(2 * MINUTE); alarms.walked(5, true); }
    assert.deepEqual(told, []);
});

test('waiting is not trying: a night in a shelter, or nothing to do, never traps a bot', () => {
    const { alarms, told, pass } = watched();
    pass(1);
    for (let i = 0; i < 3; i++) alarms.walked(0, false);
    pass(12 * MINUTE, { activity: 'hiding' });
    pass(9 * MINUTE, { activity: 'idle', wanted: false });
    assert.deepEqual(told, []);
});

test('three deaths in ten minutes are a loop, until it has stayed alive as long', () => {
    const { alarms, told, pass } = watched();
    alarms.died(); pass(6 * MINUTE);
    alarms.died(); pass(5 * MINUTE);
    alarms.died();
    assert.deepEqual(told, [], 'the first is more than ten minutes back');
    pass(MINUTE);
    alarms.died();
    assert.deepEqual(told, [['death_loop', 'raised']]);
    pass(9 * MINUTE);
    alarms.died();
    pass(9 * MINUTE);
    assert.equal(told.length, 1);
    pass(MINUTE);
    assert.deepEqual(told.at(-1), ['death_loop', 'cleared']);
});

test('a model that fails every time locks the bot out, though another still answers', () => {
    const { alarms, told, pass } = watched();
    for (let i = 0; i < 5; i++) { alarms.asked('brain', new Error('400 bad turn')); alarms.asked('summary'); alarms.asked('task'); pass(50, { activity: 'thinking' }); }
    assert.deepEqual(told, [['locked_out', 'raised']]);
    assert.match(alarms.standing.get('locked_out').text, /brain model has failed 5 times in a row: 400 bad turn/);
    alarms.asked('brain');
    pass(1);
    assert.deepEqual(told.at(-1), ['locked_out', 'cleared']);
});

test('a burst of failures, or a summary that fails, does not', () => {
    const { alarms, told, pass } = watched();
    for (let i = 0; i < 8; i++) alarms.asked('task', new Error('503'));
    pass(MINUTE);
    alarms.asked('task');
    for (let i = 0; i < 8; i++) { alarms.asked('summary', new Error('503')); pass(MINUTE); }
    assert.deepEqual(told, []);
});

test('a usage limit that holds locks it out, and it is not called stalled as well', () => {
    const { told, pass } = watched();
    pass(15 * MINUTE, { activity: 'idle', limit: 'a usage limit is reached.' });
    assert.deepEqual(told, [['locked_out', 'raised']]);
    pass(1);
    assert.deepEqual(told.at(-1), ['locked_out', 'cleared']);
});

test('ten minutes of nothing with something to do is stalled; with nothing to do it is rest', () => {
    const { told, pass } = watched();
    pass(30 * MINUTE, { activity: 'idle', wanted: false });
    assert.deepEqual(told, []);
    pass(9 * MINUTE, { activity: 'idle' });
    pass(1, { activity: 'thinking' });
    pass(9 * MINUTE, { activity: 'idle' });
    assert.deepEqual(told, []);
    pass(2 * MINUTE, { activity: 'idle' });
    assert.deepEqual(told, [['stalled', 'raised']]);
    pass(1);
    assert.deepEqual(told.at(-1), ['stalled', 'cleared']);
});

test('a death ends being trapped', () => {
    const { alarms, told, pass } = watched();
    pass(11 * MINUTE, { activity: 'stuck' });
    alarms.died();
    assert.deepEqual(told, [['trapped', 'raised'], ['trapped', 'cleared']]);
});
