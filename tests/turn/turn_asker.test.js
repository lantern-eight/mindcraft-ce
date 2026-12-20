// SPDX-License-Identifier: CC0-1.0
// Who is behind what the bot is doing: a player who asked, or the bot's own idea?
import test from 'node:test';
import assert from 'node:assert/strict';
import { askerOf } from '../../src/agent/turn/asker.js';
import { ASKER } from '../../src/agent/turn/points.js';
import { answer } from '../helpers/slots.js';
import { turnOf } from '../helpers/turn.js';
import { kernelOf } from '../../src/agent/framework/index.js';

/** An agent whose turn at a message (the TURN pipeline) lasts until the test lets it finish. */
function agentWith() {
    const open = [];
    const agent = {
        name: 'Sorter',
        handled: [],
        handleMessage: turnOf(async (source, message) => {
            agent.handled.push([source, message]);
            await new Promise(resolve => open.push(resolve));
            return `answered ${source}`;
        }),
    };
    return { agent, finish: () => open.shift()() };
}
const UNKNOWN = { asked: null, by: null }, OWN_IDEA = { asked: false, by: null };

test('with nothing to go on, who asked is unknown', () => {
    assert.deepEqual(askerOf({ name: 'Sorter' }).behind(), UNKNOWN);
});

test('while a player\'s message is being handled, that player is behind what the bot does', async () => {
    const { agent, finish } = agentWith();
    const watcher = askerOf(agent);
    assert.deepEqual(watcher.behind(), UNKNOWN);
    const answer = agent.handleMessage('Alice', 'sort my chests');
    assert.deepEqual(watcher.behind(), { asked: true, by: 'Alice' });
    finish();
    assert.equal(await answer, 'answered Alice', 'the agent\'s own handling is passed through untouched');
    assert.deepEqual(agent.handled, [['Alice', 'sort my chests']]);
    assert.deepEqual(watcher.behind(), UNKNOWN);
});

test('while the bot is prompting itself, nobody asked', async () => {
    const { agent, finish } = agentWith();
    const watcher = askerOf(agent);
    const own = agent.handleMessage('system', 'keep going');
    assert.deepEqual(watcher.behind(), OWN_IDEA);
    finish(); await own;
    const self = agent.handleMessage('Sorter', 'keep going');
    assert.deepEqual(watcher.behind(), OWN_IDEA);
    finish(); await self;
});

test('a player anywhere in the picture counts as asked: the bot never refuses a player on a guess', async () => {
    const { agent, finish } = agentWith();
    const watcher = askerOf(agent);
    const own = agent.handleMessage('system', 'keep going');
    const alice = agent.handleMessage('Alice', '!sortChests("Alice", 8)');
    const bob = agent.handleMessage('Bob', 'hello');
    assert.deepEqual(watcher.behind(), { asked: true, by: 'Bob' }, 'the latest player');
    finish(); await own;
    assert.deepEqual(watcher.behind(), { asked: true, by: 'Bob' });
    finish(); await alice;
    finish(); await bob;
    assert.deepEqual(watcher.behind(), UNKNOWN);
});

test('a task that outlives its message still knows who it is for', () => {
    const agent = { name: 'Sorter', taskAgent: { is_running: true, source: 'Alice' } };
    const watcher = askerOf(agent);
    assert.deepEqual(watcher.behind(), { asked: true, by: 'Alice' });
    agent.taskAgent.source = 'system';
    assert.deepEqual(watcher.behind(), OWN_IDEA);
    agent.taskAgent.source = 'Sorter';
    assert.deepEqual(watcher.behind(), OWN_IDEA);
    // A task that has finished says nothing about now, whoever it was for.
    agent.taskAgent = { is_running: false, source: 'system' };
    assert.deepEqual(watcher.behind(), UNKNOWN);
    agent.taskAgent = { is_running: true };
    assert.deepEqual(watcher.behind(), UNKNOWN);
});

test('a player typing a command while the bot is busy on its own idea is still a player asking', async () => {
    const { agent, finish } = agentWith();
    agent.taskAgent = { is_running: true, source: 'system' };
    const watcher = askerOf(agent);
    assert.deepEqual(watcher.behind(), OWN_IDEA);
    const typed = agent.handleMessage('Alice', '!sortChest(1, 64, 1)');
    assert.deepEqual(watcher.behind(), { asked: true, by: 'Alice' });
    finish(); await typed;
    assert.deepEqual(watcher.behind(), OWN_IDEA);
});

test('a message whose handling fails is no longer being answered', async () => {
    const agent = { name: 'Sorter', handleMessage: turnOf(async () => { throw new Error('the model is down'); }) };
    const watcher = askerOf(agent);
    await assert.rejects(agent.handleMessage('Alice', 'hi'), /the model is down/);
    assert.deepEqual(watcher.behind(), UNKNOWN);
    const thrower = { name: 'Sorter', handleMessage: turnOf(() => { throw new Error('at once'); }) };
    const second = askerOf(thrower);
    await assert.rejects(thrower.handleMessage('Alice', 'hi'), /at once/);
    assert.deepEqual(second.behind(), UNKNOWN);
});

test('it is kept once for an agent, whoever asks and however often', async () => {
    const { agent, finish } = agentWith();
    const first = askerOf(agent);
    assert.equal(askerOf(agent), first);
    assert.equal(kernelOf(agent).describe().match(/^turn +turn: turn$/gm)?.length, 1, 'and the turn is stood round once');
    const alice = agent.handleMessage('Alice', 'hi');
    assert.deepEqual(askerOf(agent).behind(), { asked: true, by: 'Alice' });
    finish(); await alice;
    assert.deepEqual(agent.handled, [['Alice', 'hi']], 'handled once');
});

test('a test can answer in its place, when it does so before anyone asks', () => {
    const agent = { name: 'Sorter' };
    answer(agent, ASKER, { behind: () => ({ asked: true, by: 'Alex' }), soleAsker: () => UNKNOWN });
    assert.deepEqual(askerOf(agent).behind(), { asked: true, by: 'Alex' });
    assert.doesNotMatch(kernelOf(agent).describe(), /^turn +turn:/m, 'nothing is kept that nobody reads');
});

test('who plainly asked: one player, or the bot alone; anyone else in the picture too makes it unknown', async () => {
    const { agent, finish } = agentWith();
    const watcher = askerOf(agent);
    assert.deepEqual(watcher.soleAsker(), UNKNOWN);
    const alice = agent.handleMessage('Alice', 'build me a wall');
    assert.deepEqual(watcher.soleAsker(), { asked: true, by: 'Alice' });
    const bob = agent.handleMessage('Bob', 'nice');
    assert.deepEqual(watcher.behind(), { asked: true, by: 'Bob' }, 'behind() takes the latest player, as chest sorting wants');
    assert.deepEqual(watcher.soleAsker(), UNKNOWN, 'two players: nobody plainly');
    finish(); await alice;
    assert.deepEqual(watcher.soleAsker(), { asked: true, by: 'Bob' });
    const self = agent.handleMessage('system', 'keep going');
    assert.deepEqual(watcher.soleAsker(), UNKNOWN, 'the bot prompting itself beside a player: nobody plainly');
    finish(); await bob;
    assert.deepEqual(watcher.soleAsker(), OWN_IDEA);
    finish(); await self;
    agent.taskAgent = { is_running: true, source: 'Alice' };
    assert.deepEqual(watcher.soleAsker(), { asked: true, by: 'Alice' }, 'a task still running for a player');
    const chat = agent.handleMessage('Bob', 'hi');
    assert.deepEqual(watcher.soleAsker(), UNKNOWN, 'with another player chatting beside it');
    finish(); await chat;
});

test('the MindServer page\'s user under its default name, ADMIN, is no player: what they ask for is no one\'s', async () => {
    const { agent, finish } = agentWith();
    const watcher = askerOf(agent);
    const page = agent.handleMessage('ADMIN', '!sortChests("ADMIN", 8)');
    assert.deepEqual(watcher.behind(), UNKNOWN, 'not taken for a player who owns what the bot does');
    assert.deepEqual(watcher.soleAsker(), UNKNOWN);
    const alice = agent.handleMessage('Alice', 'and mine');
    assert.deepEqual(watcher.behind(), { asked: true, by: 'Alice' }, 'a player with them still counts');
    finish(); finish(); await Promise.all([page, alice]);
    agent.bot = { players: { ADMIN: {} } };
    const player = agent.handleMessage('ADMIN', 'hello');
    assert.deepEqual(watcher.behind(), { asked: true, by: 'ADMIN' }, 'a player of that name in the game is a player');
    finish(); await player;
});
