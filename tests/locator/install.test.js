// SPDX-License-Identifier: CC0-1.0
// Finding players on a whole agent: what the models are told, and that a skill goes to a player by the bar.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { getCommand } from '../../src/agent/commands/index.js';
import { ask, run } from '../../src/agent/framework/index.js';
import { findPlayer } from '../../src/agent/library/search_look.js';
import { PLAYER_SEEK } from '../../src/agent/library/points.js';
import { OUT_OF_VIEW } from '../../src/agent/locator/points.js';
import { SITUATION } from '../../src/models/points.js';
import { wholeModuleAgent } from '../helpers/whole_module_agent.js';
import { loadGameData } from '../helpers/game_data.js';
import { tempDir } from '../helpers/temp_dir.js';

await loadGameData();
for (const method of ['log', 'warn', 'error']) console[method] = () => {};
process.chdir(tempDir('find-players-'));

const agents = [];
afterEach(() => { for (const agent of agents.splice(0)) agent.kernel.dispose(); });
const SAM = '00000000-0000-0000-0000-00000000000a';

function playing(config = {}) {
    const agent = wholeModuleAgent({ config: { fair_play: 'strict', find_players: true, ...config } });
    agents.push(agent);
    const { bot } = agent;
    bot.uuidToUsername = { [SAM]: 'Sam' };
    bot.players = { ...bot.players, Sam: { username: 'Sam', uuid: SAM } };
    const { x, y, z } = bot.entity.position.floored();
    const show = (operation = 'track') => bot._client.emit('tracked_waypoint', { operation, waypoint: { uuid: SAM, type: 'vec3i', data: { x: x + 100, y, z } } });
    return { agent, bot, show };
}

test('a player on the bar is told of, in !entities and with a request, and no longer once they are off it', () => {
    const { agent, show } = playing();
    const line = 'Sam is out of view. The locator bar shows them east, within 180 blocks.';
    assert.deepEqual(ask(agent, OUT_OF_VIEW)(), []);
    show();
    assert.deepEqual(ask(agent, OUT_OF_VIEW)(), [line]);
    assert.ok(run(agent, SITUATION, () => [], 'task').includes(line));
    assert.ok(getCommand('!entities', agent).perform(agent).includes(line));
    show('untrack');
    assert.deepEqual(ask(agent, OUT_OF_VIEW)(), []);
});

test('one whose name tag shows through the floor is told of by it, and one in plain view is not', () => {
    const { agent, bot } = playing();
    const sam = { id: 9, type: 'player', name: 'player', username: 'Sam', height: 1.8, width: 0.6, eyeHeight: 1.62, metadata: [], position: bot.entity.position.offset(0, -6, -9) };
    bot.entity.yaw = 0;
    bot.entity.pitch = -0.4;
    bot.entities[9] = sam;
    assert.deepEqual(ask(agent, OUT_OF_VIEW)(), ['Sam is out of view. Their name tag shows through what is between you: north, below, near.']);
    sam.eyeHeight = 1.27;
    bot.entities[9] = { ...sam, id: 9 };
    assert.equal(ask(agent, OUT_OF_VIEW)().length, 0, 'sneaking, no tag shows through a floor');
    sam.eyeHeight = 1.62;
    sam.position = bot.entity.position.offset(0, 0, -5);
    bot.entities[9] = sam;
    bot.entity.pitch = 0;
    assert.deepEqual(ask(agent, OUT_OF_VIEW)(), []);
});

test('it is there with fair play off, and not with its setting off', () => {
    const off = playing({ fair_play: 'off' });
    off.show();
    assert.equal(ask(off.agent, OUT_OF_VIEW)().length, 1);
    const without = playing({ find_players: false });
    assert.equal(ask(without.agent, OUT_OF_VIEW), null);
    assert.equal(ask(without.agent, PLAYER_SEEK), null);
});

test('one switched on while the bot plays knows who came onto the bar before', () => {
    const { agent, show } = playing({ find_players: false });
    show();
    Object.assign(agent.config, { find_players: true });
    agent.kernel.renew(agent.kernel.affectedBy(['find_players']));
    assert.equal(ask(agent, OUT_OF_VIEW)().length, 1);
});

test('a skill that looks for a player asks for the walk, unless it has no use for one', async () => {
    const { bot } = playing();
    bot.output = '';
    assert.equal(await findPlayer(bot, 'Sam', { walk: () => false }), null);
    assert.equal(bot.output, '');
    assert.equal(await findPlayer(bot, 'sam'), null);
    assert.match(bot.output, /Sam is out of view, not on the locator bar/);
});
