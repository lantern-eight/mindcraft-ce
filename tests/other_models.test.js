// SPDX-License-Identifier: CC0-1.0
// Another model when one fails, for the Brain's routine check-ins, or as a hint after a job failed twice: all of them
// entries of `model_selection`'s roster, and nothing of it without them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sendToolRequest, toolCallMessage } from '../src/models/_tool_request.js';
import { FailedJobs } from '../src/agent/agents/failed_jobs.js';
import { agentOn, completion, openaiModel, tool } from './helpers/model_stub.js';
import { tempDir } from './helpers/temp_dir.js';

const root = process.cwd();
test.before(() => process.chdir(tempDir('other-models-')));
test.after(() => process.chdir(root));
test.beforeEach(t => { t.mock.method(console, 'warn', () => {}); });

const TOOLS = [tool('stats')];
const roster = (more = {}) => ({ enabled: true, models: [{ id: 'worker', model: 'ollama/worker', scores: { mining: 4 } }, { id: 'planner', model: 'ollama/planner', scores: { mining: 9, building: 7 } }], ...more });
/** An agent whose roster entries are these models. */
function rosterAgent(models, selection, options = {}) {
    const { worker, planner, ...roles } = models;
    const agent = agentOn(roles, { ...options, profile: { ...options.profile, model_selection: selection } });
    for (const [id, model] of Object.entries({ worker, planner })) if (model) agent.prompter.task_models.set(id, agent.prompter.usage.instrument(model));
    return agent;
}
const ask = (agent, role = 'task') => agent.prompter.requestTools([{ role: 'user', content: 'Check' }], 'System.', TOOLS, null, agent.prompter.chat_model, role);
const failed = (status = 500) => Object.assign(new Error(`HTTP ${status}`), { status });

test('a model that fails is stood in for once by the fallback, for any role, and the next request tries it again', async () => {
    const chat = openaiModel('main', [failed(), completion('', [['stats']]), failed(503)]), planner = openaiModel('other', [completion('', [['stats']]), failed()]);
    const agent = rosterAgent({ chat, planner }, roster({ fallback_model: 'planner' }));
    assert.equal((await ask(agent))[1][0].name, 'stats');
    assert.deepEqual([chat.sent.length, planner.sent.length], [1, 1]);
    assert.deepEqual(planner.sent[0].messages, chat.sent[0].messages);
    await ask(agent, 'brain');
    assert.deepEqual([chat.sent.length, planner.sent.length], [2, 1]);
    await assert.rejects(ask(agent), /500/, 'and what it fails with is what the asker gets');
    assert.deepEqual([chat.sent.length, planner.sent.length], [3, 2]);
});

test('replies that can\'t be used are the model\'s own to put right first, and a request out of time goes to the fallback', async () => {
    const chat = openaiModel('main', [completion(''), completion(''), completion('')]), planner = openaiModel('other', [completion('', [['stats']]), completion('', [['stats']])]);
    const agent = rosterAgent({ chat, planner }, roster({ fallback_model: 'planner' }), { profile: { request_timeout_seconds: 0.05 } });
    await ask(agent);
    assert.deepEqual([chat.sent.length, planner.sent.length], [3, 1]);
    assert.equal(planner.sent[0].messages.some(turn => /not used/.test(turn.content)), false, 'it is not told of the other\'s replies');
    chat.line.push(() => new Promise(resolve => { setTimeout(resolve, 200, completion('late')); }));
    await ask(agent);
    assert.equal(planner.sent.length, 2);
});

test('a refusal, a budget and a cancelled request are not handed on, and without a fallback nothing is', async () => {
    let agent;
    for (const [reply, error] of [[completion('', [], { refusal: 'No.' }), /declined/], [completion('', [], { finish: 'content_filter' }), /content_filter/],
        [Object.assign(new Error('over'), { code: 'budget_exhausted' }), /over/], [() => { agent.prompter.cancelPending('task'); return failed(); }, /./]]) {
        const planner = openaiModel('other', [completion('hi')]);
        agent = rosterAgent({ chat: openaiModel('main', [reply]), planner }, roster({ fallback_model: 'planner' }));
        await assert.rejects(ask(agent), error);
        assert.equal(planner.sent.length, 0);
    }
    for (const selection of [roster(), roster({ enabled: false, fallback_model: 'planner' })]) {
        const planner = openaiModel('other', [completion('hi')]);
        await assert.rejects(ask(rosterAgent({ chat: openaiModel('main', [failed()]), planner }, selection)), /500/);
        assert.equal(planner.sent.length, 0);
    }
});

test('an entry these settings name has to be one of the roster', () => {
    for (const key of ['fallback_model', 'check_in_model'])
        assert.throws(() => rosterAgent({ chat: openaiModel('main') }, roster({ [key]: 'nobody' })), new RegExp(`${key} must name an enabled roster entry`));
});

test('check_in_model looks at a running job, and what follows from it is the Brain\'s own', async () => {
    const brain = openaiModel('brain', [completion('', [['wait']])]), planner = openaiModel('cheap', [completion('', [['wait']]), completion('', [['addGoal', '{"name":"more logs"}']])]);
    const agent = rosterAgent({ chat: brain, planner }, roster({ check_in_model: 'planner' }), { profile: { use_brain_agent: true } });
    await agent.agentSystem.handleMessage('Player', '[Supervision event] Periodic status: mining.');
    assert.deepEqual([brain.sent.length, planner.sent.length], [0, 1]);
    await agent.agentSystem.handleMessage('Player', '[Supervision event] Periodic status: still mining.');
    assert.deepEqual([brain.sent.length, planner.sent.length], [1, 2], 'the goal it set is gone on with by the Brain');
    brain.line.push(completion('Hello.'), completion('', [['wait']]));
    await agent.agentSystem.handleMessage('Player', 'hi');
    await agent.agentSystem.handleMessage('Player', '[Supervision event] Task done: {}');
    assert.deepEqual([brain.sent.length, planner.sent.length], [3, 2]);
});

test('a turn another provider\'s model wrote is sent as plain text and tool calls, and a provider\'s own as it was', async () => {
    const sent = {};
    const claude = { model_name: 'claude-test', anthropic: { messages: { create: pack => { sent.claude = pack; return Promise.resolve({ stop_reason: 'tool_use', content: [{ type: 'thinking', thinking: 'hm', signature: 's' }, { type: 'tool_use', id: 'c1', name: 'stats', input: {} }] }); } } } };
    const parts = [{ functionCall: { name: 'stats', args: {} }, thoughtSignature: 'sig' }];
    const gemini = { model_name: 'gemini-test', genAI: { models: { generateContent: pack => { sent.gemini = pack; return Promise.resolve({ candidates: [{ finishReason: 'STOP', content: { parts } }], functionCalls: [{ name: 'stats', args: {} }] }); } } } };
    const openai = openaiModel('gpt', [completion('', [['stats', '{}', 'o1']], { reasoning_content: 'thought' })]);
    const history = [{ role: 'user', content: 'hi' }];
    for (const model of [claude, gemini, openai]) {
        const [text, calls, reasoning] = await sendToolRequest(model, history, 'System.', TOOLS);
        history.push(toolCallMessage(text, calls, reasoning ?? null), { role: 'tool', name: 'stats', tool_call_id: calls[0].id, content: 'Health 20' });
    }
    openai.line.push(completion('done'));
    for (const model of [claude, gemini, openai]) await sendToolRequest(model, history, 'System.', TOOLS);
    const written = sent.claude.messages.filter(turn => turn.role === 'assistant').map(turn => turn.content.map(block => block.type));
    assert.deepEqual(written, [['thinking', 'tool_use'], ['tool_use'], ['tool_use']]);
    const said = sent.gemini.contents.filter(turn => turn.role === 'model').map(turn => turn.parts[0].thoughtSignature);
    assert.deepEqual(said, ['skip_thought_signature_validator', 'sig', 'skip_thought_signature_validator']);
    for (const turn of openai.sent.at(-1).messages) assert.ok(!('provider_content' in turn) && !('reasoning_content' in turn));
    assert.ok(history[1].provider_content && history[3].provider_content, 'the conversation keeps each as it was');
});

test('the Brain is told of stronger models once nearly the same job failed twice on one', async () => {
    const jobs = new FailedJobs({ prompter: { model_selection: roster() } }, (a, b) => a.slice(0, 4) === b.slice(0, 4));
    assert.equal(jobs.note({ objective: 'mine iron', model: 'worker' }), '');
    assert.equal(jobs.note({ objective: 'build a hut', model: 'worker' }), '');
    assert.match(jobs.note({ objective: 'mine more iron', model: 'worker' }), /failed 2 times on the model worker.*planner \(mining 9, building 7\).*directTask/);
    assert.equal(jobs.note({ objective: 'mine iron', model: 'planner' }), '');
    assert.equal(jobs.note({ objective: 'mine iron', model: 'planner' }), '', 'no model is stronger than the strongest');
    jobs.done({ objective: 'mine iron' });
    assert.equal(jobs.note({ objective: 'mine iron', model: 'worker' }), '');
    assert.equal(new FailedJobs({ prompter: { model_selection: { enabled: false } } }, () => true).note({ objective: 'x' }), '');

    const direct = completion('', [['directTask', '{"objective":"Mine three diamonds","model":"worker"}']]), blocked = completion('', [['taskBlocked', '{"reason":"No pickaxe"}']]);
    const chat = openaiModel('brain', [direct, structuredClone(direct), completion('', [['wait']])]), worker = openaiModel('worker', [blocked, structuredClone(blocked)]);
    const agent = rosterAgent({ chat, worker }, roster(), { profile: { use_brain_agent: true } });
    agent.agentSystem.ready = true;
    await agent.agentSystem.handleMessage('Player', 'Get diamonds');
    for (const _job of [1, 2]) { await agent.agentSystem.activeTask; await agent.agentSystem.flushWake(); }
    const told = chat.sent.map(pack => pack.messages.findLast(turn => /Supervision event/.test(turn.content))?.content ?? '');
    assert.doesNotMatch(told[1], /higher scores/);
    assert.match(told[2], /failed 2 times on the model worker\. Models with higher scores: planner/);
    clearTimeout(agent.agentSystem.wakeTimer);
});
