// SPDX-License-Identifier: CC0-1.0
// What a route is built with besides dirt and cobblestone (src/agent/library/route_search.js): the rock a bag fills with
// in the Nether and deep down, after the dirt and cobblestone, on both editions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import pf from 'mineflayer-pathfinder';
import { JUNK_BLOCKS } from '../src/agent/library/route_search.js';
import { pathfinderBot, VERSION } from './helpers/pathfinder_bot.js';

// A gap three blocks wide between the bot and where it is going, with no way round.
const gap = (x, y) => (y === 69 && (x < 2 || x > 4) ? 'stone' : 'air');

for (const [edition, version] of [['Java', VERSION], ['Bedrock', 'bedrock_1.26.70']]) {
    const carrying = (t, items) => {
        const bot = pathfinderBot({ blocks: gap, position: new Vec3(0.5, 70, 0.5), items, version });
        t.after(() => bot.end());
        const movements = bot.pathfinder.movements;
        movements.canDig = false;
        movements.allowParkour = false;
        return { bot, movements };
    };

    test(`${edition}: a gap is bridged with nothing but netherrack in the bag`, async t => {
        const { bot } = carrying(t, [{ name: 'netherrack', count: 8 }]);
        let there = false;
        bot.on('goal_reached', () => { there = true; });
        bot.pathfinder.setGoal(new pf.goals.GoalBlock(6, 70, 0));
        for (let i = 0; i < 400 && !there; i++) { await bot.tick(); bot.pending('place')?.finish(); }
        assert.equal(there, true, 'it is across');
        assert.deepEqual([2, 3, 4].map(x => bot.blockAt(new Vec3(x, 69, 0)).name), ['netherrack', 'netherrack', 'netherrack']);
    });

    test(`${edition}: dirt and cobblestone go first, then the junk, and nothing a bot collects on purpose`, t => {
        const items = ['oak_planks', 'glass', 'stone', 'gravel', ...[...JUNK_BLOCKS].reverse(), 'cobblestone', 'dirt'].map(name => ({ name, count: 2 }));
        const { movements } = carrying(t, items);
        assert.equal(movements.countScaffoldingItems(), 14);
        const used = [];
        for (let item; (item = movements.getScaffoldingItem()) && used.length < 20; item.count = 0) used.push(item.name);
        assert.deepEqual(used, ['dirt', 'cobblestone', ...JUNK_BLOCKS]);
        // What it is collecting is kept, junk or not.
        const { movements: kept, bot: collector } = carrying(t, [{ name: 'tuff', count: 5 }, { name: 'basalt', count: 3 }]);
        collector.reserved_blocks = new Map([['tuff', Date.now() + 60000]]);
        assert.equal(kept.countScaffoldingItems(), 3);
        assert.equal(kept.getScaffoldingItem().name, 'basalt');
        kept.scafoldingBlocks = [];
        assert.equal(kept.countScaffoldingItems(), 0, 'movements that may not build do not');
    });
}

test('a version without some of them builds with the ones it has', t => {
    const bot = pathfinderBot({ blocks: gap, position: new Vec3(0.5, 70, 0.5), version: '1.12.2' });
    t.after(() => bot.end());
    assert.equal(bot.registry.itemsByName.blackstone, undefined);
    const ids = new pf.Movements(bot).scaffoldingItemIds();
    assert.deepEqual(ids.map(id => bot.registry.items[id].name), ['dirt', 'cobblestone', 'netherrack']);
});
