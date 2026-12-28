// SPDX-License-Identifier: CC0-1.0
// Where valuables go: home, a camp that is there already, or a new chest.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseSpot, homeFrom, isTrip, LEAVES, wayTo, whereTo } from '../../src/agent/stash/spots.js';

const at = (x, y, z) => ({ x, y, z });
const choose = (me, home, chests) => { const { kind, at: spot } = chooseSpot({ me, home, chests, apart: 100 }); return [kind, spot && [spot.x, spot.y, spot.z]]; };

test('height counts double: 50 down is as far as 100 across', () => {
    assert.equal(wayTo(at(0, 64, 0), at(0, 14, 0)), 100);
    assert.equal(wayTo(at(0, 64, 0), at(30, 64, 40)), 50);
});

test('near home it goes home, far from it and every chest a new chest is put down, and one near is used again', () => {
    const home = at(0, 64, 0), chest = at(3, 64, 0), camp = at(200, -50, 0);
    assert.deepEqual(choose(at(60, 64, 0), home, [chest]), ['chest', [3, 64, 0]]);
    assert.deepEqual(choose(at(60, 64, 0), home, []), ['home', [0, 64, 0]], 'no chest there yet');
    assert.deepEqual(choose(at(10, -50, 0), home, [chest]), ['new', null], 'deep under home is far');
    assert.deepEqual(choose(at(240, -50, 0), home, [chest, camp]), ['chest', [200, -50, 0]]);
    assert.deepEqual(choose(at(400, -50, 0), home, [chest, camp]), ['new', null]);
    assert.deepEqual(choose(at(0, 64, 0), null, []), ['new', null]);
});

test('a chest of its own becomes home before its bed does', () => {
    assert.equal(homeFrom({ me: at(0, 64, 0), own: [at(50, 64, 0), at(20, 64, 0)], bed: at(5, 64, 0) }).x, 20);
    assert.equal(homeFrom({ me: at(0, 64, 0), own: [], bed: at(5, 64, 0) }).x, 5);
    assert.equal(homeFrom({ me: at(0, 64, 0), own: [], bed: null }), null);
});

test('where a call goes, and whether that is a trip', () => {
    const home = at(0, 64, 0), place = name => (name === 'mine' ? at(100, 20, 0) : null);
    const trip = (name, args) => isTrip(whereTo({ name, arguments: args }, place), home, 48);
    assert.equal(trip('goToCoordinates', { x: 60, y: 64, z: 0 }), true);
    assert.equal(trip('goToCoordinates', { x: 20, y: 64, z: 0 }), false);
    assert.equal(trip('goToXZ', { x: 60, z: 0 }), true);
    assert.equal(trip('goToRememberedPlace', { name: 'mine' }), true);
    assert.equal(trip('goToRememberedPlace', { name: 'nowhere' }), false);
    assert.equal(trip('explore', { direction: 'north', distance: 128 }), true);
    assert.equal(trip('digDown', { distance: 40 }), true);
    assert.equal(trip('digDown', { distance: 5 }), false);
    assert.equal(trip('collectBlocks', { type: 'oak_log', num: 4 }), false);
    for (const name of ['goToPlayer', 'followPlayer', 'craftRecipe', 'putAway', 'goToBed']) assert.equal(LEAVES.test(name), false, name);
});
