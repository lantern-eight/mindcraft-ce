// SPDX-License-Identifier: CC0-1.0
// placeBlock walks nearer when the block it will click is out of a hand's reach of the eye. Its first test
// goes by the feet's distance to the spot, and between 4.3 and 4.5 blocks off on level ground that passes
// while the floor under the spot is 4.6 from the eye: the click was then refused with "Move closer first".
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import registryFactory from 'prismarine-registry';
import { placeBlock } from '../src/agent/library/skills.js';

// A bot on a stone floor at y 63, asked to put a torch on it at `dest`. A walk moves it to `walkTo`.
function botAt(feet, dest, walkTo) {
    const placedFrom = [], goals = [];
    const bot = {
        output: '', interrupt_code: false, modes: { isOn: () => false, pause() {}, unpause() {} }, game: { gameMode: 'survival' },
        registry: registryFactory('1.21.4'), version: '1.21.4',
        entity: { position: feet.clone(), eyeHeight: 1.62, height: 1.8, width: 0.6 },
        blockAt: position => ({ name: position.y >= dest.y ? 'air' : 'stone', position, boundingBox: position.y >= dest.y ? 'empty' : 'block' }),
        inventory: { findInventoryItem: () => ({ name: 'torch', type: 1 }) },
        equip: () => Promise.resolve(), lookAt: () => Promise.resolve(),
        pathfinder: {
            getPathFromTo: function* () { yield { result: { status: 'success', path: [] } }; },
            setMovements() {}, setGoal() {}, stop() {},
            goto: async goal => { goals.push(goal); bot.entity.position = walkTo.clone(); },
        },
        placeBlock: async () => { placedFrom.push(bot.entity.position.clone()); },
    };
    return { bot, placedFrom, goals };
}

const eyeToFloor = (feet, dest) => {
    const eye = feet.offset(0, 1.62, 0);
    const near = (v, low) => Math.max(low, Math.min(low + 1, v));
    return eye.distanceTo(new Vec3(near(eye.x, dest.x), near(eye.y, dest.y - 1), near(eye.z, dest.z)));
};

test('a spot within 4.5 of the feet whose floor is out of the eye\'s reach is walked nearer to', async () => {
    const dest = new Vec3(10, 64, 0);
    const feet = new Vec3(5.72, 64, 0.5); // 4.31 from the spot's corner by the feet
    assert.ok(feet.distanceTo(dest) <= 4.5, 'the feet test alone lets it stand');
    assert.ok(eyeToFloor(feet, dest) > 4.5, 'and the floor to click is out of reach');
    const { bot, placedFrom, goals } = botAt(feet, dest, new Vec3(7.5, 64, 0.5));
    await placeBlock(bot, 'torch', dest.x, dest.y, dest.z, 'bottom');
    assert.equal(goals.length, 1, 'one walk nearer');
    assert.equal(placedFrom.length, 1);
    assert.ok(eyeToFloor(placedFrom[0], dest) <= 4.5, 'clicked from within reach');
});

test('a spot whose floor the eye reaches is clicked from where the bot stands', async () => {
    const dest = new Vec3(10, 64, 0);
    const feet = new Vec3(7.5, 64, 0.5);
    const { bot, placedFrom, goals } = botAt(feet, dest, new Vec3(0, 64, 0));
    await placeBlock(bot, 'torch', dest.x, dest.y, dest.z, 'bottom');
    assert.equal(goals.length, 0);
    assert.equal(placedFrom.length, 1);
});

test('with no way nearer, the placement is still tried from where the bot stands', async () => {
    const dest = new Vec3(10, 64, 0);
    const feet = new Vec3(5.72, 64, 0.5);
    const { bot, placedFrom } = botAt(feet, dest, feet);
    bot.pathfinder.goto = () => Promise.reject(Object.assign(new Error('No path to the goal!'), { name: 'NoPath' }));
    await placeBlock(bot, 'torch', dest.x, dest.y, dest.z, 'bottom');
    assert.deepEqual(placedFrom, [feet]);
});
