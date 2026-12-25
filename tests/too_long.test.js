// SPDX-License-Identifier: CC0-1.0
// A conversation longer than the model takes is asked about with its older half left out, for the one request.
import test from 'node:test';
import assert from 'node:assert/strict';
import { agentOn, completion, openaiModel, tool } from './helpers/model_stub.js';
import { tempDir } from './helpers/temp_dir.js';

const root = process.cwd();
test.before(() => process.chdir(tempDir('too-long-')));
test.after(() => process.chdir(root));
test.beforeEach(t => { t.mock.method(console, 'warn', () => {}); });

const failed = (message, more = {}) => Object.assign(new Error(message), { status: 500, ...more });
/** The IDs of the tool calls in a request that no result answers: a provider refuses such a request. */
const unanswered = pack => {
    const answered = new Set(pack.messages.filter(turn => turn.role === 'tool').map(turn => turn.tool_call_id));
    return pack.messages.flatMap(turn => turn.tool_calls ?? []).map(call => call.id).filter(id => !answered.has(id));
};

test('a conversation too long for the model is asked about with its older half left out', async () => {
    for (const error of [failed('This model\'s maximum context length is 8192 tokens', { status: 400 }), failed('prompt is too long: 210000 tokens > 200000 maximum', { status: 400 }),
        failed('too long', { status: 400, code: 'context_length_exceeded' }), failed('The input token count (90000) exceeds the maximum number of tokens allowed (32000).', { status: 400 })]) {
        const model = openaiModel('m', [error, completion('', [['stats']])]);
        const history = [{ role: 'user', content: 'Collect logs' }];
        for (let i = 0; i < 10; i++) history.push({ role: 'assistant', content: '', tool_calls: [{ id: `c${i}`, type: 'function', function: { name: 'stats', arguments: '{}' } }] }, { role: 'tool', name: 'stats', tool_call_id: `c${i}`, content: `step ${i}` });
        await agentOn({ chat: model }).prompter.requestTools(history, 'System.', [tool('stats')], null, model, 'task');
        assert.equal(history.length, 21, 'the asker keeps all of it');
        const [first, second] = model.sent;
        assert.ok(second.messages.length < 0.7 * first.messages.length);
        assert.deepEqual([second.messages[1].content, second.messages.at(-2).content], ['Collect logs', 'step 9'], 'what was asked, and the latest');
        assert.deepEqual(unanswered(second), []);
        const answers = new Set(second.messages.flatMap(turn => turn.tool_calls ?? []).map(call => call.id));
        assert.ok(second.messages.filter(turn => turn.role === 'tool').every(turn => answers.has(turn.tool_call_id)), 'no result without its call');
    }
});

test('a word said to the model at the end is not all that is left of the conversation', async () => {
    const steps = (count, from) => Array.from({ length: count }, (_, i) => `c${from + i}`).flatMap(id => [
        { role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name: 'stats', arguments: '{}' } }] }, { role: 'tool', name: 'stats', tool_call_id: id, content: `result of ${id}` }]);
    const history = [{ role: 'user', content: 'Collect logs' }, ...steps(3, 0), { role: 'user', content: 'Now build a hut' }, ...steps(6, 3), { role: 'user', content: 'Hurry' }];
    const model = openaiModel('m', [failed('maximum context length', { status: 400 }), completion('', [['stats']])]);
    await agentOn({ chat: model }).prompter.requestTools(history, 'System.', [tool('stats')], null, model, 'task');
    const said = model.sent[1].messages.filter(turn => turn.role === 'user').map(turn => turn.content);
    assert.deepEqual(said.slice(0, 2), ['Now build a hut', 'Hurry'], 'what the work left in it was asked with, and the last word');
    assert.ok(model.sent[1].messages.filter(turn => turn.role === 'tool').length > 2);
    assert.deepEqual(unanswered(model.sent[1]), []);
});

test('one that can\'t be made shorter fails, and a rate limit that speaks of tokens is not taken for length', async () => {
    const long = () => failed('maximum context length', { status: 400 });
    const model = openaiModel('m', [long(), long()]);
    await assert.rejects(agentOn({ chat: model }).prompter.requestTools([{ role: 'user', content: 'hi' }], 'System.', [tool('stats')], null, model), /maximum context/);
    assert.equal(model.sent.length, 1);
    const busy = openaiModel('m', [failed('Request too large: maximum number of tokens per minute', { status: 429 })]);
    await assert.rejects(agentOn({ chat: busy }).prompter.requestTools([{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }, { role: 'assistant', content: 'd' }], 'System.', [tool('stats')], null, busy));
    assert.equal(busy.sent.length, 1);
});
