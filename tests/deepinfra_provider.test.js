// SPDX-License-Identifier: CC0-1.0
// The DeepInfra provider: how a profile names its model, what a request to it holds, and what a training trace
// calls it. No request leaves the machine: the API client is replaced before any call.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DeepInfra } from '../src/models/deepinfra.js';
import { selectAPI, createModel } from '../src/models/_model_map.js';
import { sendToolRequest, supportsNativeTools } from '../src/models/_tool_request.js';
import { hostOf, trainingUseOf } from '../src/agent/training/index.js';
import { normalizeUsage } from '../src/models/usage.js';
import { THOUGHT_TOO_HARD } from '../src/models/failure_replies.js';

process.env.DEEPINFRA_API_KEY ??= 'test-key-not-used';

// Stands in for the API client: keeps each request, and answers with `reply(pack)`.
function answering(model, reply) {
    const sent = [];
    model.openai = { ...model.openai, chat: { completions: { create: async pack => { sent.push(pack); return reply(pack); } } } };
    return sent;
}

test('a profile names the model as the catalog writes it, owner and all', () => {
    const profile = selectAPI('deepinfra/some-owner/Some-Model-1B');
    assert.equal(profile.api, 'deepinfra');
    assert.equal(profile.model, 'some-owner/Some-Model-1B');
    const model = createModel(profile);
    assert.ok(model instanceof DeepInfra);
    assert.equal(model.model_name, 'some-owner/Some-Model-1B');
    assert.equal(model.openai.baseURL, 'https://api.deepinfra.com/v1/openai');
});

test('there is no model to fall back on: a request that names none fails, and says what to write', async () => {
    // Made without a name all the same: a profile with no embedding model gets one made from its chat api alone,
    // and the agent goes on without embeddings when that one cannot embed.
    const model = createModel({ api: 'deepinfra' });
    await assert.rejects(model.embed('some text'), /needs a model name/);
    await assert.rejects(model.sendRequest([{ role: 'user', content: 'hello' }], 'system'), /needs a model name/);
    await assert.rejects(sendToolRequest(model, [{ role: 'user', content: 'hello' }], 'system', []), /explicit model/);
});

test('a text request keeps the system prompt a system message, and the answer is the reply', async () => {
    const model = new DeepInfra('some-owner/Some-Model-1B', null, { reasoning_effort: 'low' });
    const sent = answering(model, () => ({ choices: [{ finish_reason: 'stop',
        message: { content: 'the answer', reasoning_content: 'what it thought first' } }] }));
    const turns = [{ role: 'system', content: 'a note' }, { role: 'assistant', content: 'two' }, { role: 'user', content: 'three' }];
    assert.equal(await model.sendRequest(turns, 'the system prompt'), 'the answer');
    assert.deepEqual(sent[0].messages[0], { role: 'system', content: 'the system prompt' });
    assert.deepEqual(sent[0].messages[1], { role: 'user', content: 'SYSTEM: a note' }, 'a note among the turns is a user turn');
    assert.equal(sent[0].model, 'some-owner/Some-Model-1B');
    assert.equal(sent[0].reasoning_effort, 'low', "the profile's params go with the request");
});

test('an answer cut off at the output limit is the reply as far as it goes, and is not paid for again', async () => {
    const model = new DeepInfra('some-owner/Some-Model-1B', null, { max_tokens: 5 });
    const turns = [{ role: 'user', content: 'one' }, { role: 'assistant', content: 'two' }, { role: 'user', content: 'three' }];
    let sent = answering(model, () => ({ choices: [{ finish_reason: 'length', message: { content: 'As far as' } }] }));
    assert.equal(await model.sendRequest(turns, 'system'), 'As far as');
    assert.equal(sent.length, 1);
    sent = answering(model, () => ({ choices: [{ finish_reason: 'length', message: { content: '', reasoning_content: 'still thinking' } }] }));
    assert.equal(await model.sendRequest(turns, 'system'), THOUGHT_TOO_HARD);
    assert.equal(sent.length, 1);
});

test('a request that is too long is tried again without its oldest turn', async () => {
    const model = new DeepInfra('some-owner/Some-Model-1B');
    const sent = answering(model, pack => {
        if (pack.messages.some(m => m.content === 'one')) throw Object.assign(new Error("400 This model's maximum context length is 40 tokens."), { status: 400, code: null });
        return { choices: [{ finish_reason: 'stop', message: { content: 'shorter worked' } }] };
    });
    const turns = [{ role: 'user', content: 'one' }, { role: 'assistant', content: 'two' }, { role: 'user', content: 'three' }];
    assert.equal(await model.sendRequest(turns, 'system'), 'shorter worked');
    assert.equal(sent.length, 2);
});

test('it calls tools the way the agent asks every OpenAI-protocol provider to', async () => {
    const model = new DeepInfra('some-owner/Some-Model-1B', null, { reasoning_effort: 'none' });
    assert.equal(supportsNativeTools(model), true);
    const sent = answering(model, () => ({ choices: [{ finish_reason: 'tool_calls', message: { content: null,
        tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'collectBlocks', arguments: '{"type":"oak_log","num":3}' } }] } }] }));
    const tools = [{ type: 'function', function: { name: 'collectBlocks', description: 'Collect blocks.', parameters: { type: 'object', properties: {} } } }];
    const [text, calls] = await sendToolRequest(model, [{ role: 'user', content: 'get three logs' }], 'the system prompt', tools);
    assert.equal(text, '');
    assert.deepEqual(calls.map(call => [call.name, call.arguments]), [['collectBlocks', { type: 'oak_log', num: 3 }]]);
    assert.equal(sent[0].model, 'some-owner/Some-Model-1B');
    assert.equal(sent[0].tools.length, 1);
    assert.equal(sent[0].reasoning_effort, 'none');
    assert.deepEqual(sent[0].messages[0], { role: 'system', content: 'the system prompt' });
});

test('a picture goes as one more turn, and the prompt only once', async () => {
    const model = new DeepInfra('some-owner/Some-Vision-Model');
    const sent = answering(model, () => ({ choices: [{ finish_reason: 'stop', message: { content: 'a tree' } }] }));
    assert.equal(await model.sendVisionRequest([{ role: 'user', content: 'what is this?' }], 'look', Buffer.from('picture')), 'a tree');
    const last = sent[0].messages.at(-1);
    assert.equal(last.role, 'user');
    assert.match(JSON.stringify(last.content), /data:image\/jpeg;base64,cGljdHVyZQ==/);
    assert.equal(sent[0].messages.filter(m => m.role === 'system').length, 1);
});

test('an embedding model of the catalog embeds text', async () => {
    const model = new DeepInfra('some-owner/Some-Embedding-Model');
    const asked = [];
    model.openai = { embeddings: { create: async pack => { asked.push(pack); return { data: [{ embedding: [0.5, 0.25] }] }; } } };
    assert.deepEqual(await model.embed('some text'), [0.5, 0.25]);
    assert.equal(asked[0].model, 'some-owner/Some-Embedding-Model');
});

test('a training trace names the host, and still allows nothing until a rule of the user\'s does', () => {
    const model = new DeepInfra('some-owner/Some-Model-1B');
    assert.equal(hostOf(model), 'api.deepinfra.com');
    const endpoint = { provider: 'deepinfra', model: 'some-owner/Some-Model-1B', host: hostOf(model) };
    assert.deepEqual(trainingUseOf(endpoint), { trainingUse: 'unknown', rule: null });
    const rules = [{ rule: 'read-the-terms', provider: 'deepinfra', host: 'api.deepinfra.com', model: 'some-owner/*', trainingUse: 'allowed' }];
    assert.deepEqual(trainingUseOf(endpoint, rules), { trainingUse: 'allowed', rule: 'read-the-terms' });
    // Another address behind the same api name is another endpoint.
    assert.equal(hostOf(new DeepInfra('m', 'https://models.example.org/v1')), 'custom');
});

test('the price DeepInfra puts on a reply is the price the usage meter counts', async t => {
    // The provider's own client, with the network under it replaced: what comes back is what DeepInfra sends.
    const realFetch = globalThis.fetch;
    t.after(() => { globalThis.fetch = realFetch; });
    globalThis.fetch = async () => new Response(JSON.stringify({ model: 'some-owner/Some-Model-1B',
        choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'done' } }],
        usage: { prompt_tokens: 1596, completion_tokens: 8, total_tokens: 1604, estimated_cost: 0.000025,
            prompt_tokens_details: { cached_tokens: 1408 } } }), { status: 200, headers: { 'content-type': 'application/json' } });
    const model = new DeepInfra('some-owner/Some-Model-1B');
    const response = await model.openai.chat.completions.create({ model: model.model_name, messages: [{ role: 'user', content: 'hello' }] });
    assert.deepEqual(normalizeUsage(response), { input: 1596, output: 8, cached: 1408, written: 0, cost: 0.000025 });
});
