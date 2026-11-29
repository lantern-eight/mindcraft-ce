// SPDX-License-Identifier: CC0-1.0
// What the routing head-to-head shares between its Java script (routing_head_to_head.js) and its Bedrock twin
// (bedrock_routing_head_to_head.js): the routes, the four contenders, and how a trip is walked and measured.
//
// The four contenders are the four ways fair play and Mindcraft-CE's cartography can be set:
//   stock      fair play off, no map: Mindcraft-CE's travel skill and the pathfinder, over every loaded block
//   ours       fair play on, with world memory: fair legs plan over what the bot saw, trails walked are kept
//   theirs     fair play off, with the map fed every chunk the server sends, and the map's routing for far trips
//   together   fair play on, with the map fed only what world memory holds, the map's routing for far trips,
//              and fair legs walking each of its legs
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { faceExactly } from '../helpers/live_view.js';
import { startMemoryFeed } from '../helpers/memory_feed.js';
import { startLoadedFeed } from '../helpers/loaded_feed.js';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const waitUntil = async (check, timeoutMs) => {
    for (const until = Date.now() + timeoutMs; Date.now() < until;) { if (check()) return true; await delay(100); }
    return false;
};

export const CONTENDERS = ['stock', 'ours', 'theirs', 'together'];
export const BOT_NAMES = { stock: 'H2HStock', ours: 'H2HOurs', theirs: 'H2HTheirs', together: 'H2HTogether' };
export const ARRIVED = 5; // blocks, across: the target's "you are there", as Cartography for Mindcraft's results count it

function ring(x, z, radius, count) {
    return Array.from({ length: count }, (_, i) => [Math.round(x + radius * Math.cos(2 * Math.PI * i / count)), Math.round(z + radius * Math.sin(2 * Math.PI * i / count))]);
}

/**
 * The routes, in the land seed 8091 makes: on Java 26.3, and nearly the same on Bedrock 1.26.60 (its heights at
 * every route end are within a block of Java's, snow and leaves aside). They are the kinds Cartography for
 * Mindcraft's own results use. They were found with tests/live/routing_scout.js, by the height and water along
 * every line through the land. y is the ground's top at each end; the bot stands one above it. A tour is a set
 * of places the bot is taken to first, to see the land round the route.
 */
export const SEED = '8091';
export const ROUTES = [
    { name: 'dry', label: 'Dry ground, 1000 blocks', from: [-736, 66, -896], to: [-736, 62, 104] },
    { name: 'lake', label: 'A lake on the line, 1000 blocks', from: [-944, 96, 880], to: [56, 73, 880] },
    { name: 'bay', label: 'A 261-block bay, 1000 blocks', from: [544, 71, -432], to: [544, 63, 568] },
    { name: 'mountain', label: 'A mountain, never seen, 1000 blocks', from: [-992, 63, -816], to: [-992, 62, 184] },
    { name: 'mountain-seen', label: 'The same mountain, seen first', from: [-992, 63, -816], to: [-992, 62, 184], tour: ring(-992, -205, 170, 8) },
    // This land's best ravine is a deep hole about 30 blocks across, in flat ground.
    { name: 'ravine', label: 'A deep hole on the line, 200 blocks', from: [-48, 74, 48], to: [152, 63, 48] },
];
export const deadlineFor = route => (Math.hypot(route.to[0] - route.from[0], route.to[2] - route.from[2]) > 500 ? 15 : 5) * 60000;

/** The settings a contender plays with, over the edition's own. */
export function contenderSettings(contender, { fairPlay, mapUrl = '' }) {
    const fair = contender === 'ours' || contender === 'together';
    const usesMap = contender === 'theirs' || contender === 'together';
    return {
        ...(fair ? { ...fairPlay, world_memory: true } : { fair_play: 'off', world_memory: false }),
        cartography_enabled: usesMap, cartography_service_url: mapUrl, topography_feed: contender === 'theirs' ? 'bot' : 'off',
    };
}

/** The parts of a CE agent that skills, fair play and the cartography client use, without a model behind them. */
export function standInAgent(name, bot, { ActionManager, MemoryBank }) {
    const agent = {
        name, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [], memory_bank: new MemoryBank(),
        // Hunting would leave the route for an animal.
        prompter: { profile: {}, getInitModes: () => ({ hunting: false }) },
        self_prompter: { isActive: () => false, stopLoop: () => {} },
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
 * On Bedrock (`bedrock` true) the map is fed by stand-ins: Mindcraft-CE's chunk feed reads Java's chunks only
 * (tests/helpers/loaded_feed.js says why), and world memory's names are put into Java's, the map's own.
 * @returns {{ handle, feedStats: () => object|undefined, travelOnce: (to: number[]) => Promise, mapCaughtUp: () => Promise, stop: () => void }}
 */
export async function setUpContender({ contender, agent, modules, client, mapUrl, bedrock = false }) {
    const { bot } = agent;
    const fair = contender === 'ours' || contender === 'together';
    modules.initModes(agent);
    const handle = fair ? modules.installFairPlay(agent, { memoryDir: mkdtempSync(path.join(tmpdir(), 'h2h-memory-')) }) : null;
    if (fair && !handle) throw new Error('fair play did not install');
    const routing = client ? await import(client.routeTravel) : null;
    const service = client ? await import(client.service) : null;
    let feed = null, mapFeed = null;
    if (contender === 'theirs' && bedrock) mapFeed = startLoadedFeed({ bot, url: mapUrl, agent: agent.name });
    else if (contender === 'theirs') {
        const { Feed } = await import(client.feed);
        feed = new Feed(agent);
        feed.attach(bot);
    }
    if (contender === 'together') mapFeed = startMemoryFeed({ getMemory: () => handle.memory, url: mapUrl, agent: agent.name, translate: bedrock });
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
    const travelOnce = async ([x, y, z]) => {
        const target = { x: x + 0.5, y: y + 1, z: z + 0.5 };
        if (routing) {
            const routed = await routing.routeOrNull(agent, target, { closeness: 2 });
            if (routed) return routed;
        }
        await modules.skills.goToPosition(bot, target.x, target.y, target.z, 2);
        return null;
    };
    return {
        handle, travelOnce,
        /** Waits until the Bedrock stand-in feed has sent the map what the bot has loaded. */
        mapCaughtUp: async () => { if (mapFeed?.pending) { await waitUntil(() => mapFeed.pending() === 0, 120000); await delay(1000); } },
        feedStats: () => (feed ? { sent: feed.sent, failed: feed.failed, dropped: feed.dropped } : mapFeed ? { ...mapFeed.stats } : undefined),
        stop: () => { running = false; feed?.stop(); mapFeed?.stop(); },
    };
}

/**
 * Takes the bot on the route's tour, if it has one, then to its start, and lets it settle there.
 * @param {(line: string) => Promise} cmd - the server's console
 * @param {string} spread - the console's way to put a player on the ground at x z: `spreadplayers X Z 0 1 false NAME` on
 *   Java, `spreadplayers X Z 0 1 NAME` on Bedrock, with X and Z left to fill
 */
export async function tourAndPlace({ bot, name, route, handle, cmd, spread }) {
    const settled = async () => { if (handle) await waitUntil(() => !handle.recorder?.busy, 30000); };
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
    const [x, y, z] = route.from;
    bot.pathfinder.setGoal(null); bot.clearControlStates();
    await cmd(`tp ${name} ${x + 0.5} ${y + 1} ${z + 0.5}`);
    await delay(3000);
    if (!await waitUntil(() => bot.entity && bot.blockAt(bot.entity.position.offset(0, -1, 0)) !== null, 60000)) throw new Error('the ground at the start never arrived');
    await bot.waitForChunksToLoad?.();
    await delay(1500);
    await settled();
}

/**
 * Walks one trip and measures it: started again each time it comes back short of the target, until it is within
 * ARRIVED blocks of it or the time is up, as a player would tell a bot to keep going.
 */
export async function walk({ bot, agent, travelOnce, to, deadlineMs }) {
    const [tx, , tz] = to;
    const left = () => Math.hypot(bot.entity.position.x - (tx + 0.5), bot.entity.position.z - (tz + 0.5));
    const startLeft = left();
    const started = Date.now();
    const stats = { walked: 0, climb: 0, waterSeconds: 0, lowest: Infinity, highest: -Infinity, deaths: 0, dug: 0, placed: 0, modes: {}, resets: {} };
    // Where the bot was every 5 s, and what it was doing: where a trip that didn't arrive got stuck.
    const track = [];
    let ticks = 0;
    let last = bot.entity.position.clone(), groundY = bot.entity.onGround ? bot.entity.position.y : null, label = null;
    const sampler = setInterval(() => {
        const p = bot.entity?.position;
        if (!p) return;
        stats.walked += Math.hypot(p.x - last.x, p.z - last.z);
        last = p.clone();
        // Climb is counted on the ground only, so a jump isn't counted as climbing.
        if (bot.entity.onGround) { if (groundY !== null && p.y > groundY) stats.climb += p.y - groundY; groundY = p.y; }
        if (bot.entity.isInWater) stats.waterSeconds += 0.25;
        stats.lowest = Math.min(stats.lowest, p.y); stats.highest = Math.max(stats.highest, p.y);
        const now = agent.actions.currentActionLabel || null;
        if (now !== label && now?.startsWith('mode:')) stats.modes[now] = (stats.modes[now] ?? 0) + 1;
        label = now;
        if (ticks++ % 20 === 0) track.push([Math.round((Date.now() - started) / 1000), Math.round(p.x), Math.round(p.y), Math.round(p.z), now ?? '']);
    }, 250);
    const onDig = () => { stats.dug++; };
    const onReset = reason => { stats.resets[reason] = (stats.resets[reason] ?? 0) + 1; };
    const onDeath = () => { stats.deaths++; };
    const placeBlock = bot.placeBlock;
    bot.placeBlock = async (...args) => { stats.placed++; return placeBlock.apply(bot, args); };
    bot.on('diggingCompleted', onDig); bot.on('path_reset', onReset); bot.on('death', onDeath);
    const texts = [];
    let attempts = 0;
    try {
        while (left() > ARRIVED && Date.now() - started < deadlineMs && !stats.deaths) {
            attempts++;
            const remaining = deadlineMs - (Date.now() - started);
            let timer;
            const deadline = new Promise(resolve => { timer = setTimeout(() => { agent.requestInterrupt(); resolve({ text: 'deadline' }); }, remaining); });
            const result = await Promise.race([agent.actions.runAction('h2h:travel', () => travelOnce(to), { timeout: Math.ceil(remaining / 60000) }), deadline]);
            clearTimeout(timer);
            texts.push(String(result?.text ?? result?.message ?? '').trim().slice(0, 300));
            if (left() > ARRIVED) await delay(1000);
        }
    } finally {
        clearInterval(sampler);
        bot.placeBlock = placeBlock;
        bot.off('diggingCompleted', onDig); bot.off('path_reset', onReset); bot.off('death', onDeath);
        agent.requestInterrupt();
        await delay(500);
    }
    return {
        arrived: left() <= ARRIVED && !stats.deaths, left: Number(left().toFixed(1)), straight: Math.round(startLeft),
        seconds: Math.round((Date.now() - started) / 1000), attempts,
        walked: Math.round(stats.walked), climb: Math.round(stats.climb), waterSeconds: stats.waterSeconds,
        lowest: Math.round(stats.lowest), highest: Math.round(stats.highest), deaths: stats.deaths, dug: stats.dug, placeTries: stats.placed,
        modes: stats.modes, resets: stats.resets, texts: texts.slice(-6), track,
    };
}

/** Per route and leg: how many arrived, and the middle time, distance and climb of those that did. */
export function summarize(list) {
    const groups = {};
    for (const trip of list) {
        if (!trip.leg) continue;
        (groups[`${trip.route}/${trip.leg}`] ??= []).push(trip);
    }
    const middle = values => { const sorted = [...values].sort((a, b) => a - b); return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null; };
    return Object.fromEntries(Object.entries(groups).map(([key, group]) => {
        const ok = group.filter(trip => trip.arrived);
        return [key, { arrived: `${ok.length}/${group.length}`, seconds: middle(ok.map(t => t.seconds)), walked: middle(ok.map(t => t.walked)),
            climb: middle(ok.map(t => t.climb)), waterSeconds: middle(ok.map(t => t.waterSeconds)), dug: middle(group.map(t => t.dug)) }];
    }));
}
