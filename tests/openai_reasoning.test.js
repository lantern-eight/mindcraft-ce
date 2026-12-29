// SPDX-License-Identifier: CC0-1.0
// How much an OpenAI model reasons has one name on chat completions (`reasoning_effort`) and another on responses
// (`reasoning.effort`), and each refuses the other's. A profile may use either: the request has the right one. A model
// that takes tools on chat completions only with its reasoning off is asked that way once it has said so. OpenAI's own
// API is asked on responses (openai_responses.test.js), so that is for others that have its models.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GPT } from '../src/models/gpt.js';
import { AzureGPT } from '../src/models/azure.js';
import { OpenRouter } from '../src/models/openrouter.js';
import { sendToolRequest } from '../src/models/_tool_request.js';

const turns = [{ role: 'user', content: 'hi' }];
const tools = [{ type: 'function', function: { name: 'stats', description: 'Stats', parameters: { type: 'object', properties: {} } } }];
const NESTED = { reasoning: { effort: 'low' } }, FLAT = { reasoning_effort: 'low' };
const ELSEWHERE = 'http://127.0.0.1:1/v1';
const badRequest = message => Object.assign(new Error(`400 ${message}`), { status: 400 });
// OpenAI's own words, for two of its models.
const TOOLS_REFUSED = ["Function tools with reasoning_effort are not supported for some-model in /v1/chat/completions. To use function tools, use /v1/responses or set reasoning_effort to 'none'.",
    "On this model, function tools conflict with the requested 'reasoning_effort' in Chat Completions. To disable reasoning in Chat, set 'reasoning_effort' to 'none'."];

// A provider whose endpoints keep what they are sent. `answer` may throw in place of a chat completion.
function provider(Provider, params, { url = null, answer = () => {} } = {}) {
    const chat = [], responses = [];
    const model = Object.assign(Object.create(Provider.prototype), { model_name: 'some-model', url, params, openai: {
        chat: { completions: { create: async pack => {
            chat.push(pack);
            await answer(pack);
            return { choices: [{ finish_reason: 'stop', message: { content: 'ok' } }] };
        } } },
        responses: { create: pack => { responses.push(pack); return Promise.resolve({ output_text: 'ok', output: [{ type: 'message', content: [{ type: 'output_text', text: 'ok' }] }] }); } },
    } });
    return { model, chat, responses };
}
const quietly = t => { t.mock.method(console, 'log', () => {}); return t.mock.method(console, 'warn', () => {}).mock; };

test('chat completions is sent reasoning_effort, whichever a profile has', async t => {
    quietly(t);
    for (const Provider of [GPT, AzureGPT]) for (const params of [NESTED, FLAT, { ...FLAT, reasoning: { effort: 'high' } }]) {
        const { model, chat } = provider(Provider, params, { url: ELSEWHERE });
        await model.sendRequest(turns, 'system');
        await sendToolRequest(model, turns, 'system', tools);
        assert.equal(chat.length, 2);
        for (const pack of chat) assert.deepEqual([pack.reasoning_effort, 'reasoning' in pack], ['low', false], JSON.stringify(params));
    }
});

test('responses is sent reasoning.effort, whichever a profile has', async t => {
    quietly(t);
    for (const [params, expected] of [[NESTED, { effort: 'low' }], [FLAT, { effort: 'low' }],
        [{ reasoning_effort: 'high', reasoning: { effort: 'low' } }, { effort: 'low' }], [{ ...FLAT, reasoning: { summary: 'auto' } }, { effort: 'low', summary: 'auto' }]]) {
        const { model, responses } = provider(GPT, params);
        await model.sendRequest(turns, 'system');
        await sendToolRequest(model, turns, 'system', tools);
        assert.equal(responses.length, 2);
        for (const pack of responses) assert.deepEqual([pack.reasoning, 'reasoning_effort' in pack], [expected, false], JSON.stringify(params));
    }
});

test('params that say nothing of reasoning are sent as they are, and a profile keeps its own', async t => {
    quietly(t);
    const plain = provider(GPT, { temperature: 0.5 }), asked = provider(GPT, structuredClone(NESTED)), elsewhere = provider(GPT, { temperature: 0.5 }, { url: ELSEWHERE });
    for (const { model } of [plain, asked, elsewhere]) { await model.sendRequest(turns, 'system'); await sendToolRequest(model, turns, 'system', tools); }
    assert.deepEqual(Object.keys(plain.responses[0]).sort(), ['input', 'instructions', 'model', 'temperature']);
    assert.deepEqual(Object.keys(elsewhere.chat[1]).sort(), ['messages', 'model', 'stream', 'temperature', 'tools']);
    assert.deepEqual(asked.model.params, NESTED);
});

test('OpenRouter, which reads both, is sent what the profile has', async t => {
    quietly(t);
    for (const params of [NESTED, FLAT]) {
        const { model, chat } = provider(OpenRouter, params);
        await sendToolRequest(model, turns, 'system', tools);
        assert.deepEqual([chat[0].reasoning, chat[0].reasoning_effort], [params.reasoning, params.reasoning_effort]);
    }
});

for (const words of TOOLS_REFUSED) test(`a model that takes no tools while it reasons is asked without: "${words.slice(0, 40)}..."`, async t => {
    const warned = quietly(t);
    for (const params of [NESTED, {}]) {
        const { model, chat } = provider(GPT, params, { url: ELSEWHERE, answer: pack => { if (pack.tools && pack.reasoning_effort !== 'none') throw badRequest(words); } });
        const before = warned.callCount();
        for (let i = 0; i < 2; i++) assert.equal((await sendToolRequest(model, turns, 'system', tools))[0], 'ok');
        await sendToolRequest(model, turns, 'system');
        assert.deepEqual(chat.map(pack => pack.reasoning_effort), [params.reasoning?.effort, 'none', 'none', params.reasoning?.effort],
            'refused once, then known; a request without tools still reasons');
        assert.equal(warned.callCount() - before, 1, 'told once');
    }
});

test('a model that takes no tools there at all fails with the reason it gave first', async t => {
    quietly(t);
    const { model, chat } = provider(GPT, {}, { url: ELSEWHERE, answer: pack => {
        throw badRequest(pack.reasoning_effort === 'none' ? "Unsupported value: 'reasoning_effort' does not support 'none' with this model." : TOOLS_REFUSED[0]);
    } });
    await assert.rejects(sendToolRequest(model, turns, 'system', tools), /use \/v1\/responses/);
    assert.equal(chat.length, 2);
});

test('any other refusal is not asked again', async t => {
    quietly(t);
    const { model, chat } = provider(GPT, FLAT, { url: ELSEWHERE, answer: () => { throw badRequest("Unsupported value: 'reasoning_effort' does not support 'low' with this model."); } });
    await assert.rejects(sendToolRequest(model, turns, 'system', tools), /does not support 'low'/);
    assert.equal(chat.length, 1);
});

test('the gpt profile gives neither endpoint what it does not know', async t => {
    quietly(t);
    const { params } = JSON.parse(readFileSync(new URL('../profiles/gpt.json', import.meta.url), 'utf8')).model;
    const { model, responses } = provider(GPT, params), { model: other, chat } = provider(GPT, params, { url: ELSEWHERE });
    for (const asked of [model, other]) await sendToolRequest(asked, turns, 'system', tools);
    assert.deepEqual([responses[0].reasoning, 'reasoning_effort' in responses[0]], [{ effort: 'low' }, false]);
    assert.deepEqual([chat[0].reasoning_effort, 'reasoning' in chat[0]], ['low', false]);
});
