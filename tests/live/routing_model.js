// SPDX-License-Identifier: CC0-1.0
// The routing head-to-head with a model at the wheel: the same routes, land and contenders as
// routing_head_to_head.js, but each trip is made by a real agent (main.js, MindServer and all) that a player
// asks to go there, in the words Cartography for Mindcraft's own results used. It measures what the travel
// skill alone can't: what the model does with what travel tells it (a trip handed back, a path not found), and
// the tokens a trip costs. CALLS A PAID MODEL: ask before running it.
//   node tests/live/routing_model.js --contender=ours --model=claude-haiku-5-5 [--routes=dry,lake] [--runs=2]
//        [--port=55960] [--mind-port=] [--map-port=8260] [--view=all] [--out=file.json]
// Needs what the head-to-head needs, and a key for the model (keys.json or the environment). `stock` and `ours`
// play this checkout's code with fair play off and on; `theirs` is the code's own Cartography client (a
// Mindcraft-CE checkout with it, run by fleet.js --code-java=), fed every chunk the bot loads. A plain
// Mindcraft-CE checkout plays `stock` and `theirs`.
//
// Each run starts a fresh server on the route's land, a fresh map and a fresh agent with no memory. The agent
// is put at the start, asked to go to the end, and, if it gets there, asked to go back. A trip is there when
// the agent stands within ARRIVED blocks of the target, across and in height, as the head-to-head counts it;
// it is over at the same deadline as there. The agent's own usage meter gives the tokens each trip took.
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { io } from 'socket.io-client';
import { delay, waitFor } from './vanilla_fixture.js';
import { GAME_VERSION } from '../helpers/game_version.js';
import { fairPlaySettings, LIVE_VIEW } from '../helpers/live_view.js';
import { seededLand, serverOnLand } from '../helpers/seeded_land.js';
import { startCartography } from '../helpers/cartography_service.js';
import { CONTENDERS, ARRIVED, seedFor, routesFor, deadlineFor, contenderSettings, summarize } from './routing_meter.js';

const option = (name, fallback) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const contender = option('contender', null);
if (!CONTENDERS.includes(contender)) throw new Error(`--contender= one of ${CONTENDERS.join(', ')}`);
if (contender === 'together') throw new Error('together needs the Cartography client in this code; the model driver plays stock, ours and theirs');
const MODEL = option('model', null);
if (!MODEL) throw new Error('--model= names the model the agent plays with (it is paid for: ask first)');
const port = Number(option('port', 55960));
const mindPort = Number(option('mind-port', port + 5));
const mapPort = Number(option('map-port', 8260));
const RUNS = Number(option('runs', 2));
if (GAME_VERSION !== '26.3') throw new Error(`No routes for game version ${GAME_VERSION}: find some with tests/live/routing_scout.js`);
const routes = routesFor(option('routes', null)?.split(','), 'java');
const out = path.resolve(option('out', `server_data/routing-model-${contender}-${Date.now()}.json`));
const fair = contender === 'ours';
const usesMap = contender === 'theirs';
// One name a slot, so runs side by side on one machine keep their memory folders apart. At most 16 letters.
const NAME = `Rm${contender[0].toUpperCase()}${mindPort}`.slice(0, 16);
// The words Cartography for Mindcraft's results asked their bots with, from a player.
const PLAYER = 'Tester';
const ask = ([x, y, z]) => `Go to x=${x}, y=${y}, z=${z}. Keep going until you are there; if the way is blocked, find another way. Say 'arrived' when you are standing there.`;
// Haiku 5.5's list prices, per million tokens, for the cost a trip is shown at; other models are shown without one.
const PRICES = { 'claude-haiku-5-5': { input: 0.10, cached: 0.01, written: 0.125, output: 0.50 } };
// Lines in the server's log that tell a player died.
const DIED = / (was|died|drowned|fell|hit the ground|burned|went up|blew up|suffocated|starved|froze|tried to swim|walked into|withered|experienced kinetic)/;

// How the agent is sent a message as a player would: through the MindServer, set once each run's agent is up.
let sendMessage = null;
const sayTo = (from, message) => sendMessage(from, message);

const SEED = seedFor(routes);
const worldFolder = await seededLand({ seed: SEED, report: line => console.log(JSON.stringify({ makingLand: line })) });
const trips = [];
const record = trip => {
    trips.push(trip);
    console.log(JSON.stringify({ ...trip, track: undefined }));
    writeFileSync(out, JSON.stringify({ edition: 'java', driver: 'model', model: MODEL, contender, view: fair ? LIVE_VIEW : null, gameVersion: GAME_VERSION, seed: SEED, trips }, null, 1));
};

for (let run = 1; run <= RUNS; run++) {
    for (const route of routes) {
        try { await runRoute(route, run); } catch (error) {
            console.error(error);
            record({ contender, route: route.name, run, error: error.message });
        }
    }
}
console.log(JSON.stringify({ status: 'done', contender, file: out, summary: summarize(trips) }));
process.exit(0);

/** The tokens the agent has used so far, over all its roles. */
function tokensOf(state) {
    const total = { calls: 0, input: 0, output: 0, cached: 0, written: 0 };
    for (const role of Object.values(state?.agentSystem?.usage?.roles ?? {}))
        for (const key of Object.keys(total)) total[key] += role[key] ?? 0;
    return total;
}

/** What a trip cost, at the model's list prices, or null. */
function costOf(used) {
    const price = PRICES[MODEL];
    if (!price) return null;
    const plain = used.input - used.cached - used.written;
    return Number(((plain * price.input + used.cached * price.cached + used.written * price.written + used.output * price.output) / 1e6).toFixed(5));
}

/** One run of one route: a fresh server, map and agent; there, and back if it got there. */
async function runRoute(route, run) {
    const server = await serverOnLand(worldFolder, port, { 'view-distance': 10, 'simulation-distance': 6 });
    let map = null, child = null, socket = null, agentLog = '';
    const logFile = `${out.replace(/\.json$/, '')}-${route.name}-${run}-agent.log`;
    try {
        map = usesMap ? await startCartography({ port: mapPort }) : null;
        const lift = await openLift(route, server);
        rmSync(path.join('bots', NAME), { recursive: true, force: true });
        mkdirSync(path.dirname(out), { recursive: true });
        const profile = path.join(server.copy, 'profile.json');
        writeFileSync(profile, JSON.stringify({ name: NAME, model: MODEL }));
        const settings = {
            host: '127.0.0.1', port, mindserver_port: mindPort, minecraft_version: GAME_VERSION, minecraft_edition: 'java', auth: 'offline',
            init_message: '', load_memory: false, auto_open_ui: false, render_bot_view: false, only_chat_with: [],
            ...contenderSettings(contender, { fairPlay: fairPlaySettings(), mapUrl: map?.url }),
        };
        child = spawn(process.execPath, ['main.js', '--profiles', profile], { env: { ...process.env, SETTINGS_JSON: JSON.stringify(settings) }, stdio: ['pipe', 'pipe', 'pipe'] });
        const capture = data => { agentLog += data; appendFileSync(logFile, data); if (agentLog.length > 200000) agentLog = agentLog.slice(-100000); };
        child.stdout.on('data', capture); child.stderr.on('data', capture);
        await waitFor(() => agentLog.includes(`${NAME} spawned.`), 90000, () => agentLog.slice(-2500));

        let state = null;
        const said = [];
        socket = io(`http://127.0.0.1:${mindPort}`, { reconnection: false, auth: { controlToken: process.env.MINDCRAFT_CONTROL_TOKEN } });
        socket.on('bot-output', (agent, message) => { if (agent === NAME) said.push([Date.now(), String(message)]); });
        socket.on('state-update', states => { if (states?.[NAME]) state = states[NAME]; });
        await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject); });
        socket.emit('listen-to-agents');
        sendMessage = (from, message) => socket.emit('send-message', NAME, { from, message });
        await waitFor(() => state?.gameplay?.position, 30000);

        const cmd = server.command;
        for (const line of [`gamemode survival ${NAME}`, `clear ${NAME}`, ...(route.give ?? []).map(([item, count]) => `give ${NAME} ${item} ${count}`),
            'time set day', 'weather clear 1000000', 'gamerule doDaylightCycle false', 'gamerule advance_time false']) await cmd(line);
        await tourAndPlace({ route, cmd, lift, at: () => state?.gameplay?.position });

        const leg = async (name, to) => {
            const result = await trip({ to, deadlineMs: deadlineFor(route), state: () => state, said, server });
            const entry = { contender, driver: 'model', model: MODEL, view: fair ? LIVE_VIEW : null, route: route.name, run, leg: name, ...result };
            record(entry);
            return entry;
        };
        const there = await leg('there', route.to);
        if (there.arrived) await leg('back', route.from);
    } finally {
        try { socket?.emit('shutdown'); } catch { /* gone already */ }
        await delay(1500);
        socket?.close();
        if (child && child.exitCode === null) {
            child.kill('SIGTERM');
            await Promise.race([new Promise(resolve => child.once('exit', resolve)), delay(5000)]);
            if (child.exitCode === null) child.kill('SIGKILL');
        }
        await map?.stop();
        await server.stop();
    }
}

/**
 * Asks the agent to go to `to` and watches it until it stands there or the time is up. The position comes from
 * the agent's own state, about once a second; deaths from the server's log.
 */
async function trip({ to, deadlineMs, state, said, server }) {
    const [tx, ty, tz] = to;
    const target = { x: tx + 0.5, y: ty + 1, z: tz + 0.5 };
    const pos = () => state()?.gameplay?.position;
    const left = p => Math.hypot(p.x - target.x, p.z - target.z);
    const there = p => p && left(p) <= ARRIVED && Math.abs(p.y - target.y) <= ARRIVED;
    const before = tokensOf(state());
    const logStart = server.log.length;
    const heardFrom = said.length;
    const started = Date.now();
    const start = pos();
    const startLeft = left(start);
    let walked = 0, climb = 0, last = start, lowest = start.y, highest = start.y, reached = false;
    const track = [];
    sayTo(PLAYER, ask([tx, ty + 1, tz]));
    while (Date.now() - started < deadlineMs) {
        await delay(500);
        const p = pos();
        if (!p) continue;
        const step = Math.hypot(p.x - last.x, p.z - last.z);
        // A step longer than a run covers in a second is a respawn or a teleport, not walking.
        if (step < 12) { walked += step; climb += Math.max(0, p.y - last.y); }
        lowest = Math.min(lowest, p.y); highest = Math.max(highest, p.y);
        last = p;
        const t = Math.round((Date.now() - started) / 1000);
        if (!track.length || t > track.at(-1)[0]) track.push([t, Math.round(p.x), Math.round(p.y), Math.round(p.z)]);
        if (there(p)) { reached = true; break; }
    }
    const seconds = Math.round((Date.now() - started) / 1000);
    // Let the reply to the trip's last turn land in the meter before it is read.
    await delay(3000);
    const after = tokensOf(state());
    const used = Object.fromEntries(Object.keys(after).map(key => [key, after[key] - before[key]]));
    const deaths = server.log.slice(logStart).split('\n').filter(line => line.includes(`]: ${NAME} `) && !line.includes(`<${NAME}>`) && DIED.test(line)).length;
    const final = pos() ?? last;
    return {
        arrived: reached && !deaths, left: Number(left(final).toFixed(1)), straight: Math.round(startLeft), seconds,
        walked: Math.round(walked), climb: Math.round(climb), lowest: Math.round(lowest), highest: Math.round(highest), deaths,
        tokens: used, cost: costOf(used), said: said.slice(heardFrom).map(([at, text]) => [Math.round((at - started) / 1000), text.slice(0, 400)]).slice(-40), track,
    };

}


/**
 * How far over the route's ground its start is open, in blocks: 0, or up to three where this making of the land
 * put a tree or snow there. Asked of the server before the agent joins, with tests whose answers go only to the
 * server's log, so the agent hears nothing of it.
 */
async function openLift(route, server) {
    const [x, y, z] = route.from;
    await server.command(`forceload add ${x} ${z}`);
    await delay(3000);
    let found = null;
    for (let lift = 0; lift <= 3 && found === null; lift++) {
        const before = server.log.split('Test passed').length;
        await server.command(`execute if block ${x} ${y + 1 + lift} ${z} #minecraft:replaceable if block ${x} ${y + 2 + lift} ${z} #minecraft:replaceable`);
        await delay(500);
        if (server.log.split('Test passed').length > before) found = lift;
    }
    await server.command(`forceload remove ${x} ${z}`);
    if (found === null) throw new Error('the start is not open on this land, up to three blocks over its ground');
    return found;
}

/**
 * Takes the agent on the route's tour, if it has one, then to its start, `lift` blocks over the ground plus one.
 * A tour stop turns the agent round the whole circle, as a player looking round would.
 */
async function tourAndPlace({ route, cmd, lift, at }) {
    for (const [x, z] of route.tour ?? []) {
        await cmd(`spreadplayers ${x} ${z} 0 1 false ${NAME}`);
        await delay(3000);
        for (let quarter = 0; quarter < 4; quarter++) {
            await cmd(`execute as ${NAME} at @s run tp @s ~ ~ ~ ${quarter * 90} 0`);
            await delay(800);
        }
        await delay(1500);
    }
    const [x, y, z] = route.from;
    await cmd(`tp ${NAME} ${x + 0.5} ${y + 1 + lift} ${z + 0.5}`);
    await delay(3000);
    const p = at();
    if (!p || Math.hypot(p.x - (x + 0.5), p.z - (z + 0.5)) > 4) throw new Error(`the agent could not be moved to the start; it is at ${JSON.stringify(p)}`);
    await delay(2000);
}
