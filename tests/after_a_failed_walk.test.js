// SPDX-License-Identifier: CC0-1.0
// Several calls in one reply: what a walk was for is not done where the walk ended instead, and everything else goes on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { agentAtWork, call } from './helpers/brain_at_work.js';
import { toolResult } from '../src/agent/tool_result.js';
import { loadGameData } from './helpers/digging_bot.js';

loadGameData(); // for the names of items and blocks in the calls

const HOLD = /^\[blocked: not_there\] This call was NOT executed: goTo\w+ did not get there/;

/** An agent that answers with these calls at once, and then with a few words. `ends`: how an action by a label ends, if not well. */
async function reply(t, calls, ends = {}, mode = 'native') {
    const role = mode === 'native' ? 'conversation' : 'task';
    const work = agentAtWork(t, { mode, replies: { [role]: [['', calls]] } });
    const ran = [], told = [];
    work.agent.actions.runAction = async label => {
        const name = label.replace('action:', '');
        ran.push(name);
        const status = ends[name] ?? 'ok';
        return { ...toolResult(status, status === 'ok' ? 'Done.' : 'No way there.'), success: status === 'ok', message: 'Done.' };
    };
    work.agent.agentSystem.events.on('tool_end', what => told.push(what));
    if (mode === 'native') await work.agent.handleMessage('Player', 'Go on.');
    else await work.agent.agentSystem.task.performTask('Go on.');
    const next = work.asked.filter(asked => asked.role === role)[1].messages;
    return { ran, told, answers: next.filter(turn => turn.role === 'tool') };
}
const walk = call('goToPlayer', { player_name: 'Steve', closeness: 3 });

for (const mode of ['native', 'brain']) {
    test(`what a walk that failed was for is not done, and each call has its answer (${mode})`, async t => {
        const { ran, told, answers } = await reply(t, [walk, call('stay', { type: 30 }), call('discard', { item_name: 'dirt', num: 2 })], { goToPlayer: 'failed' }, mode);
        assert.deepEqual(ran, ['goToPlayer']);
        assert.deepEqual(answers.map(answer => answer.tool_call_id), ['goToPlayer-call', 'stay-call', 'discard-call']);
        assert.match(answers[1].content, HOLD);
        assert.match(answers[2].content, HOLD);
        assert.deepEqual(told.slice(0, 3).map(({ result }) => result.code ?? result.status), ['failed', 'not_there', 'not_there']);
    });
}

test('questions, other walks and actions that do not depend on the place go on after a failed walk', async t => {
    const { ran, answers } = await reply(t, [walk, call('modes'), call('breakBlockAt', { x: 4, y: 63, z: 1 }),
        call('fillBlocks', { type: 'dirt', x1: 1, y1: 64, z1: 1, x2: 2, y2: 64, z2: 2 }), call('equip', { item_name: 'iron_sword' }), call('moveAway', { distance: 5 }), call('stay', { type: 1 })], { goToPlayer: 'blocked' });
    assert.deepEqual(ran, ['goToPlayer', 'breakBlockAt', 'fillBlocks', 'equip', 'moveAway']);
    assert.doesNotMatch(answers[1].content, /NOT executed/);
    assert.match(answers[6].content, HOLD, 'a walk that is to no one place does not make up for it');
});

test('a later walk that gets there is where the rest is done', async t => {
    const { ran } = await reply(t, [walk, call('goToCoordinates', { x: 1, y: 64, z: 9, closeness: 1 }), call('stay', { type: 1 })], { goToPlayer: 'failed' });
    assert.deepEqual(ran, ['goToPlayer', 'goToCoordinates', 'stay']);
});

test('after any other action that failed, the rest of the reply goes on', async t => {
    for (const first of [call('attack', { type: 'pig', num: 1 }), call('goToBed')]) {
        const { ran } = await reply(t, [first, call('stay', { type: 1 })], { [first.name]: 'failed' });
        assert.deepEqual(ran, [first.name, 'stay']);
    }
});
