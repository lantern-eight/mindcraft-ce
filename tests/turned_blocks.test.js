// SPDX-License-Identifier: CC0-1.0
// A block comes out the way it is placed: by where the bot stands and looks, and the side and the half it clicks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clickGives, clickPoint, comesOut, GoalPlacedAs, isTurned, sidesFor, sidesInWords, placedStates, unsettable } from '../src/agent/library/turned_blocks.js';
import { bedrockEdition } from '../src/agent/bedrock/edition.js';

const UP = { x: 0, y: 1, z: 0 }, DOWN = { x: 0, y: -1, z: 0 }, SOUTH = { x: 0, y: 0, z: 1 }, EAST = { x: 1, y: 0, z: 0 };
const BEDROCK = bedrockEdition.turning();
const DIRS = [[0, -1, 0], [0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]].map(([x, y, z]) => ({ x, y, z }));

test('the point clicked sets the half: the middle of a top face, or a quarter up or down a side', () => {
    assert.deepEqual(clickPoint({ x: 1, y: 63, z: 2 }, UP, 'bottom'), { x: 1.5, y: 64, z: 2.5 });
    assert.deepEqual(clickPoint({ x: 1, y: 64, z: 1 }, SOUTH, 'top'), { x: 1.5, y: 64.75, z: 2 });
    assert.deepEqual(clickPoint({ x: 1, y: 64, z: 1 }, SOUTH, 'bottom'), { x: 1.5, y: 64.25, z: 2 });
});

test('each kind of block comes out as the game turns it', () => {
    const north = { x: 0.3, y: -0.5, z: -1 };
    const from = (name, look, face = UP, upper = false) => comesOut(name, { look, face, upper });
    assert.deepEqual(from('oak_stairs', north), { facing: 'north', half: 'bottom' });
    assert.deepEqual(from('oak_stairs', north, SOUTH, true), { facing: 'north', half: 'top' });
    assert.deepEqual(from('oak_stairs', north, DOWN), { facing: 'north', half: 'top' });
    assert.deepEqual(from('stone_slab', north, SOUTH, true), { type: 'top' });
    assert.deepEqual(from('oak_trapdoor', north), { facing: 'south', half: 'bottom' }, 'on the floor it faces the player');
    assert.deepEqual(from('oak_trapdoor', north, EAST, true), { facing: 'east', half: 'top' }, 'on a wall it faces out of it');
    assert.deepEqual(from('oak_door', north), { facing: 'north', half: 'lower' });
    assert.deepEqual(from('red_bed', north), { facing: 'north', part: 'foot' });
    assert.deepEqual(from('furnace', north), { facing: 'south' }, 'its front to the player');
    assert.deepEqual(from('barrel', { x: 0, y: -1, z: 0.2 }), { facing: 'up' });
    assert.deepEqual(from('observer', { x: 0, y: -1, z: 0.2 }), { facing: 'down' });
    assert.deepEqual(from('oak_log', north), { axis: 'y' });
    assert.deepEqual(from('oak_log', north, EAST), { axis: 'x' });
    assert.deepEqual(from('ladder', north, SOUTH), { facing: 'south' });
    assert.deepEqual(from('ladder', north), { facing: null }, 'no ladder on a floor');
    assert.deepEqual(from('hopper', north, SOUTH), { facing: 'north' }, 'into the block clicked');
    assert.deepEqual(from('hopper', north, DOWN), { facing: 'down' });
    assert.deepEqual(from('stone', north), {});
    assert.deepEqual(from('oak_stairs', { x: 1, y: 0, z: 1 }), { facing: null, half: 'bottom' }, 'exactly between two');
});

test('on Bedrock a barrel faces up only from right beside the spot and higher', () => {
    const target = { x: 1, y: 64, z: 2 }, up = { facing: 'up' };
    const [side] = sidesFor('barrel', up, target, [{ x: 0, y: -1, z: 0 }], BEDROCK);
    const from = (dx, dy) => clickGives('barrel', up, { x: 1.5 - dx, y: 64 + dy, z: 2.5 }, side);
    assert.ok(from(1, 2.62) && from(1.3, 3));
    assert.ok(!from(1, 1.62), 'from flat ground it faces the player');
    assert.ok(!from(1.8, 2.62), 'too far to the side');
    assert.ok(!from(1.45, 2.62), 'too near the line to tell');
    const [level] = sidesFor('barrel', { facing: 'west' }, target, [{ x: 0, y: -1, z: 0 }], BEDROCK);
    assert.ok(clickGives('barrel', { facing: 'west' }, { x: 0.5, y: 65.62, z: 2.5 }, level));
    assert.deepEqual(sidesFor('observer', up, target, DIRS, BEDROCK).map(({ d }) => d.y), [1, 0, 0, 0, 0], 'an observer looks up from under the spot');
    const goal = new GoalPlacedAs('barrel', up, target, [side]);
    assert.ok(goal.isEnd({ x: 2, y: 65, z: 2 }) && !goal.isEnd({ x: 2, y: 64, z: 2 }) && !goal.isEnd({ x: 3, y: 65, z: 2 }));
});

test('on Bedrock a trapdoor on a wall faces the player, and so does a gate', () => {
    const north = { x: 0.3, y: -0.5, z: -1 }, from = (name, face) => comesOut(name, { look: north, face, upper: false, turning: BEDROCK }).facing;
    assert.equal(from('oak_trapdoor', EAST), 'south');
    assert.equal(from('oak_trapdoor', UP), 'south');
    assert.equal(from('oak_fence_gate', UP), 'south');
    assert.equal(from('campfire', UP), 'north');
});

test('what no placing gives is told, and what a new block has anyway is no trouble', () => {
    assert.deepEqual(unsettable('oak_stairs', { facing: 'north', half: 'top' }), []);
    assert.deepEqual(unsettable('oak_stairs', { facing: 'north', shape: 'inner_left' }), ['shape=inner_left']);
    assert.deepEqual(unsettable('oak_trapdoor', { facing: 'north', open: 'false', waterlogged: 'false' }), []);
    assert.deepEqual(unsettable('oak_trapdoor', { open: 'true' }), ['open=true']);
    assert.deepEqual(unsettable('stone_slab', { type: 'double' }), ['type=double']);
    assert.deepEqual(unsettable('oak_door', { half: 'lower', hinge: 'left' }), ['hinge=left']);
    assert.deepEqual(unsettable('hopper', { facing: 'up' }), ['facing=up']);
    assert.equal(isTurned('oak_trapdoor', { open: 'false' }), false);
    assert.equal(isTurned('oak_trapdoor', { half: 'top' }), true);
});

test('only the neighbors whose side can give the states are built off', () => {
    const target = { x: 1, y: 64, z: 2 };
    const sides = (name, wanted) => sidesFor(name, wanted, target, DIRS).map(({ d }) => [d.x, d.y, d.z].join());
    assert.deepEqual(sides('oak_log', { axis: 'x' }), ['1,0,0', '-1,0,0']);
    assert.deepEqual(sides('stone_slab', { type: 'top' }), ['0,1,0', '1,0,0', '-1,0,0', '0,0,1', '0,0,-1'], 'not off the floor');
    assert.deepEqual(sides('ladder', { facing: 'south' }), ['0,0,-1']);
    assert.equal(sides('oak_stairs', { facing: 'north', half: 'bottom' }).includes('0,1,0'), false, 'not off the ceiling');
    assert.equal(sidesInWords('oak_log', { axis: 'x' }), 'to the west or to the east');
    assert.equal(sidesInWords('stone_slab', { type: 'bottom' }), 'below, to the west, to the east, to the north or to the south');
    const [side] = sidesFor('stone_slab', { type: 'top' }, target, [{ x: 1, y: 0, z: 0 }]);
    assert.deepEqual(side.point, { x: 2, y: 64.75, z: 2.5 });
});

test('a side can be clicked for a state only looking the right way, at a side turned to the eye, within reach', () => {
    const top = { point: { x: 1.5, y: 64, z: 2.5 }, face: UP }, east = { facing: 'east' };
    assert.ok(clickGives('oak_stairs', east, { x: -0.5, y: 65.62, z: 2.5 }, top));
    assert.ok(!clickGives('oak_stairs', east, { x: 3.5, y: 65.62, z: 2.5 }, top), 'looks west');
    assert.ok(clickGives('furnace', east, { x: 3.5, y: 65.62, z: 2.5 }, top), 'a furnace faces back');
    assert.ok(!clickGives('oak_stairs', east, { x: -0.5, y: 62, z: 2.5 }, top), 'the top face is turned away from an eye below it');
    assert.ok(!clickGives('oak_stairs', east, { x: -5.5, y: 65.62, z: 2.5 }, top), 'out of reach');
});

test('the place to stand is on the side the player would stand on, never in the spot itself', () => {
    const target = { x: 1, y: 64, z: 2 };
    const goal = (name, wanted, dirs = [{ x: 0, y: -1, z: 0 }]) => new GoalPlacedAs(name, wanted, target, sidesFor(name, wanted, target, dirs));
    const stair = goal('oak_stairs', { facing: 'east' });
    assert.deepEqual([stair.x, stair.y, stair.z], [-1, 64, 2]);
    assert.ok(stair.isEnd({ x: -1, y: 64, z: 2 }) && stair.isEnd({ x: 0, y: 64, z: 2 }));
    assert.ok(!stair.isEnd({ x: 3, y: 64, z: 2 }), 'east of it looks west');
    assert.ok(!stair.isEnd({ x: 1, y: 64, z: 2 }), 'standing in the spot');
    const furnace = goal('furnace', { facing: 'east' });
    assert.deepEqual([furnace.x, furnace.z], [3, 2]);
    // A barrel that opens upward is placed looking down at the floor, from right beside it.
    const barrel = goal('barrel', { facing: 'up' });
    assert.ok(barrel.isEnd({ x: 2, y: 64, z: 2 }) && !barrel.isEnd({ x: 4, y: 64, z: 2 }));
    // A log along x goes against a block to the east of the spot, clicked from the west of it.
    const log = goal('oak_log', { axis: 'x' }, [{ x: 1, y: 0, z: 0 }]);
    assert.ok(log.isEnd({ x: -1, y: 64, z: 2 }) && !log.isEnd({ x: 3, y: 64, z: 2 }));
});

test('states a new block has by itself can be asked for, and don\'t say how it is placed', () => {
    for (const [name, wanted] of [['furnace', { facing: 'north', lit: 'false' }], ['oak_stairs', { facing: 'north', shape: 'straight' }], ['chest', { facing: 'north', type: 'single' }], ['oak_door', { facing: 'north', open: 'false' }]]) {
        assert.deepEqual(unsettable(name, wanted), [], name);
        assert.deepEqual(placedStates(name, wanted), { facing: 'north' }, name);
    }
    assert.deepEqual(unsettable('campfire', { lit: 'true' }), []);
    assert.deepEqual(unsettable('campfire', { lit: 'false' }), ['lit=false']);
    assert.deepEqual(unsettable('chest', { type: 'left' }), ['type=left']);
    assert.deepEqual(placedStates('oak_slab', { type: 'bottom', waterlogged: 'false' }), { type: 'bottom' });
});
