// SPDX-License-Identifier: CC0-1.0
// An answer on text commands ends when its commands keep failing, however many commands it may use.
import test from 'node:test';
import assert from 'node:assert/strict';
import { agentAtWork } from './helpers/brain_at_work.js';
import { OUT_OF_IDEAS } from '../src/agent/user_messages.js';
import convoManager from '../src/agent/conversation.js';

/** An agent on text commands with no limit on them, whose model says these things in turn, and what its actions come to. */
function atWork(t, conversation, results = []) {
    const work = agentAtWork(t, { mode: 'text', replies: { conversation }, settings: { max_commands: -1 } });
    work.ran = [];
    work.agent.actions.runAction = async label => { work.ran.push(label); return { success: true, message: results.shift() ?? 'Attacked.' }; };
    work.ask = async (source = 'Player') => {
        let outcome;
        await work.agent.handleMessage(source, 'Kill that zombie.', -1, result => { outcome = result; });
        return outcome;
    };
    return work;
}

test('three replies in a row with a command that cannot be read end the answer, and the player is told', async t => {
    const work = atWork(t, ['!attack', '!strike("zombie")', '!goToPlayer(Steve, 3)', '!attack("zombie")']);
    const outcome = await work.ask();
    assert.equal(work.asked.length, 3);
    assert.deepEqual(work.ran, []);
    assert.deepEqual(work.said, [OUT_OF_IDEAS.unfinished]);
    assert.equal(work.turns.at(-1).content, OUT_OF_IDEAS.unfinished, 'the model knows what it said');
    assert.equal(outcome.stalled, true);
    assert.equal(outcome.stallKind, 'unreadable');
    assert.equal(outcome.progressed, false);
});

test('a command that is read starts the count again', async t => {
    const work = atWork(t, ['!attack', '!strike("zombie")', '!attack("zombie")', '!attack', '!attack', '!attack("zombie")', 'It is gone.']);
    const outcome = await work.ask();
    assert.equal(work.ran.length, 2);
    assert.deepEqual(work.said, ['It is gone.']);
    assert.equal(outcome.stalled, false);
});

test('the same command failing in the same words is warned of, then ends the answer', async t => {
    const failure = 'Could not find any zombie to attack.';
    const work = atWork(t, Array(6).fill('!attack("zombie")'), Array(6).fill(failure));
    const outcome = await work.ask();
    assert.equal(work.ran.length, 3, 'as for a model on native tools');
    assert.equal(work.turns.filter(turn => /failed twice in the same words/.test(turn.content)).length, 1);
    assert.deepEqual(work.said, [OUT_OF_IDEAS.repeat]);
    assert.equal(outcome.stallKind, 'repeat');
});

test('another bot is not told, nor is anyone of what the bot does by itself', async t => {
    t.mock.method(convoManager, 'isOtherAgent', name => name === 'Buddy');
    for (const source of ['Buddy', 'system']) {
        const work = atWork(t, Array(5).fill('!strike("zombie")'));
        const outcome = await work.ask(source);
        assert.equal(work.asked.length, 3, source);
        assert.deepEqual(work.said, [], source);
        assert.equal(outcome.stalled, true, source);
    }
});
