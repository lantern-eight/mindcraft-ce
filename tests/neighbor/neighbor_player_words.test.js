// SPDX-License-Identifier: CC0-1.0
// Words a player types to the bot themselves (src/agent/neighbor/player_words.js): one that is taken never
// reaches the model, and a fault while taking one doesn't lose what the player said.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { listenToPlayers } from '../../src/agent/neighbor/player_words.js';
import { attach } from '../helpers/attach.js';
import { handling } from '../helpers/turn.js';

function chatAgent(take) {
    const reached = [];
    const agent = { name: 'Bot', bot: new EventEmitter(), handleMessage: handling(async (source, message) => { reached.push([source, message]); return 'model'; }) };
    attach(agent, ctx => listenToPlayers(ctx, { take, origin: source => (source === 'system' ? 'system' : 'player') }));
    return { agent, reached };
}

test('a player\'s word that is taken is answered there; any other message goes on', async () => {
    const { agent, reached } = chatAgent((_source, message) => message.startsWith('!allowHunt'));
    assert.equal(await agent.handleMessage('Steve', '!allowHunt cow 1'), true);
    assert.equal(await agent.handleMessage('Steve', 'hello'), 'model');
    assert.deepEqual(reached, [['Steve', 'hello']]);
});

test('a message that the taking throws on still reaches the model', async (t) => {
    t.mock.method(console, 'warn', () => {});
    const { agent, reached } = chatAgent(() => { throw new Error('parser fault'); });
    assert.equal(await agent.handleMessage('Steve', 'can you build a house?'), 'model');
    assert.deepEqual(reached, [['Steve', 'can you build a house?']]);
});
