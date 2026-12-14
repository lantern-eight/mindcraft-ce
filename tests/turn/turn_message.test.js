// SPDX-License-Identifier: CC0-1.0
// A message the agent is handed: who it is from, and the modules that stand in its handling
// (src/agent/turn/points.js, src/agent/turn/origin.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import convoManager from '../../src/agent/conversation.js';
import { MESSAGE } from '../../src/agent/turn/points.js';
import { originOf, isOwnPrompting } from '../../src/agent/turn/origin.js';
import { askerOf } from '../../src/agent/turn/asker.js';
import { kernelOf } from '../../src/agent/framework/index.js';
import { attach } from '../helpers/attach.js';

/** An agent whose own handling records what reached it, and answers "model". */
function chatAgent() {
    const reached = [];
    const agent = { name: 'Bot', bot: new EventEmitter(), async handleMessage(source, message) { reached.push([source, message]); return 'model'; } };
    return { agent, reached };
}

test('who a message is from: a player, another bot, the bot itself, the system, or nobody that can be told', () => {
    const agent = { name: 'Bot' };
    convoManager.updateAgents([{ name: 'Bot', in_game: true }, { name: 'OtherBot', in_game: true }]);
    try {
        assert.equal(originOf(agent, 'Steve'), 'player');
        assert.equal(originOf(agent, 'OtherBot'), 'bot');
        assert.equal(originOf(agent, 'Bot'), 'self');
        assert.equal(originOf(agent, 'system'), 'system');
        for (const source of ['', null, undefined, 7, {}]) assert.equal(originOf(agent, source), 'unknown');
        assert.deepEqual(['player', 'bot', 'self', 'system', 'unknown'].map(isOwnPrompting), [false, false, true, true, false]);
    } finally { convoManager.updateAgents([]); }
});

test('an agent no module stands in the messages of keeps its own handling', async () => {
    const { agent } = chatAgent();
    const original = agent.handleMessage;
    attach(agent, () => {});
    assert.equal(agent.handleMessage, original);
});

test('a module that answers a message itself keeps it from the model, and the others still get theirs', async () => {
    const { agent, reached } = chatAgent();
    const original = agent.handleMessage;
    const taken = [];
    attach(agent, ctx => ctx.intercept(MESSAGE, 'answer', (next, source, message, ...rest) => {
        if (message !== '!ping') return next(source, message, ...rest);
        taken.push(source);
        return true;
    }));
    assert.equal(await agent.handleMessage('Steve', '!ping'), true);
    assert.equal(await agent.handleMessage('Steve', 'hello'), 'model');
    assert.deepEqual(taken, ['Steve']);
    assert.deepEqual(reached, [['Steve', 'hello']]);
    // The agent's modules taken down, its handling is its own again.
    kernelOf(agent).dispose();
    assert.equal(agent.handleMessage, original);
});

test('who is being answered is kept round every module that answers, whichever was set up first', async () => {
    const { agent } = chatAgent();
    const during = [];
    // The answering module is attached before anyone asks who is behind a message.
    attach(agent, ctx => ctx.intercept(MESSAGE, 'answer', (next, source, ...rest) => {
        during.push(askerOf(agent).behind());
        return next(source, ...rest);
    }));
    await agent.handleMessage('Steve', 'first'); // nobody was keeping count yet: the first to ask starts it
    await agent.handleMessage('Steve', 'second');
    assert.deepEqual(during, [{ asked: null, by: null }, { asked: true, by: 'Steve' }]);
});
