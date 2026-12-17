// SPDX-License-Identifier: CC0-1.0
// A prompt shows the agent its own commands alone (src/models/prompter.js): one the agent hasn't got, blocked by
// its profile, withheld by a module, or a module's that is off, adds nothing to $STATS or $INVENTORY, and no
// example that uses it is shown.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Prompter } from '../src/models/prompter.js';
import settings from '../src/agent/settings.js';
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

test('an example that uses a command the agent hasn\'t got is never shown', async (t) => {
    t.mock.method(console, 'log', () => {});
    const agent = { name: 'TestBot', bot: new EventEmitter(), blocked_actions: ['!collectBlocks'] };
    const prompter = Object.create(Prompter.prototype);
    prompter.agent = agent;
    prompter.embedding_model = null;
    prompter.skill_libary = { initSkillLibrary: async () => {} };
    // The look commands are the vision module's, which is off here; !collectBlocks is blocked.
    prompter.profile = { conversation_examples: [
        [{ role: 'user', content: 'd7297: look here' }, { role: 'assistant', content: 'Okay! !lookAtPlayer("d7297", "at")' }],
        [{ role: 'user', content: 'd7297: get me some wood here' }, { role: 'assistant', content: 'Sure! !collectBlocks("oak_log", 4)' }],
        [{ role: 'user', content: 'd7297: what do you have here' }, { role: 'assistant', content: 'Let me look. !inventory' }],
        [{ role: 'user', content: 'd7297: hi there' }, { role: 'assistant', content: 'Hi!' }],
    ] };
    const saved = settings.num_examples;
    settings.num_examples = 4;
    try {
        await prompter.initExamples();
        const message = await prompter.convo_examples.createExampleMessage([{ role: 'user', content: 'd7297: look here' }]);
        assert.doesNotMatch(message, /lookAtPlayer|collectBlocks/);
        assert.match(message, /!inventory/);
        assert.match(message, /Hi!/);
    } finally { settings.num_examples = saved; }
});
