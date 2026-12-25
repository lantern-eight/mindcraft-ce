// SPDX-License-Identifier: CC0-1.0
// Claude reached through OpenRouter gets the cache marks it gets when asked directly, in the shape OpenRouter takes
// them: `cache_control` on a text block of a message, and on a tool beside its `function`. No other model gets any.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sendToolRequest, toolCallMessage } from '../src/models/_tool_request.js';
import { OpenRouter } from '../src/models/openrouter.js';
import { FRESH_HEADING } from '../src/models/prompt_layout.js';
import { normalizeUsage } from '../src/models/usage.js';
import { setSettings } from '../src/agent/settings.js';
import { completion, tool } from './helpers/model_stub.js';

test.beforeEach(() => setSettings({}));
test.after(() => setSettings({}));

const TOOLS = [tool('stats'), tool('inventory')];
const FIVE = { type: 'ephemeral' };
const fresh = n => ({ role: 'user', content: `${FRESH_HEADING}\nstep ${n}` });
function openrouter(name, replies) {
    process.env.OPENROUTER_API_KEY ??= 'test-key-not-used';
    const model = new OpenRouter(name), sent = [];
    model.openai = { chat: { completions: { create: pack => { sent.push(structuredClone(pack)); return Promise.resolve(replies.shift()); } } } };
    return { model, sent };
}
const marks = pack => JSON.stringify(pack).split('"cache_control"').length - 1;
const marked = message => Array.isArray(message.content) && message.content.at(-1).cache_control;

test('a native request to Claude is marked at the tools, the system prompt and the conversation, and the live state is not', async () => {
    const { model, sent } = openrouter('anthropic/claude-haiku-5.5', [completion('', [['stats', '{}', 'a']]), completion('Fine.')]);
    const history = [{ role: 'user', content: 'Player: hi' }, { role: 'system', content: 'It is night.' }];
    history.push(toolCallMessage(...await sendToolRequest(model, [...history, fresh(1)], 'System.', TOOLS)), { role: 'tool', name: 'stats', tool_call_id: 'a', content: 'Health 20' });
    await sendToolRequest(model, [...history, fresh(2)], 'System.', TOOLS);
    const [first, second] = sent;
    assert.deepEqual(first.tools.map(entry => entry.cache_control), [undefined, FIVE]);
    assert.equal(first.tools[1].function.cache_control, undefined);
    assert.deepEqual(first.messages[0], { role: 'system', content: [{ type: 'text', text: 'System.', cache_control: FIVE }] });
    // The system note goes where it happened, as it does for Claude asked directly.
    assert.deepEqual(first.messages.map(message => message.role), ['system', 'user', 'user', 'user']);
    assert.deepEqual(first.messages[2].content, [{ type: 'text', text: 'SYSTEM: It is night.', cache_control: FIVE }]);
    assert.deepEqual(first.messages[3], fresh(1));
    assert.equal(marks(first), 3);
    // The next step marks its newest turn, and where the last one put its mark.
    assert.deepEqual(second.messages.map(message => Boolean(marked(message))), [true, false, true, false, true, false]);
    assert.equal(marks(second), 4);
    assert.equal(second.messages[3].tool_calls[0].id, 'a');
});

test('a text request to Claude is marked too, when it is a turn of a conversation', async () => {
    const { model, sent } = openrouter('~anthropic/claude-sonnet-latest', [completion('Hello.'), completion('A summary.')]);
    assert.equal(await model.sendRequest([{ role: 'user', content: 'Player: hi' }, fresh(1)], 'System.'), 'Hello.');
    assert.deepEqual(sent[0].messages, [{ role: 'system', content: [{ type: 'text', text: 'System.', cache_control: FIVE }] },
        { role: 'user', content: [{ type: 'text', text: 'Player: hi', cache_control: FIVE }, { type: 'text', text: fresh(1).content }] }]);
    await model.sendRequest([], 'Summarize.');
    assert.equal(marks(sent[1]), 0);
});

test('other models, and Claude with prompt_caching off, are sent what they were', async () => {
    for (const [name, setting] of [['openai/gpt-oss-120b', '5m'], ['deepseek/deepseek-v4.1', '5m'], ['someone/claude-like', '5m'], ['anthropic/claude-haiku-5.5', 'off']]) {
        setSettings({ prompt_caching: setting });
        const { model, sent } = openrouter(name, [completion('Hi.'), completion('Hi.')]);
        await sendToolRequest(model, [{ role: 'user', content: 'hi' }, fresh(1)], 'System.', TOOLS);
        await model.sendRequest([{ role: 'user', content: 'hi' }, fresh(1)], 'System.');
        assert.deepEqual(sent.map(marks), [0, 0], name);
        assert.deepEqual(sent[0].messages, [{ role: 'system', content: 'System.' }, { role: 'user', content: 'hi' }, fresh(1)]);
    }
    setSettings({ prompt_caching: '1h' });
    const { model, sent } = openrouter('anthropic/claude-haiku-5.5', [completion('Hi.')]);
    await sendToolRequest(model, [{ role: 'user', content: 'hi' }], 'System.', TOOLS);
    assert.deepEqual(sent[0].tools[1].cache_control, { type: 'ephemeral', ttl: '1h' });
});

test('what OpenRouter reports is counted whole: the cost, cache reads and writes, and what an own key pays upstream', () => {
    const usage = { prompt_tokens: 194, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 50, cache_write_tokens: 100 }, cost: 0.01, is_byok: false, cost_details: { upstream_inference_cost: 0.009 } };
    assert.deepEqual(normalizeUsage({ usage }), { input: 194, output: 2, cached: 50, written: 100, cost: 0.01 });
    assert.equal(normalizeUsage({ usage: { ...usage, is_byok: true, cost: 0.001 } }).cost.toFixed(4), '0.0100');
    assert.equal(normalizeUsage({ usage: { ...usage, is_byok: true, cost: 0.001, cost_details: { upstream_inference_cost: null } } }).cost, 0.001);
});
