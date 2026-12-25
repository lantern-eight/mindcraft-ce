// SPDX-License-Identifier: CC0-1.0
// One request that failed, or came back to work that was stopped, does not keep the bot from going on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { agentOn, completion, openaiModel } from './helpers/model_stub.js';
import { tempDir } from './helpers/temp_dir.js';

const root = process.cwd();
test.before(() => process.chdir(tempDir('a-failed-request-')));
test.after(() => process.chdir(root));
test.beforeEach(t => { t.mock.method(console, 'warn', () => {}); });

const failed = (message, more = {}) => Object.assign(new Error(message), { status: 500, ...more });
const BRAIN = { profile: { use_brain_agent: true } };
/** The IDs of the tool calls in a request that no result answers: a provider refuses such a request. */
const unanswered = pack => {
    const answered = new Set(pack.messages.filter(turn => turn.role === 'tool').map(turn => turn.tool_call_id));
    return pack.messages.flatMap(turn => turn.tool_calls ?? []).map(call => call.id).filter(id => !answered.has(id));
};

test('a Brain\'s reply that came back to work stopped meanwhile leaves no call unanswered in its conversation', async () => {
    let stopped = false;
    const model = openaiModel('m', [() => { stopped = true; return completion('', [['directTask', '{"objective":"Mine"}', 'a'], ['say', '{"message":"On it."}', 'b']]); }, completion('Hello.')]);
    const agent = agentOn({ chat: model }, BRAIN);
    await agent.agentSystem.handleMessage('Player', 'mine some iron', () => stopped);
    assert.equal(agent.agentSystem.currentDirective, null);
    await agent.agentSystem.handleMessage('Player', 'hello?');
    assert.deepEqual(unanswered(model.sent[1]), []);
    assert.deepEqual(agent.said, ['Hello.']);
});

test('what the Brain could not be told, since its request failed, it is told again, a few times and then no more', async t => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
    const model = openaiModel('m', [failed('HTTP 503'), failed('HTTP 503'), completion('', [['wait']])]);
    const agent = agentOn({ chat: model }, BRAIN), system = agent.agentSystem;
    const pass = async seconds => { for (let i = 0; i < seconds; i++) { t.mock.timers.tick(1000); system.tick(); for (let j = 0; j < 30; j++) await Promise.resolve(); } };
    system.ready = true;
    await system.handleMessage('Player', '[Supervision event] Task done: {"work_done":true}');
    await pass(25);
    assert.equal(model.sent.length, 1);
    await pass(10);
    assert.equal(model.sent.length, 2);
    await pass(65);
    assert.equal(model.sent.length, 3);
    assert.match(model.sent[2].messages.findLast(turn => turn.content.includes('Supervision')).content, /^Player: \[Supervision event\] .*failed.*Task done/);
    assert.equal(agent.said.length, 1, 'the player hears of it once');
    await pass(900);
    assert.equal(model.sent.length, 3, 'told');
    model.line.push(...Array.from({ length: 20 }, () => failed('HTTP 503')));
    await system.handleMessage('Player', '[Supervision event] Task done: {"work_done":true}');
    await pass(3600);
    assert.ok(model.sent.length > 5 && model.sent.length < 10, `${model.sent.length - 3} requests to a model that is gone`);
    model.line.length = 0;
    await system.handleMessage('Player', '[Supervision event] Task done: {"work_done":true}');
    const before = model.sent.length;
    await system.handleMessage('Player', 'stop');
    await pass(600);
    assert.equal(model.sent.length, before, 'a stop ends that too');
});

test('a routine check that failed is not told to the player, whom it would reach every minute', async () => {
    const agent = agentOn({ chat: openaiModel('m', [failed('HTTP 503'), failed('HTTP 503')]) }, BRAIN);
    await agent.agentSystem.handleMessage('Player', '[Supervision event] Periodic status: mining.');
    assert.deepEqual([agent.said, agent.agentSystem.missed], [[], null], 'the next check is the one that asks again');
    await agent.agentSystem.handleMessage('Player', 'how is it going?');
    assert.equal(agent.said.length, 1);
});
