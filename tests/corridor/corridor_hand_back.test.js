// SPDX-License-Identifier: CC0-1.0
// When a long walk hands its trip back: the reasons, that only a change counts, and once a trip.
import test from 'node:test';
import assert from 'node:assert/strict';
import { reasonsNow, handBackWatch, handBackText, NIGHT_LEFT } from '../../src/agent/corridor/hand_back.js';

const fine = { health: 20, food: 20, timeOfDay: 6000, left: 400, toGo: 400, planned: 400, players: [] };

test('the reasons to hand a trip back: hurt, hungry, night far from the goal, a way much longer, someone near', () => {
    assert.deepEqual([...reasonsNow(fine).keys()], []);
    assert.deepEqual([...reasonsNow({ ...fine, health: 5 }).keys()], ['hurt']);
    assert.deepEqual([...reasonsNow({ ...fine, food: 6 }).keys()], ['hungry']);
    assert.deepEqual([...reasonsNow({ ...fine, timeOfDay: 14000 }).keys()], ['night']);
    assert.deepEqual([...reasonsNow({ ...fine, timeOfDay: 14000, left: NIGHT_LEFT - 1 }).keys()], [], 'the end of a walk is finished in the dark');
    assert.deepEqual([...reasonsNow({ ...fine, timeOfDay: 23500 }).keys()], [], 'dawn');
    assert.deepEqual([...reasonsNow({ ...fine, toGo: 700 }).keys()], ['longer']);
    assert.deepEqual([...reasonsNow({ ...fine, left: 100, toGo: 150, planned: 100 }).keys()], [], 'longer, but by little');
    assert.deepEqual([...reasonsNow({ ...fine, players: ['Alex'] }).keys()], ['player:Alex']);
    assert.match(reasonsNow({ ...fine, health: 4 }).get('hurt'), /4 of 20 health/);
    assert.match(handBackText('night has fallen', 312.4), /^Stopped the walk with 312 blocks to go: night has fallen\. To go on, give the same command again/);
});

test('only a change since the trip began counts, and a trip is handed back once', () => {
    // Set out at night, hungry: the model sent it so.
    const atStart = reasonsNow({ ...fine, timeOfDay: 15000, food: 4 });
    const watch = handBackWatch(atStart);
    assert.equal(watch.check(reasonsNow({ ...fine, timeOfDay: 16000, food: 3 })), null);
    assert.match(watch.check(reasonsNow({ ...fine, timeOfDay: 16000, food: 3, health: 5 })), /hurt/);
    assert.equal(watch.check(reasonsNow({ ...fine, health: 2, players: ['Alex'] })), null, 'sent on again, it goes to the end');
});
