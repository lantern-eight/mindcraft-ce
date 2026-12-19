// SPDX-License-Identifier: CC0-1.0
// The pathfinder doesn't build with what the bot is collecting (bot.reserved_blocks, set by collectBlock): a bot
// sent for dirt otherwise bridges with the dirt it has dug. The search's count and the executor's pick both leave
// it out, and once the reservation runs out it is building blocks again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import pf from 'mineflayer-pathfinder';
import { pathfinderBot } from './helpers/pathfinder_bot.js';

const flat = (x, y) => y <= 69 ? 'stone' : 'air';

test('blocks being collected are not built with, until the reservation runs out', t => {
    const bot = pathfinderBot({ blocks: flat, position: new Vec3(0.5, 70, 0.5), items: [{ name: 'dirt', count: 7 }, { name: 'cobblestone', count: 3 }] });
    t.after(() => bot.end());
    const movements = new pf.Movements(bot);
    bot.reserved_blocks = new Map([['dirt', Date.now() + 60000]]);
    assert.equal(movements.countScaffoldingItems(), 3);
    assert.equal(movements.getScaffoldingItem().name, 'cobblestone');
    bot.reserved_blocks.set('dirt', Date.now() - 1);
    assert.equal(movements.countScaffoldingItems(), 10);
    assert.equal(movements.getScaffoldingItem().name, 'dirt');
});
