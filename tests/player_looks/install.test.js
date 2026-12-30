// SPDX-License-Identifier: CC0-1.0
// Where a speaking player looks, on a whole agent: noted as they speak, told for a minute, and only of what the bot could see.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { getCommand } from '../../src/agent/commands/index.js';
import { run } from '../../src/agent/framework/index.js';
import { offerMessage } from '../../src/agent/turn/message.js';
import { SITUATION } from '../../src/models/points.js';
import { wholeModuleAgent } from '../helpers/whole_module_agent.js';
import { loadGameData } from '../helpers/game_data.js';
import { tempDir } from '../helpers/temp_dir.js';

await loadGameData();
for (const method of ['log', 'warn', 'error']) console[method] = () => {};
process.chdir(tempDir('player-looks-'));

const agents = [];
afterEach(() => { for (const agent of agents.splice(0)) agent.kernel.dispose(); });

// Sam stands five blocks north of the bot, which faces north, on a stone floor.
function playing(config = {}) {
    const agent = wholeModuleAgent({ config: { fair_play: 'strict', ...config } });
    agents.push(agent);
    const { bot } = agent;
    const sam = { id: 9, type: 'player', name: 'player', username: 'Sam', height: 1.8, width: 0.6, eyeHeight: 1.62, metadata: [],
        position: bot.entity.position.offset(0, 0, -5), yaw: 0, headYaw: Math.PI / 2, pitch: -Math.PI / 4 };
    bot.players = { ...bot.players, Sam: { username: 'Sam', entity: sam } };
    bot.entity.yaw = 0;
    bot.entity.pitch = 0;
    bot.entities[9] = sam;
    const told = (role = 'task') => run(agent, SITUATION, () => [], role).filter(line => line.includes('Sam last spoke'));
    return { agent, bot, sam, told };
}

test('the look is noted as they speak, and told with the requests after it', async () => {
    const { agent, sam, told } = playing();
    assert.deepEqual(told(), [], 'nobody has spoken');
    await offerMessage(agent, 'Sam', 'dig here');
    sam.headYaw = -Math.PI / 2; // they look away
    const { x, y, z } = sam.position.floored();
    const line = `When Sam last spoke to you, 1 second ago, they stood at (${x}, ${y}, ${z}), looking west and down, at stone (${x - 2}, ${y - 1}, ${z}).`;
    for (const role of ['brain', 'task', 'conversation']) assert.deepEqual(told(role), [line]);
    assert.deepEqual(told('coding'), []);
    assert.match(getCommand('!entities', agent).perform(agent), /Human player: Sam at \(.*\), looking east and down, at stone/, 'asked, it is told of now');
});

test('it is told for a minute', async t => {
    const { agent, told } = playing();
    await offerMessage(agent, 'Sam', 'hello');
    const now = Date.now();
    t.mock.method(Date, 'now', () => now + 50_000);
    assert.match(told()[0], /50 seconds ago/);
    t.mock.method(Date, 'now', () => now + 61_000);
    assert.deepEqual(told(), []);
});

test('someone looking at the bot, or at another, is told of so', async () => {
    const { agent, bot, sam, told } = playing();
    sam.headYaw = Math.PI;
    sam.pitch = 0;
    await offerMessage(agent, 'Sam', 'hello');
    assert.match(told()[0], /looking south, at you\.$/);
    bot.entities[10] = { id: 10, type: 'animal', name: 'cow', height: 1.4, width: 0.9, metadata: [], position: sam.position.offset(-3, 0, 0) };
    sam.headYaw = Math.PI / 2;
    sam.pitch = -0.2;
    await offerMessage(agent, 'Sam', 'that one');
    assert.match(told()[0], /looking west, at cow \(/);
});

test('what lies or flies on the way, and what they ride, is not what they look at', async () => {
    const { agent, bot, sam, told } = playing();
    const mine = sam.position.offset(-1, 0, 0);
    const between = [['other', 'item'], ['other', 'experience_orb'], ['projectile', 'arrow']].map(([type, name], i) => ({ id: 20 + i, type, name, height: 0.9, width: 0.9, metadata: [], position: mine }));
    const horse = { id: 30, type: 'animal', name: 'horse', height: 1.6, width: 1.4, metadata: [], position: sam.position.offset(0, -0.5, 0) };
    for (const entity of [...between, horse]) bot.entities[entity.id] = entity;
    sam.vehicle = horse;
    await offerMessage(agent, 'Sam', 'dig here');
    assert.match(told()[0], /looking west and down, at stone \(/);
    delete sam.vehicle; // somebody else's horse, right there
    await offerMessage(agent, 'Sam', 'take that one');
    assert.match(told()[0], /at horse \(/);
});

test('one the bot can\'t see is not looked at, until it turns to them', async () => {
    const { agent, bot, told } = playing();
    bot.entity.yaw = Math.PI;
    await offerMessage(agent, 'Sam', 'over here');
    assert.deepEqual(told(), []);
    assert.doesNotMatch(getCommand('!entities', agent).perform(agent), /looking/);
    bot.entity.yaw = 0;
    assert.match(told()[0], /^Just after Sam last spoke to you/);
});

test('words that are no player\'s have no look, and the setting turns it off', async () => {
    const { agent, told } = playing();
    await offerMessage(agent, 'system', 'Sam died');
    assert.deepEqual(told(), []);
    const off = playing({ player_looks: false });
    await offerMessage(off.agent, 'Sam', 'dig here');
    assert.deepEqual(off.told(), []);
    const unfair = playing({ fair_play: 'off' });
    unfair.bot.entity.yaw = Math.PI;
    await offerMessage(unfair.agent, 'Sam', 'dig here');
    assert.match(unfair.told()[0], /at stone/, 'without fair play the bot knows all there is');
});
