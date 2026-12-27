// SPDX-License-Identifier: CC0-1.0
// A route through a shut gate has a click on it. When someone opens the gate while the bot walks up, that click would
// shut it in the bot's face, so it isn't made. A click that is there to shut a gate behind the bot still is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Vec3 } from 'vec3';
import pf from 'mineflayer-pathfinder';
import { pathfinderBot } from './helpers/pathfinder_bot.js';

const require = createRequire(import.meta.url);
const GATE = new Vec3(4, 70, 0);
const EDITIONS = {
    Java: { version: undefined, name: 'oak_fence_gate', state: open => ({ facing: 'east', in_wall: false, open, powered: false }) },
    Bedrock: { version: 'bedrock_1.26.70', name: 'fence_gate', state: open => ({ 'minecraft:cardinal_direction': 'east', in_wall_bit: 0, open_bit: open ? 1 : 0 }) },
};
// A corridor one wide along x, walls two high, with the gate across it.
const corridor = (x, y, z) => (y <= 69 || (y <= 71 && z !== 0) ? 'stone' : 'air');

for (const [edition, { version, name, state }] of Object.entries(EDITIONS)) {
    const setGate = (bot, open) => {
        const Block = require('prismarine-block')(bot.registry);
        bot.world.setBlockStateId(GATE, Block.fromProperties(name, state(open), 0).stateId);
    };
    // Walks the bot through the gate and answers how the clicks on it found it: [open, ...].
    async function walk(t, { openAt = null, closing = false } = {}) {
        const bot = pathfinderBot({ blocks: corridor, position: new Vec3(0.5, 70, 0.5), version });
        t.after(() => bot.end());
        let open = false;
        const found = [];
        setGate(bot, false);
        bot.activateBlock = async block => { assert.deepEqual(block.position, GATE); found.push(open); open = !open; setGate(bot, open); };
        // As good-neighbor rules do: a click that shuts the gate, on the node after the one past it.
        if (closing) bot.on('path_update', ({ path }) => {
            const past = path.findIndex(step => Math.floor(step.x) === GATE.x + 2);
            if (past > 0 && !path[past].toPlace.length) path[past].toPlace.push({ x: GATE.x, y: GATE.y, z: GATE.z, dx: 0, dy: 0, dz: 0, useOne: true, closing: true });
        });
        bot.pathfinder.movements.canDig = false;
        bot.pathfinder.setGoal(new pf.goals.GoalBlock(8, 70, 0));
        for (let tick = 0; tick < 300 && bot.entity.position.x < 7.7; tick++) {
            if (openAt !== null && !open && bot.entity.position.x >= openAt) { open = true; setGate(bot, true); }
            await bot.tick();
        }
        assert.ok(bot.entity.position.x >= 7.7, `through the gate, at ${bot.entity.position}`);
        return { found, open };
    }

    test(`${edition}: a gate opened by someone else while the bot walks up to it is walked through, not clicked`, async t => {
        assert.deepEqual(await walk(t, { openAt: 2 }), { found: [], open: true });
    });

    test(`${edition}: a gate still shut is clicked open once`, async t => {
        assert.deepEqual(await walk(t), { found: [false], open: true });
    });

    test(`${edition}: a click that is there to shut it behind the bot is made on the open gate`, async t => {
        assert.deepEqual(await walk(t, { closing: true }), { found: [false, true], open: false });
    });
}
