// SPDX-License-Identifier: CC0-1.0
// What a player looks at, worked out from their head's turn over a handful of blocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { blockLookedAt, entityLookedAt, gazeOf, wayLooked } from '../../src/agent/player_looks/gaze.js';

const deg = degrees => degrees * Math.PI / 180;
const player = (yaw, pitch = 0, more = {}) => ({ position: { x: 0.5, y: 64, z: 0.5 }, yaw: 0, headYaw: deg(yaw), pitch: deg(pitch), ...more });
/** Air all round but for these blocks, "x,y,z" -> a name or a block. Null is a cell nobody has seen. */
const land = blocks => (x, y, z) => {
    const there = blocks[`${x},${y},${z}`];
    return there === null ? null : typeof there === 'object' ? there : { name: there ?? 'air', shapes: there ? [[0, 0, 0, 1, 1, 1]] : [] };
};
const lookedAt = (gaze, blocks) => { const met = blockLookedAt(gaze, land(blocks)); return met && [met.block.name, met.x, met.y, met.z]; };

test('the way is told by the head, not the body, in eight ways and up or down', () => {
    const way = (yaw, pitch) => wayLooked(gazeOf(player(yaw, pitch)));
    assert.deepEqual([0, 45, 90, 180, 270].map(yaw => way(yaw)), ['north', 'north-west', 'west', 'south', 'east']);
    assert.deepEqual([way(0, 30), way(90, -45), way(10, 5), way(0, 85), way(0, -88)], ['north and up', 'west and down', 'north', 'straight up', 'straight down']);
    assert.equal(wayLooked(gazeOf({ position: { x: 0, y: 0, z: 0 }, yaw: deg(180), pitch: 0 })), 'south', 'the body\'s turn, where the head\'s isn\'t known');
    assert.equal(gazeOf({ position: { x: 0, y: 0, z: 0 } }), null);
    assert.equal(gazeOf(null), null);
});

test('the block is the first one on the line from the eye', () => {
    assert.deepEqual(lookedAt(gazeOf(player(0)), { '0,65,-5': 'oak_log', '0,65,-8': 'stone' }), ['oak_log', 0, 65, -5]);
    assert.deepEqual(lookedAt(gazeOf(player(0, -45)), { '0,63,-1': 'dirt', '0,63,-2': 'grass_block' }), ['grass_block', 0, 63, -2]);
    assert.deepEqual(lookedAt(gazeOf(player(0, -90)), { '0,63,0': 'grass_block' }), ['grass_block', 0, 63, 0], 'straight down');
    assert.deepEqual(lookedAt(gazeOf(player(270)), { '6,65,0': 'glass' }), ['glass', 6, 65, 0]);
    assert.equal(lookedAt(gazeOf(player(0)), {}), null, 'the sky');
    assert.equal(lookedAt(gazeOf(player(0)), { '0,65,-40': 'stone' }), null, 'too far to tell');
});

test('a block smaller than its cell is met where it is', () => {
    const slab = { name: 'oak_slab', shapes: [[0, 0, 0, 1, 0.5, 1]] };
    assert.deepEqual(lookedAt(gazeOf(player(0)), { '0,65,-3': slab, '0,65,-4': 'stone' }), ['stone', 0, 65, -4], 'over the slab');
    const poppy = { name: 'poppy', shapes: [] };
    assert.deepEqual(lookedAt(gazeOf(player(0, -45)), { '0,64,-1': poppy, '0,63,-2': 'dirt' }), ['poppy', 0, 64, -1], 'a flower has nothing to bump into');
    assert.deepEqual(lookedAt(gazeOf(player(0)), { '0,65,-2': { name: 'water', shapes: [] }, '0,65,-4': 'stone' }), ['stone', 0, 65, -4], 'through water');
});

test('a cell nobody has seen ends the line', () => {
    assert.equal(lookedAt(gazeOf(player(0)), { '0,65,-3': null, '0,65,-5': 'diamond_ore' }), null);
});

test('a mob on the line is found, the nearest first', () => {
    const cow = { name: 'cow', position: { x: 0.5, y: 64, z: -6 }, width: 0.9, height: 1.4 };
    const zombie = { name: 'zombie', position: { x: 0.5, y: 64, z: -9 }, width: 0.6, height: 1.95 };
    const pig = { name: 'pig', position: { x: 4, y: 64, z: -3 }, width: 0.9, height: 0.9 };
    assert.equal(entityLookedAt(gazeOf(player(0)), [zombie, cow, pig]).entity, zombie, 'the eye is over the cow\'s back');
    assert.equal(entityLookedAt(gazeOf(player(0, -5)), [zombie, cow, pig]).entity, cow);
    assert.equal(entityLookedAt(gazeOf(player(0)), [zombie], 5), null, 'a block stands in front of it');
});
