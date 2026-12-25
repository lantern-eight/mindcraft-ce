// SPDX-License-Identifier: CC0-1.0
// Good-neighbor rules: whether a block the bot just placed is to stay (kept) or to take down again (temporary).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import Vec3 from 'vec3';
import { withAction } from '../../src/agent/action_context.js';
import { markTemporary, notePathfinderPlacing, placementKind } from '../../src/agent/neighbor/placing.js';
import { attach } from '../helpers/attach.js';

/** A stand-in bot at `feet`, whose pathfinder is or isn't placing a block of its own. */
function botAt(feet, { building = false } = {}) {
    const bot = new EventEmitter();
    bot.entity = { position: new Vec3(...feet), onGround: true };
    bot.pathfinder = { isBuilding: () => building };
    return bot;
}
const block = (x, y, z, name = 'cobblestone') => ({ name, position: new Vec3(x, y, z) });
const inAction = (bot, fn) => withAction({ id: 7, bot, signal: new AbortController().signal, cleanups: new Set() }, fn);

test('a block placed by an action, beside the bot, is kept', async () => {
    const bot = botAt([0.5, 64, 0.5]);
    await inAction(bot, async () => {
        assert.equal(placementKind(bot, block(2, 64, 0, 'oak_planks')), 'kept', 'a wall block');
        assert.equal(placementKind(bot, block(1, 63, 0, 'oak_planks')), 'kept', 'a floor block beside its feet');
    });
    assert.equal(placementKind(bot, block(3, 64, 0, 'torch')), 'kept', 'one placed outside any action (a mode) too');
});

test('a block a module said it will take down again is temporary, though an action places it', async () => {
    const bot = botAt([0.5, 64, 0.5]);
    markTemporary(bot, { x: 1, y: 65, z: 0 });
    await inAction(bot, async () => {
        assert.equal(placementKind(bot, block(1, 65, 0, 'dirt')), 'temporary', 'the lid of a shelter');
        assert.equal(placementKind(bot, block(1, 64, 0, 'dirt')), 'kept', 'and no other cell');
    });
});

test('a block the pathfinder places to move the bot is temporary', () => {
    const bot = botAt([4.5, 64, 0.5], { building: true });
    assert.equal(placementKind(bot, block(5, 63, 0)), 'temporary', 'a bridge block ahead');
});

test('while the pathfinder places, a block an action places is still kept', async () => {
    const bot = botAt([4.5, 64, 0.5], { building: true });
    await inAction(bot, async () => assert.equal(placementKind(bot, block(8, 64, 0, 'oak_planks')), 'kept'));
});

test('outside any action, a block placed straight under the bot, in the air, is temporary: a pillar', () => {
    const bot = botAt([0.5, 65.2, 0.5]);
    bot.entity.onGround = false;
    assert.equal(placementKind(bot, block(0, 64, 0)), 'temporary');
    assert.equal(placementKind(bot, block(0, 62, 0)), 'kept', 'a block further down is no pillar under it');
    assert.equal(placementKind(bot, block(1, 64, 0)), 'kept', 'nor is one beside its column');
});

test('a block an action places under the bot\'s feet is kept: a tower a player asked for goes up that way', async () => {
    const bot = botAt([0.5, 65.2, 0.5]);
    bot.entity.onGround = false;
    await inAction(bot, async () => assert.equal(placementKind(bot, block(0, 64, 0)), 'kept', 'model code jumping and placing'));
    const leaning = botAt([3.4, 64, 0.5]);
    await inAction(leaning, async () => assert.equal(placementKind(leaning, block(3, 63, 0)), 'kept', 'or bridging out over an edge'));
});

test('a block under the feet of a bot leaning out over the edge, outside any action, is temporary', () => {
    // Sneaking at the edge, the bot's middle is over the empty cell it places into.
    const bot = botAt([3.4, 64, 0.5]);
    assert.equal(placementKind(bot, block(3, 63, 0)), 'temporary');
});

test('without a body or a block to judge, a placement is kept', () => {
    assert.equal(placementKind({}, block(0, 64, 0)), 'kept');
    assert.equal(placementKind(botAt([0, 64, 0]), null), 'kept');
});

test('a block the pathfinder set out to place is temporary, though its path was reset before the block landed', async () => {
    // As in the game: the block's own update reaches the pathfinder first, which plans again and stops "placing",
    // and only then does the placement settle and say the block is placed. A step beside the bot, not under it.
    const bot = botAt([0.5, 70, 4.5], { building: true });
    let building = true;
    bot.pathfinder.isBuilding = () => building;
    bot.placeBlock = async (reference, face) => {
        building = false;
        const placed = block(reference.position.x + face.x, reference.position.y + face.y, reference.position.z + face.z, 'dirt');
        bot.emit('blockPlaced', null, placed);
    };
    const stop = attach(bot, ctx => { notePathfinderPlacing(ctx); return ctx.stop; });
    const kinds = [];
    bot.on('blockPlaced', (oldBlock, newBlock) => kinds.push(placementKind(bot, newBlock)));
    await bot.placeBlock(block(-1, 70, 4), new Vec3(0, 1, 0));
    assert.deepEqual(kinds, ['temporary']);
    // An action's own placement while the pathfinder is busy is still the action's: kept.
    building = true;
    await inAction(bot, () => bot.placeBlock(block(3, 69, 4), new Vec3(0, 1, 0)));
    assert.deepEqual(kinds, ['temporary', 'kept']);
    // And a block placed when the pathfinder isn't placing is judged as before.
    await bot.placeBlock(block(5, 69, 4), new Vec3(0, 1, 0));
    assert.deepEqual(kinds, ['temporary', 'kept', 'kept']);
    stop();
    assert.equal(typeof bot.placeBlock, 'function');
});
