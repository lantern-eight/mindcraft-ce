// SPDX-License-Identifier: CC0-1.0
// On chat completions, the stop sequence is left out only for the OpenAI models that refuse one (the o-series
// reasoning models, and GPT-5 and later), whatever provider prefix the endpoint puts on the name. Their reply is cut
// where the stop sequence would have ended it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GPT } from '../src/models/gpt.js';
import { OpenRouter } from '../src/models/openrouter.js';

// Asks a model through a provider whose endpoint answers with `reply`: what it was sent, and what came back.
async function ask(t, Provider, model, { reply = 'ok', params = {} } = {}) {
    t.mock.method(console, 'log', () => {});
    const provider = Object.create(Provider.prototype);
    let sent = null;
    Object.assign(provider, { model_name: model, url: 'http://127.0.0.1:1/v1', params, openai: { chat: { completions: { create: pack => {
        sent = pack;
        return Promise.resolve({ choices: [{ finish_reason: 'stop', message: { content: reply } }] });
    } } } } });
    const text = await provider.sendRequest([{ role: 'user', content: 'hi' }], 'system', '***');
    return { sent, text };
}

const TAKES_ONE = ['qwen2.5', 'qwen2.5:14b', 'gemini-2.5-flash', 'google/gemini-2.5-pro', 'llama3.1:405b', 'qwen3:35b', 'gpt-4o',
    'gpt-4.1-mini', 'gpt-3.5-turbo', 'gpt-35-turbo', 'gpt-oss-120b', 'openai/gpt-oss-20b', 'mistral-small3.1', 'deepseek-v3.1', 'yolo3', 'phi4'];
const REFUSES_ONE = ['o1', 'o1-mini', 'o3', 'o3-mini', 'o4-mini', 'gpt-5', 'gpt-5-mini', 'gpt-5.4-mini', 'gpt-6-luna', 'gpt-6.1-sol',
    'gpt-6.3-astra', 'gpt-7', 'gpt-10-mini', 'openai/gpt-5', 'openai/gpt-6.2-sol', 'openai/gpt-6-luna:batch', 'openai/o3-mini', 'azure:gpt-5-nano'];

for (const Provider of [GPT, OpenRouter]) {
    test(`${Provider.prefix}: models that take a stop sequence are sent one`, async t => {
        for (const model of TAKES_ONE) assert.equal((await ask(t, Provider, model)).sent.stop, '***', model);
    });

    test(`${Provider.prefix}: OpenAI's reasoning models are sent none, with or without a provider prefix`, async t => {
        for (const model of REFUSES_ONE) assert.equal('stop' in (await ask(t, Provider, model)).sent, false, model);
    });

    test(`${Provider.prefix}: a reply that was asked for without the stop sequence ends where it stands`, async t => {
        assert.equal((await ask(t, Provider, 'openai/gpt-6-luna', { reply: 'On my way.***\nPlayer: thanks' })).text, 'On my way.');
        assert.equal((await ask(t, Provider, 'openai/gpt-6-luna', { reply: 'On my way.' })).text, 'On my way.');
        assert.equal((await ask(t, Provider, 'openai/gpt-6-luna', { reply: null })).text, null);
        const params = { stop: ['END', '\nPlayer:'] };
        assert.equal((await ask(t, Provider, 'openai/gpt-6-luna', { params, reply: 'On my way.\nPlayer: thanks END' })).text, 'On my way.', "the params' own");
    });
}
