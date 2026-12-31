// SPDX-License-Identifier: CC0-1.0
// Native tools on OpenAI's own API go through its responses endpoint, where its models reason with tools on, and what a
// model thought before a tool call goes back to it with the tool's result.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AzureGPT } from '../src/models/azure.js';
import { GPT } from '../src/models/gpt.js';
import { sendToolRequest, toolCallMessage } from '../src/models/_tool_request.js';
import { isOpenAI } from '../src/models/openai_responses.js';

const TOOLS = [{ type: 'function', function: { name: 'placeHere', description: 'Places a block.', parameters: { type: 'object', properties: { type: { type: 'string' }, note: { type: 'string' } }, required: ['type'] } } }];
const ASKED = [{ role: 'user', content: 'player: place dirt' }];
const THOUGHT = { type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'sealed' };
const CALL = { type: 'function_call', id: 'fc_1', call_id: 'call_1', name: 'placeHere', arguments: '{"type":"dirt"}', status: 'completed' };
const says = (...content) => ({ type: 'message', id: 'msg_1', role: 'assistant', content: content.map(text => ({ type: 'output_text', text })) });

/** An OpenAI model whose endpoint gives these answers in turn. `sent` has the requests. */
function openai(answers, { params, url } = {}) {
    const sent = [];
    const create = pack => { sent.push(structuredClone(pack)); const answer = answers.shift(); return Promise.resolve(Array.isArray(answer) ? { status: 'completed', output: answer } : answer); };
    return { sent, model: Object.assign(Object.create(GPT.prototype), { model_name: 'gpt-x', params, url, openai: { responses: { create } } }) };
}

test('tools go to the responses endpoint in its own form, and a call comes back', async () => {
    const { model, sent } = openai([[THOUGHT, CALL]], { params: { reasoning_effort: 'low', max_tokens: 900 } });
    const [text, calls] = await sendToolRequest(model, ASKED, 'You are a bot.', TOOLS);
    assert.deepEqual([text, calls.length, calls[0].id, calls[0].name, calls[0].arguments], ['', 1, 'call_1', 'placeHere', { type: 'dirt' }]);
    assert.deepEqual(sent, [{
        store: false, include: ['reasoning.encrypted_content'], model: 'gpt-x', instructions: 'You are a bot.', input: ASKED,
        reasoning: { effort: 'low' }, max_output_tokens: 900,
        tools: [{ type: 'function', ...TOOLS[0].function, strict: false }],
    }]);
});

test('what the model thought before a call goes back with the result', async () => {
    const { model, sent } = openai([[THOUGHT, says('Here.'), CALL], [says('Placed.')]]);
    const [text, calls] = await sendToolRequest(model, ASKED, 'system', TOOLS);
    assert.equal(text, 'Here.');
    const turns = [...ASKED, toolCallMessage(text, calls), { role: 'tool', tool_call_id: 'call_1', name: 'placeHere', content: 'Placed dirt.' }];
    assert.deepEqual(await sendToolRequest(model, turns, 'system', TOOLS), ['Placed.', []]);
    assert.deepEqual(sent[1].input, [...ASKED, THOUGHT, says('Here.'), CALL, { type: 'function_call_output', call_id: 'call_1', output: 'Placed dirt.' }]);
});

test('a thought that came without its content is not sent back: the turn goes as its text and calls', async () => {
    const { model, sent } = openai([[{ type: 'reasoning', id: 'rs_1', summary: [] }, says('Here.'), CALL], [says('Placed.')]]);
    const [text, calls] = await sendToolRequest(model, ASKED, 'system', TOOLS);
    const result = { role: 'tool', tool_call_id: 'call_1', name: 'placeHere', content: 'Placed dirt.' };
    await sendToolRequest(model, [...ASKED, toolCallMessage(text, calls), result], 'system', TOOLS);
    assert.deepEqual(sent[1].input, [...ASKED, { role: 'assistant', content: 'Here.' }, { type: 'function_call', call_id: 'call_1', name: 'placeHere', arguments: '{"type":"dirt"}' },
        { type: 'function_call_output', call_id: 'call_1', output: 'Placed dirt.' }]);
});

test('without tools the model\'s thoughts are not asked for, which one that does not reason would refuse', async () => {
    const { model, sent } = openai([[says('Hi.')]]);
    await sendToolRequest(model, ASKED, 'system');
    assert.deepEqual([sent[0].store, 'include' in sent[0]], [false, false]);
});

test('a reply that can\'t be used can be asked for again, and a lone tab in conversation is silence', async () => {
    const cut = { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [says('I w')] };
    await assert.rejects(sendToolRequest(openai([cut]).model, ASKED, 'system', TOOLS), { name: 'BadReply' });
    assert.deepEqual(await sendToolRequest(openai([[says('\t')]]).model, ASKED, 'system', TOOLS, null, { role: 'conversation' }), ['', []]);
});

test('a conversation other models had part in is readable to each', async () => {
    const call = (id, own) => toolCallMessage('On it.', [{ id, name: 'placeHere', arguments: { type: 'dirt' }, ...(own ? { provider_content: own } : {}) }]);
    const result = id => ({ role: 'tool', tool_call_id: id, name: 'placeHere', content: 'Placed.' });
    const turns = [...ASKED, call('a', { from: 'claude', content: [{ type: 'tool_use', id: 'a', name: 'placeHere', input: {} }] }), result('a'), call('b', { from: 'gemini', content: [{ functionCall: {} }] }), result('b'),
        call('c', { from: 'openai', content: [THOUGHT, { ...CALL, call_id: 'c' }] }), result('c'), { role: 'system', content: 'It is night.' }];
    const { model, sent } = openai([[says('Done.')]]);
    await sendToolRequest(model, turns, 'system', TOOLS);
    const plain = id => [{ role: 'assistant', content: 'On it.' }, { type: 'function_call', call_id: id, name: 'placeHere', arguments: '{"type":"dirt"}' }, { type: 'function_call_output', call_id: id, output: 'Placed.' }];
    assert.deepEqual(sent[0].input, [...ASKED, ...plain('a'), ...plain('b'), THOUGHT, { ...CALL, call_id: 'c' }, { type: 'function_call_output', call_id: 'c', output: 'Placed.' }, { role: 'system', content: 'It is night.' }]);

    let asked = null;
    const claude = { constructor: { prefix: 'anthropic' }, model_name: 'claude-x', anthropic: { messages: { create: pack => { asked = pack; return Promise.resolve({ content: [{ type: 'text', text: 'Done.' }] }); } } } };
    await sendToolRequest(claude, turns, 'system', TOOLS);
    assert.doesNotMatch(JSON.stringify(asked), /encrypted_content|function_call/);
});

test('an answer in a set form is asked for in the endpoint\'s own way', async () => {
    const schema = { type: 'object', properties: { yes: { type: 'boolean' } } };
    const { model, sent } = openai([[says('{"yes":true}')]], { params: { verbosity: 'low' } });
    await sendToolRequest(model, ASKED, 'system', [], { type: 'json_schema', json_schema: { name: 'answer', schema } });
    assert.deepEqual(sent[0].text, { verbosity: 'low', format: { type: 'json_schema', name: 'answer', schema, strict: false } });
    assert.equal('tools' in sent[0], false);
});

test('an answer that can\'t be used says why', async () => {
    for (const [answer, why] of [
        [{ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [says('I w')] }, /cut off|truncat|length/i],
        [{ status: 'incomplete', incomplete_details: { reason: 'content_filter' }, output: [] }, /blocked completion: content_filter/],
        [[{ type: 'message', content: [{ type: 'refusal', refusal: 'No.' }] }], /declined completion: No\./],
        [{ status: 'failed', error: { message: 'The server had an error' }, output: [] }, /The server had an error/],
        [{}, /no completion/], [[THOUGHT], /./],
        [[{ ...CALL, arguments: '{"type":' }], /not valid JSON/],
    ]) await assert.rejects(sendToolRequest(openai([answer]).model, ASKED, 'system', TOOLS), why, JSON.stringify(answer));
});

test('only OpenAI\'s own API is asked that way', () => {
    for (const url of [undefined, null, '', 'https://api.openai.com/v1', 'https://api.openai.com/v1/', 'https://eu.api.openai.com/v1']) assert.equal(isOpenAI(url), true, String(url));
    for (const url of ['http://localhost:1234/v1', 'https://api.openai.com.example.net/v1', 'https://example.net/api.openai.com', 'https://my.openai.azure.com', 'nonsense']) assert.equal(isOpenAI(url), false, url);
    const at = (Provider, url, baseURL) => Object.assign(Object.create(Provider.prototype), { url, openai: { baseURL } }).usesResponses;
    assert.equal(at(GPT, undefined, 'https://api.openai.com/v1'), true);
    assert.equal(at(GPT, undefined, 'http://localhost:1234/v1'), false, 'the address may come from OPENAI_BASE_URL');
    assert.equal(at(AzureGPT, undefined, 'https://my.openai.azure.com/openai'), false);
});

test('text requests to OpenAI by its address go to responses too, a picture among them', async t => {
    t.mock.method(console, 'log', () => {});
    const { model, sent } = openai([{ output_text: 'A cow.***', output: [] }, { output_text: 'Hi.', output: [] }], { url: 'https://api.openai.com/v1/', params: { max_tokens: 1000 } });
    assert.equal(await model.sendVisionRequest([], 'system', Buffer.from('x')), 'A cow.');
    assert.equal(await model.sendRequest(ASKED, 'system'), 'Hi.');
    assert.equal(sent[0].input.at(-1).content[0].type, 'input_image');
    assert.deepEqual([sent[1].max_output_tokens, 'max_tokens' in sent[1]], [1000, false]);
});
