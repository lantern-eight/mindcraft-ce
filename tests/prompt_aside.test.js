// SPDX-License-Identifier: CC0-1.0
// A text asked for outside the conversation: in the bot's voice, of the model that speaks for it, and metered.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Prompter } from '../src/models/prompter.js';
import { BRAIN_DISCONNECTED } from '../src/models/failure_replies.js';
import { INSTRUCTIONS } from '../src/models/points.js';
import { setSettings } from '../src/agent/settings.js';
import { attach } from './helpers/attach.js';

function setup(reply) {
    setSettings({ base_profile: 'assistant', use_function_calling: true });
    const agent = { name: 'Andy', bot: {} };
    const prompter = agent.prompter = new Prompter(agent, { name: 'Andy', model: 'ollama/main', rp_model: 'ollama/voice', embedding: false, usage_budget: {} });
    const asked = [];
    prompter.rp_model.sendRequest = (messages, system) => { asked.push({ messages, system }); return Promise.resolve(reply); };
    prompter.chat_model.sendRequest = () => assert.fail('the main model has no part in it');
    return { agent, prompter, asked };
}

test('it goes to the model that speaks for the bot, with who the bot is, and what it thought is left out', async () => {
    const { agent, prompter, asked } = setup('<think>hm</think>Dear diary.');
    attach(agent, ctx => ctx.intercept(INSTRUCTIONS, 'character', (next, text, role) => next(role === 'rp' ? `${text} You are gruff.` : text, role)));
    assert.equal(await prompter.promptAside('diary', 'Write.', 'Today: nothing.'), 'Dear diary.');
    assert.deepEqual(asked, [{ messages: [{ role: 'user', content: 'Today: nothing.' }], system: 'Write. You are gruff.' }]);
});

test('a request that failed is an error, not a text', async () => {
    await assert.rejects(setup(BRAIN_DISCONNECTED).prompter.promptAside('diary', 'Write.', 'x'), /diary request failed/);
});
