// SPDX-License-Identifier: CC0-1.0
// $STATS and $INVENTORY in a prompt read out the agent's own commands (src/models/prompter.js): one the agent
// hasn't got, blocked by its profile or withheld by a module, adds nothing, and the prompt is still made.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Prompter } from '../src/models/prompter.js';
import { COMMANDS } from '../src/agent/commands/points.js';
import { attach } from './helpers/attach.js';

test('a prompt\'s stats leave out the commands the agent hasn\'t got', async () => {
    const agent = { name: 'TestBot', bot: new EventEmitter(), blocked_actions: ['!entities', '!nearbyBlocks'] };
    attach(agent, ctx => {
        ctx.register(COMMANDS, { name: '!stats', description: 'stats', params: {}, perform: () => 'STATS' }, { replace: true });
        ctx.register(COMMANDS, { name: '!inventory' }, { withhold: true });
    });
    const prompter = Object.create(Prompter.prototype);
    prompter.agent = agent;
    prompter.profile = {};
    assert.equal(await prompter.replaceStrings('[$STATS] [$INVENTORY]', []), '[STATS] []');
});
