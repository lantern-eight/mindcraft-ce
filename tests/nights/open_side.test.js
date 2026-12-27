// SPDX-License-Identifier: CC0-1.0
// A spot with a roof and an open side is open: at night a zombie walks into it as into a field. The bot sees that, and
// closes the pocket it stands in before it stays there.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { fixtureWorld } from '../helpers/fixture_world.js';
import { walkerBot } from '../helpers/walker_bot.js';
import { withModes } from '../helpers/modes.js';
import { loadGameData } from '../helpers/game_data.js';
import { ActionManager } from '../../src/agent/action_manager.js';
import { getCommand } from '../../src/agent/commands/index.js';
import { kernelOf } from '../../src/agent/framework/index.js';
import { gapsOf, inTheOpen, openWays } from '../../src/agent/nights/cells.js';
import { duskNews } from '../../src/agent/nights/dusk.js';
import { nook } from '../../src/agent/nights/plan.js';
import { isSheltered } from '../../src/agent/library/skills.js';

await loadGameData();
const { installNights } = await import('../../src/agent/nights/install.js');

const agents = [];
afterEach(() => { for (const agent of agents.splice(0)) kernelOf(agent)?.remove('nights'); });
const NIGHT = 18000;

// A hill to the east of the bot's cell, its west side at x 0. The bot stands in a pocket of it, two high, dirt overhead,
// and open to the west.
const pocket = world => {
    world.fill('dirt', [0, 0, -8], [8, 5, 8]);
    world.fill('air', [0, 0, 0], [0, 1, 0]);
};

/** A bot at night with ten dirt, that digs and sets blocks at once. */
function botAt(build, { dirt = 10, time = NIGHT } = {}) {
    const world = fixtureWorld();
    world.fill('dirt', [-8, -3, -8], [8, -1, 8]);
    build(world);
    const bot = walkerBot(world, { position: [0.5, 0, 0.5] });
    const placed = [];
    let count = dirt;
    Object.assign(bot, {
        health: 20, food: 20, username: 'Bob', time: { timeOfDay: time }, output: '', entities: {},
        game: { ...bot.game, gameMode: 'survival', difficulty: 'normal', dimension: 'overworld', minY: -64 },
        nearestEntity: (match = () => true) => Object.values(bot.entities).find(match) ?? null,
        look: async () => {}, lookAt: async () => {}, equip: async () => {}, setControlState() {}, digTime: () => 1,
        placeBlock: (block, side) => { const at = block.position.plus(side); placed.push(`${at.x},${at.y},${at.z}`); count--; world.set('dirt', at.x, at.y, at.z); return Promise.resolve(); },
        dig: block => { world.set('air', block.position.x, block.position.y, block.position.z); return Promise.resolve(); },
    });
    bot.inventory = { items: () => (count > 0 ? [{ name: 'dirt', count }] : []), slots: [], emptySlotCount: () => 30 };
    bot.pathfinder.goto = async () => {};
    const agent = {
        name: 'Bob', bot, blocked_actions: [], shut_up: true, prompter: { profile: {} },
        clearBotLogs() { bot.output = ''; bot.interrupt_code = false; }, requestInterrupt() { bot.interrupt_code = true; }, handleMessage: async () => {},
    };
    agent.actions = new ActionManager(agent);
    agent.isIdle = () => !agent.actions.executing;
    withModes(agent);
    agents.push(agent);
    return { agent, bot, world, placed, nights: installNights(agent, { config: { nights: true } }) };
}

/** Runs !stay for good, and ends it once it has settled. */
async function stay({ agent, bot }, seconds = -1) {
    const done = getCommand('!stay', agent).perform(agent, seconds, false);
    let said = '';
    for (let i = 0; i < 40; i++) { await new Promise(resolve => setTimeout(resolve, 100)); said = bot.output || said; if (i > 5 && (isSheltered(bot) || said)) break; }
    bot.interrupt_code = true;
    await done;
    return said;
}

test('a pocket with dirt overhead and one side open two high is open, and !stay closes it first', async () => {
    const made = botAt(pocket);
    assert.equal(inTheOpen(made.bot), true);
    assert.equal(made.nights.view().open, true);
    assert.deepEqual(openWays(made.bot), ['west']);
    const said = await stay(made);
    assert.deepEqual(made.placed, ['-1,0,0', '-1,1,0']);
    assert.match(said, /shut yourself in, in the hole you stood in/);
    assert.equal(made.nights.view().open, false);
});

test('the shelter fills that pocket rather than dig another', async () => {
    const { nights, placed, bot } = botAt(pocket);
    assert.equal(await nights.shelter.make(), true);
    assert.equal(nights.shelter.now.kind, 'nook');
    assert.equal(placed.length, 2);
    assert.equal(isSheltered(bot), true);
});

test('with too few blocks the stay says which way it is open, and what to use', async () => {
    const made = botAt(pocket, { dirt: 1 });
    const said = await stay(made);
    assert.deepEqual(made.placed, []);
    assert.match(said, /open \(west\).*takes 2 blocks, and you have 1.*use shelter/);
});

test('by day, for a moment, and where a player sent it out in the open, a stay is as it was', async () => {
    const day = botAt(pocket, { time: 6000 });
    assert.equal(await stay(day), '');
    assert.deepEqual(day.placed, []);
    const moment = botAt(pocket);
    assert.equal(await stay(moment, 5), '');
    assert.deepEqual(moment.placed, []);
    const sent = botAt(() => {});
    sent.agent.taskAgent = { is_running: true, source: 'Alex' };
    assert.equal(await stay(sent), '');
    const own = botAt(() => {});
    own.agent.taskAgent = { is_running: true, source: 'system' };
    assert.match(await stay(own), /out in the open/);
});

test('a hut with its door shut, one lit by a lamp, and a tunnel deep in the ground are not open', () => {
    const hut = ({ door = 'false', lamp = false, hole = false } = {}) => world => {
        world.fill('oak_planks', [-3, 0, -3], [3, 3, 3]);
        world.fill('air', [-2, 0, -2], [2, 2, 2]);
        world.set('oak_door', 3, 0, 0, { half: 'lower', open: door });
        world.set('oak_door', 3, 1, 0, { half: 'upper', open: door });
        if (lamp) world.set('torch', -2, 0, -2);
        if (hole) world.set('air', -3, 1, 0);
    };
    assert.equal(inTheOpen(botAt(hut()).bot), false);
    assert.equal(inTheOpen(botAt(hut({ hole: true })).bot), false, 'a window is no way in');
    assert.equal(inTheOpen(botAt(hut({ door: 'true' })).bot), true);
    assert.equal(inTheOpen(botAt(hut({ door: 'true', lamp: true })).bot), false);
    const tunnel = botAt(world => { world.fill('stone', [-20, 0, -8], [20, 8, 8]); world.fill('air', [-12, 0, 0], [12, 1, 0]); });
    assert.equal(inTheOpen(tunnel.bot), false);
});

test('a hole at the head alone is a gap of a pocket, and a roof on four posts is no pocket', () => {
    const { bot } = botAt(world => { pocket(world); world.set('dirt', -1, 0, 0); });
    assert.deepEqual(gapsOf(bot), [{ x: -1, y: 1, z: 0 }]);
    assert.equal(inTheOpen(bot), true);
    const roof = botAt(world => world.fill('dirt', [-2, 2, -2], [2, 2, 2]));
    assert.equal(gapsOf(roof.bot), null);
    assert.equal(inTheOpen(roof.bot), true);
});

test('no block goes in at the feet where there is no ground outside', () => {
    const at = cell => ({ kind: cell.x === -1 && cell.y <= 1 && cell.z === 0 ? 'open' : cell.x === 0 && cell.z === 0 && (cell.y === 0 || cell.y === 1) ? 'open' : 'solid' });
    assert.equal(nook(at, { x: 0, y: 0, z: 0 }, 5), null);
});

test('at dusk the Brain reads which way it is open', () => {
    const facts = { carriesBed: false, bed: null, home: null, blocks: 1, food: 0, hostiles: [], player: false, byItself: true };
    assert.match(duskNews({ ...facts, openTo: ['west'] }), /^Night is falling and where you are is open \(west\)\./);
    assert.match(duskNews(facts), /you are out in the open/);
});

test('the ground outside is looked at before a pocket is closed: a bot that has not seen it knows of nothing to stand a block on', async () => {
    const { agent, bot, placed } = botAt(pocket);
    const blockAt = bot.blockAt.bind(bot), looks = [];
    let seen = false;
    bot.blockAt = at => (at.x < 0 && at.y < 0 && !seen ? null : blockAt(at));
    bot.lookAt = at => { looks.push(at.y); if (at.x < 0 && at.y < 0.5) seen = true; return Promise.resolve(); };
    const staying = getCommand('!stay', agent).perform(agent, -1, false);
    for (let i = 0; i < 100 && !isSheltered(bot); i++) await new Promise(resolve => setTimeout(resolve, 50));
    assert.deepEqual(placed, ['-1,0,0', '-1,1,0']);
    assert.ok(looks[0] > 1.62, 'and it looks up at the sky there first');
    await agent.actions.stop();
    await staying;
});
