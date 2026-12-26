// SPDX-License-Identifier: CC0-1.0
// What the server says only once holds for a module set up afterwards: fair play and good neighbor set up afresh while
// the bot plays go by what was said before.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { ask } from '../../src/agent/framework/index.js';
import { MOB_RULE } from '../../src/agent/library/points.js';
import { watchLeads, watchOperatorLevel } from '../../src/agent/told_once/index.js';
import { wholeModuleAgent } from '../helpers/whole_module_agent.js';
import { loadGameData } from '../helpers/game_data.js';
import { tempDir } from '../helpers/temp_dir.js';

await loadGameData();
for (const method of ['log', 'warn', 'error']) console[method] = () => {};
process.chdir(tempDir('told-once-'));

const agents = [];
const playing = options => { const agent = wholeModuleAgent(options); agents.push(agent); return agent; };
afterEach(() => { for (const agent of agents.splice(0)) agent.kernel.dispose(); });
const change = (agent, values) => { Object.assign(agent.config, values); agent.kernel.renew(agent.kernel.affectedBy(Object.keys(values))); };
const op = (bot, level) => bot._client.emit('entity_status', { entityId: bot.entity.id, entityStatus: 24 + level });

test('fair play switched on, or changed, on a bot that is an operator refuses to act', async () => {
    const agent = playing({ config: { fair_play: 'off' } });
    agent.bot.game = { ...agent.bot.game, gameMode: 'survival' };
    op(agent.bot, 4);
    const act = () => agent.actions.runAction('action:look', async () => {});
    change(agent, { fair_play: 'strict' });
    assert.match((await act()).message, /made the bot an operator \(level 4\)/);
    change(agent, { fair_play: 'custom', fair_play_custom: { fov_degrees: 360 } });
    assert.match((await act()).message, /made the bot an operator \(level 4\)/);
    op(agent.bot, 0);
    assert.notEqual((await act()).status, 'blocked');
});

test('an animal on a lead stays someone\'s when the rules are set up afresh', () => {
    const agent = playing();
    const cow = { id: 40, name: 'cow', type: 'animal', position: agent.bot.entity.position.offset(3, 0, 0), metadata: [] };
    agent.bot.entities[40] = cow;
    agent.bot._client.emit('attach_entity', { entityId: 40, vehicleId: 9 });
    assert.match(ask(agent, MOB_RULE).refusal(cow)?.why ?? '', /lead/);
    change(agent, { good_neighbor: { protect_builds: true, protect_animals: true, protect_players: false } });
    assert.match(ask(agent, MOB_RULE).refusal(cow)?.why ?? '', /lead/);
});

test('one watch of a bot serves everyone, and ends with the last', () => {
    const bot = Object.assign(new EventEmitter(), { _client: new EventEmitter(), entity: { id: 5 } });
    const heard = [];
    const first = watchOperatorLevel(bot, level => heard.push(level)), second = watchOperatorLevel(bot);
    const leads = watchLeads(bot);
    assert.equal(bot._client.listenerCount('entity_status'), 1);
    bot._client.emit('entity_status', { entityId: 5, entityStatus: 26 });
    assert.deepEqual([heard, second.level], [[2], 2]);
    first.stop();
    first.stop();
    bot._client.emit('entity_status', { entityId: 5, entityStatus: 27 });
    assert.deepEqual([heard, second.level], [[2], 3]);
    second.stop();
    leads.stop();
    assert.deepEqual(['entity_status', 'attach_entity'].map(name => bot._client.listenerCount(name)), [0, 0]);
    assert.equal(watchOperatorLevel(bot).level, 0, 'what an ended watch heard is not kept');
});
