// SPDX-License-Identifier: CC0-1.0
// The routing head-to-head on Bedrock: routing_head_to_head.js's long trips over natural land, walked the same
// four ways, on a real Bedrock Dedicated Server. No model calls, free to run. It records; it doesn't pass or fail.
//   node tests/live/bedrock_routing_head_to_head.js --contender=ours [--routes=dry,lake] [--runs=2] [--map-port=8260]
//     [--view=all] [--kit=dirt] [--night] [--out=file.json]
// It starts a throwaway server of its own (bedrock_fixture.js), so it needs Docker; it runs on the bedrock
// branch's libraries. The two contenders that use Mindcraft-CE's map need the map
// program as on Java (MC_TEST_CARTOGRAPHY) and Mindcraft-CE's client (tests/helpers/cartography_client.js).
//
// The world is made from the routes' seed (level-seed), with a view distance of 10, cheats on and peaceful: Bedrock
// makes nearly the same land from it as Java does, so the routes are Java's (routing_meter.js). Each trip
// starts on a fresh copy of it, as each Java trip does: the server is replaced by a new one between trips. A
// Bedrock server makes its land as players come near, so unlike on Java the land is made as the bot goes.
//
// Pointed at a server of its own instead (BEDROCK_TEST_HOST, bedrock_fixture.js), that server must play such a
// world, and BEDROCK_TEST_RESET must put it back as it was made and start the server again: it is run before
// each trip. Without it every trip plays on what the trips before it dug and placed, and the results say so.
//
// --night is as on Java: the trip starts at midnight on normal difficulty.
//
// NEVER a world you care about: the bot digs and places on the way, and the world is thrown away each trip.
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { bedrockTestServer, bedrockTestSettings, delay, watchConnection } from './bedrock_fixture.js';
import { fairPlaySettings, LIVE_VIEW } from '../helpers/live_view.js';
import { startCartography } from '../helpers/cartography_service.js';
import { cartographyClient } from '../helpers/cartography_client.js';
import { CONTENDERS, BOT_NAMES, seedFor, routesFor, deadlineFor, contenderSettings, standInAgent, setUpContender, tourAndPlace, walk, summarize } from './routing_meter.js';

const option = (name, fallback) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const contender = option('contender', null);
if (!CONTENDERS.includes(contender)) throw new Error(`--contender= one of ${CONTENDERS.join(', ')}`);
const mapPort = Number(option('map-port', 8260));
const RUNS = Number(option('runs', 2));
// What the bot carries: nothing, or a traveler's 32 dirt, which a player takes on a long trip to step up a ledge,
// climb out of a hole or bridge a gap (the pathfinder uses carried blocks for all three).
const KIT = option('kit', 'none');
const KITS = { none: [], dirt: [['dirt', 32]] };
if (!KITS[KIT]) throw new Error(`--kit= one of ${Object.keys(KITS).join(', ')}`);
const NIGHT = process.argv.includes('--night');
const wanted = option('routes', null)?.split(',');
const routes = routesFor(wanted, 'bedrock');
const out = path.resolve(option('out', `server_data/bedrock-routing-h2h-${contender}-${Date.now()}.json`));

// One world for the run: the routes' seed.
const SEED = seedFor(routes);
const server = await bedrockTestServer({ world: { levelType: 'DEFAULT', seed: SEED, viewDistance: 10 } });
if (!server.hasConsole) throw new Error('The trips are set up from the server console: set BEDROCK_TEST_CONSOLE');
const cmd = server.command;
// Whether each trip gets a fresh world: always on a throwaway server, and on another with a reset command.
const freshWorlds = server.throwaway || Boolean((process.env.BEDROCK_TEST_RESET || '').trim());
let tripsStarted = 0;
const NAME = BOT_NAMES[contender];
const fair = contender === 'ours' || contender === 'together';
const usesMap = contender === 'theirs' || contender === 'together';

const client = usesMap ? cartographyClient() : null;
const trips = [];
const record = trip => {
    trips.push(trip);
    console.log(JSON.stringify(trip));
    writeFileSync(out, JSON.stringify({ edition: 'bedrock', contender, kit: KIT, night: NIGHT, view: LIVE_VIEW, version: server.version, seed: SEED, freshWorld: freshWorlds, client: client?.refs ?? null, trips }, null, 1));
};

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

/** Joins the bot, waiting out a server that is still starting after a reset. */
async function join(initBot) {
    for (const until = Date.now() + 240000; ;) {
        const bot = initBot(NAME);
        bot.on('error', error => console.error('Bot error:', error.message));
        try {
            await Promise.race([once(bot, 'spawn'), once(bot, 'end').then(() => { throw new Error('the server closed the connection'); }),
                delay(30000).then(() => { throw new Error('no spawn within 30 s'); })]);
            await delay(2500);
            if (bot.entity) return bot;
            throw new Error('spawned without a body');
        } catch (error) {
            try { bot.quit(); } catch { /* gone already */ }
            if (Date.now() > until) throw new Error(`could not join: ${error.message}`);
            await delay(5000);
        }
    }
}

/** One run of one route: a fresh world, memory and map; there, and back if it got there. */
async function runRoute(route, run) {
    // A throwaway server's first world is already fresh; a server of its own is reset before every trip.
    if (freshWorlds && (tripsStarted > 0 || !server.throwaway)) {
        await server.fresh();
        if (!server.throwaway) await delay(10000); // a reset server is still starting; a throwaway one is up
    }
    tripsStarted++;
    let map = null, bot = null, contest = null;
    try {
        map = usesMap ? await startCartography({ port: mapPort }) : null;
        setSettings({
            ...rootSettings, ...bedrockTestSettings(server),
            ...contenderSettings(contender, { fairPlay: fairPlaySettings(), mapUrl: map?.url }),
        });
        const { initBot } = await import('../../src/utils/mcdata.js');
        const { ActionManager } = await import('../../src/agent/action_manager.js');
        const { initModes } = await import('../../src/agent/modes.js');
        const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
        const { MemoryBank } = await import('../../src/agent/memory_bank.js');
        const skills = await import('../../src/agent/library/skills.js');

        bot = await join(initBot);
        watchConnection(bot);
        const agent = standInAgent(NAME, bot, { ActionManager, MemoryBank });
        contest = await setUpContender({ contender, agent, modules: { initModes, setUpFairPlay: fairPlayAsAtStart, skills }, client, mapUrl: map?.url, bedrock: true });

        for (const line of [`gamemode survival ${NAME}`, `clear ${NAME}`, `effect ${NAME} clear`, 'difficulty peaceful',
            'time set noon', 'weather clear', 'gamerule dodaylightcycle false', 'gamerule doweathercycle false']) await cmd(line, 100);
        for (const [item, count] of [...KITS[KIT], ...(route.give ?? [])]) await cmd(`give ${NAME} ${item} ${count}`, 100);
        // A Bedrock server spreads a player into land it hasn't loaded from high in the sky, and the fall kills
        // them. A tour isn't part of the trip, so it is made without fall damage.
        await cmd('gamerule falldamage false', 100);
        await tourAndPlace({ bot, agent, name: NAME, route, handle: contest.handle, cmd, spread: `spreadplayers X Z 0 1 ${NAME}` });
        await cmd('gamerule falldamage true', 100);
        // The night falls once the bot is at the start: the tour, which isn't part of the trip, is made by day.
        if (NIGHT) for (const line of ['difficulty normal', 'time set midnight']) await cmd(line, 100);

        const leg = async (name, to) => {
            await contest.mapCaughtUp();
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
    }
}
