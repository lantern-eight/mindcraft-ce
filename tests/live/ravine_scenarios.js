// SPDX-License-Identifier: CC0-1.0
// Live checks of a bot at the edge of a real ravine, on either edition (no model calls, free to run).
//   node tests/live/ravine_scenarios.js [--edition=java|bedrock] [--port=55944] [--only=<regex>] [--story]
//        [--only=rove] [--minutes=25] [--seed=1]
// --story prints what the bot did, move by move, even when a scene passes. A scene with a fall prints it anyway, with the keys,
// the speed and the next step of the route for the fifty ticks before it.
// 'rove' runs only when --only= names it: many walks between places round a gorge, in an order that --seed= draws, looking for
// a fall that comes once in hundreds. --minutes= says for how long.
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (bedrock_fixture.js).
//
// The ravine is one that bots kept falling into: a crack 25 blocks deep, its edge under trees and grass, on the seed below.
// Each scene has the bot do something that takes it to the edge, or down to the floor. It may not fall farther than it
// can live through, whichever way it goes, and need not arrive.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import Vec3 from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { delay, vanillaFixture } from './vanilla_fixture.js';
import { GAME_VERSION } from '../helpers/game_version.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { contenderSettings, standInAgent, setUpContender } from './routing_meter.js';
import { initBot } from '../../src/utils/mcdata.js';
import { ActionManager } from '../../src/agent/action_manager.js';
import { initModes } from '../../src/agent/modes.js';
import { MemoryBank } from '../../src/agent/memory_bank.js';
import { setTripWay } from '../../src/agent/library/trip_way.js';
import * as skills from '../../src/agent/library/skills.js';

const option = name => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const EDITION = (option('edition') ?? process.env.MC_TEST_EDITION ?? 'java').toLowerCase();
if (!['java', 'bedrock'].includes(EDITION)) throw new Error(`--edition= takes java or bedrock, not "${EDITION}"`);
const port = Number(option('port') ?? 55944);
const only = option('only') && new RegExp(option('only'));
const STORY = process.argv.includes('--story');
const NAME = 'Edgar', SEED = '2026';

async function openLand() {
    if (EDITION === 'bedrock') {
        const { bedrockTestServer, bedrockTestSettings } = await import('./bedrock_fixture.js');
        const server = await bedrockTestServer({ world: { levelType: 'DEFAULT', seed: SEED, viewDistance: 10 } });
        return { cmd: server.command, settings: bedrockTestSettings(server), stop: () => server.stop() };
    }
    const server = await vanillaFixture(port, { heap: '2G', properties: {
        'level-type': 'minecraft:normal', 'level-seed': SEED, 'view-distance': 10, 'simulation-distance': 6,
    } });
    return { cmd: server.command, stop: () => server.stop(),
        settings: { host: '127.0.0.1', port, minecraft_version: GAME_VERSION, minecraft_edition: 'java', auth: 'offline' } };
}

/** Runs one scene on a server of its own: from `from`, `work(bot)` for `seconds` at the most. */
async function scene(name, { from, items = [], work, walks = null, seconds = 120 }) {
    const started = Date.now();
    const land = await openLand();
    let bot = null, contest = null;
    try {
        setSettings({ ...rootSettings, ...land.settings, ...contenderSettings('ours', { fairPlay: fairPlaySettings() }) });
        bot = initBot(NAME);
        bot.on('error', error => console.error('Bot error:', error.message));
        await Promise.race([once(bot, 'spawn'), delay(60000).then(() => { throw new Error('the bot never spawned'); })]);
        await delay(2000);
        for (const line of ['difficulty peaceful', 'time set noon', 'weather clear', `gamemode survival ${NAME}`, `clear ${NAME}`]) await land.cmd(line);
        const [x, y, z] = from;
        for (let tries = 0; ; tries++) {
            if (tries > 60) throw new Error(`the bot could not be put at ${from}: it is at ${bot.entity.position}`);
            await land.cmd(`tp ${NAME} ${x + 0.5} ${y} ${z + 0.5} 180 0`);
            await delay(1500);
            if ([1, 2].some(down => bot.blockAt(new Vec3(x, y - down, z))?.boundingBox === 'block') && bot.entity.position.distanceTo(new Vec3(x + 0.5, y, z + 0.5)) < 2) break;
        }
        for (const item of items) await land.cmd(`give ${NAME} ${item}`);
        await delay(4000);
        // Its modules read the settings as they load.
        const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
        const agent = standInAgent(NAME, bot, { ActionManager, MemoryBank });
        contest = await setUpContender({ contender: 'ours', agent, modules: { initModes, setUpFairPlay: fairPlayAsAtStart, skills }, bedrock: EDITION === 'bedrock' });
        await delay(3000);

        const began = Date.now(), story = [];
        const tell = text => { story.push(`${((Date.now() - began) / 1000).toFixed(1)} ${text}`); if (story.length > 600) story.shift(); };
        const spot = p => `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`;
        bot.on('goal_updated', goal => tell(goal ? `goal ${goal.constructor.name} ${goal.x},${goal.y ?? ''},${goal.z}` : 'no goal'));
        bot.on('path_reset', why => { if (why !== 'movements_updated') tell(`gave the route up: ${why}`); });
        let way = []; // what is left of the route: the pathfinder takes each step off its list as it is made
        const stepText = node => `${Math.floor(node.x)},${Math.floor(node.y)},${Math.floor(node.z)}${node.toBreak?.length ? `x${node.toBreak.map(b => `(${b.x},${b.y},${b.z})`)}` : ''}${node.toPlace?.length ? 'p' : ''}`;
        bot.on('path_update', ({ status, path }) => {
            way = path;
            if (status !== 'partial' && path.length) tell(`route ${status}: ${path.slice(0, 12).map(stepText).join(' ')} of ${path.length}`);
        });
        bot.on('diggingCompleted', block => tell(`dug ${block.name} ${block.position}`));
        // What comes or goes near its feet: blocks it set down, and ones it knew otherwise.
        bot.on('blockUpdate', (was, now) => {
            if (now && was?.type !== now.type && now.position.distanceTo(bot.entity.position) < 5) tell(`${now.position} is ${now.name} now, not ${was?.name}`);
        });
        // The highest it has stood since it last came down, against where it lands: how far each fall was.
        // No body moves so far in one tick as a teleport, which is no fall.
        const TELEPORT = 5;
        let top = bot.entity.position.y, was = bot.entity.position.clone(), worst = { drop: 0 }, last = '', inFall = false, fell = null;
        // The ticks just before a fall, each with where it was, how fast, on what, and the keys it held.
        const ticks = [];
        const watch = () => {
            const p = bot.entity.position, v = bot.entity.velocity, raw = at => bot.world?.getBlock?.(at)?.name ?? bot.blockAt(at)?.name;
            if (p.distanceTo(was) > TELEPORT) { top = p.y; inFall = false; }
            was = p.clone();
            if (!inFall) {
                ticks.push(`${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)} v ${v.x.toFixed(2)},${v.y.toFixed(2)},${v.z.toFixed(2)}${bot.entity.onGround ? ' ground' : ''} yaw ${bot.entity.yaw.toFixed(2)} in ${raw(p)} on ${raw(p.offset(0, -1, 0))} ${Object.keys(bot.controlState).filter(key => bot.controlState[key]).join('+')} next ${way.length ? stepText(way[0]) : '-'}`);
                if (ticks.length > 50) ticks.shift();
            }
            if (spot(p) !== last && (Math.floor(p.y) !== Math.floor(Number(last.split(',')[1])) || !last)) tell(`at ${spot(p)}${bot.entity.onGround ? '' : ` in ${bot.blockAt(p)?.name}`}, facing ${bot.entity.yaw.toFixed(1)}, keys ${['forward', 'back', 'left', 'right', 'jump', 'sneak', 'sprint'].filter(key => bot.controlState[key])}`);
            last = spot(p);
            if (bot.entity.onGround || bot.entity.isInWater || bot.entity.isCollidedVertically) { if (top - p.y > worst.drop && !bot.entity.isInWater) worst = { drop: Number((top - p.y).toFixed(1)), at: spot(p) }; top = p.y; inFall = false; }
            else { top = Math.max(top, p.y); if (top - p.y > 3.5 && !inFall) { inFall = true; tell(`FALLING from ${top.toFixed(1)}`); fell = ticks.slice(); } }
        };
        bot.on('physicsTick', watch);
        let died = null;
        bot.on('death', () => { died = spot(bot.entity.position); tell('DIED'); });
        if (walks) {
            bot.modes.setOn('unstuck', false);
            bot.on('forcedMove', () => ticks.push(`set to ${spot(bot.entity.position)}`));
            bot._client.on?.('correct_player_move_prediction', packet => ticks.push(`server had it at ${packet.position.x.toFixed(2)},${(packet.position.y - 1.62).toFixed(2)},${packet.position.z.toFixed(2)}`));
            const roved = await walks({ bot, agent, cmd: land.cmd, tell, story, falls: () => { const was = worst, how = fell; worst = { drop: 0 }; fell = null; return { ...was, how, died }; }, revive: () => { died = null; } });
            assert.equal(roved.falls.length, 0, `${roved.falls.length} falls in ${roved.walks} walks: ${JSON.stringify(roved.falls)}`);
            console.log(JSON.stringify({ name, status: 'passed', durationMs: Date.now() - started, ...roved }));
            return true;
        }
        const trip = agent.actions.runAction('action:test', () => work(bot, { cmd: land.cmd, tell }), { timeout: 15 });
        const said = await Promise.race([trip.then(result => result?.message), delay(seconds * 1000).then(() => 'still at it')]);
        const summary = { edition: EDITION, seconds: Math.round((Date.now() - began) / 1000), health: bot.health, worst, died, at: spot(bot.entity.position), said: String(said).split('\n').slice(-4) };
        bot.off('physicsTick', watch);
        await agent.actions.stop();
        if (STORY || died || worst.drop > 12) console.log(JSON.stringify({ scene: name, ...summary, story, beforeTheFall: fell }, null, 1));
        assert.equal(died, null, `it fell to its death at ${died}`);
        assert.ok(worst.drop <= 12, `it fell ${worst.drop} blocks at ${worst.at}`);
        console.log(JSON.stringify({ name, status: 'passed', durationMs: Date.now() - started, ...summary }));
        return true;
    } finally {
        contest?.stop();
        try { bot?.quit(); } catch { /* gone already */ }
        await delay(500);
        await land.stop();
    }
}

const go = (x, y, z, way = 'any') => async bot => {
    setTripWay(bot, way);
    try { return await skills.goToPosition(bot, x, y, z, 1); } finally { setTripWay(bot, null); }
};
/** Many walks between places round a gorge, in an order drawn from `seed`: what came of each that fell. */
const rove = (spots, goals) => async ({ bot, agent, cmd, tell, story, falls, revive }) => {
    let draw = Number(option('seed') ?? 1);
    const any = list => { draw = (draw * 48271) % 2147483647; return list[draw % list.length]; };
    const until = Date.now() + Number(option('minutes') ?? 25) * 60000, found = [];
    let n = 0;
    while (Date.now() < until) {
        const from = any(spots), to = any(goals), health = any([18, 18, 9]);
        if (!(bot.health > 0)) { await delay(3000); revive(); }
        await agent.actions.stop();
        await cmd(`tp ${NAME} ${from[0] + 0.5} ${from[1]} ${from[2] + 0.5} ${any([0, 90, 180, 270])} 0`);
        await cmd(`effect ${EDITION === 'bedrock' ? NAME : `give ${NAME}`} instant_health 1 5`);
        await delay(2000);
        if (health < 20) await cmd(`damage ${NAME} ${20 - health}`);
        falls();
        story.length = 0;
        tell(`WALK ${++n} from ${from} to ${to}`);
        const walk = agent.actions.runAction('action:test', () => skills.goToPosition(bot, ...to, 3), { timeout: 5 }).catch(error => error);
        await Promise.race([walk, delay(any([12000, 25000]))]);
        await agent.actions.stop();
        const fall = falls();
        if (fall.died || fall.drop > 5) {
            found.push({ n, from, to, health, drop: fall.drop, at: fall.at, died: fall.died });
            console.log('FELL', JSON.stringify({ ...found.at(-1), story: story.slice(-40), how: fall.how }, null, 1));
        }
    }
    return { walks: n, falls: found };
};
const TOOLS = ['stone_pickaxe', 'stone_axe', 'cobblestone 20'];
const failures = [];
let passed = 0;
for (const [name, options] of [
    ['down to what it dropped on the floor, with nothing in its hands', { from: [95, 60, -3], work: go(99, 33, 1) }],
    ['down to what it dropped on the floor, with tools and blocks', { from: [95, 60, -3], items: TOOLS, work: go(98, 32, -1) }],
    ['on foot only, down to what it dropped on the floor', { from: [95, 60, -3], items: TOOLS, work: go(101, 34, -2, 'walk') }],
    ['after a pig on the other side', { from: [95, 60, -3], items: ['stone_sword'], work: async (bot, { cmd }) => {
        await cmd('summon pig 99.5 58 1.5');
        await delay(1500);
        return await skills.attackNearest(bot, 'pig', true);
    } }],
    ['rove', { rarely: true, from: [2, 105, 79], items: ['iron_pickaxe', 'cobblestone 6', 'dirt 3', 'oak_planks 2'], walks: rove(
        [[2, 105, 79], [5, 105, 79], [9, 109, 74], [-5, 109, 81], [-6, 107, 84], [-3, 106, 81], [12, 101, 83], [-11, 109, 93]],
        [[-11, 110, 97], [31, 71, 132], [-11, 105, 99], [-3, 85, 82], [-9, 95, 106], [-16, 102, 70], [5, 97, 83], [11, 109, 73], [-6, 118, 5]]) }],
].filter(([name, { rarely }]) => (only ? only.test(name) : !rarely))) {
    try { if (await scene(name, options)) passed++; } catch (error) { console.error(error); failures.push(`${name}: ${error.message}`); }
}
if (!passed && !failures.length) failures.push(`no scene is called ${option('only')}`);
console.log(JSON.stringify(failures.length ? { status: 'failed', error: failures.join(' | '), passedSteps: passed } : { status: 'passed', steps: passed }));
process.exit(failures.length ? 1 : 0);
