// Routed travel on develop's action runtime: the real ActionManager (action_runtime.js), the real
// ModeController with only `unstuck` on, and the real `!goToCoordinates` command, through runAsAction
// and through the structured native-tool path. The command walks as every walk does, through goToGoal, whose
// long walk is routed over the map (corridor/map_route.js). Only the bot, the route service and the pathfinder
// are fakes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { ActionManager } from '../src/agent/action_manager.js';
import { guardBotActions } from '../src/agent/action_context.js';
import { ProgressTracker } from '../src/agent/progress.js';
import { initModes } from '../src/agent/modes.js';
import { getCommand } from '../src/agent/commands/index.js';
import { executeTool } from '../src/agent/commands/tool_registry.js';
import { setRouteDeps, MAX_UNSTUCK_RESUMES } from '../src/agent/library/route_travel.js';
import { installMapRouting } from '../src/agent/corridor/map_route.js';
import { setMapRoute } from '../src/agent/library/travel_guide.js';
import Vec3 from 'vec3';
import registryFactory from 'prismarine-registry';
import rootSettings from '../settings.js';
import { setSettings } from '../src/agent/settings.js';
import { GAME_VERSION } from './helpers/game_version.js';

// skills.js reads block names from mcdata.js, which loads its game data when a bot logs in. A bot pointed
// at a closed port never connects; telling it that it logged in loads the data all the same.
setSettings({ ...rootSettings, host: '127.0.0.1', port: 1, minecraft_version: GAME_VERSION, minecraft_edition: 'java', auth: 'offline' });
{
    const mc = await import('../src/utils/mcdata.js');
    const dataBot = mc.initBot('GameData');
    dataBot.on('error', () => {});
    dataBot.emit('login');
    dataBot.end();
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(condition, ms = 5000) {
    const end = Date.now() + ms;
    while (!condition()) {
        if (Date.now() > end) throw new Error('condition not reached');
        await wait(5);
    }
}

function stepRoute(step = 40, ground = 70) {
    const calls = [];
    const fn = async (agent, from, to) => {
        calls.push({ from: { ...from } });
        const dx = to.x - from.x, dz = to.z - from.z;
        const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / step));
        const waypoints = [];
        for (let i = 1; i < n; i++) waypoints.push({ x: Math.round(from.x + dx * i / n), y: ground, z: Math.round(from.z + dz * i / n), kind: 'leg' });
        waypoints.push({ x: to.x, y: ground, z: to.z, kind: 'target' });
        return { status: 'complete', distance: Math.round(Math.hypot(dx, dz)), remaining: 0, waypoints, bridges: [], detours: [],
            target: { x: to.x, z: to.z, y: ground, known: true } };
    };
    fn.calls = calls;
    return fn;
}

/** goTo behaviours by call: 'walk' (arrive), 'stuck' (no movement, clock runs on), 'hang' (no movement, clock still). */
function setup(t, script = []) {
    let clock = 0;
    const bot = new EventEmitter();
    Object.assign(bot, {
        username: 'Bot', version: GAME_VERSION, registry: registryFactory(GAME_VERSION), health: 20, food: 20, time: { timeOfDay: 1000, isDay: true }, players: {}, entities: {}, output: '', interrupt_code: false,
        entity: { position: new Vec3(0, 64, 0) }, game: { dimension: 'minecraft:overworld' }, world: { getColumn: () => null },
        clearControlStates() {}, setControlState() {},
    });
    let stopLeg = null;
    // plain pathfinding, where the trip hands over to it: every search finds a way, and every walk arrives
    const plainWalks = [];
    bot.pathfinder = {
        stop: () => stopLeg?.(), setGoal: () => {}, setMovements: () => {},
        getPathFromTo: function* () { yield { result: { status: 'success', path: [] } }; },
        goto: async goal => { plainWalks.push(goal); Object.assign(bot.entity.position, { x: goal.x, y: goal.y, z: goal.z }); },
    };
    guardBotActions(bot);
    const messages = [];
    const labels = [];
    bot.on('action_start', ({ action }) => labels.push(action));
    const agent = {
        name: 'Bot', bot, shut_up: true, blocked_actions: [], task: {},
        prompter: { profile: { cartography_enabled: true }, getInitModes: () => null },
        self_prompter: { isActive: () => false, stopLoop() {}, handleUserPromptedCmd() {} },
        clearBotLogs() { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt() { bot.interrupt_code = true; stopLeg?.(); },
        isIdle() { return !agent.actions.executing; },
        handleMessage: (source, message) => { messages.push(message); },
    };
    agent.actions = new ActionManager(agent);
    installMapRouting(agent);
    agent.actions.progress = new ProgressTracker(() => clock);
    initModes(agent);
    bot.modes.loadJson(Object.fromEntries(Object.keys(bot.modes.getJson()).map(name => [name, name === 'unstuck'])));
    bot.modes.unPauseAll();
    // the action manager's stuck flag, recording each set and clear
    const events = [];
    let handlesStuck = null;
    Object.defineProperty(agent.actions, 'handlesStuck', {
        get: () => handlesStuck,
        set: value => { events.push(value ? 'claim' : 'release'); handlesStuck = value; },
    });
    const goCalls = [];
    const moves = [];
    const fetchRoute = stepRoute();
    const restore = setRouteDeps({
        fetchRoute,
        goTo: async (b, x, y, z) => {
            const kind = script[goCalls.length] ?? 'walk';
            goCalls.push(kind);
            if (kind === 'walk') { Object.assign(b.entity.position, { x, y, z }); return true; }
            return await new Promise(resolve => {
                const timer = kind === 'stuck' ? setInterval(() => { clock += 25000; }, 2) : null;
                stopLeg = () => { clearInterval(timer); stopLeg = null; resolve(false); };
            });
        },
        moveAway: async (b, distance) => { moves.push(distance); b.entity.position.x += distance; return true; },
        now: () => clock, sleep: ms => wait(Math.min(ms, 50)), nearbyPlaces: () => [], settlementInside: async () => null,
        watchIntervalMs: 5, legTimeoutMs: 3000, handoverWaitMs: 200,
    });
    // the agent's update loop: modes tick while the trip runs
    const ticker = setInterval(() => { bot.modes.update().catch(() => {}); }, 5);
    t.after(() => { clearInterval(ticker); restore(); setMapRoute(null); bot.modes.unPauseAll(); });
    const advanceClock = ms => { clock += ms; };
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'warn', () => {});
    t.mock.method(console, 'error', () => {});
    return { agent, bot, messages, labels, events, goCalls, moves, fetchRoute, advanceClock, plainWalks };
}

const goTo = getCommand('!goToCoordinates');

test('!goToCoordinates through runAsAction: one action, routed, the stuck flag set during and cleared after', async t => {
    const s = setup(t);
    const text = await goTo.perform(s.agent, 200, 70, 0, 2);
    assert.match(text, /You have reached \(200, 70, 0\)/);
    assert.deepEqual(s.labels, ['action:goToCoordinates']);
    assert.ok(s.fetchRoute.calls.length >= 1);
    assert.deepEqual(s.events, ['claim', 'release']);
});

test('the structured native-tool path returns the trip as a tool result', async t => {
    const s = setup(t);
    const result = await executeTool(s.agent, 'goToCoordinates', { x: 200, y: 70, z: 0, closeness: 2 });
    assert.equal(result.status, 'ok');
    assert.equal(result.success, true);
    assert.match(result.text, /Trip: /);
    assert.deepEqual(s.labels, ['action:goToCoordinates']);
});

test('stuck during a trip: recovered inside the same action, the unstuck mode never fires', async t => {
    const s = setup(t, ['walk', 'stuck']);
    const result = await goTo.perform.structured(s.agent, 200, 70, 0, 2);
    assert.equal(result.status, 'ok');
    assert.match(result.text, /resumed after getting stuck/);
    assert.deepEqual(s.labels, ['action:goToCoordinates']);
    assert.equal(s.moves.length, 1);
    assert.deepEqual(s.messages, []);
    assert.deepEqual(s.events, ['claim', 'release']);
});

test('past the cap the stock unstuck mode takes over: it cancels the trip and re-prompts the model', async t => {
    const s = setup(t, ['stuck', 'walk', 'stuck', 'walk', 'stuck']);
    const result = await goTo.perform.structured(s.agent, 400, 70, 0, 2);
    assert.equal(result.status, 'cancelled');
    assert.equal(s.moves.length, MAX_UNSTUCK_RESUMES);
    await until(() => s.messages.length > 0);   // the mode's own action ends (its move-away fails on the fake bot)
    assert.deepEqual(s.labels, ['action:goToCoordinates', 'mode:unstuck']);
    assert.ok(s.messages.some(m => m.includes("Your previous action 'action:goToCoordinates' was interrupted by unstuck")));
    assert.equal(s.events[0], 'claim');
    assert.ok(s.events.includes('release'));
    const fetches = s.fetchRoute.calls.length, gos = s.goCalls.length;
    await wait(300);
    assert.equal(s.fetchRoute.calls.length, fetches, 'the cancelled trip makes no further route requests');
    assert.equal(s.goCalls.length, gos);
});

test('!stop cancels a routed trip: no recovery, no further requests, the stuck flag cleared', async t => {
    const s = setup(t, ['hang']);
    const pending = goTo.perform.structured(s.agent, 200, 70, 0, 2);
    await until(() => s.goCalls.length === 1);   // the first leg is walking
    await s.agent.actions.stop();
    const result = await pending;
    assert.equal(result.status, 'cancelled');
    assert.deepEqual(s.events, ['claim', 'release']);
    await wait(200);
    assert.equal(s.fetchRoute.calls.length, 1);
    assert.equal(s.goCalls.length, 1);
    assert.equal(s.moves.length, 0);
});

test('another mode (self_defense) cancels a routed trip as any action: no recovery, the stuck flag cleared', async t => {
    const s = setup(t, ['hang']);
    const pending = goTo.perform.structured(s.agent, 200, 70, 0, 2);
    await until(() => s.goCalls.length === 1);   // the first leg is walking
    const defend = s.agent.actions.runAction('mode:self_defense', async () => { await wait(20); });
    const result = await pending;
    assert.equal(result.status, 'cancelled');
    assert.equal((await defend).status, 'ok');
    assert.deepEqual(s.labels, ['action:goToCoordinates', 'mode:self_defense']);
    assert.deepEqual(s.events, ['claim', 'release']);
    await wait(200);
    assert.equal(s.fetchRoute.calls.length, 1);
    assert.equal(s.moves.length, 0);
});

test('a trip that crashes clears the stuck flag and the command falls back to plain pathfinding', async t => {
    const s = setup(t);
    t.after(setRouteDeps({ fetchRoute: async () => { throw new Error('service down'); } }));
    const result = await goTo.perform.structured(s.agent, 200, 70, 0, 2);
    assert.deepEqual(s.events, ['claim', 'release']);
    assert.equal(s.plainWalks.length, 1, 'the walk this fork would have made, straight to the goal');
    assert.equal(result.success, true);
    assert.match(result.message ?? result.text, /You have reached at 200, 70, 0/);
});

test('the unstuck mode stands aside while the running action handles stuck, and acts once the flag clears', async t => {
    const s = setup(t);
    const pending = s.agent.actions.runAction('action:standStill', async () => {
        s.agent.actions.handlesStuck = 'standStill';
        await new Promise(() => {});
    });
    t.after(() => s.agent.actions.stop());
    await until(() => s.agent.actions.handlesStuck === 'standStill');
    s.agent.actions.progress.observe(s.bot);
    s.advanceClock(25000);
    await wait(50);
    assert.deepEqual(s.labels, ['action:standStill']);
    s.agent.actions.handlesStuck = null;
    assert.equal((await pending).status, 'cancelled');
    await until(() => s.labels.length > 1);
    assert.deepEqual(s.labels, ['action:standStill', 'mode:unstuck']);
});
