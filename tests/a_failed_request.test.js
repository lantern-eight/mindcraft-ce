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

test('a routine check that failed is not told to the player, whom it would reach every minute', async () => {
    const agent = agentOn({ chat: openaiModel('m', [failed('HTTP 503'), failed('HTTP 503')]) }, BRAIN);
    await agent.agentSystem.handleMessage('Player', '[Supervision event] Periodic status: mining.');
    assert.deepEqual([agent.said, agent.agentSystem.missed], [[], null], 'the next check is the one that asks again');
    await agent.agentSystem.handleMessage('Player', 'how is it going?');
    assert.equal(agent.said.length, 1);
});
