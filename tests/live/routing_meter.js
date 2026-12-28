// SPDX-License-Identifier: CC0-1.0
// What the routing head-to-head shares between its Java script (routing_head_to_head.js) and its Bedrock twin
// (bedrock_routing_head_to_head.js): the routes, the four contenders, and how a trip is walked and measured.
//
// The four contenders are the four ways fair play and Mindcraft-CE's cartography can be set:
//   stock      fair play off, no map: on a Mindcraft-CE checkout, its travel skill and the pathfinder over every
//              loaded block; on this fork's, its routing over every loaded block (corridors, unless --planner= says
//              not), with world memory
//   ours       fair play on, with world memory: fair legs plan over what the bot saw, trails walked are kept
//   theirs     fair play off, with the map fed every chunk the server sends, and the map's routing for far trips
//   together   fair play on, with the map fed only what world memory holds, the map's routing for far trips,
//              and fair legs walking each of its legs
import { existsSync } from 'node:fs';
import pf from 'mineflayer-pathfinder';
import { Vec3 } from 'vec3';
import { faceExactly } from '../helpers/live_view.js';
import { tempDir } from '../helpers/temp_dir.js';
import { noteFirstText } from '../helpers/first_texts.js';
import { GAME_VERSION } from '../helpers/game_version.js';
import { watchIce } from '../helpers/ice_watch.js';

// The harness also measures a plain Mindcraft-CE checkout (fleet.js --code-java=), which has none of this fork's
// modules. Each of them is loaded only where the checkout has it; what it measures is left out of a trip where not.
async function forkModule(file) {
    return existsSync(new URL(file, import.meta.url)) ? import(file) : null;
}
const edition = await forkModule('../../src/agent/edition/index.js');
const stretches = await forkModule('../../src/agent/legs/stretches.js');
const corridorWalker = await forkModule('../../src/agent/corridor/walker.js');
const fairLegs = await forkModule('../../src/agent/legs/points.js');
const memoryHandle = await forkModule('../../src/agent/memory/handle.js');
// World memory's store and recorder for an agent, where the checkout has world memory. The code measured can be an
// older ref of this fork (--code-java=), whose handle still holds them as its plain `memory` and `recorder`.
const storeOf = agent => (memoryHandle ? memoryHandle.storeOf(agent) : agent.worldMemory?.memory ?? null);
const recorderOf = agent => (memoryHandle ? memoryHandle.recorderOf(agent) : agent.worldMemory?.recorder ?? null);

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const waitUntil = async (check, timeoutMs) => {
    for (const until = Date.now() + timeoutMs; Date.now() < until;) { if (check()) return true; await delay(100); }
    return false;
};

export const CONTENDERS = ['stock', 'ours', 'theirs', 'together'];
export const BOT_NAMES = { stock: 'H2HStock', ours: 'H2HOurs', theirs: 'H2HTheirs', together: 'H2HTogether' };
export const ARRIVED = 5; // blocks, across: the target's "you are there", as Cartography for Mindcraft's results count it
// How far over a route's ground the bot may be set at a start that this edition's land fills, in blocks.
const START_LIFT = 3;
// How far to the side a start may move to stand clear of a tree that this making of the land put there.
const START_ASIDE = 3;
// A layer of snow lying on the ground, by either edition's name: a player stands in its block.
const SNOW_LAYER = /^snow(_layer)?$/;

function ring(x, z, radius, count) {
    return Array.from({ length: count }, (_, i) => [Math.round(x + radius * Math.cos(2 * Math.PI * i / count)), Math.round(z + radius * Math.sin(2 * Math.PI * i / count))]);
}

/**
 * The routes. Most are in the land seed 8091 makes (a route in another land names its `seed`): on Java 26.3 and 26.4 (JAVA_LAND), and nearly the same on Bedrock 1.26.60 (its heights at
 * every route end are within a block of Java's, snow and leaves aside). The first six are the kinds Cartography for
 * Mindcraft's own results use; they were found with tests/live/routing_scout.js, by the height and water along
 * every line through the land. The rest were found from the saved land's biomes and blocks. y is the ground's top at each end; the bot stands one above it, or in the lowest open place over that where an edition's ground stands higher. A tour is a set
 * of places the bot is taken to first, to see the land round the route. `give` is what the bot is handed for
 * the route, on top of the run's kit; `minutes` is how long a trip each way may take; `editions`, where given,
 * are the only ones whose land the route fits, and `notOn` the Java versions whose land hasn't got the place.
 */
export const SEED = '8091';
/**
 * The Java versions whose land the routes are in. A seed's land can change with the game version, so a version
 * is added here once every route has been read on its land: both ends, and the ground along the line. 26.4
 * makes the ground 26.3 does: the same height at every end and at every eighth block of every line, with the
 * same block to stand on at each end but one (the ravine's start is stone, where it was copper ore), and the
 * same caves round the two cave routes. What stands on that ground is in other places: trees, leaf litter, ore,
 * the patches of sand, gravel and clay, the spikes of a sulfur cave. And the village over the cave routes'
 * land is not there on 26.4. So a trip on one version is not the same trip on the other, tree for tree, and
 * results are compared within a version.
 */
export const JAVA_LAND = ['26.3', '26.4'];
/** The seed whose land a route is in: its own (`seed`), or the first one's. */
export const seedOf = route => route.seed ?? SEED;
/** Whether an edition's land has a route: on Java, the land of the game version the tests play. */
export const routeIsOn = (route, edition, version = GAME_VERSION) => (!route.editions || route.editions.includes(edition))
    && !(edition === 'java' && route.notOn?.includes(version));
/** The routes a run makes on an edition: the ones named, or with none named, every route of the first land. */
export const routesFor = (wanted, edition) => ROUTES.filter(route => (wanted ? wanted.includes(route.name) : seedOf(route) === SEED)
    && routeIsOn(route, edition));
/** The one seed a set of routes is in. A server plays one land, so routes of several seeds are run apart. */
export function seedFor(routes) {
    const seeds = [...new Set(routes.map(seedOf))];
    if (seeds.length > 1) throw new Error(`The routes asked for are in the lands of several seeds (${seeds.join(', ')}): run each seed's routes by themselves (--routes=)`);
    return seeds[0] ?? SEED;
}
export const ROUTES = [
    { name: 'dry', label: 'Dry ground, 1000 blocks', from: [-736, 66, -896], to: [-736, 62, 104] },
    { name: 'lake', label: 'A lake on the line, 1000 blocks', from: [-944, 96, 880], to: [56, 73, 880] },
    { name: 'bay', label: 'A 261-block bay, 1000 blocks', from: [544, 71, -432], to: [544, 63, 568] },
    { name: 'mountain', label: 'A mountain, never seen, 1000 blocks', from: [-992, 63, -816], to: [-992, 62, 184] },
    { name: 'mountain-seen', label: 'The same mountain, seen first', from: [-992, 63, -816], to: [-992, 62, 184], tour: ring(-992, -205, 170, 8) },
    // A second mountain, held out: every fix to the pathing was made watching the one above, so this one tells
    // whether they hold for mountains in general. The seed's frozen peaks, about 1850 blocks west of spawn and
    // 1000 north, rise from y 69 to about 141 and down to 75, with packed ice near the top, a pond on the far
    // side and hills to the end. Each edition stands ice spikes about the foot of them in its own places; the
    // start is ground that is clear of them on both. Outside the kept land, so the server makes it as the bot goes.
    { name: 'peaks', label: 'Frozen peaks, never seen, 983 blocks', from: [-1856, 69, 793], to: [-1856, 86, 1776] },
    // This land's best ravine is a deep hole about 30 blocks across, in flat ground.
    { name: 'ravine', label: 'A deep hole on the line, 200 blocks', from: [-48, 74, 48], to: [152, 63, 48] },
    // Through the trees, for leaves overhead and trunks in the way: an oak and birch forest, under trees for
    // nearly half the way and dry, and a spruce taiga with streams.
    { name: 'forest', label: 'A forest, 488 blocks', from: [528, 66, 296], to: [1016, 65, 296] },
    { name: 'taiga', label: 'A spruce taiga, 576 blocks', from: [-680, 70, -664], to: [-104, 66, -664] },
    // This land's swamps are flooded; at their edge, ground and shallow water take turns, half and half, with
    // stretches of water up to 33 blocks.
    { name: 'marsh', label: 'Ground and shallow water by turns, 224 blocks', from: [-112, 64, -880], to: [-112, 63, -656] },
    // Underground, with a pickaxe and some dirt, as a player going into a cave takes. The two editions make the
    // big caves of a seed alike and the smaller ones each their own way, so the ends are floors that both have,
    // in one cave system that both have (tests/live/cave_scout.js finds them): the same trip on either, though
    // the way between the ends differs. Both ends of the cave route are on wide floors of that system, level
    // with each other, with no drop beside them and open cave between them the whole way, a way of some 300
    // blocks on Java and 490 on Bedrock; the other route starts on the system's deepest floor and ends on the
    // grass above it. Climbing out from the deepest floor takes iron pickaxes, as a player that far down
    // carries: digging its way 117 blocks up wore a stone one out
    // (131 blocks) about halfway, in a shaft it could no longer dig out of, and a single iron one (250 blocks) at
    // y 34. The route measures whether the bot finds its way up; weighing tool wear in choosing a climb is
    // left for later, so it carries spares, as a player would. So does the trip through the cave: the bot can't
    // see where the cave goes, takes the rock it hasn't seen for rock, and tunnels 60 blocks and more of the way
    // there. That deep the rock is deepslate, which wore two stone pickaxes out with 33 blocks still to go,
    // so its pickaxes are iron too. Up from the deepest floor it digs a
    // staircase, as a player does, never straight up into what it can't see: three blocks for each block it
    // rises. A clean climb takes seven or eight minutes on Java and ten to twelve on Bedrock, whose bot walks
    // further along its cave before it digs and takes longer over each block, so the climb is given 15 minutes.
    { name: 'cave', label: 'Through a cave system, 198 blocks', from: [-576, -26, -866], to: [-464, -25, -703], give: [['iron_pickaxe', 2], ['dirt', 32]], minutes: 10 },
    { name: 'cave-up', label: 'From a deep cave up to the surface, 180 blocks and 117 up', from: [-604, -55, -852], to: [-477, 62, -725], give: [['iron_pickaxe', 3], ['dirt', 32]], minutes: 15 },
    // Through an ice cave: its crevasses are roofed with brittle ice, level with the floor, which cracks under
    // whoever stands on it and gives way over water a few blocks down, and icicles hang over the way, which come down
    // where a torch lights them. So the bot carries torches as well, as a player going in would. The cave is the same
    // on both editions, floor for floor nearly everywhere, but each lays its crevasses in places of its own: these
    // ends stand clear of any on both, and the shortest walk between them crosses some on both. A trip each way takes
    // about a minute. Ice caves came with Java 26.4: on 26.3 this is rock.
    { name: 'ice-cave', label: 'Through an ice cave, 149 blocks', from: [408, -17, 55], to: [484, -9, 183], give: [['iron_pickaxe', 2], ['dirt', 32], ['torch', 16]], notOn: ['26.3'] },
    // A second land, seed 4172, held out like the peaks: nothing in the pathing was made watching it, so its
    // routes tell whether a change helps in general or only where it was made. It is hillier than the first:
    // mountains to y 135, lakes, a wide bay, canyons, and no flat dry line a thousand blocks long. A server
    // plays one land, so these are asked for by name (--routes=); a run with none named makes the first land's.
    // High dry ground, up and down between y 65 and 122 the whole way.
    { name: 'highland', seed: '4172', label: 'Dry high ground, 1000 blocks', from: [-72, 73, -336], to: [928, 89, -336] },
    // One lake 80 blocks wide and 14 deep, and trees over nearly half the way.
    { name: 'lake-2', seed: '4172', label: 'A lake and woods on the line, 1000 blocks', from: [-952, 73, 816], to: [48, 66, 816] },
    // Open water 223 blocks wide and up to 32 deep, then a hill to y 111.
    { name: 'bay-2', seed: '4172', label: 'A 223-block bay, 1000 blocks', from: [-520, 62, 208], to: [480, 76, 208] },
    // A mountain to y 135 with both ends at y 64, and four small pools on the way.
    { name: 'mountain-2', seed: '4172', label: 'A mountain, never seen, 1000 blocks', from: [-808, 64, 176], to: [192, 64, 176] },
    // Under trees for nearly two thirds of the way, and dry. A hollow twenty blocks deep lies beside the line, and
    // on Bedrock Edition, whose land differs in its caves and ravines, a ravine 14 blocks deep crosses it, one to
    // six blocks wide and longer than the bot can see. A trip that goes down into the one and meets the other at
    // ground level, where it walks the rim to a narrow place, takes five minutes and more, so a trip is given 8:
    // the time the thousand-block routes get for the distance.
    { name: 'forest-2', seed: '4172', label: 'A forest, 500 blocks', from: [-600, 75, 832], to: [-100, 62, 832], minutes: 8 },
    // A canyon across the line, its floor 70 blocks under the ground on either side.
    { name: 'canyon', seed: '4172', label: 'A canyon on the line, 200 blocks', from: [-520, 69, 736], to: [-320, 76, 736] },
];
export const deadlineFor = route => (route.minutes ?? (Math.hypot(route.to[0] - route.from[0], route.to[2] - route.from[2]) > 500 ? 15 : 5)) * 60000;

// How this fork's bot makes a long walk (--planner=): a stretch at a time, or along a corridor planned on the
// tile map, which knows only what was walked and what failed (`tiles`), the ground seen as well (`heights`),
// or that and the skyline seen from far off (`far`). Left out, a run plays as settings.js has it.
export const PLANNERS = ['stretches', 'tiles', 'heights', 'far'];
/** The planner a run was asked for on its command line, or null. */
export function plannerAsked(argv = process.argv) {
    const planner = argv.find(a => a.startsWith('--planner='))?.slice('--planner='.length) ?? null;
    if (planner && !PLANNERS.includes(planner)) throw new Error(`--planner= one of ${PLANNERS.join(', ')}`);
    return planner;
}
/** The settings a planner plays with. */
export function plannerSettings(planner) {
    if (!planner) return {};
    if (planner === 'stretches') return { corridors: false };
    return { corridors: true, corridors_custom: { heights: planner !== 'tiles', far_view: planner === 'far' } };
}

/** The settings a contender plays with, over the edition's own. */
export function contenderSettings(contender, { fairPlay, mapUrl = '', planner = plannerAsked() }) {
    const fair = contender === 'ours' || contender === 'together';
    const usesMap = contender === 'theirs' || contender === 'together';
    return {
        ...plannerSettings(planner),
        ...(fair ? { ...fairPlay, world_memory: true } : { fair_play: 'off', world_memory: true }),
        cartography_enabled: usesMap, cartography_service_url: mapUrl, topography_feed: usesMap ? 'bot' : 'off',
    };
}

/** The parts of a CE agent that skills, fair play and the cartography client use, without a model behind them. */
export function standInAgent(name, bot, { ActionManager, MemoryBank }) {
    const agent = {
        name, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [], memory_bank: new MemoryBank(),
        // Hunting would leave the route for an animal.
        prompter: { profile: {}, getInitModes: () => ({ hunting: false }) },
        openChat: () => {}, handleMessage: () => {},
        clearBotLogs: () => { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt: () => {
            bot.interrupt_code = true; bot.stopDigging(); bot.pathfinder.setGoal(null); bot.clearControlStates(); bot.pvp?.stop();
        },
        isIdle: () => !agent.actions.executing,
    };
    agent.actions = new ActionManager(agent);
    return agent;
}

/**
 * Installs a contender on a joined bot, and starts its update loop (the modes, and the map's position updates).
 * "Together" feeds the map from world memory, with the agent's own feed (src/agent/topography/chunk_source.js). On Bedrock
 * (`bedrock` true) "theirs" is fed by a stand-in: Mindcraft-CE's chunk feed reads Java's chunks only
 * (tests/helpers/loaded_feed.js says why). `reflexes` false leaves this fork's threat reflexes out.
 * @returns {{ handle, feedStats: () => object|undefined, travelOnce: (to: number[]) => Promise, mapCaughtUp: () => Promise, stop: () => void }}
 */
export async function setUpContender({ contender, agent, modules, client, mapUrl, bedrock = false, reflexes = !process.argv.includes('--no-reflexes') }) {
    const { bot } = agent;
    const fair = contender === 'ours' || contender === 'together';
    modules.initModes(agent);
    const memoryDir = tempDir('h2h-memory-');
    // With fair play off, world memory on its own, where the checkout has it, as the agent installs it.
    const memory = fair ? null : await forkModule('../../src/agent/memory/install.js');
    const handle = fair ? modules.setUpFairPlay(agent, { memoryDir }) : memory?.installWorldMemory(agent, { memoryDir }) ?? null;
    if (fair && !handle) throw new Error('fair play did not install');
    // This fork's bot walks with stuck recovery, as its settings have it, and with fair play off on this fork's
    // routing (corridor/install.js), as the agent installs it. A Mindcraft-CE checkout has neither.
    const recovery = await forkModule('../../src/agent/recovery/install.js');
    recovery?.installStuckRecovery(agent, { config: { stuck_recovery: true } });
    // And with its threat reflexes, as its settings have them: among them swimming for air and climbing out of
    // lava, which a trip meets. `--no-reflexes` leaves them out, to measure a trip without them.
    if (reflexes) (await forkModule('../../src/agent/reflexes/install.js'))?.installThreatReflexes(agent, { config: { threat_reflexes: true }, ordersDir: tempDir('h2h-orders-') });
    if (!fair) (await forkModule('../../src/agent/corridor/install.js'))?.installRouting?.(agent);
    const routing = client ? await import(client.routeTravel) : null;
    const service = client ? await import(client.service) : null;
    let feed = null, mapFeed = null;
    const mapHandBacks = []; // why "together" handed a trip to fair travel, each time
    if (contender === 'theirs' && bedrock) {
        const { startLoadedFeed } = await import('../helpers/loaded_feed.js');
        mapFeed = startLoadedFeed({ bot, url: mapUrl, agent: agent.name });
    }
    else if (contender === 'theirs') {
        const { Feed } = await import(client.feed);
        feed = new Feed(agent);
        feed.attach(bot);
    }
    if (contender === 'together') {
        // The agent's own feed under fair play: the map is told what world memory holds.
        const { Feed } = await import('../../src/agent/topography/feed.js');
        const { chunkSourceFor } = await import('../../src/agent/topography/chunk_source.js');
        feed = new Feed(agent, { source: chunkSourceFor(agent) });
        feed.attach(bot);
    }
    bot.on('idle', () => { bot.clearControlStates(); bot.pathfinder.stop(); bot.modes.unPauseAll(); });
    let running = true;
    (async () => {
        while (running) {
            const started = Date.now();
            try {
                if (bot.entity && bot.health > 0) await bot.modes.update();
                if (service) service.pushPositionIfMoved(agent);
            } catch (error) { console.error('update failed:', error.message); }
            await delay(Math.max(0, 300 - (Date.now() - started)));
        }
    })();
    // "Together" is a sketch of the two working as one: the map's routing for the long plan, and this fork's
    // travel whenever the map can't plan from where the bot is. The map knows only what the bot saw, so
    // at the start of a trip, or at the edge of what it has seen, it often hands back without a step taken;
    // then fair travel walks a stretch towards the target, seeing the land as it goes, and the map is asked
    // again. When the map gives up on water (it won't swim far), fair travel finishes the trip, swimming
    // where it must. "Theirs" is left exactly as Mindcraft-CE built it.
    const STRETCH = 48;
    const travelOnce = async ([x, y, z]) => {
        const target = { x: x + 0.5, y: y + 1, z: z + 0.5 };
        if (routing) {
            const before = bot.entity.position.clone();
            const routed = await routing.routeOrNull(agent, target, { closeness: 2 });
            const stalled = routed && routed.status !== 'success' && routed.status !== 'cancelled'
                && Math.hypot(bot.entity.position.x - before.x, bot.entity.position.z - before.z) < 4;
            if (routed && !(contender === 'together' && (stalled || routed.code === 'water_blocked'))) return routed;
            if (routed) {
                const p = bot.entity.position, left = Math.hypot(target.x - p.x, target.z - p.z);
                const k = routed.code === 'water_blocked' || left <= STRETCH ? 1 : STRETCH / left;
                const to = { x: p.x + (target.x - p.x) * k, z: p.z + (target.z - p.z) * k };
                mapHandBacks.push(routed.code ?? routed.status);
                // The stretch's end is only a direction to walk in: its height is unknown, so it is reached across.
                if (k === 1) await modules.skills.goToPosition(bot, target.x, target.y, target.z, 2);
                else await modules.skills.goToGoal(bot, new pf.goals.GoalNearXZ(to.x, to.z, 3));
                return { text: `the map handed back (${routed.code}); fair travel walked on` };
            }
        }
        await modules.skills.goToPosition(bot, target.x, target.y, target.z, 2);
        return null;
    };
    return {
        handle, travelOnce,
        /** Waits until the feed has sent the map what it has to send now. */
        mapCaughtUp: async () => {
            if (mapFeed?.pending) await waitUntil(() => mapFeed.pending() === 0, 120000);
            else if (feed) await waitUntil(() => !feed.queue.size && !feed.dirty.size && !feed.inflight, 120000);
            else return;
            await delay(1000);
        },
        feedStats: () => (feed ? { sent: feed.sent, failed: feed.failed, dropped: feed.dropped } : mapFeed ? { ...mapFeed.stats } : undefined),
        /** Why the map handed back to fair travel since last asked ("together" only). */
        takeHandBacks: () => mapHandBacks.splice(0),
        stop: () => { running = false; feed?.stop(); mapFeed?.stop(); },
    };
}

/**
 * Takes the bot on the route's tour, if it has one, then to its start, and lets it settle there.
 * @param {(line: string) => Promise} cmd - the server's console
 * @param {string} spread - the console's way to put a player on the ground at x z: `spreadplayers X Z 0 1 false NAME` on
 *   Java, `spreadplayers X Z 0 1 NAME` on Bedrock, with X and Z left to fill
 */
export async function tourAndPlace({ bot, agent, name, route, handle, cmd, spread }) {
    const settled = async () => { if (handle) await waitUntil(() => !recorderOf(agent)?.busy, 30000); };
    // A tour shows the bot the land first: at each stop it looks round the whole circle.
    for (const [x, z] of route.tour ?? []) {
        await cmd(spread.replace('X', x).replace('Z', z));
        await delay(3000);
        for (let quarter = 0; quarter < 4; quarter++) {
            await faceExactly(bot, quarter * Math.PI / 2, 0).catch(() => {});
            await delay(800);
        }
        await settled();
        await delay(1000);
    }
    const [fromX, y, fromZ] = route.from;
    let x = fromX, z = fromZ;
    bot.pathfinder.setGoal(null); bot.clearControlStates();
    // The trip must start at the start. On Bedrock the move from the last stop of a tour didn't always take (the
    // first trip after a reset, twice running), and the trip then set off from that stop, 500 blocks nearer, and
    // measured that instead. So the move is checked, and made again if the bot isn't there.
    // Where the bot's feet go: one above the route's ground, or higher where this edition's land stands higher.
    let standY = y + 1;
    const atStart = () => bot.entity && Math.hypot(bot.entity.position.x - (x + 0.5), bot.entity.position.z - (z + 0.5)) < 4
        && Math.abs(bot.entity.position.y - standY) < 4;
    const moveToStart = async () => { await cmd(`tp ${name} ${x + 0.5} ${standY} ${z + 0.5}`); await delay(3000); };
    for (let tries = 0; tries < 3 && !atStart(); tries++) await moveToStart();
    if (!atStart()) throw new Error(`the bot could not be moved to the start; it is at ${bot.entity?.position}`);
    // What walks the bot while it is set down: the goals it is given, by kind and place, for the message below.
    const walkedBy = [];
    const onGoal = goal => { if (goal && walkedBy.length < 8) walkedBy.push(`${goal.constructor?.name ?? 'goal'}@${['x', 'y', 'z'].map(k => (Number.isFinite(goal[k]) ? Math.round(goal[k]) : '')).join(',')}`); };
    bot.on('goal_updated', onGoal);
    if (!await waitUntil(() => bot.entity && bot.blockAt(bot.entity.position.offset(0, -1, 0)) !== null, 60000)) throw new Error('the ground at the start never arrived');
    // The library gives the land round the bot ten seconds to arrive; a busy machine's server can take longer.
    for (let tries = 0; ; tries++) {
        try { await bot.waitForChunksToLoad?.(); break; } catch (error) { if (tries >= 5) throw error; }
    }
    await delay(1500);
    // A route's ends are the ground's top on Java, and the other edition's land is not the same block for block:
    // ice or snow can fill the place the bot is put in. It stands in the lowest open place in the start's column
    // instead, up to three blocks higher; the harness may read the world to set a trip up.
    const filled = dy => {
        const block = bot.blockAt(new Vec3(x, y + 1 + dy, z));
        return block?.boundingBox === 'block' && !SNOW_LAYER.test(block.name);
    };
    let lift = 0;
    while (lift <= START_LIFT && (filled(lift) || filled(lift + 1))) lift++;
    // Nor is a land made twice from one seed the same tree for tree: a start that is clear on one machine's land
    // can be in a treetop on another's. A start whose own column is filled moves to the nearest column, up to
    // START_ASIDE blocks off, with ground to stand on (not leaves) and room over it, at about the route's height.
    let aside = null;
    if (lift > START_LIFT) {
        const at = (cx, cy, cz) => bot.blockAt(new Vec3(cx, cy, cz));
        const solid = block => block?.boundingBox === 'block' && !SNOW_LAYER.test(block.name);
        const standsAt = (cx, cz) => {
            for (let up = -START_LIFT; up <= START_LIFT; up++) {
                const under = at(cx, y + up, cz);
                if (solid(under) && !/leaves$/.test(under.name) && !solid(at(cx, y + 1 + up, cz)) && !solid(at(cx, y + 2 + up, cz))) return up;
            }
            return null;
        };
        for (let off = 1; off <= START_ASIDE && !aside; off++) {
            for (let dx = -off; dx <= off && !aside; dx++) {
                for (let dz = -off; dz <= off && !aside; dz++) {
                    if (Math.max(Math.abs(dx), Math.abs(dz)) !== off) continue;
                    const up = standsAt(fromX + dx, fromZ + dz);
                    if (up !== null) aside = { dx, dz, up };
                }
            }
        }
        if (!aside) {
            const column = Array.from({ length: START_LIFT + 3 }, (_, dy) => bot.blockAt(new Vec3(x, y + 1 + dy, z))?.name ?? 'unloaded');
            throw new Error(`the start is not open on this edition's land, nor is a place beside it; over its ground: ${column.join(' ')}`);
        }
        x = fromX + aside.dx; z = fromZ + aside.dz; lift = aside.up;
    }
    if (lift !== 0 || aside) {
        standY = y + 1 + lift;
        console.log(JSON.stringify({ start: route.name, lifted: lift, ...(aside ? { aside: [aside.dx, aside.dz] } : {}) }));
        await moveToStart();
    }
    // Set down somewhere new, a player looks round before setting off. Every contender does, so the start
    // is the same for all; it matters only to those that know just what they saw.
    for (let quarter = 0; quarter < 4; quarter++) {
        await faceExactly(bot, quarter * Math.PI / 2, -0.3).catch(() => {});
        await delay(800);
    }
    await settled();
    // A mode may have walked the bot a few blocks off while it looked round: to pick up an item lying near the
    // start, say. It is moved back once (the item is picked up by then), and given a moment to land.
    if (!atStart() && bot.health > 0) {
        await moveToStart();
        await settled();
    }
    // Still there, and alive: a start inside rock (an end that isn't open on this edition's land) kills the bot,
    // and it comes back at the world's spawn, far off. A trip from there would measure some other trip.
    bot.removeListener('goal_updated', onGoal);
    if (!atStart() || !(bot.health > 0)) {
        const p = bot.entity?.position;
        const near = p ? Object.values(bot.entities).filter(e => e !== bot.entity && e.position.distanceTo(p) < 16).map(e => e.name).slice(0, 8) : [];
        throw new Error(`the bot did not stay at the start; it is at ${p}, health ${bot.health}; walked by ${walkedBy.join(' ') || 'nothing'}; near it ${near.join(' ') || 'nothing'}`);
    }
}

// Blocks over the bot's head that don't make it underground: a tree's canopy, plants, water.
const NOT_COVER = /(leaves|log|wood|air|water|lava|vine|grass$|fern|flower|sapling|snow$|mushroom|bamboo|sugar_cane|kelp|seagrass)/;

/**
 * Is the bot underground: solid ground three blocks or more over its head? The harness may read the world
 * (it measures; it doesn't decide).
 */
function underground(bot, p) {
    for (let up = 3; up <= 40; up++) {
        const block = bot.blockAt(p.offset(0, up + 1, 0));
        if (block && block.boundingBox === 'block' && !NOT_COVER.test(block.name)) return true;
    }
    return false;
}

/**
 * Is the light at the bot's feet low enough for a hostile mob to spawn there? Mobs spawn where no lamp
 * lights a block and the sky's light is under 8 (time stands still at day in these trips). Bedrock's server
 * sends no lamp light, so there it is the sky's light alone. Null where there is no light to read.
 */
function dark(bot, p) {
    // Through the edition seam: the library's own reading of a Bedrock block is dark everywhere.
    const light = edition?.editionOf(bot.registry).lightAt(bot, p);
    if (!light) return null;
    return (light.block ?? 0) === 0 && light.sky < 8;
}

/**
 * Walks one trip and measures it: started again each time it comes back short of the target, until it is within
 * ARRIVED blocks of it or the time is up, as a player would tell a bot to keep going.
 */
// How long the bot stands within a block and a half of one spot before the trip records a stall. Its height counts:
// a bot digging a shaft straight down is on its way, and caught as the block under it goes it looks to stand on air.
const STALL_MS = 30000;
// How long the bot can go on moving without getting nearer the target before the trip records it as dithering.
const DITHER_MS = 120000;

// The tools the bot has, and their wear.
const isTool = item => /_(pickaxe|shovel|axe)$/.test(item?.name ?? '');
const toolsHeld = bot => bot.inventory?.items?.().filter(isTool)
    .map(i => `${i.name}${i.durabilityUsed ? ` worn ${i.durabilityUsed}` : ''}`) ?? null;

// The trail world memory holds as a walk sets off, and what it offers towards the target: the crumb the bot is
// at, the crumbs nearest the target, and whether the trail joins them. A back trip that doesn't follow the
// way it came shows why here. Each crumb is [id, x, y, z, links], a link [to, seconds, blocked, ledge].
function trailAt(agent, here, target) {
    const trail = storeOf(agent)?.trail;
    if (!trail?.size) return null;
    const crumbs = [];
    for (let id = 0, seen = 0; seen < trail.size && id < trail.size * 4 + 1000; id++) {
        const crumb = trail.get(id);
        if (!crumb) continue;
        seen++;
        crumbs.push([crumb.id, crumb.x, crumb.y, crumb.z, crumb.links.map(l => [l.to, Math.round(l.seconds * 10) / 10, l.blocked ? 1 : 0, l.ledge ? 1 : 0])]);
    }
    const current = trail.current;
    const near = trail.nearest(here, { maxDistance: 8, levelWeight: 2 });
    const end = trail.nearest(target, { maxDistance: Infinity, levelWeight: 2 });
    const start = current ?? near?.id;
    const route = start != null && end ? trail.route(start, end.id) : null;
    const joined = start != null ? trail.nearestJoined(start, target) : null;
    return {
        size: trail.size, current, near: near?.id ?? null, end: end?.id ?? null,
        route: route ? { crumbs: route.ids.length, seconds: Math.round(route.seconds) } : null,
        joined: joined ? { crumbs: joined.ids.length, last: joined.ids.at(-1) } : null,
        crumbs,
    };
}

export async function walk({ bot, agent, travelOnce, to, deadlineMs }) {
    const toolsBefore = toolsHeld(bot);
    let trailAtStart = null;
    try {
        const p = bot.entity.position;
        trailAtStart = trailAt(agent, { x: p.x, y: p.y, z: p.z }, { x: to[0], y: to[1], z: to[2] });
    } catch (error) { trailAtStart = { error: error.message }; }
    // What the navigator made of each goal: followed the trail, how far, or why not. The first few are kept.
    const navigator = agent.worldMemory?.navigator;
    const follow = navigator?.follow;
    const follows = [];
    let followsIdle = 0;
    const followStarted = Date.now();
    if (follow) {
        navigator.follow = async (...args) => {
            const result = await follow.apply(navigator, args);
            // Travel asks again between stretches, so most asks find no known way and try nothing: those are only
            // counted, and the rest kept, up to 20.
            const idle = !result?.followed && !result?.rejoins && result?.reason === 'no known way';
            if (idle) followsIdle++;
            else if (follows.length < 20) {
                const p = bot.entity?.position;
                follows.push({ t: Math.round((Date.now() - followStarted) / 1000), at: p ? [Math.round(p.x), Math.round(p.y), Math.round(p.z)] : null,
                    followed: result?.followed ?? null, reached: result?.reached ?? null, reason: result?.reason ?? null, hops: result?.hops ?? null,
                    ...(result?.rejoins ? { rejoins: result.rejoins } : {}), ...(result?.pushes ? { pushes: result.pushes } : {}) });
            }
            return result;
        };
    }
    // Each tool that leaves the inventory on the way, with its wear then and where the bot was: one that
    // breaks goes at its full wear, one dropped or thrown goes with wear to spare.
    const toolsLost = [];
    // And each bit of wear, with the last dig the bot finished or gave up before it: a dig the bot gave up on
    // that still broke the block wears the tool with no dig counted.
    const wear = { steps: 0, afterDone: 0, afterAborted: 0, other: 0, first: [] };
    let lastDig = null;
    const onSlot = (slot, oldItem, newItem) => {
        if (isTool(oldItem) && newItem?.name === oldItem.name && (newItem.durabilityUsed ?? 0) > (oldItem.durabilityUsed ?? 0)) {
            const since = lastDig ? Date.now() - lastDig.at : null;
            const kind = since !== null && since < 1500 ? (lastDig.done ? 'afterDone' : 'afterAborted') : 'other';
            wear.steps++; wear[kind]++;
            if (wear.first.length < 20) wear.first.push([Math.round((Date.now() - started) / 1000), newItem.durabilityUsed, kind, since, lastDig?.block ?? null]);
        }
        if (!isTool(oldItem) || newItem?.name === oldItem.name || toolsLost.length >= 10) return;
        const p = bot.entity?.position;
        toolsLost.push({ t: Math.round((Date.now() - started) / 1000), tool: oldItem.name, worn: oldItem.durabilityUsed ?? null,
            max: oldItem.maxDurability ?? null, slot, now: newItem?.name ?? null, at: p ? [p.x, p.y, p.z].map(Math.round) : null });
    };
    bot.inventory?.on?.('updateSlot', onSlot);
    const [tx, ty, tz] = to;
    const left = () => Math.hypot(bot.entity.position.x - (tx + 0.5), bot.entity.position.z - (tz + 0.5));
    // There: within ARRIVED blocks across, and as near in height. Across alone would count a bot on the
    // surface over a cave's end as there.
    const there = () => left() <= ARRIVED && Math.abs(bot.entity.position.y - (ty + 1)) <= ARRIVED;
    const startLeft = left();
    const started = Date.now();
    const stats = { walked: 0, climb: 0, waterSeconds: 0, undergroundSeconds: 0, darkSeconds: null, lowest: Infinity, highest: -Infinity,
        deaths: 0, dug: 0, placed: 0, modes: {}, resets: {} };
    // Where the bot was every second, and what it was doing: where a trip that didn't arrive got stuck.
    const track = [];
    const lately = [];  // [time, x, y, z] for the last ten seconds, finer than the track
    let ticks = 0;
    let last = bot.entity.position.clone(), groundY = bot.entity.onGround ? bot.entity.position.y : null, label = null;
    const sampler = setInterval(() => {
        const p = bot.entity?.position;
        if (!p) return;
        const step = Math.hypot(p.x - last.x, p.z - last.z);
        if (step < 8) stats.walked += step;  // a jump further than a sprint in a quarter second is a respawn, not walking
        lately.push([Date.now(), p.x, p.y, p.z]);
        while (lately.length && Date.now() - lately[0][0] > 10000) lately.shift();
        last = p.clone();
        // Climb is counted on the ground only, so a jump isn't counted as climbing.
        if (bot.entity.onGround) { if (groundY !== null && p.y > groundY) stats.climb += p.y - groundY; groundY = p.y; }
        if (bot.entity.isInWater) stats.waterSeconds += 0.25;
        // Underground and dark are looked at once a second: a column of blocks to read each time.
        if (ticks % 4 === 0) {
            const feet = p.floored();
            if (underground(bot, feet)) stats.undergroundSeconds += 1;
            const isDark = dark(bot, feet);
            if (isDark !== null) stats.darkSeconds = (stats.darkSeconds ?? 0) + (isDark ? 1 : 0);
        }
        stats.lowest = Math.min(stats.lowest, p.y); stats.highest = Math.max(stats.highest, p.y);
        const now = agent.actions.currentActionLabel || null;
        if (now !== label && now?.startsWith('mode:')) stats.modes[now] = (stats.modes[now] ?? 0) + 1;
        label = now;
        if (ticks % 4 === 0) watchForStall(p);
        if (ticks++ % 4 === 0) track.push([Math.round((Date.now() - started) / 1000), Math.round(p.x), Math.round(p.y), Math.round(p.z), now ?? '']);
    }, 250);
    // Where the bot stood still for half a minute or more, in close-up: exactly where it stood, whether on the
    // ground, which keys it held, the route it was given (with what each step digs or places), what fair legs
    // believed of that route, the blocks really round its feet (and, in full, the ones it stands in and on),
    // why the pathfinder started over meanwhile, and how many routes it was handed (by status).
    // A trip stuck in one place for minutes shows why here. The first few stalls are kept.
    const stalls = [];
    const recent = [];  // [time, x, y, z] a second apart, for the last half minute
    let stall = null;
    // Where the bot went on moving for minutes and got no nearer: back and forth between two spots, or round
    // and round. It isn't standing still, so it is no stall, and only the goals it was sent toward show why.
    // The first few are kept, each with the box it moved in and the goals given meanwhile.
    const dithers = [];
    let dither = null;
    let best = left(), bestAt = Date.now();
    const goals = [];   // [time, x, y, z, kind] of the last goals the pathfinder was given
    // The last two seconds, tick by tick: where the bot was, its speed across the ground, which way it faced, whether
    // it stood on ground, and the keys held. Between the ticks, what the pathfinder did: a goal it was given, a route
    // it dropped, a route it took up. A fall is kept with them, to show the steps that carried the bot off.
    // A takeoff also keeps the second that follows it, to show where the bot went in the air.
    const lastTicks = [];
    let afterTakeoff = null;
    const keepTick = entry => {
        lastTicks.push(entry);
        if (lastTicks.length > 60) lastTicks.shift();
        if (afterTakeoff && afterTakeoff.length < 30) afterTakeoff.push(entry);
    };
    const tickNote = keepTick;
    const onGoal = goal => {
        tickNote(goal ? `goal ${goal.constructor?.name ?? ''} ${['x', 'y', 'z'].map(k => (Number.isFinite(goal[k]) ? Math.round(goal[k]) : '-')).join(',')}` : 'goal none');
        if (!goal) return;
        const where = ['x', 'y', 'z'].map(k => (Number.isFinite(goal[k]) ? Math.round(goal[k]) : null));
        const entry = [Math.round((Date.now() - started) / 1000), ...where, goal.constructor?.name ?? 'goal'];
        goals.push(entry);
        if (goals.length > 12) goals.shift();
        if (dither && dither.goals.length < 30) dither.goals.push(entry);
    };
    // A block with its state and the boxes the physics collides with: a snow layer is one name for eight heights.
    const describe = block => {
        if (!block) return null;
        let state = {};
        try { state = block.getProperties?.() ?? {}; } catch { /* no state to read */ }
        return { name: block.name, state, shapes: block.shapes ?? [] };
    };
    function watchForStall(p) {
        const now = Date.now();
        const nowLeft = left();
        if (nowLeft < best - 2) {
            best = nowLeft; bestAt = now;
            if (dither) { dither.seconds = Math.round((now - started) / 1000) - dither.t + DITHER_MS / 1000; dither = null; }
        } else if (!dither && now - bestAt > DITHER_MS && dithers.length < 3) {
            const since = Math.round((bestAt - started) / 1000);
            const went = track.filter(([t]) => t >= since);
            const box = axis => [Math.min(...went.map(q => q[axis])), Math.max(...went.map(q => q[axis]))];
            dither = { t: since, at: [p.x, p.y, p.z].map(v => Math.round(v * 10) / 10), left: Math.round(nowLeft),
                box: went.length ? { x: box(1), y: box(2), z: box(3) } : null, goals: goals.slice(), resets: {}, seconds: null };
            dithers.push(dither);
        }
        recent.push([now, p.x, p.y, p.z]);
        while (recent.length && now - recent[0][0] > STALL_MS) recent.shift();
        const still = now - started > STALL_MS && recent.every(([, x, y, z]) => Math.hypot(x - p.x, y - p.y, z - p.z) < 1.5);
        if (still && !stall && stalls.length < 5) {
            drivers.clear();
            const e = bot.entity, feet = p.floored();
            const around = [];
            for (let dy = -1; dy <= 2; dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
                const block = bot.blockAt(feet.offset(dx, dy, dz));
                if (block && !/^(air|cave_air)$/.test(block.name)) around.push([dx, dy, dz, block.name]);
            }
            stall = { t: Math.round((now - started) / 1000), at: [p.x, p.y, p.z].map(v => Math.round(v * 100) / 100),
                onGround: e.onGround, inWater: e.isInWater, controls: Object.keys(bot.controlState).filter(k => bot.controlState[k]),
                doing: agent.actions.currentActionLabel || null, route: plannedSteps?.slice(0, 8) ?? null,
                routeAgeMs: plannedAt ? now - plannedAt : null, believed: believedOf(planned), around, feet: [0, -1].map(dy => describe(bot.blockAt(feet.offset(0, dy, 0)))),
                resets: {}, routes: {}, seconds: null };
            stalls.push(stall);
        } else if (!still && stall) {
            stall.seconds = Math.round((now - started) / 1000) - stall.t + STALL_MS / 1000;
            stall = null;
        }
        // A stall with no reset in it is one the pathfinder never gave up on: whether it was still walking a route
        // or searching, and how many routes it was handed meanwhile, tell those apart.
        if (stall) {
            stall.misbelieved = misbelievedAround(p.floored());
            stall.underground = fairLegsOf(bot)?.underground?.() ?? null;
            stall.deadEnds = fairLegsOf(bot)?.deadEnds?.() ?? null;
            stall.replanWhy = fairLegsOf(bot)?.replanWhy ?? null;  // the trip's so far
            // The steps the pathfinder is offered from here, and which fair legs keep: [cell, cost, digs, places, kept].
            const movements = bot.pathfinder?.movements, f = p.floored();
            if (movements) stall.steps = fairLegsOf(bot)?.explainSteps?.(movements, { x: f.x, y: f.y, z: f.z, remainingBlocks: movements.countScaffoldingItems?.() ?? 0 }) ?? null;
            // A search that keeps finding no way at all has gone over every cell it can reach: what that pocket
            // is, and the steps out of it that were refused, say what shut it. Looked at once a stall.
            if (movements && !stall.pocket && (stall.routes.noPath ?? 0) >= 3) {
                try { stall.pocket = pocketAround(movements, f); } catch (error) { stall.pocket = { error: error.message }; }
            }
            stall.hasGoal = Boolean(bot.pathfinder?.goal);
            // The tools it has, and their wear: a route never digs a block the bot can't harvest, so with its
            // pickaxe worn out, rock walls in a bot that has nothing else round it.
            stall.tools = toolsHeld(bot);
            stall.drivenBy = [...drivers].slice(0, 8);
            stall.moving = bot.pathfinder?.isMoving?.() ?? null;
            stall.mining = bot.pathfinder?.isMining?.() ?? null;
            stall.building = bot.pathfinder?.isBuilding?.() ?? null;
        }
    }
    // Which code pressed a key while the bot stood stalled (file and line of the caller): a pathfinder that
    // holds a key toward somewhere it can't get to shows up here, one that does nothing shows nothing.
    // And, at any time, which code last pressed each key that is down, so a takeoff says who walked the bot off.
    const drivers = new Set();
    const pressedBy = {};
    const callerOf = () => new Error().stack?.split('\n')[3]?.trim().replace(/^at /, '').replace(/.*node_modules\//, '').replace(/.*\/src\//, 'src/');
    const setControlState = bot.setControlState;
    bot.setControlState = function (key, on, ...rest) {
        if (stall && on && drivers.size < 16) {
            const caller = callerOf();
            if (caller) drivers.add(`${key} ${caller}`);
        }
        if (on && !bot.controlState[key]) pressedBy[key] = callerOf();
        if (key === 'sneak' && Boolean(on) !== Boolean(bot.controlState[key])) tickNote(`sneak ${on ? 'held' : 'let go'} by ${callerOf()}`);
        return setControlState.call(this, key, on, ...rest);
    };
    // What happened lately, each with its time in milliseconds from the trip's start: routes handed out and
    // dropped, digs, changes of hand, clicks, water moving by the bot, and the bot going into water. A placing
    // that fails takes the few seconds round it from here.
    const happened = [];
    const note = text => { happened.push([Date.now() - started, text]); if (happened.length > 4000) happened.shift(); };
    const nearBot = (q, reach) => {
        const p = bot.entity?.position;
        return !!p && !!q && Math.abs(q.x + 0.5 - p.x) <= reach && Math.abs(q.z + 0.5 - p.z) <= reach && q.y - p.y >= -1.5 && q.y - p.y <= 4.5;
    };
    const cellText = q => `${q.x},${q.y},${q.z}`;
    const onBlockNear = (before, now) => {
        const q = now?.position ?? before?.position;
        if (!nearBot(q, 2.5)) return;
        // The server's word on a block the bot clicked a moment ago, or on the cell beside it, is kept even when
        // it says the block is what it was: that is its answer to the click.
        const answers = clicks.some(click => click.on && Date.now() - click.at < 6000
            && Math.abs(click.on[0] - q.x) + Math.abs(click.on[1] - q.y) + Math.abs(click.on[2] - q.z) <= 1);
        if (before?.name === now?.name && !/water/.test(now?.name ?? '') && !answers) return;
        note(`block ${cellText(q)} ${before?.name} -> ${now?.name}${answers ? ' (clicked)' : ''}`);
    };
    const onDigStart = block => note(`dig starts ${block?.name} ${block?.position ? cellText(block.position) : ''} with ${bot.heldItem?.name ?? 'hand'}`);
    // Where the bot turned back: it went RETREAT blocks further from its goal than the nearest it had come.
    // The first few are kept, each with what happened from a little before its nearest point until the turn
    // was plain: the routes it was handed and why they were dropped, digs, water, and the goals given.
    const RETREAT = 10;
    const retreats = [];
    let nearest = { far: Infinity, at: 0, spot: null }, retreating = false;
    const watchForRetreat = () => {
        const p = bot.entity?.position;
        if (!p) return;
        const far = Math.hypot(p.x - (tx + 0.5), p.y - (ty + 1), p.z - (tz + 0.5)), at = Date.now() - started;
        const spot = [p.x, p.y, p.z].map(v => Math.round(v * 10) / 10);
        if (far < nearest.far) { nearest = { far, at, spot }; retreating = false; return; }
        if (retreating || far < nearest.far + RETREAT || retreats.length >= 4) return;
        retreating = true;
        // Blocks changing by the bot can be most of the lines where water runs: the first of them are kept.
        let blocks = 0;
        const story = happened.filter(([when]) => when >= nearest.at - 5000)
            .filter(([, text]) => !text.startsWith('block ') || blocks++ < 60).slice(0, 300)
            .map(([when, text]) => `${Math.round((when - nearest.at) / 100) / 10} ${text}`);
        retreats.push({ t: Math.round(at / 1000), at: spot, nearest: { t: Math.round(nearest.at / 1000), at: nearest.spot, far: Math.round(nearest.far) },
            goals: goals.slice(), story });
    };
    let wet = null, breachesSeen = null, wetTicks = 0;
    // Each place the legs came to go round (a dead end found, or a spot shunned), when it was first seen: a
    // stall keeps the list only as it stood then, and a trip that drifts after its last stall lost the why.
    const avoided = [], avoidedSeen = new Set();
    const noteAvoided = () => {
        for (const cell of fairLegsOf(bot)?.deadEnds?.() ?? []) {
            const key = cell.join(',');
            if (avoidedSeen.has(key) || avoided.length >= 200) continue;
            avoidedSeen.add(key);
            avoided.push({ t: Math.round((Date.now() - started) / 1000), at: cell });
        }
    };
    // The first time it runs out of air: the minute before, and what is really round it, level by level from the top (rows
    // from north to south; W still water, w running water, # ground, . open).
    const airless = [];
    const roundOf = p => {
        const levels = {};
        for (let y = 4; y >= -3; y--) {
            levels[Math.floor(p.y) + y] = Array.from({ length: 9 }, (_, z) => Array.from({ length: 9 }, (_, x) => {
                const block = bot.world?.getBlock?.(p.offset(x - 4, y, z - 4)), wet = /water/.test(block?.name);
                return !block ? '?' : wet ? (Number(block.getProperties?.().level ?? block.getProperties?.().liquid_depth ?? 0) ? 'w' : 'W') : block.boundingBox === 'empty' ? '.' : '#';
            }).join(''));
        }
        return levels;
    };
    const onWetTick = () => {
        if (wetTicks++ % 20 === 0) { watchForRetreat(); noteAvoided(); }
        const now = !!bot.entity?.isInWater;
        const p = bot.entity?.position;
        if (now && p && bot.oxygenLevel <= 1 && !airless.length)
            airless.push({ t: Math.round((Date.now() - started) / 1000), at: [p.x, p.y, p.z].map(v => Math.round(v * 10) / 10), minute: happened.filter(([at]) => at >= Date.now() - started - 60000).slice(-600).map(([at, text]) => `${(at / 1000).toFixed(1)} ${text}`), round: roundOf(p) });
        if (now !== wet) note(`in water ${now}, on ground ${bot.entity?.onGround}`);
        wet = now;
        const breaches = fairLegsOf(bot)?.replanWhy?.breach ?? 0;
        if (breachesSeen !== null && breaches !== breachesSeen) note(`breach ${breaches}: ${JSON.stringify(fairLegsOf(bot)?.replanWhy?.last ?? null)}`);
        breachesSeen = breaches;
    };
    // The last few blocks dug, with when and where the bot stood: a fall says which dig opened the floor under it.
    const recentDigs = [];
    const onDig = block => {
        stats.dug++; lastDig = { at: Date.now(), done: true, block: block?.name ?? null };
        note(`dig done ${block?.name} ${block?.position ? cellText(block.position) : ''}`);
        const p = bot.entity?.position, b = block?.position;
        recentDigs.push([Math.round((Date.now() - started) / 100) / 10, block?.name ?? null, b ? [b.x, b.y, b.z] : null, p ? [p.x, p.y, p.z].map(v => Math.round(v * 10) / 10) : null]);
        if (recentDigs.length > 4) recentDigs.shift();
    };
    const onDigAborted = block => {
        stats.digAborts = (stats.digAborts ?? 0) + 1; lastDig = { at: Date.now(), done: false, block: block?.name ?? null };
        note(`dig aborted ${block?.name} ${block?.position ? cellText(block.position) : ''}`);
    };
    const onReset = reason => {
        tickNote(`reset ${reason}`);
        note(`reset ${reason}`);
        stats.resets[reason] = (stats.resets[reason] ?? 0) + 1;
        if (dither) dither.resets[reason] = (dither.resets[reason] ?? 0) + 1;
        if (stall) stall.resets[reason] = (stall.resets[reason] ?? 0) + 1;
    };
    // How it died: the death message the server sends every player (it can come before mineflayer's death
    // event or after it, so the last few messages are kept and the message is looked for both ways), and how
    // far it had come down in the seconds before, which tells a fall from the rest.
    const deathsSaid = [];
    const heard = [];
    const said = text => text.includes(bot.username) || /^death\./.test(text);
    const onDeath = () => {
        stats.deaths++;
        const p = bot.entity?.position;
        const highest = Math.max(...lately.filter(([at]) => Date.now() - at < 5000).map(([, , y]) => y), p?.y ?? -Infinity);
        // The way it came in its last ten seconds, a point a second.
        const way = lately.filter((_, i) => i % 4 === 0).map(([at, x, y, z]) => [Math.round((at - started) / 1000), Math.round(x), Math.round(y), Math.round(z)]);
        const before = heard.filter(([at, text]) => Date.now() - at < 3000 && said(text)).at(-1)?.[1] ?? null;
        deathsSaid.push({ at: p ? [Math.round(p.x), Math.round(p.y), Math.round(p.z)] : null, said: before,
            fell: p && Number.isFinite(highest) ? Math.round(highest - p.y) : null, health: lastHealth, way, planned, believed: believedOf(planned), takeoffs: takeoffs.map(({ ticks, after, ...takeoff }, i) => (i >= takeoffs.length - 2 ? { ...takeoff, ticks, after } : takeoff)),
            doing: agent.actions.currentActionLabel || null });
    };
    const onMessage = message => {
        const text = String(message);
        heard.push([Date.now(), text]);
        if (heard.length > 20) heard.shift();
        const death = deathsSaid.at(-1);
        if (death && !death.said && said(text)) death.said = text.slice(0, 200);
    };
    // What fair legs believed of the first steps of that route, for a bot that has them: a step planned onto
    // ground that isn't there shows as `unseen` ground.
    const fairLegsOf = target => fairLegs?.fairLegsOf(target) ?? null;
    const believedOf = cells => {
        const legs = fairLegsOf(bot);
        if (!legs || !cells) return null;
        // Water with how it flows (Java's level, Bedrock's liquid_depth): 0 still, 1-7 running, 8+ falling.
        const flow = block => { try { const props = block.getProperties?.() ?? {}; return props.level ?? props.liquid_depth; } catch { return undefined; } };
        const say = block => block ? (block.unseen ? 'unseen' : /water/.test(block.name) && flow(block) !== undefined ? `${block.name}:${flow(block)}` : block.name) : null;
        return cells.slice(0, 5).map(([x, y, z]) => [say(legs.believed(x, y, z)), say(legs.believed(x, y - 1, z))]);
    };
    // What fair legs believed of the cells round the bot, five across and from four down to two up, wherever
    // that differs from what is really there: unseen (`?`), guessed (`~`), or seen as something else. A bot
    // that finds no route from where it stands is kept in by something it believes; this shows what.
    const misbelievedAround = feet => {
        const legs = fairLegsOf(bot);
        if (!legs) return null;
        const out = [];
        for (let dy = -4; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
            const at = feet.offset(dx, dy, dz), real = bot.blockAt(at)?.name ?? null, b = legs.believed(at.x, at.y, at.z);
            const said = b.unseen ? '?' : `${b.inferred ? '~' : ''}${b.name}`;
            if (b.unseen || b.inferred || b.name !== real) out.push([dx, dy, dz, said, real]);
        }
        return out;
    };
    // The cells a search can reach from the bot's cell, with the steps the library offered that fair legs refused,
    // as offsets from that cell: [dx, dy, dz] reached, and [from, to, cost, digs, places] refused. At most 400.
    const pocketAround = (movements, f) => {
        const legs = fairLegsOf(bot);
        if (!legs?.explainSteps) return null;
        const start = { x: f.x, y: f.y, z: f.z, remainingBlocks: movements.countScaffoldingItems?.() ?? 0 };
        const rel = hash => hash.split(',').map(Number).map((v, i) => v - [f.x, f.y, f.z][i]);
        const reached = new Map([[`${f.x},${f.y},${f.z}`, start]]), queue = [start], refused = [];
        while (queue.length && reached.size < 400) {
            const node = queue.shift();
            for (const [hash, cost, digs, places, kept] of legs.explainSteps(movements, node)) {
                if (!kept) { if (refused.length < 60) refused.push([rel(`${node.x},${node.y},${node.z}`).join(','), rel(hash).join(','), cost, digs, places]); continue; }
                if (reached.has(hash)) continue;
                const [x, y, z] = hash.split(',').map(Number);
                const next = { x, y, z, remainingBlocks: node.remainingBlocks - places };
                reached.set(hash, next);
                queue.push(next);
            }
        }
        return { closed: queue.length === 0, canDig: movements.canDig, size: reached.size,
            reached: [...reached.keys()].slice(0, 120).map(rel), refused };
    };
    // The route the pathfinder was on: a death that is a planned drop shows here.
    let planned = null, plannedSteps = null, plannedNodes = null, plannedFrom = null, plannedAt = 0, lastRouteText = '';
    // What fair legs believed, when the route was planned, of the ground a step lands on: its name, then `?` never
    // seen, `~` guessed (with the rule that guessed it: under ground seen above it, behind a face...), `@`
    // remembered rather than in view. A step that drops the bot through ground it believed was there shows here
    // what it took that ground for, and why.
    const groundOf = (x, y, z) => {
        const legs = fairLegsOf(bot);
        const block = legs?.believed(x, y - 1, z);
        if (!block) return null;
        const [name, ...rule] = (legs.cellNote?.(x, y - 1, z) ?? block.name).split(' ');
        return `ground ${name}${block.rememberedAt !== undefined ? '@' : ''}${rule.length ? ` ${rule.join(' ')}` : ''}`;
    };
    // The cell the search chose for a step of the route. The walk gets each step moved to the spot to stand on, and
    // where the world has nothing to stand on there, a block lower: a step planned onto ground that isn't there
    // shows in the route a block under the cell the search weighed. The step's hash keeps that cell.
    const searchCellOf = n => {
        const [x, y, z] = typeof n.hash === 'string' ? n.hash.split(',').map(Number) : [];
        return [x, y, z].every(Number.isInteger) ? { x, y, z } : { x: Math.floor(n.x), y: Math.floor(n.y), z: Math.floor(n.z) };
    };
    // Would fair legs keep each of the route's first steps now, judged from where the bot is? A step the legs keep
    // is 'kept'; one they would refuse is 'refused', and a walk on it is a walk the next check should have stopped.
    // A fall shows here whether the step it fell from was one the legs let through, or one they refuse but the
    // walk was still on.
    const stepsKeptNow = () => {
        const legs = fairLegsOf(bot), movements = bot.pathfinder?.movements;
        if (!legs?.withoutBlindDrops || !movements || !plannedNodes || !plannedFrom) return null;
        try {
            return plannedNodes.slice(0, 4).map((node, i) => {
                const from = i === 0 ? plannedFrom : searchCellOf(plannedNodes[i - 1]);
                const move = Object.assign(Object.create(Object.getPrototypeOf(node)), node, searchCellOf(node));
                return legs.withoutBlindDrops(movements, { ...from, remainingBlocks: 0 }, [move]).length ? 'kept' : 'refused';
            });
        } catch (error) { return [`error ${error.message}`]; }
    };
    const onPath = result => {
        plannedNodes = (result?.path ?? []).slice(0, 4);
        const feet = bot.entity?.position;
        plannedFrom = feet ? { x: Math.floor(feet.x), y: Math.floor(feet.y), z: Math.floor(feet.z) } : null;
        planned = (result?.path ?? []).slice(0, 12).map(n => [Math.floor(n.x), Math.floor(n.y), Math.floor(n.z)]);
        tickNote(`route ${result?.status} ${result?.path?.length ?? 0} steps: ${planned.slice(0, 3).map(n => n.join(',')).join(' ')}`);
        plannedSteps = (result?.path ?? []).slice(0, 8).map(n => [Math.floor(n.x), Math.floor(n.y), Math.floor(n.z),
            ...(n.toBreak?.length ? [`dig ${n.toBreak.map(b => `${b.x},${b.y},${b.z}`).join(' ')}`] : []), ...(n.toPlace?.length ? [`place ${n.toPlace.length}`] : []),
            ...(searchCellOf(n).y !== Math.floor(n.y) ? [`planned at y ${searchCellOf(n).y}`] : []),
            ...[groundOf(searchCellOf(n).x, searchCellOf(n).y, searchCellOf(n).z)].filter(Boolean)]);
        if (result?.status && result.status !== 'success' && result.status !== 'partial') plannedSteps.unshift(result.status);
        plannedAt = Date.now();
        const routeText = `route ${result?.status} ${(result?.path ?? []).length} steps: ${plannedSteps.slice(0, 3).map(step => step.filter?.(part => !String(part).startsWith('ground ')).join(' ') ?? step).join(' | ')}`;
        if (routeText !== lastRouteText) note(routeText);
        lastRouteText = routeText;
        if (stall) stall.routes[result?.status ?? 'none'] = (stall.routes[result?.status ?? 'none'] ?? 0) + 1;
    };
    bot.on('path_update', onPath);
    // Each time the bot leaves the ground: where, how fast, the route it was on then, and what fair legs
    // believed of the ground there. The last few are kept; a fall to its death starts at one of them.
    const takeoffs = [];
    const falls = [];
    let wasOnGround = true;
    const onTick = () => {
        const e = bot.entity;
        if (!e?.position) return;
        keepTick([...[e.position.x, e.position.y, e.position.z, e.velocity.x, e.velocity.z].map(v => Math.round(v * 100) / 100),
            Math.round((e.yaw ?? 0) * 180 / Math.PI), e.onGround ? 1 : 0, Object.keys(bot.controlState).filter(k => bot.controlState[k]).join('+'),
            `${bot.pathfinder?.goal ? 'goal' : 'no goal'}${bot.pathfinder?.isMoving?.() ? ' moving' : ''}${bot.pathfinder?.isMining?.() ? ' mining' : ''}${bot.pathfinder?.isBuilding?.() ? ' building' : ''}`]);
        if (wasOnGround && !e.onGround && !e.isInWater) {
            const p = e.position, cell = p.floored();
            // The ground round the takeoff, at the feet and under them: what fair legs believed, then what is there.
            const near = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dz]) => [dx, dz, ...(believedOf([[cell.x + dx, cell.y, cell.z + dz]])?.[0] ?? []),
                ...[0, -1].map(dy => bot.blockAt(new Vec3(cell.x + dx, cell.y + dy, cell.z + dz), false)?.name ?? null)]);
            // A drop of three blocks or more planned from here: what fair legs believed of its column then, cell by
            // cell from the feet down to the landing, beside what is really there. A drop into water may be any
            // height, so one onto ground believed to be water is a fall to the death.
            const drop = planned?.find(n => n[1] <= cell.y - 3 && Math.abs(n[0] - cell.x) <= 1 && Math.abs(n[2] - cell.z) <= 1);
            const legs = fairLegsOf(bot);
            const dropColumn = drop && legs ? Array.from({ length: cell.y - drop[1] + 2 }, (_, i) => {
                const y = cell.y - i, b = legs.believed(drop[0], y, drop[2]), r = bot.blockAt(new Vec3(drop[0], y, drop[2]), false);
                return [y, b ? (b.unseen ? '?' : '') + b.name + (b.liquid ? ':liquid' : '') : null, r?.name ?? null];
            }) : null;
            takeoffs.push({ t: Math.round((Date.now() - started) / 100) / 10, at: [p.x, p.y, p.z].map(v => Math.round(v * 10) / 10),
                v: [e.velocity.x, e.velocity.y, e.velocity.z].map(v => Math.round(v * 100) / 100), groundBelow: near,
                ...(dropColumn ? { drop, dropColumn } : {}),
                route: planned?.slice(0, 4) ?? null, steps: plannedSteps?.slice(0, 4) ?? null, keptNow: stepsKeptNow(), digs: recentDigs.slice(),
                routeAgeMs: plannedAt ? Date.now() - plannedAt : null,
                doing: agent.actions.currentActionLabel || null,
                keys: Object.keys(bot.controlState).filter(k => bot.controlState[k]).map(k => pressedBy[k] ? `${k} ${pressedBy[k]}` : k),
                ticks: lastTicks.slice(), after: afterTakeoff = [] });
            if (takeoffs.length > 6) takeoffs.shift();
        }
        // A landing five blocks or more below where the bot left the ground: no route plans such a drop on
        // land, so each one, survived or not, is kept with how it began.
        if (!wasOnGround && (e.onGround || e.isInWater) && takeoffs.length) {
            const from = takeoffs.at(-1);
            if (from.at[1] - e.position.y >= 5 && falls.length < 10) {
                falls.push({ ...from, landed: [e.position.x, e.position.y, e.position.z].map(v => Math.round(v * 10) / 10), inWater: e.isInWater });
            }
        }
        wasOnGround = e.onGround || e.isInWater;
    };
    bot.on('physicsTick', onTick);
    let lastHealth = bot.health ?? null;
    // Health lost on the way, from every drop the server reports: falls, drowning, and at night the mobs.
    let damageTaken = 0, healthBefore = bot.health ?? null;
    const hurts = []; // what each loss of health came of, as far as the place tells
    const onHealth = () => {
        if (healthBefore !== null && bot.health < healthBefore) {
            damageTaken += healthBefore - bot.health;
            const p = bot.entity.position, name = at => bot.world?.getBlock?.(at)?.name;
            if (hurts.length < 12) hurts.push({ lost: Math.round((healthBefore - bot.health) * 10) / 10, at: [p.x, p.y, p.z].map(v => Math.round(v * 10) / 10),
                feet: name(p), head: name(p.offset(0, 1.62, 0)), near: Object.values(bot.entities).filter(e => e !== bot.entity && e.position?.distanceTo(p) < 12).map(e => `${e.name} ${Math.round(e.position.distanceTo(p))}`).slice(0, 6) });
        }
        healthBefore = bot.health;
        if (bot.health > 0) lastHealth = Math.round(bot.health * 10) / 10;
    };
    bot.on('health', onHealth);
    bot.on('messagestr', onMessage);
    const placeBlock = bot.placeBlock;
    // Each placing the server refused, the first few: where the bot stood, the cell, and whether the bot's own
    // body was in that cell (`own`: its feet's cell; `body`: it reached into it; `clear`: neither). A server
    // won't put a block where a player is, and a route that asks for one fails there again and again.
    const placeFails = [];
    // On Bedrock a placing can wait before it goes out (place_clear.js), so where the bot was when the click went
    // to the server is kept too: the last click on a block sent, with the bot's feet then.
    let lastClick = null;
    // The last few clicks and changes of hand, with when: two placings can be on their way at once, and a click
    // goes out with whatever is in hand at that moment.
    const clicks = [], hands = [];
    const keep = (list, entry) => { list.push(entry); if (list.length > 12) list.shift(); };
    const equip = bot.equip;
    if (typeof equip === 'function') {
        bot.equip = function (item, ...rest) {
            keep(hands, { at: Date.now(), item: item?.name ?? String(item) });
            if (bot.heldItem?.name !== (item?.name ?? String(item))) note(`hand ${bot.heldItem?.name ?? 'empty'} -> ${item?.name ?? String(item)}`);
            return equip.call(this, item, ...rest);
        };
    }
    const queue = bot._client?.queue;
    if (typeof queue === 'function') {
        bot._client.queue = function (name, params, ...rest) {
            if (name === 'inventory_transaction' && params?.transaction?.transaction_data?.action_type === 'click_block' && bot.entity?.position) {
                const q = bot.entity.position, at = params.transaction.transaction_data.block_position;
                lastClick = { at: Date.now(), feet: [q.x, q.y, q.z].map(v => Math.round(v * 100) / 100), onGround: bot.entity.onGround,
                    pitch: Math.round(bot.entity.pitch * 100) / 100, vy: Math.round((bot.entity.velocity?.y ?? 0) * 100) / 100, hand: bot.heldItem?.name ?? null };
                keep(clicks, { at: lastClick.at, hand: lastClick.hand, on: at ? [at.x, at.y, at.z] : null, face: params.transaction.transaction_data.face ?? null });
                note(`click on ${at ? cellText(at) : '?'} face ${params.transaction.transaction_data.face} with ${lastClick.hand}`);
            }
            return queue.call(this, name, params, ...rest);
        };
    }
    // On Java the click is the block_place packet, written straight out.
    const write = bot._client?.write;
    if (typeof write === 'function' && typeof queue !== 'function') {
        bot._client.write = function (name, params, ...rest) {
            if (name === 'block_place' && bot.entity?.position) {
                const q = bot.entity.position;
                lastClick = { at: Date.now(), feet: [q.x, q.y, q.z].map(v => Math.round(v * 100) / 100), onGround: bot.entity.onGround,
                    pitch: Math.round(bot.entity.pitch * 100) / 100, vy: Math.round((bot.entity.velocity?.y ?? 0) * 100) / 100, hand: bot.heldItem?.name ?? null };
            }
            return write.call(this, name, params, ...rest);
        };
    }
    bot.placeBlock = async (...args) => {
        stats.placed++;
        const asked = Date.now();
        const [reference, face] = args, e = bot.entity, from = e?.position?.clone?.();
        note(`placing asked on ${reference?.position ? cellText(reference.position) : '?'} face ${face ? cellText(face) : '?'} with ${bot.heldItem?.name ?? 'hand'}`);
        // How the bot moved while the placing waited to go out: game ticks, ticks with jump held, ticks on the
        // ground, the highest the feet got, and the pitch it looked at. A wait that never saw a jump shows here.
        const waited = { ticks: 0, jump: 0, ground: 0, top: -Infinity, pitch: [Infinity, -Infinity] };
        const onWaitTick = () => {
            const entity = bot.entity;
            if (!entity?.position) return;
            waited.ticks++;
            if (bot.controlState?.jump) waited.jump++;
            if (entity.onGround) waited.ground++;
            waited.top = Math.max(waited.top, entity.position.y);
            waited.pitch = [Math.min(waited.pitch[0], entity.pitch), Math.max(waited.pitch[1], entity.pitch)];
        };
        bot.on('physicsTick', onWaitTick);
        try {
            return await placeBlock.apply(bot, args);
        } catch (error) {
            if (placeFails.length < 40 && reference?.position && face && from) {
                const cell = reference.position.offset(face.x, face.y, face.z), feet = from.floored();
                const body = from.x + 0.3 > cell.x && from.x - 0.3 < cell.x + 1 && from.z + 0.3 > cell.z && from.z - 0.3 < cell.z + 1
                    && from.y + 1.8 > cell.y && from.y < cell.y + 1;
                placeFails.push({ t: Math.round((Date.now() - started) / 1000), from: [from.x, from.y, from.z].map(v => Math.round(v * 100) / 100),
                    onGround: e.onGround, cell: [cell.x, cell.y, cell.z], against: reference.name,
                    kind: cell.equals(feet) ? 'own' : body ? 'body' : 'clear', error: String(error?.message ?? error).slice(0, 80), held: bot.heldItem?.name ?? null,
                    sent: lastClick && lastClick.at >= asked ? { afterMs: lastClick.at - asked, feet: lastClick.feet, onGround: lastClick.onGround, pitch: lastClick.pitch, vy: lastClick.vy, hand: lastClick.hand } : null,
                    // What is over the cell (a block at head height stops the jump that would clear it), and
                    // the steps of the route then, with what each digs and places.
                    over: [1, 2, 3].map(dy => bot.blockAt(cell.offset(0, dy, 0))?.name ?? null),
                    // Every click and change of hand from a second before this placing was asked for, in
                    // milliseconds from the asking.
                    clicks: clicks.filter(c => c.at >= asked - 1000).map(c => ({ ...c, at: c.at - asked })),
                    hands: hands.filter(h => h.at >= asked - 1000).map(h => ({ ...h, at: h.at - asked })),
                    // What happened from five seconds before the asking to two after, in milliseconds from it.
                    story: happened.filter(([at]) => at >= asked - started - 5000 && at <= asked - started + 2000).slice(-120).map(([at, text]) => `${at - (asked - started)} ${text}`),
                    route: plannedSteps?.slice(0, 3) ?? null,
                    waited: { ticks: waited.ticks, jump: waited.jump, ground: waited.ground,
                        top: Number.isFinite(waited.top) ? Math.round((waited.top - cell.y) * 100) / 100 : null,
                        pitch: waited.pitch.map(v => Number.isFinite(v) ? Math.round(v * 100) / 100 : null) } });
            }
            throw error;
        } finally {
            bot.off('physicsTick', onWaitTick);
        }
    };
    bot.on('blockUpdate', onBlockNear); bot.on('diggingStarted', onDigStart); bot.on('physicsTick', onWetTick);
    bot.on('diggingCompleted', onDig); bot.on('diggingAborted', onDigAborted); bot.on('path_reset', onReset); bot.on('death', onDeath); bot.on('goal_updated', onGoal);
    const ice = watchIce(bot);
    const texts = [];
    // What the first walk to end at each new place said, with when and where: a trip of hundreds of walks keeps only
    // its last six texts, and what the bot tried when it first got somewhere (looked round, backed out, dug by hand)
    // is said by the first walk there, not the last.
    const firstTexts = [];
    let attempts = 0;
    // Whether the bot was there when the trip ended: it can move on a little afterwards (a fall finishing, the walk
    // letting go of its keys), and a trip that got there is not missed for that.
    let reached;
    try {
        while (!there() && Date.now() - started < deadlineMs && !stats.deaths) {
            attempts++;
            const remaining = deadlineMs - (Date.now() - started);
            let timer;
            const deadline = new Promise(resolve => { timer = setTimeout(() => { agent.requestInterrupt(); resolve({ text: 'deadline' }); }, remaining); });
            const result = await Promise.race([agent.actions.runAction('h2h:travel', () => travelOnce(to), { timeout: Math.ceil(remaining / 60000) }), deadline]);
            clearTimeout(timer);
            texts.push(String(result?.text ?? result?.message ?? '').trim().slice(0, 300));
            noteFirstText(firstTexts, bot.entity.position, texts.at(-1), Math.round((Date.now() - started) / 1000));
            if (!there()) await delay(1000);
            // A reflex that took the walk over (a mode's own action, such as stepping out from under falling gravel)
            // finishes before the trip is taken up again, as an agent is asked what to do next only once it has.
            // Started again a second later instead, the trip stops the reflex, the reflex stops the trip, and a
            // bot buried in gravel starts the same dig over and over until it suffocates.
            while (agent.actions.executing && agent.actions.currentActionLabel?.startsWith('mode:')
                && Date.now() - started < deadlineMs && !stats.deaths) await delay(100);
        }
        reached = there();
    } finally {
        clearInterval(sampler);
        bot.placeBlock = placeBlock;
        if (typeof equip === 'function') bot.equip = equip;
        bot.setControlState = setControlState;
        if (typeof queue === 'function') bot._client.queue = queue;
        bot.off('goal_updated', onGoal);
        ice.stop();
        bot.off('blockUpdate', onBlockNear); bot.off('diggingStarted', onDigStart); bot.off('physicsTick', onWetTick);
        bot.off('diggingCompleted', onDig); bot.off('diggingAborted', onDigAborted); bot.off('path_reset', onReset); bot.off('death', onDeath); bot.off('health', onHealth); bot.off('path_update', onPath); bot.off('physicsTick', onTick);
        bot.inventory?.off?.('updateSlot', onSlot);
        if (follow) navigator.follow = follow;
        // A death message can follow the death by a moment.
        if (stall) stall.seconds = Math.round((Date.now() - started) / 1000) - stall.t + STALL_MS / 1000;
        if (dither) dither.seconds = Math.round((Date.now() - started) / 1000) - dither.t;
        if (stats.deaths && !deathsSaid.at(-1)?.said) await delay(2000);
        bot.off('messagestr', onMessage);
        agent.requestInterrupt();
        await delay(500);
    }
    return {
        arrived: (reached || there()) && !stats.deaths, left: Number(left().toFixed(1)), straight: Math.round(startLeft),
        seconds: Math.round((Date.now() - started) / 1000), attempts,
        walked: Math.round(stats.walked), climb: Math.round(stats.climb), waterSeconds: stats.waterSeconds,
        undergroundSeconds: stats.undergroundSeconds, darkSeconds: stats.darkSeconds, deathsSaid,
        lowest: Math.round(stats.lowest), highest: Math.round(stats.highest), deaths: stats.deaths, damageTaken: Math.round(damageTaken * 10) / 10, hurts, airless, dug: stats.dug, placeTries: stats.placed, placeFails, falls,
        modes: stats.modes, resets: stats.resets, texts: texts.slice(-6), firstTexts, stalls, dithers, retreats, track,
        toolsBefore, toolsAfter: toolsHeld(bot), toolsLost, digAborts: stats.digAborts ?? 0, wear, trailAtStart, follows, followsIdle,
        // Why stretching ended in this trip, each time: the walk is planned to the goal itself after it.
        stretchEnds: (stretches?.stretchEndsOf(bot) ?? []).filter(end => end.at >= started)
            .map(({ at, ...end }) => ({ t: Math.round((at - started) / 1000), ...end })),
        // The planner the trip was asked to walk with, and with corridors, the legs that failed and what is marked.
        planner: plannerAsked(),
        // Whether the bot had its threat reflexes on the trip (setUpContender): they change what a trip through
        // water or lava comes to, so rounds made one way and the other are not alike.
        reflexes: !process.argv.includes('--no-reflexes'),
        corridor: corridorRecord(bot, started),
        // What the legs came to go round, and why each route was planned again, over the whole trip.
        avoided, replanWhy: fairLegsOf(bot)?.replanWhy ?? null,
        // The holes water came in by on the way (each kept clear of for ten minutes), and whether each was shut.
        breaches: fairLegsOf(bot)?.breaches ?? [],
        // The brittle ice that cracked or gave way under the bot, and the icicles that came down near it.
        ice: ice.counts(),
    };
}

/**
 * A trip's legs along corridors: how many, each one that failed, the crossings marked at its end, and every leg
 * in brief (`all`: seconds into the trip, the tile it began in, the tile it was steered at, the tile it ended
 * in, the seconds it took, and 1 when it failed); null with none.
 */
function corridorRecord(bot, started) {
    const legs = (corridorWalker?.corridorLegsOf(bot) ?? []).filter(leg => leg.at >= started);
    if (!legs.length) return null;
    const seconds = ms => Math.round(ms / 1000);
    return {
        legs: legs.length, failed: legs.filter(leg => leg.why).map(({ at, ...leg }) => ({ t: seconds(at - started), ...leg })),
        all: legs.map(leg => [seconds(leg.at - started), ...leg.from, ...leg.aim, ...leg.end, seconds(leg.ms), leg.why ? 1 : 0]),
        slowest: Math.max(...legs.map(leg => leg.ms)), slowestPlan: Math.max(...legs.map(leg => leg.planMs)), marks: corridorWalker.tileMapOf(bot).marksNow().filter(([, , , , , cost]) => cost >= 64).length,
    };
}

/** Per route and leg: how many arrived, and the middle time, distance and climb of those that did. */
export function summarize(list) {
    const groups = {};
    for (const trip of list) {
        if (!trip.leg) continue;
        (groups[`${trip.route}/${trip.leg}`] ??= []).push(trip);
    }
    const share = (values, part) => { const sorted = [...values].sort((a, b) => a - b); return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * part))] : null; };
    const middle = values => share(values, 0.5);
    return Object.fromEntries(Object.entries(groups).map(([key, group]) => {
        const ok = group.filter(trip => trip.arrived);
        // Times over every trip, a miss counted at the time it ran (its deadline): unlike the arrivals' median,
        // these move when a change makes misses rarer or slow trips faster, so a change can be judged by
        // fewer trips than arrivals alone need when nearly all of them arrive.
        const all = group.filter(trip => !trip.error).map(t => t.seconds);
        return [key, { arrived: `${ok.length}/${group.length}`, seconds: middle(ok.map(t => t.seconds)), allSeconds: middle(all), slowSeconds: share(all, 0.9),
            straight: middle(group.map(t => t.straight)), walked: middle(ok.map(t => t.walked)),
            climb: middle(ok.map(t => t.climb)), waterSeconds: middle(ok.map(t => t.waterSeconds)), dug: middle(group.map(t => t.dug)) }];
    }));
}
