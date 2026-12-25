// SPDX-License-Identifier: CC0-1.0
// A reply that can't be used does not end the job: the model is told what was wrong and asked again, twice at most.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sendToolRequest } from '../src/models/_tool_request.js';
import { BadReply, isCorrection } from '../src/models/bad_reply.js';
import { agentOn, completion, openaiModel, tool } from './helpers/model_stub.js';
import { tempDir } from './helpers/temp_dir.js';

const root = process.cwd();
test.before(() => process.chdir(tempDir('bad-reply-')));
test.after(() => process.chdir(root));
test.beforeEach(t => { t.mock.method(console, 'warn', () => {}); });

const TOOLS = [tool('stats')];
const good = () => completion('', [['stats']]);
/** What the model was told of its last reply, for each request but the first. */
const corrections = model => model.sent.slice(1).map(pack => pack.messages.filter(isCorrection).map(turn => turn.content));
const ask = (agent, role = 'task') => agent.prompter.requestTools([{ role: 'user', content: 'Check your health' }], 'System.', TOOLS, null, agent.prompter.chat_model, role);

test('each kind of unusable reply is told to the model in a line, and it is asked again', async () => {
    for (const [reply, told] of [
        [completion(''), /was empty.*call a tool/],
        [completion(null), /was empty/],
        [completion('<think>I could look at my health.</think>'), /was empty/],
        [completion('I will', [], { finish: 'length' }), /cut off.*one tool/],
        [completion('', [['stats', '{"a": ']]), /arguments of stats were not valid JSON \(.+\)/],
        [completion('', [['stats', '[1]']]), /arguments of stats were not a JSON object/],
        [completion('', [['', '{}', 'x']]), /had no name/],
        [completion('', [['stats', '{}', 'x'], ['stats', '{}', 'x']]), /the same ID/],
        [Object.assign(new Error('400 Failed to call a function'), { status: 400, error: { error: { code: 'tool_use_failed' } } }), /not in the form/],
        [Object.assign(new Error('Ollama status 500: error parsing tool call: raw=...'), { status: 500 }), /not in the form/],
    ]) {
        const model = openaiModel('m', [reply, good()]);
        const [, calls] = await ask(agentOn({ chat: model }));
        assert.equal(calls[0].name, 'stats');
        const [[line], ...more] = corrections(model);
        assert.match(line, told);
        assert.equal(line.split('\n').length, 1);
        assert.deepEqual(more, []);
    }
});

test('it is asked again twice at most, told of the latest reply alone, and then the request fails as it did', async () => {
    const model = openaiModel('m', [completion(''), completion('x', [], { finish: 'length' }), completion(''), good()]);
    await assert.rejects(ask(agentOn({ chat: model })), /empty completion/);
    assert.equal(model.sent.length, 3);
    assert.deepEqual(corrections(model).map(lines => lines.length), [1, 1]);
    assert.match(corrections(model)[1][0], /cut off/);
});

test('blank arguments mean none', async () => {
    const [, calls] = await ask(agentOn({ chat: openaiModel('m', [completion('', [['stats', '']])]) }));
    assert.deepEqual(calls[0].arguments, {});
});

test('a refusal, a failed request, a budget and a cancelled request are not asked again', async () => {
    for (const [reply, error] of [
        [completion('', [], { refusal: 'No.' }), /declined/],
        [Object.assign(new Error('401 wrong key'), { status: 401 }), /wrong key/],
        [Object.assign(new Error('no such model'), { status: 404 }), /no such model/],
        [Object.assign(new Error('over'), { code: 'budget_exhausted' }), /over/],
    ]) {
        const model = openaiModel('m', [reply, good()]);
        await assert.rejects(ask(agentOn({ chat: model })), error);
        assert.equal(model.sent.length, 1);
    }
    const model = openaiModel('m', [() => { agent.prompter.cancelPending('task'); return completion(''); }, good()]);
    const agent = agentOn({ chat: model });
    await assert.rejects(ask(agent));
    assert.equal(model.sent.length, 1);
});

test('a request that offers no tools is sent once: its asker decides what to do', async () => {
    const model = openaiModel('m', [completion(''), completion('hi')]);
    await assert.rejects(agentOn({ chat: model }).prompter.requestTools([], 'System.', []), BadReply);
    assert.equal(model.sent.length, 1);
});

test('the Task, the single agent and the Brain go on with their work, and nothing of it is kept in the conversation', async () => {
    const line = [completion('', [['directTask', '{"objective":"Check your health"}']]), completion(''), completion('', [['taskDone', '{"summary":']]), completion('', [['taskDone', '{"summary":"Healthy"}']])];
    const model = openaiModel('m', line);
    const agent = agentOn({ chat: model }, { profile: { use_brain_agent: true } });
    await agent.agentSystem.handleMessage('Player', 'How are you?');
    await agent.agentSystem.activeTask;
    assert.equal(agent.agentSystem.lastDirective.outcome, 'done');

    const brain = openaiModel('m', [completion(''), completion('', [['say', '{"message":"Fine."}']])]);
    const asked = agentOn({ chat: brain }, { profile: { use_brain_agent: true } });
    await asked.agentSystem.handleMessage('Player', 'How are you?');
    assert.deepEqual(asked.said, ['Fine.']);
    assert.equal(asked.agentSystem.brain.message_history.some(isCorrection), false);

    const single = openaiModel('m', [completion('', [['stats', '{']]), completion('I am fine.')]);
    const alone = agentOn({ chat: single });
    await alone.agentSystem.handleMessage('Player', 'How are you?');
    assert.deepEqual(alone.said, ['I am fine.']);
    assert.equal(alone.turns.some(turn => /not used/.test(turn.content)), false);
});

test('the correction comes after the tool results and before the live state, and signed turns stay as they were', async () => {
    const model = openaiModel('m', [completion(''), good()]);
    const agent = agentOn({ chat: model });
    const signed = { role: 'assistant', content: '', tool_calls: [{ id: 'a', type: 'function', function: { name: 'stats', arguments: '{}' } }] };
    const history = [{ role: 'user', content: 'hi' }, signed, { role: 'tool', name: 'stats', tool_call_id: 'a', content: 'Health 20' }];
    const before = structuredClone(history);
    await agent.prompter.requestTools(history, 'System.', TOOLS, null, model, 'task');
    const roles = model.sent[1].messages.map(turn => turn.role);
    assert.deepEqual(roles, ['system', 'user', 'assistant', 'tool', 'user', 'user']);
    assert.ok(isCorrection(model.sent[1].messages[4]) && !isCorrection(model.sent[1].messages[5]));
    assert.deepEqual(history, before);
});

test('Claude\'s and Gemini\'s own words for a cut off or malformed reply are read the same way', async () => {
    const claude = reply => ({ model_name: 'claude-test', anthropic: { messages: { create: () => Promise.resolve(reply) } } });
    const gemini = candidate => ({ model_name: 'gemini-test', genAI: { models: { generateContent: () => Promise.resolve({ candidates: [candidate] }) } } });
    const send = provider => sendToolRequest(provider, [{ role: 'user', content: 'hi' }], 'System.', TOOLS);
    await assert.rejects(send(claude({ stop_reason: 'max_tokens', content: [] })), BadReply);
    await assert.rejects(send(claude({ stop_reason: 'end_turn', content: [] })), BadReply);
    await assert.rejects(send(claude({ stop_reason: 'refusal', content: [] })), error => !(error instanceof BadReply));
    await assert.rejects(send(gemini({ finishReason: 'MAX_TOKENS' })), BadReply);
    await assert.rejects(send(gemini({ finishReason: 'MALFORMED_FUNCTION_CALL', finishMessage: 'Malformed function call: stats(' })), error => error instanceof BadReply && /stats\(/.test(error.correction));
    await assert.rejects(send(gemini({ finishReason: 'SAFETY' })), error => !(error instanceof BadReply));
});

test('a lone tab is a single agent\'s way to say nothing, as its prompt tells it: it is left at that', async () => {
    class Qwen { static prefix = 'qwen'; }
    for (const [reply, qwen] of [['\t'], ['<think>Nobody asked me.</think>\n\t'], ['\t', true]]) {
        const model = openaiModel('m', [completion(reply)]);
        if (qwen) Object.setPrototypeOf(model, Qwen.prototype);
        const agent = agentOn({ chat: model });
        assert.equal(await agent.agentSystem.handleMessage('Player', 'ok'), false);
        assert.equal(model.sent.length, 1);
        assert.deepEqual([agent.said, agent.turns], [[], []], 'nothing is said, and no blank turn is kept');
    }
    const task = openaiModel('m', [completion('\t'), good()]);
    await ask(agentOn({ chat: task }));
    assert.equal(task.sent.length, 2, 'the Task has a job, and is asked to go on');
});
