// SPDX-License-Identifier: CC0-1.0
// To dig a block the bot turns only as far as the nearest part of it in view, as a player moves the crosshair
// just onto it, and mineflayer's own turn to the block's middle is passed over.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import { aimPoints, facingOf, aimDigs } from '../../src/agent/fairplay/dig_aim.js';
import { attach } from '../helpers/attach.js';

const degrees = radians => radians * 180 / Math.PI;

test('the nearest aim on a block is on a side facing the eye, just in from the edge nearest the crosshair', () => {
    // Eye at 0.5, 1.62, 0.5, looking level toward -z (yaw 0). The block ahead and one up, at 0, 2, -1.
    const eye = new Vec3(0.5, 1.62, 0.5), facing = facingOf(0, 0);
    // The eye is below the block, so its underside is in view, and the far edge of the underside is nearest a
    // level look: the crosshair moves up only until it is on the block.
    const [best] = aimPoints(eye, facing, [0, 2, -1, 1, 3, 0]);
    assert.deepEqual([best.normal.x, best.normal.y, best.normal.z], [0, -1, 0], 'the underside');
    assert.ok(best.point.y === 2 && Math.abs(best.point.z + 0.92) < 1e-9, `just in from the far edge: ${best.point}`);
    // The middle of the block is about 41 degrees up; that edge, about 15.
    assert.ok(degrees(best.angle) < 16, `${degrees(best.angle)}`);
});

test('no side facing away from the eye is aimed at', () => {
    const eye = new Vec3(0.5, 1.62, 0.5);
    for (const aim of aimPoints(eye, facingOf(0, 0), [0, 2, -1, 1, 3, 0])) {
        const away = aim.point.minus(eye).dot(aim.normal);
        assert.ok(away < 0, `side ${aim.normal} faces the eye`);
    }
    // The block overhead shows only its underside.
    const sides = new Set(aimPoints(eye, facingOf(0, 0), [0, 2, 0, 1, 3, 1]).map(a => `${a.normal}`));
    assert.deepEqual([...sides], [`${new Vec3(0, -1, 0)}`]);
});

function fakeBot({ clear = true } = {}) {
    const calls = [];
    const bot = {
        entity: { position: new Vec3(0.5, 0, 0.5), eyeHeight: 1.62, yaw: 0, pitch: 0 },
        world: {
            // A clear line reaches the block asked about; a blocked one meets another block first.
            raycast: (from, dir, range) => (clear ? { position: target } : { position: new Vec3(9, 9, 9) }),
        },
        lookAt: async (point, force) => { calls.push(['lookAt', point, force]); },
        dig: async function (block, forceLook, digFace) {
            // As mineflayer does: turn to the middle of the side it is given, then dig.
            if (forceLook !== 'ignore') {
                const face = digFace?.x !== undefined ? digFace : new Vec3(0, 0, 0);
                await bot.lookAt(block.position.offset(0.5 + face.x / 2, 0.5 + face.y / 2, 0.5 + face.z / 2), forceLook);
            }
            calls.push(['dig', block.position, forceLook, digFace]);
        },
    };
    const target = new Vec3(0, 1, -1);
    attach(bot, aimDigs);
    return { bot, calls, block: { position: target, name: 'deepslate', shapes: [[0, 0, 0, 1, 1, 1]] } };
}

test('a dig the pathfinder asks for turns to the nearest part of the block, and mineflayer turns no further', async () => {
    const { bot, calls, block } = fakeBot();
    await bot.dig(block, true);
    assert.equal(calls.length, 2, `one look and the dig: ${JSON.stringify(calls)}`);
    const [[kind, point], [, , forceLook, face]] = calls;
    assert.equal(kind, 'lookAt');
    // The block is at eye level: the near side, at the grid point nearest eye height.
    assert.ok(point.z === 0 && Math.abs(point.y - 1.605) < 1e-9, `at the near side, level with the eye: ${point}`);
    assert.equal(forceLook, true);
    assert.deepEqual([face.x, face.y, face.z], [0, 0, 1], 'dug on the side looked at');
    await bot.lookAt(new Vec3(3, 1, 3), true);
    assert.deepEqual(calls[2].slice(0, 1), ['lookAt'], 'only that one look was passed over: the next is made');
});

test('a block with no side in a clear line, or a dig asked for with a side of its own, is dug as mineflayer digs it', async () => {
    const hidden = fakeBot({ clear: false });
    await hidden.bot.dig(hidden.block, true);
    assert.deepEqual(hidden.calls.map(c => c[0]), ['lookAt', 'dig']);
    assert.ok(hidden.calls[0][1].equals(new Vec3(0.5, 1.5, -0.5)), 'the middle, as before');

    const own = fakeBot();
    await own.bot.dig(own.block, true, new Vec3(0, 1, 0));
    assert.ok(own.calls[0][1].equals(new Vec3(0.5, 2, -0.5)), 'the side it was given');

    const ignore = fakeBot();
    await ignore.bot.dig(ignore.block, 'ignore');
    assert.deepEqual(ignore.calls.map(c => c[0]), ['dig'], 'no look at all');
});
