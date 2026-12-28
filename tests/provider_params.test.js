// SPDX-License-Identifier: CC0-1.0
// A profile's `params` (how much to think, the temperature) reach the model whichever provider serves it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createModel } from '../src/models/_model_map.js';
import { sendToolRequest } from '../src/models/_tool_request.js';

const turns = [{ role: 'user', content: 'hi' }];
const params = { reasoning_effort: 'low', temperature: 0.2, chat_template_kwargs: { enable_thinking: false } };
const answer = { choices: [{ finish_reason: 'stop', message: { content: 'ok' } }] };

function quietly(t) {
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
}

// A vLLM model whose server answers "ok", and the requests it was sent.
function vllm(given) {
    const model = createModel({ api: 'vllm', model: 'some-model', url: 'http://127.0.0.1:1/v1', params: given });
    const sent = [];
    model.vllm = { chat: { completions: { create: pack => { sent.push(pack); return Promise.resolve(answer); } } } };
    return { model, sent };
}

test('vLLM is sent the params, with text requests and with tools', async t => {
    quietly(t);
    const { model, sent } = vllm(params);
    assert.equal(await model.sendRequest(turns, 'system'), 'ok');
    await sendToolRequest(model, turns, 'system', []);
    for (const pack of sent) for (const [key, value] of Object.entries(params)) assert.deepEqual(pack[key], value, key);
    assert.equal(sent.length, 2);
    assert.equal(sent[0].stop, '***', 'what the params leave alone is sent as before');
});

test('Hyperbolic is sent the params, over its own numbers', async t => {
    quietly(t);
    const kept = process.env.HYPERBOLIC_API_KEY;
    process.env.HYPERBOLIC_API_KEY = 'a-key';
    t.after(() => { if (kept === undefined) delete process.env.HYPERBOLIC_API_KEY; else process.env.HYPERBOLIC_API_KEY = kept; });
    const sent = [];
    t.mock.method(globalThis, 'fetch', (_url, { body }) => { sent.push(JSON.parse(body)); return Promise.resolve({ ok: true, json: () => Promise.resolve(answer) }); });
    const ask = given => createModel({ api: 'hyperbolic', model: 'some-model', params: given }).sendRequest(turns, 'system');
    assert.equal(await ask(params), 'ok');
    assert.equal(await ask(undefined), 'ok');
    for (const [key, value] of Object.entries(params)) assert.deepEqual(sent[0][key], value, key);
    assert.deepEqual([sent[0].max_tokens, sent[0].top_p], [8192, 0.9]);
    assert.equal(sent[1].temperature, 0.7, 'without params its own numbers stand');
});

test('a model without params is asked as before', async t => {
    quietly(t);
    const { model, sent } = vllm(undefined);
    await model.sendRequest(turns, 'system');
    assert.deepEqual(Object.keys(sent[0]).sort(), ['messages', 'model', 'stop']);
});

test('every provider takes the params it is made with', () => {
    const folder = new URL('../src/models/', import.meta.url);
    for (const file of readdirSync(folder).filter(name => /^[a-z]\w*\.js$/.test(name))) {
        const code = readFileSync(new URL(file, folder), 'utf8');
        // replay.js plays recorded replies and asks no model.
        if (!/static\s+prefix\s*=/.test(code) || file === 'replay.js') continue;
        assert.match(code, /constructor\([^)]*,[^)]*,\s*params\)/, `${file} leaves the profile's params out`);
    }
});
