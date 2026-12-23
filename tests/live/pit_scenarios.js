// SPDX-License-Identifier: CC0-1.0
// Live checks of a bot that ends up at the bottom of a flooded hollow on a long walk, on either edition (no
// model calls, free to run).
//   node tests/live/pit_scenarios.js [--edition=java|bedrock] [--port=55934] [--only=1,2] [--story]
// --story prints what the bot did down there, second by second, even when a scene passes.
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (bedrock_fixture.js).
//
// The hollow is a real one, on the way of the `highland` route (routing_meter.js): a hole in the hillside
// twenty blocks deep and forty across, under a ledge the way leads along, with caves going off its floor and
// water falling into it. Its walls are stone, which bare hands take seven seconds a block to dig, and the open
// ground looks close from the bottom. The way out for a player with nothing in their hands is to swim up the
// water that pours in and dig the few blocks of earth over it. A copy built on flat ground would be thousands
// of blocks, so each scene starts a server on the seed that makes it and lets it make the land round the spot.
//
// In each scene the bot sets out from the ledge for the route's far end, and a moment later is put at the
// bottom, as a drop or a current puts it there. It has to be back up at the height of the ledge in the time a
// player with bare hands would need, and then keep out of the hollow.
//
//   1. On the main floor, under the falls.
//   2. In the low end, a cave's length from them, with the falls out of sight.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import Vec3 from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { delay, vanillaFixture, waitFor } from './vanilla_fixture.js';
import { GAME_VERSION } from '../helpers/game_version.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { ROUTES, seedOf, contenderSettings, standInAgent, setUpContender } from './routing_meter.js';
import { initBot } from '../../src/utils/mcdata.js';
import { ActionManager } from '../../src/agent/action_manager.js';
import { initModes } from '../../src/agent/modes.js';
import { MemoryBank } from '../../src/agent/memory_bank.js';
import { longWalkEndsOf } from '../../src/agent/legs/long_walk.js';
import { GoalRegion } from '../../src/agent/corridor/leg_goal.js';
import * as skills from '../../src/agent/library/skills.js';

const option = name => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const EDITION = (option('edition') ?? process.env.MC_TEST_EDITION ?? 'java').toLowerCase();
if (!['java', 'bedrock'].includes(EDITION)) throw new Error(`--edition= takes java or bedrock, not "${EDITION}"`);
const port = Number(option('port') ?? 55934);
const only = option('only')?.split(',');
const STORY = process.argv.includes('--story');

const NAME = 'Potholer';
const route = ROUTES.find(r => r.name === 'highland');
const LEDGE = [741, 71, -321];
const OUT_Y = LEDGE[1] - 4;                       // feet this high are back up at the ledge
const HOLLOW = { x: [728, 776], z: [-352, -316], under: 65 };  // and here, this low, they are down in it again
const KEEP_OUT_S = 60;                            // how long the bot is watched once it is out

/** A throwaway server on the route's land, and how to type into its console. */
async function openLand() {
    if (EDITION === 'bedrock') {
        const { bedrockTestServer, bedrockTestSettings } = await import('./bedrock_fixture.js');
        const server = await bedrockTestServer({ world: { levelType: 'DEFAULT', seed: seedOf(route), viewDistance: 10 } });
        return { cmd: server.command, settings: bedrockTestSettings(server), stop: () => server.stop() };
    }
    const server = await vanillaFixture(port, { heap: '2G', properties: {
        'level-type': 'minecraft:normal', 'level-seed': seedOf(route), 'view-distance': 10, 'simulation-distance': 6,
    } });
    return { cmd: server.command, stop: () => server.stop(),
        settings: { host: '127.0.0.1', port, minecraft_version: GAME_VERSION, minecraft_edition: 'java', auth: 'offline' } };
}

const results = [];
const scene = async (name, bottom, seconds) => {
    if (only && !only.some(n => name.startsWith(`${n}:`))) return;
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
        const at = ([x, y, z]) => new Vec3(x + 0.5, y, z + 0.5);
        const put = async ([x, y, z]) => {
            // The land there may still be in the making: the bot is held where it was put until its ground has come.
            for (let tries = 0; tries < 60; tries++) {
                await land.cmd(`tp ${NAME} ${x + 0.5} ${y} ${z + 0.5} -90 0`);
                await delay(1500);
                if (bot.blockAt(new Vec3(x, y - 1, z))?.boundingBox === 'block' && bot.entity.position.distanceTo(at([x, y, z])) < 2) return;
            }
            throw new Error(`the bot could not be put at ${x}, ${y}, ${z}: it is at ${bot.entity.position}, over ${bot.blockAt(new Vec3(x, y - 1, z))?.name}`);
        };
        await put(LEDGE);
        await delay(8000);
        // Its modules read the settings as they load.
        const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
        const agent = standInAgent(NAME, bot, { ActionManager, MemoryBank });
        contest = await setUpContender({ contender: 'ours', agent, modules: { initModes, setUpFairPlay: fairPlayAsAtStart, skills }, bedrock: EDITION === 'bedrock' });
        await delay(3000);

        let over = false, dug = 0;
        bot.on('diggingCompleted', () => { dug++; });
        const [x, y, z] = route.to;
        // The trip is asked for as whoever sent the bot would: again when it comes back short.
        const trip = (async () => {
            while (!over) {
                await agent.actions.runAction('test:travel', async () => { await skills.goToPosition(bot, x + 0.5, y + 1, z + 0.5, 2); }, { timeout: 15 });
                await delay(500);
            }
        })();
        await waitFor(() => bot.pathfinder.goal instanceof GoalRegion, 60000, () => 'the walk never began');
        await delay(500);
        await land.cmd(`tp ${NAME} ${bottom[0] + 0.5} ${bottom[1]} ${bottom[2] + 0.5} -90 0`);
        await waitFor(() => bot.entity.position.distanceTo(at(bottom)) < 4, 10000, () => 'the bot was never put at the bottom');

        const down = Date.now(), track = [], story = [];
        let outAt = null, lowAgain = null, heard = 0;
        const since = () => (Date.now() - down) / 1000;
        // What the bot went about down there, second by second, for a scene that fails: the walks it made, the routes
        // it found for them (how long, how high they end, what they dig and place), and why each long walk ended.
        const tell = text => { if (story.length < 400) story.push(`${since().toFixed(1)} ${text}`); };
        bot.on('goal_updated', goal => tell(goal ? `goal ${goal.constructor.name} ${goal.x},${goal.y ?? ''},${goal.z}` : 'no goal'));
        bot.on('path_reset', why => { if (why !== 'movements_updated') tell(`gave the route up: ${why}`); });
        bot.on('path_update', ({ status, path, visitedNodes, time }) => {
            const end = path.at(-1), count = kind => path.reduce((sum, node) => sum + (node[kind]?.length ?? 0), 0);
            if (status !== 'partial') tell(`route ${status} ${path.length} to ${end ? `${Math.floor(end.x)},${Math.floor(end.y)},${Math.floor(end.z)}` : '-'} digs ${count('toBreak')} places ${count('toPlace')}, ${visitedNodes} in ${Math.round(time)} ms`);
        });
        while (since() < seconds || (outAt !== null && since() < outAt + KEEP_OUT_S)) {
            const p = bot.entity.position;
            if (track.length <= since() / 5) track.push(`${Math.round(since())}s ${Math.floor(p.x)},${Math.floor(p.y)},${Math.floor(p.z)}`);
            const within = p.x >= HOLLOW.x[0] && p.x <= HOLLOW.x[1] && p.z >= HOLLOW.z[0] && p.z <= HOLLOW.z[1];
            if (outAt === null && p.y >= OUT_Y && (bot.entity.onGround || bot.entity.isInWater)) outAt = since();
            if (outAt !== null && lowAgain === null && within && p.y < HOLLOW.under) { lowAgain = since(); break; }
            if (outAt !== null && since() >= outAt + KEEP_OUT_S) break;
            if ((bot.output?.length ?? 0) < heard) heard = 0;
            for (const line of (bot.output ?? '').slice(heard).split('\n')) if (line) tell(`said ${line.slice(0, 90)}`);
            heard = bot.output?.length ?? 0;
            await delay(200);
        }
        over = true;
        await agent.actions.stop();
        await Promise.race([trip, delay(10000)]);
        const summary = { out: outAt === null ? null : Math.round(outAt), of: seconds, dug, at: `${bot.entity.position.floored()}` };
        if (STORY || outAt === null || lowAgain !== null) console.log(JSON.stringify({ scene: name, ...summary, track, story, walks: longWalkEndsOf(bot).map(({ at: when, ...end }) => ({ t: Math.round((when - down) / 1000), ...end })) }));
        assert.ok(outAt !== null, `it was still down after ${seconds} s: ${JSON.stringify(summary)}`);
        assert.ok(lowAgain === null, `it was back down in the hollow ${Math.round(lowAgain - outAt)} s after it got out: ${JSON.stringify(summary)}`);
        const result = { name, status: 'passed', durationMs: Date.now() - started, ...summary };
        results.push(result);
        console.log(JSON.stringify(result));
    } finally {
        contest?.stop();
        try { bot?.quit(); } catch { /* gone already */ }
        await delay(500);
        await land.stop();
    }
};

const failures = [];
for (const args of [
    ['1: at the bottom of a flooded hollow, under the falls, the bot climbs out and keeps out', [750, 55, -324], 120],
    ['2: at the low end of it, with the falls out of sight, the bot climbs out and keeps out', [762, 48, -329], 180],
]) {
    // Each scene has a server and a bot of its own, so one that fails says nothing about the next.
    try { await scene(...args); } catch (error) { console.error(error); failures.push(`${args[0]}: ${error.message}`); }
}
console.log(JSON.stringify(failures.length ? { status: 'failed', error: failures.join(' | '), passedSteps: results.length } : { status: 'passed', steps: results.length }));
process.exit(failures.length ? 1 : 0);
