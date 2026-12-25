// SPDX-License-Identifier: CC0-1.0
// Where the bot shelters: the plans, over small worlds of named cells.
import test from 'node:test';
import assert from 'node:assert/strict';
import { choosePlan, hillside, pit, walls } from '../../src/agent/nights/plan.js';

const DIRT = { kind: 'solid', free: true, ms: 800, gives: true };
const STONE = { kind: 'solid', free: true, ms: 7500, gives: false };
const OPEN = { kind: 'open' };
// Flat ground whose top is at y -1: a bot stands at y 0. Below the top row nothing has been seen.
const flat = (changes = {}, top = DIRT) => ({ x, y, z }) => changes[`${x},${y},${z}`] ?? (y >= 0 ? OPEN : y === -1 ? top : { kind: 'unknown' });
const HERE = { x: 0, y: 0, z: 0 }, EAST = { x: 1, z: 0 };

test('on flat dirt an empty-handed bot digs a pit beside it, and counts the block that gives', () => {
    const plan = choosePlan(flat(), HERE, { have: 0 });
    assert.equal(plan.kind, 'pit');
    assert.equal(plan.dig.length, 3);
    assert.equal(plan.inside.y, -3);
    assert.deepEqual(plan.seal, [plan.dig[0]]);
    assert.deepEqual(plan.stand, HERE, 'from where it stands');
});

test('on bare stone with no pickaxe it needs a block of its own to close the pit with', () => {
    assert.equal(choosePlan(flat({}, STONE), HERE, { have: 0 }), null);
    assert.equal(choosePlan(flat({}, STONE), HERE, { have: 1 }).kind, 'pit');
});

test('no pit where a cave, water or someone\'s block shows, or at the bottom of the world', () => {
    assert.ok(pit(flat(), HERE, EAST, 0));
    assert.equal(pit(flat({ '1,-3,0': OPEN }), HERE, EAST, 0), null, 'a cave in the way');
    assert.equal(pit(flat({ '1,-4,0': OPEN }), HERE, EAST, 0), null, 'or under it');
    assert.equal(pit(flat({ '2,-1,0': { kind: 'fluid' } }), HERE, EAST, 0), null, 'a pond beside it');
    assert.equal(pit(flat({ '1,-1,0': { ...DIRT, free: false } }), HERE, EAST, 0), null, 'a lawn that is someone\'s');
    assert.equal(pit(flat({ '1,-1,0': { kind: 'falling' } }), HERE, EAST, 0), null, 'sand');
    assert.equal(pit(flat(), HERE, EAST, 0, -3), null, 'the bottom of the world');
    assert.ok(pit(flat(), HERE, EAST, 0, -4));
});

test('a pit it was driven off from is gone on with', () => {
    const begun = flat({ '1,-1,0': OPEN, '1,-2,0': DIRT });
    const plan = choosePlan(begun, HERE, { have: 0 });
    assert.deepEqual(plan.dig, [{ x: 1, y: -2, z: 0 }, { x: 1, y: -3, z: 0 }]);
    assert.deepEqual(plan.seal, [{ x: 1, y: -1, z: 0 }]);
    const done = flat({ '1,-1,0': OPEN, '1,-2,0': OPEN, '1,-3,0': OPEN });
    assert.deepEqual(pit(done, HERE, EAST, 1).dig, []);
    assert.equal(pit(done, HERE, EAST, 0), null, 'with nothing to close it');
});

test('in a hole already, it only closes it over its head', () => {
    const hole = cell => (cell.x === 0 && cell.z === 0 && cell.y >= -3 ? OPEN : cell.y >= 0 ? OPEN : DIRT);
    const down = { x: 0, y: -3, z: 0 };
    const plan = choosePlan(hole, down, { have: 1 });
    assert.equal(plan.kind, 'nook');
    assert.deepEqual(plan.seal, [{ x: 0, y: -1, z: 0 }]);
    assert.equal(plan.out.y, 0, 'and gets out on its rim');
    assert.notEqual(choosePlan(hole, down, { have: 0 })?.kind, 'nook', 'with nothing to close it');
    const deep = { x: 0, y: -2, z: 0 };
    assert.notEqual(choosePlan(cell => (cell.y === -3 ? DIRT : hole(cell)), deep, { have: 1 })?.kind, 'nook', 'nothing to hang the block from');
});

// A hill two high and more, one step east of the bot.
const hill = (changes = {}) => { const ground = flat(changes); return cell => (cell.x >= 1 && cell.y >= 0 && !changes[`${cell.x},${cell.y},${cell.z}`] ? (cell.x === 1 ? DIRT : { kind: 'unknown' }) : ground(cell)); };

test('a hillside is dug into, and closed with the two blocks it gives', () => {
    const plan = hillside(hill(), HERE, EAST, 0);
    assert.deepEqual(plan.dig, [{ x: 1, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }]);
    assert.deepEqual(plan.inside, { x: 1, y: 0, z: 0 });
    assert.deepEqual(plan.seal, [HERE, { x: 0, y: 1, z: 0 }]);
    assert.equal(hillside(hill({ '1,2,0': { kind: 'falling' } }), HERE, EAST, 0), null, 'not under gravel');
    assert.equal(hillside(hill({ '2,0,0': { kind: 'fluid' } }), HERE, EAST, 0), null, 'not into water');
    assert.equal(hillside(hill({ '1,1,1': OPEN }), HERE, EAST, 0), null, 'not where a side is open');
    assert.equal(hillside(hill({ '1,1,0': { ...DIRT, gives: false } }), HERE, EAST, 0), null, 'not with a block too few');
    assert.ok(hillside(hill({ '1,1,0': { ...DIRT, gives: false } }), HERE, EAST, 1));
});

test('of two plans the quicker is taken: a dirt pit before a pocket in stone dug by hand', () => {
    const stoneHill = cell => (cell.x >= 1 && cell.y >= 0 ? STONE : flat()(cell));
    assert.equal(choosePlan(stoneHill, HERE, { have: 4 }).kind, 'pit');
    const stoneAll = cell => (cell.x >= 1 && cell.y >= 0 ? { ...STONE, ms: 500 } : flat({}, STONE)(cell));
    assert.equal(choosePlan(stoneAll, HERE, { have: 4 }).kind, 'hillside');
});

test('where nothing can be dug it walls itself in, the side its roof hangs from first', () => {
    const floor = flat({}, { kind: 'solid', free: false, ms: Infinity });
    assert.equal(choosePlan(floor, HERE, { have: 9 }), null, 'nine are one too few in the open');
    const plan = choosePlan(floor, HERE, { have: 10 });
    assert.equal(plan.kind, 'walls');
    assert.deepEqual(plan.seal.slice(0, 4), [{ x: 1, y: 0, z: 0 }, { x: 1, y: 1, z: 0 }, { x: 1, y: 2, z: 0 }, { x: 0, y: 2, z: 0 }]);
    assert.equal(plan.seal.length, 10);
    // Under a ledge, against a wall: what stands there already is not built again.
    const nook = cell => (cell.x === 1 && cell.y >= 0 && cell.y <= 2 ? DIRT : cell.y === 2 ? DIRT : floor(cell));
    assert.equal(walls(nook, HERE, 6).seal.length, 6);
    assert.equal(walls(flat({ '0,0,1': { kind: 'other' } }, DIRT), HERE, 20), null, 'a fence is no wall');
});

test('a plan that came to nothing is not taken twice', () => {
    const first = choosePlan(flat(), HERE, { have: 0 });
    const next = choosePlan(flat(), HERE, { have: 0, tried: plan => plan.inside.x === first.inside.x && plan.inside.z === first.inside.z });
    assert.equal(next.kind, 'pit');
    assert.notDeepEqual(next.inside, first.inside);
});
