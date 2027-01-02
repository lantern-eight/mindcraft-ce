// SPDX-License-Identifier: CC0-1.0
// A block asked for facing a way is placed from where the game gives it that way, so placeBlock walks there first. The
// bot can slide out of that spot again as it stops, and then it walks back instead of giving up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import { placeBlock } from '../src/agent/library/skills.js';
import { pathfinderBot } from './helpers/pathfinder_bot.js';

const SPOT = new Vec3(0, 70, 0);
const NORTH_OF_IT = new Vec3(0.5, 70, -2.5); // stairs that go up to the north are placed from the south

// A bot on a stone plain that is pushed back to where it stood after each of its first `slides` walks, and a server that
// turns stairs the way the bot looks.
function botWithStairs(t, slides) {
    const bot = pathfinderBot({ blocks: (x, y) => (y <= 69 ? 'stone' : 'air'), position: NORTH_OF_IT, items: [{ name: 'oak_stairs', count: 1 }] });
    const stairs = bot.registry.blocksByName.oak_stairs;
    const Block = bot.blockAt(SPOT).constructor;
    const place = (block, face) => {
        const facing = ['north', 'west', 'south', 'east'][((Math.round(bot.entity.yaw / (Math.PI / 2)) % 4) + 4) % 4];
        const ids = Array.from({ length: stairs.maxStateId - stairs.minStateId + 1 }, (_, i) => stairs.minStateId + i);
        bot.world.setBlockStateId(block.position.plus(face), ids.find(id => {
            const states = Block.fromStateId(id, 0).getProperties();
            return states.facing === facing && states.half === 'bottom' && states.shape === 'straight' && !states.waterlogged;
        }));
        return Promise.resolve();
    };
    const { goto } = bot.pathfinder;
    let walks = 0;
    bot.pathfinder.goto = async goal => {
        await goto(goal);
        if (walks++ < slides) { bot.entity.position = NORTH_OF_IT.clone(); bot.entity.velocity = new Vec3(0, 0, 0); }
    };
    Object.assign(bot, { output: '', modes: { isOn: () => false }, waitForTicks: async () => {}, placeBlock: place, _placeBlockWithOptions: place });
    bot.inventory.findInventoryItem = name => bot.inventory.items().find(item => item.name === name) ?? null;
    let running = true;
    t.after(() => { running = false; bot.end(); });
    void (async () => { while (running) { await bot.tick(); await new Promise(resolve => setTimeout(resolve, 1)); } })();
    return { bot, walks: () => walks };
}
const placeStairs = bot => placeBlock(bot, 'oak_stairs', SPOT.x, SPOT.y, SPOT.z, 'bottom', false, { facing: 'north' });

test('a bot that slides out of the spot it has to place from walks there again', async t => {
    const { bot, walks } = botWithStairs(t, 1);
    assert.equal(await placeStairs(bot), true, bot.output);
    assert.equal(bot.blockAt(SPOT).getProperties().facing, 'north');
    assert.equal(walks(), 2);
});

test('it gives up when it never comes to stand there', async t => {
    const { bot, walks } = botWithStairs(t, Infinity);
    assert.equal(await placeStairs(bot), false);
    assert.match(bot.output, /found no place to stand from where it comes out so/);
    assert.equal(bot.blockAt(SPOT).name, 'air');
    assert.equal(walks(), 3);
});
