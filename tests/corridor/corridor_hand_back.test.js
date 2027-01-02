// SPDX-License-Identifier: CC0-1.0
// When a long walk hands its trip back: the reasons, that only a change counts, and once a trip.
import test from 'node:test';
import assert from 'node:assert/strict';
import { reasonsNow, handBackWatch, handBackText, handBackLimits, LIMITS, NIGHT_LEFT } from '../../src/agent/corridor/hand_back.js';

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
    assert.match(reasonsNow({ ...fine, health: 0.4 }).get('hurt'), /1 of 20 health/, 'a bot that walks is not dead');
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

test('the limits: the defaults, with settings and then the profile laid over them key by key', () => {
    assert.deepEqual(handBackLimits(), { ...LIMITS });
    const limits = handBackLimits({ lowHealth: 4, playerNear: 20 }, { playerNear: null, damageDrop: 3, lowFood: 'x' });
    assert.equal(limits.lowHealth, 4, 'from the settings');
    assert.equal(limits.playerNear, null, 'turned off by the profile');
    assert.equal(limits.damageDrop, 3, 'a key for a route over the map is kept');
    assert.equal(limits.lowFood, LIMITS.lowFood, 'a value that is no number is left out');
    assert.equal(handBackLimits({ nightLongTrip: false }).nightLongTrip, null);
});

test('reasons go by the limits given, and a limit turned off never gives one', () => {
    const fine = { health: 20, food: 20, timeOfDay: 1000, left: 500 };
    assert.deepEqual([...reasonsNow({ ...fine, health: 8, limits: handBackLimits({ lowHealth: 8 }) }).keys()], ['hurt']);
    assert.deepEqual([...reasonsNow({ ...fine, health: 8 }).keys()], [], 'over the default');
    const off = handBackLimits({ lowHealth: null, nightStart: false, rerouteExtra: null });
    assert.deepEqual([...reasonsNow({ ...fine, health: 1, timeOfDay: 15000, toGo: 2000, planned: 100, limits: off }).keys()], []);
    assert.deepEqual([...reasonsNow({ ...fine, timeOfDay: 12600, limits: handBackLimits({ nightStart: 12542 }) }).keys()], ['night']);
});
