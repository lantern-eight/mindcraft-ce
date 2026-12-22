// SPDX-License-Identifier: CC0-1.0
// The routing head-to-head: long trips over natural land, walked four ways, and measured. No model calls,
// free to run. A yardstick for travel, like the fight arena: it records, it doesn't pass or fail.
//   node tests/live/routing_head_to_head.js --contender=ours [--routes=dry,lake] [--runs=2] [--port=55960]
//        [--map-port=8260] [--view=all] [--kit=dirt] [--night] [--out=file.json]
// Needs Node 22, Java 25 and a server jar (MC_TEST_JAVA, MC_TEST_SERVER_JAR). The two contenders that use
// Mindcraft-CE's map also need a checkout of the map program (MC_TEST_CARTOGRAPHY, see
// tests/helpers/cartography_service.js) and Mindcraft-CE's client fetched (tests/helpers/cartography_client.js).
// One contender a run of the script; four scripts on their own ports run side by side.
// tests/live/bedrock_routing_head_to_head.js is its Bedrock twin; what they share is in routing_meter.js,
// with what the four contenders are.
//
// The routes are the kinds Cartography for Mindcraft's own results use: dry ground, a lake on the line, a
// wide bay, a mountain never seen, the same mountain seen first, and a deep hole on a short trip. They were
// found with tests/live/routing_scout.js in a world made from a fixed seed, which is made once and kept
// (tests/helpers/seeded_land.js); every run starts on a fresh copy of it, with a fresh memory and a fresh
// map, so nothing one run learned or changed is there for the next.
//
// A trip is asked for the way a player would ask a bot to keep going: the travel is started, and whenever it
// comes back short of the target it is started again from where the bot is, until it is within 5 blocks or
// the time is up. Each run walks there and, if it arrived, back. The modes run as in a real bot (unstuck,
// self-preservation...), in a peaceful world by day; with --night, at midnight on normal difficulty, where
// monsters spawn in the dark and come for the bot. The trip records deaths and the health lost on the way, and its
// time beside a daytime one's is the time the night cost.
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { delay } from './vanilla_fixture.js';
import { GAME_VERSION } from '../helpers/game_version.js';
import { fairPlaySettings, LIVE_VIEW } from '../helpers/live_view.js';
import { seededLand, serverOnLand } from '../helpers/seeded_land.js';
import { startCartography } from '../helpers/cartography_service.js';
import { cartographyClient } from '../helpers/cartography_client.js';
import { CONTENDERS, BOT_NAMES, seedFor, routesFor, deadlineFor, contenderSettings, standInAgent, setUpContender, tourAndPlace, walk, summarize, JAVA_LAND } from './routing_meter.js';

const option = (name, fallback) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const contender = option('contender', null);
if (!CONTENDERS.includes(contender)) throw new Error(`--contender= one of ${CONTENDERS.join(', ')}`);
const port = Number(option('port', 55960));
const mapPort = Number(option('map-port', 8260));
const RUNS = Number(option('runs', 2));
// What the bot carries: nothing, or a traveler's 32 dirt, which a player takes on a long trip to step up a ledge,
// climb out of a hole or bridge a gap (the pathfinder uses carried blocks for all three).
const KIT = option('kit', 'none');
const KITS = { none: [], dirt: [['dirt', 32]] };
if (!KITS[KIT]) throw new Error(`--kit= one of ${Object.keys(KITS).join(', ')}`);
const NIGHT = process.argv.includes('--night');
// The routes are in the land of one game version; another version makes other land.
if (!JAVA_LAND.includes(GAME_VERSION)) throw new Error(`No routes for game version ${GAME_VERSION}: find some with tests/live/routing_scout.js`);
const wanted = option('routes', null)?.split(',');
const routes = routesFor(wanted, 'java');
const out = path.resolve(option('out', `server_data/routing-h2h-${contender}-${Date.now()}.json`));

const NAME = BOT_NAMES[contender];
const fair = contender === 'ours' || contender === 'together';
const usesMap = contender === 'theirs' || contender === 'together';

// One land for the run: the routes' seed. The land is made the first time a seed is played, and kept.
const SEED = seedFor(routes);
const worldFolder = await seededLand({ seed: SEED, report: line => console.log(JSON.stringify({ makingLand: line })) });
const client = usesMap ? cartographyClient() : null;
const trips = [];
const record = trip => { trips.push(trip); console.log(JSON.stringify(trip)); writeFileSync(out, JSON.stringify({ edition: 'java', contender, kit: KIT, night: NIGHT, view: LIVE_VIEW, gameVersion: GAME_VERSION, seed: SEED, client: client?.refs ?? null, trips }, null, 1)); };

for (let run = 1; run <= RUNS; run++) {
    for (const route of routes) {
        try {
            await runRoute(route, run);
        } catch (error) {
            console.error(error);
            record({ contender, route: route.name, run, error: error.message });
        }
    }
}
console.log(JSON.stringify({ status: 'done', contender, file: out, summary: summarize(trips) }));
process.exit(0);

/** One run of one route: a fresh server, memory and map; there, and back if it got there. */
async function runRoute(route, run) {
    const server = await serverOnLand(worldFolder, port, { 'view-distance': 10, 'simulation-distance': 6 });
    let map = null, bot = null, contest = null;
    try {
        map = usesMap ? await startCartography({ port: mapPort }) : null;
        setSettings({
            ...rootSettings, host: '127.0.0.1', port, minecraft_version: GAME_VERSION, minecraft_edition: 'java', auth: 'offline',
            ...contenderSettings(contender, { fairPlay: fairPlaySettings(), mapUrl: map?.url }),
        });
        const { initBot } = await import('../../src/utils/mcdata.js');
        const { ActionManager } = await import('../../src/agent/action_manager.js');
        const { initModes } = await import('../../src/agent/modes.js');
        // A plain Mindcraft-CE checkout (fleet.js --code-java=) has no fair play; only its two contenders without it run there.
        const { fairPlayAsAtStart } = fair ? await import('../helpers/fair_play_at_start.js') : {};
        const { MemoryBank } = await import('../../src/agent/memory_bank.js');
        const skills = await import('../../src/agent/library/skills.js');

        bot = initBot(NAME);
        bot.on('error', error => console.error('Bot error:', error.message));
        await once(bot, 'spawn');
        const cmd = server.command;
        const agent = standInAgent(NAME, bot, { ActionManager, MemoryBank });
        contest = await setUpContender({ contender, agent, modules: { initModes, setUpFairPlay: fairPlayAsAtStart, skills }, client, mapUrl: map?.url });

        await cmd(`gamemode survival ${NAME}`);
        await cmd(`clear ${NAME}`);
        for (const [item, count] of [...KITS[KIT], ...(route.give ?? [])]) await cmd(`give ${NAME} ${item} ${count}`);
        await cmd('time set day');
        await cmd('weather clear 1000000');
        for (const rule of ['doDaylightCycle false', 'advance_time false']) await cmd(`gamerule ${rule}`);
        await tourAndPlace({ bot, agent, name: NAME, route, handle: contest.handle, cmd, spread: `spreadplayers X Z 0 1 false ${NAME}` });
        // The night falls once the bot is at the start: the tour, which isn't part of the trip, is made by day.
        if (NIGHT) for (const line of ['difficulty normal', 'time set midnight']) await cmd(line);

        const leg = async (name, to) => {
            const trip = await walk({ bot, agent, travelOnce: contest.travelOnce, to, deadlineMs: deadlineFor(route) });
            const result = { contender, view: fair ? LIVE_VIEW : null, route: route.name, run, leg: name, kit: KIT, night: NIGHT, ...trip, feed: contest.feedStats(),
                ...(contender === 'together' ? { mapHandBacks: contest.takeHandBacks() } : {}) };
            record(result);
            return result;
        };
        const there = await leg('there', route.to);
        if (there.arrived) await leg('back', route.from);
    } finally {
        contest?.stop();
        try { bot?.quit(); } catch { /* gone already */ }
        await delay(1000);
        await map?.stop();
        await server.stop();
    }
}
