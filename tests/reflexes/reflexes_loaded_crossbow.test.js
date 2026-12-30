// SPDX-License-Identifier: CC0-1.0
// When a pillager's bolt may come, from what its crossbow was seen doing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCrossbowWatch } from '../../src/agent/reflexes/loaded_crossbow.js';

const WAIT = { from: 1000, to: 2000 };

/** Looks at one crossbow every 50 ms, loaded or not as `loadedAt(ms)` says, and gives the times its bolt was due. */
function watched(loadedAt, { until = 6000, looks = () => true } = {}) {
    let t = 0;
    const watch = createCrossbowWatch({ now: () => t });
    const due = [];
    for (; t <= until; t += 50) if (looks(t) && watch.due(1, loadedAt(t), WAIT)) due.push(t);
    return due;
}
const span = times => [times[0], times.at(-1)];

test('a crossbow seen being loaded is due from just before its first possible bolt until it has shot', () => {
    // Loads until 1250, shoots at 2700.
    assert.deepEqual(span(watched(t => t >= 1250 && t < 2700)), [1950, 2650]);
});

test('one that is loading is never due', () => {
    assert.deepEqual(watched(() => false), []);
});

test('one loaded for longer than it ever waits is not shooting at the bot', () => {
    assert.deepEqual(span(watched(t => t >= 1250)), [1950, 3350]);
});

test('one already loaded when it comes in view may shoot at once, or as late as one loaded just then', () => {
    assert.deepEqual(span(watched(() => true)), [0, 2100]);
    // Out of view for a while in the middle: it is as new.
    const due = watched(() => true, { looks: t => t < 2500 || t > 3500 });
    assert.ok(due.includes(3550) && !due.includes(2400));
});

test('each crossbow is counted by itself', () => {
    let t = 0;
    const watch = createCrossbowWatch({ now: () => t });
    for (; t < 1000; t += 50) { watch.due(1, true, WAIT); watch.due(2, false, WAIT); }
    assert.equal(watch.due(1, true, WAIT), true);
    assert.equal(watch.due(2, true, WAIT), false);
});
