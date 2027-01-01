// SPDX-License-Identifier: CC0-1.0
// A bot that stands with its middle past the edge of a block is held up by that block alone. When its route digs the block,
// it gets to the middle of it first, and comes down with it. Dug from the edge, it lets the bot fall beside it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import pf from 'mineflayer-pathfinder';
import { pathfinderBot, VERSION } from './helpers/pathfinder_bot.js';
import { needsBedrockLibraries } from './helpers/bedrock_libraries.js';
import { BEDROCK_VERSION } from './helpers/game_version.js';

const cliff = (x, y) => x <= 0 && y <= 69 ? 'dirt' : 'air';
const editions = [['Java', VERSION, {}], ['Bedrock', `bedrock_${BEDROCK_VERSION}`, { skip: needsBedrockLibraries }]];

for (const [edition, version, options] of editions) {
    test(`on ${edition}, a route down through the block that holds the bot by its edge is dug from the middle of it`, options, async t => {
        const bot = pathfinderBot({ blocks: cliff, position: new Vec3(1.27, 70, 0.5), version, turn: 0.15 });
        t.after(() => bot.end());
        bot.pathfinder.setGoal(new pf.goals.GoalBlock(0, 67, 0));
        const digs = [];
        for (let tick = 0; tick < 400 && bot.pathfinder.goal; tick++) {
            const dig = bot.pending('dig');
            if (dig) {
                digs.push(`${dig.block.position.x},${dig.block.position.y}`);
                assert.ok(bot.entity.position.x <= 0.7, `${digs.at(-1)} is dug from x ${bot.entity.position.x}`);
                dig.finish();
            }
            await bot.tick();
        }
        await bot.tick(20); // it lands
        assert.ok(digs.includes('0,69'), `it dug ${digs}`);
        assert.equal(bot.entity.position.y, 67, 'it is down where it was sent');
    });
}
