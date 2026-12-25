// SPDX-License-Identifier: CC0-1.0
// Where modules add to what a model is told: standing instructions (INSTRUCTIONS), which go in the system prompt,
// and how things stand (SITUATION), which goes in the block sent after the conversation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Prompter } from '../src/models/prompter.js';
import { INSTRUCTIONS, SITUATION } from '../src/models/points.js';
import { defineModule, runAlone } from '../src/agent/framework/index.js';
import { setSettings } from '../src/agent/settings.js';
import { getCommand } from '../src/agent/commands/index.js';

const originals = {};
test.before(() => { for (const name of ['!stats', '!entities', '!nearbyBlocks', '!inventory']) { originals[name] = getCommand(name).perform; getCommand(name).perform = () => Promise.resolve(name); } });
test.after(() => { for (const [name, perform] of Object.entries(originals)) getCommand(name).perform = perform; });

function prompterWith(setup) {
    setSettings({ base_profile: 'assistant', num_examples: 0, blocked_actions: [], use_function_calling: true, use_brain_agent: true, log_all_prompts: false });
    const agent = { name: 'TestBot', history: { memory: '' }, blocked_actions: [], actions: { currentActionLabel: '' },
        bot: { entity: { position: { x: 0, y: 64, z: 0 } }, game: { dimension: 'overworld' }, inventory: {} } };
    const prompter = agent.prompter = new Prompter(agent, { name: 'TestBot', model: 'ollama/test', cooldown: 0 });
    const sent = [];
    prompter.brain_model = prompter.chat_model = prompter.task_model = { constructor: { prefix: 'replay' }, params: {}, model_name: 'test',
        sendToolRequest: (turns, system) => { sent.push({ turns, system }); return Promise.resolve(['ok', []]); } };
    if (setup) runAlone(defineModule({ name: 'helper', setup }), agent);
    return { prompter, sent };
}
const ask = [{ role: 'user', content: 'Player: hello' }];

test('standing instructions go at the end of the system prompt, for the roles a module names', async () => {
    const { prompter, sent } = prompterWith(ctx => ctx.intercept(INSTRUCTIONS, 'notes',
        (next, text, role) => next(role === 'brain' ? `${text}\nHOUSE RULES: no griefing` : text, role)));
    await prompter.handleRequest('brain', ask);
    await prompter.handleRequest('conversation', ask);
    assert.match(sent[0].system, /HOUSE RULES: no griefing/);
    assert.doesNotMatch(sent[1].system, /HOUSE RULES/);
});

test('how things stand goes in the block after the conversation, and is not kept in it', async () => {
    let turn = 0;
    const { prompter, sent } = prompterWith(ctx => ctx.intercept(SITUATION, 'facts', (next, role) => [...next(role), `Look ${++turn} for ${role}`]));
    await prompter.handleRequest('brain', ask);
    await prompter.handleRequest('brain', ask);
    assert.match(sent[0].turns.at(-1).content, /Look 1 for brain/);
    assert.match(sent[1].turns.at(-1).content, /Look 2 for brain/);
    assert.equal(sent[1].turns.length, 2, 'only this turn\'s');
    assert.equal(ask.length, 1);
});

test('with no module a request reads as it did', async () => {
    const plain = prompterWith(null);
    await plain.prompter.handleRequest('brain', ask);
    assert.doesNotMatch(plain.sent[0].system + plain.sent[0].turns.at(-1).content, /\$SITUATION|undefined/);
});
