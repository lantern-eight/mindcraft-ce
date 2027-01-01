// SPDX-License-Identifier: CC0-1.0
// The way back to what a death took: what is said of it on the way, and when the bot counts as being on it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TripBack } from '../../src/agent/death_recovery/trip.js';

const NOW = 10_000_000, MIN = 60_000;
const at = x => ({ x: x + 0.5, y: 64, z: 0.5 });
const trip = (more = {}) => new TripBack({ spot: at(100), dimension: 'overworld', until: NOW + 4 * MIN, here: at(0), now: NOW, ...more });
const line = (way, x, now, dimension = 'overworld') => way.line(at(x), dimension, now);

test('it says how far, how long on foot and how long the things lie there', () => {
    const way = trip();
    assert.equal(line(way, 0, NOW), 'The things you lost lie 100 blocks east, at 100, 64, 0: about 1 min on foot, and they lie there for 4 min more.');
    assert.equal(line(way, 0, NOW, 'the_nether'), null);
    assert.match(line(trip({ bed: true }), 0, NOW), /at 100, 64, 0, your bed among them: about/);
});

test('it is on its way as long as it gets nearer, and a minute after', () => {
    const way = trip();
    assert.equal(way.going(NOW + 30_000), true, 'just told');
    way.look(at(0), 'overworld', NOW + 61_000);
    assert.equal(way.going(NOW + 61_000), false, 'it stayed');
    way.look(at(30), 'overworld', NOW + 70_000);
    assert.equal(way.going(NOW + 70_000), true, 'it set out after all');
    way.look(at(20), 'overworld', NOW + 100_000);
    assert.equal(way.going(NOW + 129_000), true, 'a way round');
    assert.equal(way.going(NOW + 131_000), false);
});

test('too late to get there is said to one on its way, and to no other', () => {
    const way = trip();
    assert.equal(line(way, 0, NOW + 200_000), null, 'it never went');
    way.look(at(10), 'overworld', NOW + 190_000);
    assert.equal(line(way, 10, NOW + 200_000), 'The things you lost lie 90 blocks east, at 100, 64, 0: about 1 min on foot, and gone in 40 s.');
});

test('once the time is up, one that was on its way reads that they are gone, for a minute', () => {
    const way = trip();
    way.look(at(50), 'overworld', NOW + 210_000);
    assert.equal(line(way, 60, NOW + 4 * MIN), 'What you lost at 100, 64, 0 is gone by now: what is dropped lies there for 5 minutes.');
    assert.equal(way.going(NOW + 4 * MIN), false);
    assert.equal(way.over(NOW + 4 * MIN), false);
    assert.equal(way.over(NOW + 5 * MIN), true);
    assert.equal(line(trip(), 0, NOW + 4 * MIN), null);
});

test('at the spot nothing more is said, and it has a minute to pick them up', () => {
    const way = trip();
    way.look(at(94), 'overworld', NOW + MIN);
    assert.equal(line(way, 94, NOW + MIN), null);
    assert.equal(way.going(NOW + 110_000), true);
    assert.equal(way.over(NOW + 110_000), false);
    assert.equal(way.over(NOW + 121_000), true);
    assert.equal(way.diesOnTheWay(at(94), 'overworld', NOW + MIN), false);
});

test('one that dies farther off than where it set out from was not on its way', () => {
    assert.equal(trip().diesOnTheWay(at(40), 'overworld', NOW + MIN), true);
    assert.equal(trip().diesOnTheWay(at(-20), 'overworld', NOW + MIN), false);
    assert.equal(trip().diesOnTheWay(at(40), 'overworld', NOW + 5 * MIN), false);
});

test('the same coordinates in another dimension are neither nearer to them nor on the way', () => {
    const way = trip();
    way.look(at(99), 'the_nether', NOW + 50_000);
    assert.equal(way.diesOnTheWay(at(99), 'the_nether', NOW + 50_000), false);
    assert.match(line(way, 0, NOW + 50_000), /^The things you lost lie 100 blocks east/, 'it has not been there');
    assert.equal(way.going(NOW + 61_000), false, 'and it is gone to do something else');
});
