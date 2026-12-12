// SPDX-License-Identifier: CC0-1.0
// A stair faces the way the bot looks as it clicks; where it stands decides that, as for a player.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clickPoint, facingFrom, clicksFacing, GoalStairFacing } from '../src/agent/library/stair_facing.js';

const UP = { x: 0, y: 1, z: 0 }, SOUTH = { x: 0, y: 0, z: 1 };

test('the point clicked sets the half: the middle of a top face, or a quarter up or down a side', () => {
    assert.deepEqual(clickPoint({ x: 1, y: 63, z: 2 }, UP, 'bottom'), { x: 1.5, y: 64, z: 2.5 });
    assert.deepEqual(clickPoint({ x: 1, y: 64, z: 1 }, SOUTH, 'top'), { x: 1.5, y: 64.75, z: 2 });
    assert.deepEqual(clickPoint({ x: 1, y: 64, z: 1 }, SOUTH, 'bottom'), { x: 1.5, y: 64.25, z: 2 });
});

test('a look faces the compass point nearest its heading, north being toward -z', () => {
    const eye = { x: 0, y: 65.62, z: 0 };
    assert.equal(facingFrom(eye, { x: 0.2, y: 64, z: -3 }), 'north');
    assert.equal(facingFrom(eye, { x: 3, y: 64, z: 1 }), 'east');
    assert.equal(facingFrom(eye, { x: -1, y: 64, z: 3 }), 'south');
    assert.equal(facingFrom(eye, { x: -3, y: 64, z: 0 }), 'west');
    assert.equal(facingFrom(eye, { x: 2, y: 64, z: 2 }), null, 'exactly between two');
    assert.equal(facingFrom(eye, { x: 0, y: 64, z: 0 }), null, 'straight down');
});

test('a point can be clicked facing a way only looking that way, at a side turned to the eye, within reach', () => {
    const top = { x: 1.5, y: 64, z: 2.5 };
    assert.ok(clicksFacing({ x: -0.5, y: 65.62, z: 2.5 }, top, UP, 'east'));
    assert.ok(!clicksFacing({ x: 3.5, y: 65.62, z: 2.5 }, top, UP, 'east'), 'looks west');
    assert.ok(!clicksFacing({ x: -0.5, y: 62, z: 2.5 }, top, UP, 'east'), 'the top face is turned away from an eye below it');
    assert.ok(!clicksFacing({ x: -5.5, y: 65.62, z: 2.5 }, top, UP, 'east'), 'out of reach');
});

test('the place to stand is behind the spot, the other way from its facing, out of the spot itself', () => {
    const target = { x: 1, y: 64, z: 2 };
    const goal = new GoalStairFacing(target, 'east', [{ point: { x: 1.5, y: 64, z: 2.5 }, face: UP }]);
    assert.deepEqual([goal.x, goal.y, goal.z], [-1, 64, 2], 'the walk heads two blocks west');
    assert.ok(goal.isEnd({ x: -1, y: 64, z: 2 }));
    assert.ok(goal.isEnd({ x: 0, y: 64, z: 2 }));
    assert.ok(!goal.isEnd({ x: 3, y: 64, z: 2 }), 'east of it looks west');
    assert.ok(!goal.isEnd({ x: 1, y: 64, z: 2 }), 'standing in the spot');
});
