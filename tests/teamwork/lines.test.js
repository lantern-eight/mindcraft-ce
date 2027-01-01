// SPDX-License-Identifier: CC0-1.0
// How the bots of a team are, in one line each.
import test from 'node:test';
import assert from 'node:assert/strict';
import { teamLine } from '../../src/agent/teamwork/lines.js';
import { ask } from '../../src/agent/framework/index.js';
import { ASKER_RESTS, SHUT_IN } from '../../src/agent/nights/points.js';
import { answer } from '../helpers/slots.js';
import { calls, settled, team } from '../helpers/team.js';

for (const method of ['log', 'warn']) console[method] = () => {};
const MINUTE = 60_000, NOW = Date.UTC(2026, 0, 5, 12);
const state = more => ({ at: { x: 0, y: 64, z: -92 }, dimension: 'overworld', doing: { kind: 'free', what: null, since: NOW - 58 * MINUTE }, rests: null, health: 20, lacks: [], ...more });
const line = (more = {}, { age = 0, ...now } = {}) => teamLine('Tess', 'your helper', { state: state(more), at: NOW - age }, { me: 'Andy', here: { x: 0, y: 64, z: 0 }, dimension: 'overworld', now: NOW, inGame: true, needs: true, ...now });

test('a helper with nothing to do, far off and with nothing', () => {
    assert.equal(line({ lacks: ['bed', 'weapon'] }), 'Tess, your helper: nothing to do for 58 min, 92 blocks north, no bed, no weapon.');
});

test('what each is at, in words', () => {
    const since = NOW - 3 * MINUTE;
    for (const [doing, words] of [[{ kind: 'job', what: 'Get 3 wool' }, 'at "Get 3 wool" for 3 min'], [{ kind: 'follow', what: 'Andy' }, 'following you for 3 min'], [{ kind: 'follow', what: 'Sam' }, 'following Sam for 3 min'],
        [{ kind: 'goals' }, 'no job under way for 3 min'], [{ kind: 'stopped' }, 'told to stop 3 min ago'], [{ kind: 'dead' }, 'dead']])
        assert.equal(line({ doing: { what: null, ...doing, since } }), `Tess, your helper: ${words}, 92 blocks north.`);
    assert.match(line({ rests: 'bed' }), /: in bed, nothing to do/);
    assert.match(line({ rests: 'shelter' }), /: shut in a shelter, nothing to do/);
});

test('its health is told when it is hurt, and what it lacks only to whom it helps', () => {
    assert.match(line({ health: 6 }), /, health 6 of 20\./);
    assert.doesNotMatch(line({ health: 11 }), /health/);
    assert.equal(line({ health: 6, lacks: ['bed'] }, { needs: false }), 'Tess, your helper: nothing to do for 58 min, 92 blocks north.');
});

test('its last order, or those that are open', () => {
    const at = NOW - 12 * MINUTE, since = NOW - MINUTE, orders = (...each) => line({ orders: each }).replace(/^.*north\./, '');
    assert.equal(orders(), '');
    assert.equal(orders({ text: 'get 3 wool', at, state: 'open' }), ' Last order: "get 3 wool", not done after 12 min.');
    assert.equal(orders({ text: 'get 3 wool', at, state: 'open', waits: 'morning' }, { text: 'come here', at: since, state: 'open' }), ' Orders: "get 3 wool", not done after 12 min, waits for: morning; "come here", not done after 1 min.');
    assert.equal(orders({ text: 'get 3 wool', at, since, state: 'done' }), ' Last order: "get 3 wool", done 1 min ago.');
    assert.equal(orders({ text: 'get 3 wool', at, since, state: 'given up', why: 'no sheep' }), ' Last order: "get 3 wool", given up 1 min ago (no sheep).');
    assert.equal(orders({ text: 'get 3 wool', at, since, state: 'stopped' }), ' Last order: "get 3 wool", stopped by you.');
});

test('one in another dimension is told as there, with no distance', () => {
    assert.match(line({ dimension: 'the_nether' }), /, in the nether\./);
    assert.match(line({ at: { x: 0, y: 64, z: 1 } }), /, right here\./);
});

test('what it told a while ago is told with how long ago, then not at all', () => {
    assert.match(line({}, { age: 30_000 }), /^Tess, your helper: nothing to do for 58 min/);
    assert.match(line({}, { age: 4 * MINUTE }), /^Tess, your helper, as of 4 min ago: nothing to do for 54 min/);
    assert.equal(line({}, { age: 11 * MINUTE }), null);
    assert.equal(line({}, { inGame: false }), 'Tess, your helper, is not in the game.');
    assert.equal(teamLine('Tess', 'your helper', null, { me: 'Andy', here: {}, dimension: 'overworld', now: NOW, inGame: true }), null);
});

test('each reads how the other is, as it told it itself', async t => {
    const { Andy, Tess, Mia, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy' }, Mia: {} });
    Tess.stands(0, 64, -92);
    Tess.bag({ chicken: 2 });
    await pass(600);
    assert.match(Andy.told(), /^Tess, your helper: nothing to do for 10 min, 92 blocks north, no pickaxe, no weapon\.$/m);
    assert.match(Tess.told(), /^Andy, whom you help: nothing to do for \d+ min, 92 blocks south\.$/m);
    assert.equal(Andy.told('task'), '');
    assert.equal(Mia.told(), '');
    Tess.bag({ stone_sword: 1, stone_pickaxe: 1, bread: 1 });
    Andy.system.setDirective({ id: 'dig', objective: 'Dig for iron', source: 'system' });
    await pass(10);
    assert.match(Andy.told(), /92 blocks north\.$/m);
    assert.match(Tess.told(), /^Andy, whom you help: at "Dig for iron" for \d+ s/m);
});

test('a helper that left the game is told as gone for a while, and then no more', async t => {
    const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy' } });
    Tess.leave();
    await pass(60);
    assert.match(Andy.told(), /^Tess, your helper, is not in the game\.$/m);
    await pass(600);
    assert.equal(Andy.told(), '');
});

test('a helper stopped by a player is told as that', async t => {
    const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy', replies: { brain: [calls(['directTask', { objective: 'Get wool' }])] } } });
    await Tess.hears('stop');
    await pass(65);
    assert.match(Andy.told(), /: told to stop 1 min ago, right here/);
});

test('its lead\'s work can wait while the lead lies in bed or is shut in, and nobody else\'s', async t => {
    const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy' } });
    const rests = by => ask(Tess.agent, ASKER_RESTS)(by);
    assert.equal(ask(Andy.agent, ASKER_RESTS)('Tess'), false);
    assert.equal(rests('Andy'), false);
    Andy.bot.isSleeping = true;
    await pass(5);
    assert.deepEqual([rests('Andy'), rests('Sam'), rests(null)], [true, false, false]);
    await Tess.system.startSteps([{ action: 'followPlayer', args: { player_name: 'Andy' } }], 'Andy');
    await settled();
    assert.equal(rests(null), true, 'a follow that Andy asked for');
    Andy.bot.isSleeping = false;
    answer(Andy.agent, SHUT_IN, () => true);
    await pass(5);
    assert.equal(rests('Andy'), true);
    answer(Andy.agent, SHUT_IN, () => false);
    await pass(5);
    assert.equal(rests('Andy'), false);
    Andy.bot.isSleeping = true;
    await pass(5);
    Andy.leave();
    await pass(120);
    assert.equal(rests('Andy'), false, 'that was long ago');
});
