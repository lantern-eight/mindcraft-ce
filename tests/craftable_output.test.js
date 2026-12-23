// SPDX-License-Identifier: CC0-1.0
// !craftable lists what the bot can craft in name order, headed with how many there are, so a long list reads
// as a summary first and the same inventory gives the same list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import { getItemId } from '../src/utils/mcdata.js';
import { executeCommand } from '../src/agent/commands/index.js';
import { loadGameData } from './helpers/game_data.js';

// An agent whose bot can craft exactly these items, with no crafting table about.
async function agentThatCrafts(names) {
    await loadGameData();
    const ids = new Set(names.map(getItemId));
    const bot = {
        entity: { position: new Vec3(0, 64, 0) },
        inventory: { items: () => [] },
        findBlocks: () => [],
        blockAt: () => null,
        recipesFor: id => (ids.has(id) ? [{}] : []),
    };
    return { name: 'Bot', bot, blocked_actions: [], actions: { currentActionLabel: '' }, isIdle: () => true, prompter: { profile: {} } };
}

test('!craftable lists the items in name order, headed with the count', async () => {
    const reply = await executeCommand(await agentThatCrafts(['spruce_wood', 'ladder', 'spruce_planks']), '!craftable');
    assert.match(reply, /CRAFTABLE_ITEMS \(3\):\n- ladder\n- spruce_planks\n- spruce_wood/);
});

test('!craftable says none when nothing can be crafted', async () => {
    const reply = await executeCommand(await agentThatCrafts([]), '!craftable');
    assert.match(reply, /CRAFTABLE_ITEMS: none/);
});
