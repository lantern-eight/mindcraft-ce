// SPDX-License-Identifier: CC0-1.0
// Live scenarios for staying alive: in lava and water, hurt, and in the dark (no model calls, free to run).
//   node tests/live/survival_scenarios.js [--edition=java|bedrock] [--port=55945] [--only=<regex>]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
// The bot runs under strict fair play with world memory and the threat reflexes, its reflexes ticking as an
// agent's do, and no model behind it. Each scene puts it somewhere a player can die without doing anything
// wrong, and checks that it gets out on its own:
//   - dropped into a lava pool cut into stone, with no water and no bucket: at its edge, in its middle, and two
//     deep. It must be out quickly, alive, and never step back in;
//   - at the bottom of a pool of water under a stone lid with one hole in a corner, idle: it must swim to the
//     hole before its air runs out, and keep its head in the air;
//   - the same under a lid of ice: it must break through;
//   - at the bottom of an open pond: it must come up, and swim ashore;
//   - afloat in a lake: goToSurface ends on its beach, and far out it says there is no shore in view. Sent out into the
//     lake, the bot stays there, and comes ashore when a follow into the lake ends;
//   - sent to fill a bucket at a pool it can only reach through a doorway: it must find the doorway, fill the
//     bucket from there, and never set foot in the pool;
//   - collecting iron ore with a pickaxe that breaks part way: it must stop with what it got and say why;
//   - hurt and not full, with bread: it must eat until its health comes back (Mindcraft-CE's self_preservation), but not
//     with a zombie on its way, not never with one behind glass, and not out of the attack that gets it the meat;
//   - idle with torches, and no torch near: it must set one down where it stands (the torch_placing mode).
//   - idle with torches under an icicle its torch would bring down: it must set none down, set one down once the
//     icicle can't fall, and say what the light does when it is told to place a torch by another.
// The test peeks at raw world data to check; the bot never may.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Vec3 from 'vec3';
import pf from 'mineflayer-pathfinder';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { traceOf } from './trace.js';
import { fairPlaySettings, faceToward, lookRound, LIVE_FAIR } from '../helpers/live_view.js';
import { worldQueries } from '../../src/agent/library/world_queries.js';
import { tempDir } from '../helpers/temp_dir.js';
import { litIcicleOver } from '../../src/agent/library/icicles.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const port = Number(arg('port') || 55945);
const NAME = 'Survivor';
const ONLY = arg('only');
const results = [];
let trace = null; // what the bot did in a scene, for a failure's message
// Every scene runs, and the failures are listed at the end: each one is its own question.
const step = async (name, fn) => {
    if (ONLY && !new RegExp(ONLY).test(name)) return null;
    const started = Date.now();
    let result;
    trace?.start();
    try {
        const details = await fn();
        result = { name, status: 'passed', durationMs: Date.now() - started, ...(details || {}) };
    } catch (error) {
        result = { name, status: 'failed', durationMs: Date.now() - started, error: `${error.message}${trace?.text() ?? ''}` };
    }
    results.push(result);
    console.log(JSON.stringify(result));
    return result;
};
const round1 = v => Math.round(v * 10) / 10;

const defaultModes = JSON.parse(readFileSync('profiles/defaults/_default.json', 'utf8')).modes;
const stage = await openStage({ port });
let bot, running = true;
try {
    setSettings({ ...rootSettings, ...stage.settings,
        ...fairPlaySettings(), world_memory: true, threat_reflexes: true, narrate_behavior: false });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
    const { installThreatReflexes } = await import('../../src/agent/reflexes/install.js');
    const skills = await import('../../src/agent/library/skills.js');
    const world = await import('../../src/agent/library/world.js');

    bot = initBot(NAME);
    trace = traceOf(bot);
    bot.on('threat_reflex', ({ event, mode, stance, reason, ended, why, direction }) => {
        if (event !== 'step') trace.note([event, mode, stance, reason, ended, why, direction && JSON.stringify(direction)].filter(Boolean).join(' '));
    });
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    const cmd = stage.cmd;
    const G = GROUND_Y;

    // The parts of a CE agent that skills, fair play and the reflexes use, without a model behind them.
    const messages = [];
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [],
        prompter: { profile: {}, getInitModes: () => defaultModes },
        openChat: () => {}, handleMessage: (role, text) => messages.push(text),
        clearBotLogs: () => { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt: () => {
            bot.interrupt_code = true; bot.stopDigging(); bot.pathfinder.setGoal(null); bot.clearControlStates(); bot.pvp?.stop();
        },
        isIdle: () => !agent.actions.executing,
    };
    agent.actions = new ActionManager(agent);
    initModes(agent);
    // CE's reflexes on the physics tick, the module a start sets up before fair play.
    (await import('../../src/agent/tick_reflexes/index.js')).installTickReflexes(agent);
    const fair = fairPlayAsAtStart(agent, { memoryDir: tempDir('survival-memory-') });
    assert.ok(LIVE_FAIR === 'off' ? !fair : fair, 'fair play installed as asked');
    const reflexes = installThreatReflexes(agent, { ordersDir: tempDir('survival-orders-') });
    assert.ok(reflexes, 'threat reflexes installed');
    bot.on('idle', () => { bot.clearControlStates(); bot.pathfinder.stop(); bot.modes.unPauseAll(); });
    // The agent's update loop: a round of reflexes every 300 ms.
    (async () => {
        while (running) {
            const started = Date.now();
            try { await bot.modes.update(); } catch (error) { console.error('mode update failed:', error); }
            await delay(Math.max(0, 300 - (Date.now() - started)));
        }
    })().catch(error => console.error('the update loop stopped:', error));

    // Health lost, counted drop by drop, and deaths.
    let lost = 0, lastHealth = 20, deaths = 0;
    bot.on('health', () => { if (bot.health < lastHealth) lost += lastHealth - bot.health; lastHealth = bot.health; });
    bot.on('death', () => { deaths++; });

    await cmd('difficulty normal');
    await stage.noSpawning();
    await stage.freezeDay();

    const rawName = (x, y, z) => bot.blockAt(new Vec3(x, y, z))?.name ?? null; // the test may peek at the truth
    const cellOf = (dy = 0) => {
        const p = bot.entity.position;
        return rawName(Math.floor(p.x), Math.floor(p.y + dy), Math.floor(p.z));
    };
    const isLava = name => /lava/.test(name ?? '');
    const isWater = name => /water/.test(name ?? '');

    /**
     * Builds a scene in its own strip of the world, keeping it loaded while the console builds. The strip is
     * emptied above the ground first: the flat world grows villages, and a house standing over a pool is a roof
     * the scene never meant.
     */
    async function build(x0, z0, x1, z1, lines) {
        await stage.keepLoaded(x0, z0, x1, z1);
        const layers = Math.floor(32768 / ((x1 - x0 + 1) * (z1 - z0 + 1))); // as many blocks as one fill takes
        for (let y = G; y <= G + 16; y += layers) await cmd(`fill ${x0} ${y} ${z0} ${x1} ${Math.min(y + layers - 1, G + 16)} ${z1} air`);
        for (const line of lines) await cmd(line);
        stage.fillsFit();
        await stage.clearEntities();
    }

    /**
     * Lifts the bot high over (x, z) for a moment, before a teleport near where it stands. World memory takes a
     * move of up to ten blocks between two of its looks for a walk, and would remember a way through the scene's
     * walls that was never walked; a stop this far up breaks the trail, as any long teleport does. Each scene
     * then starts with only the ground it has really stood on in memory.
     */
    async function offTheTrail(x, z) {
        await cmd(`tp ${NAME} ${x + 0.5} ${G + 20} ${z + 0.5}`);
        await delay(400);
    }

    /** A fresh start: full health and food, nothing running, nothing said, standing at a spot facing east. */
    async function ready(x, z) {
        await waitFor(() => !agent.actions.executing, 20000, () => `still running ${agent.actions.currentActionLabel}`).catch(() => {});
        await agent.actions.stop();
        await stage.clearEffects(NAME);
        await cmd(`clear ${NAME}`);
        await offTheTrail(x, z);
        await cmd(`tp ${NAME} ${x + 0.5} ${G} ${z + 0.5} -90 0`);
        await delay(1500);
        await stage.giveEffect(NAME, 'instant_health', 1, 5);
        await stage.giveEffect(NAME, 'saturation', 1, 20);
        await delay(1000);
        // Nothing lying about for the bot to go and pick up: something the building knocked loose drops a moment
        // after it.
        await stage.clearEntities();
        messages.length = 0;
        bot.modes.behavior_log = '';
        lastHealth = bot.health; lost = 0; deaths = 0;
    }

    /** After a scene: whatever burns or drowns the bot stops, and the strip is let go. */
    async function after() {
        await stage.giveEffect(NAME, 'fire_resistance', 20, 0);
        await stage.giveEffect(NAME, 'water_breathing', 20, 0);
        await stage.letGo();
    }

    // ---- Lava ----
    // A pool three by three, `depth` deep, cut into a slab of stone; no water anywhere near. The bot first stands
    // beside it facing it, as a player who walked up would have seen it, and is then dropped into the cell given.
    // `lives` says whether a player who climbs out as fast as the game lets them still lives: on Bedrock, lava
    // takes 4 health every half second, so one who starts in the middle of a pool, or at the bottom of a deep
    // one, burns to death after climbing out however quick they are. There the scene asks only for the climb.
    async function lavaScene({ z0, depth, start, limitSeconds, lives = true }) {
        const x0 = 10;
        await build(x0 - 8, z0 - 8, x0 + 10, z0 + 8, [
            `fill ${x0 - 6} ${G - 3} ${z0 - 6} ${x0 + 8} ${G - 1} ${z0 + 6} stone`,
            `fill ${x0} ${G - depth} ${z0 - 1} ${x0 + 2} ${G - 1} ${z0 + 1} lava`,
        ]);
        await ready(x0 - 3, z0);
        await faceToward(bot, { x: x0 + 1.5, y: G - 1, z: z0 + 0.5 });
        await delay(1500);
        const [sx, sz] = start === 'middle' ? [x0 + 1, z0] : [x0, z0];
        const sy = G - depth;
        lost = 0; deaths = 0; lastHealth = bot.health;
        // The pool and the layer over it as the bot's world has them, a row of x for each z: for a failure to be read
        // from, with what changed while the bot was in it.
        const poolRows = () => [G - depth, G, G + 1].map(y => `y ${y}: ` + [z0 - 2, z0 - 1, z0, z0 + 1, z0 + 2]
            .map(z => [x0 - 1, x0, x0 + 1, x0 + 2, x0 + 3].map(x => (rawName(x, y, z) ?? '?').replace(/^(\w)\w*$/, '$1')).join('')).join(' ')).join('; ');
        const poolBefore = poolRows();
        await offTheTrail(sx, sz);
        const dropped = Date.now();
        await stage.dropIn(bot, sx + 0.5, sy, sz + 0.5);
        // Out: feet and head out of the lava, standing on ground. Back in: either of them in lava after that.
        let outAt = null, backIn = 0, wasIn = false, lowest = bot.health;
        const story = [];
        while (Date.now() - dropped < 12000) {
            const feet = cellOf(0.01), head = cellOf(1.6);
            const inLava = isLava(feet) || isLava(head);
            if (!inLava && bot.entity.onGround && outAt === null) outAt = Date.now();
            if (inLava && outAt !== null && !wasIn) backIn++;
            wasIn = inLava;
            lowest = Math.min(lowest, bot.health);
            if (story.length < 80 && (Date.now() - dropped) % 500 < 60) {
                const p = bot.entity.position;
                story.push(`${((Date.now() - dropped) / 1000).toFixed(1)} ${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)} ${feet}/${head} ground ${bot.entity.onGround} hp ${bot.health?.toFixed(1)} ${agent.actions.currentActionLabel || 'idle'}`);
            }
            await delay(50);
        }
        const outcome = {
            outSeconds: outAt === null ? null : round1((outAt - dropped) / 1000), backIn, died: deaths > 0,
            lost: round1(lost), lowest: round1(lowest), said: bot.modes.behavior_log.trim().split('\n').slice(-4),
        };
        Object.defineProperty(outcome, 'poolAfter', { value: poolRows() });
        await after();
        await cmd(`fill ${x0} ${G - depth} ${z0 - 1} ${x0 + 2} ${G - 1} ${z0 + 1} stone`);
        try {
            assert.ok(outcome.outSeconds !== null, `it never got out: ${JSON.stringify(outcome)}`);
            assert.ok(outcome.outSeconds <= limitSeconds, `it took ${outcome.outSeconds} s to get out: ${JSON.stringify(outcome)}`);
            if (lives) assert.equal(outcome.died, false, `it died: ${JSON.stringify(outcome)}`);
            assert.equal(outcome.backIn, 0, `it went back in: ${JSON.stringify(outcome)}`);
        } catch (error) {
            console.log(`the scene, half a second at a time:\n  ${story.join('\n  ')}`);
            console.log(`the pool before the drop: ${poolBefore}\nand at the end: ${outcome.poolAfter}`);
            throw error;
        }
        return outcome;
    }

    await step('lava 1: dropped in at the edge of a pool, the bot climbs out at once and stays out', () =>
        lavaScene({ z0: 0, depth: 1, start: 'edge', limitSeconds: 2.5 }));
    await step('lava 2: dropped in the middle of a pool, the bot gets out and stays out', () =>
        lavaScene({ z0: 40, depth: 1, start: 'middle', limitSeconds: 4, lives: stage.edition !== 'bedrock' }));
    await step('lava 3: dropped to the bottom of a pool two deep, the bot climbs out and stays out', () =>
        lavaScene({ z0: 80, depth: 2, start: 'edge', limitSeconds: 3.5, lives: stage.edition !== 'bedrock' }));

    // ---- Water ----
    // A box of stone with water three deep inside it, three by three, and a lid over the water (or an open pond two
    // deep, five by five). The bot is dropped to
    // the bottom of the far corner and left alone, idle, as it is while waiting on a model, for `seconds`.
    // The block the bot is digging, for a scene's story.
    function digging(bot) {
        const target = bot.targetDigBlock;
        return target ? `${target.name}@${target.position.x},${target.position.y},${target.position.z}` : '-';
    }

    // The movement keys held, as letters (jump, sneak, forward, back, left, right), for a scene's story.
    function held(bot) {
        return ['jump', 'sneak', 'forward', 'back', 'left', 'right'].filter(key => bot.controlState?.[key]).map(key => key[0]).join('') || '-';
    }

    const isAshore = () => !bot.entity.isInWater && bot.entity.onGround;

    async function waterScene({ z0, lid, seconds = 40 }) {
        const x0 = 10;
        const lines = lid === 'open'
            ? [`fill ${x0 - 3} ${G - 4} ${z0 - 3} ${x0 + 7} ${G - 1} ${z0 + 7} stone`, `fill ${x0} ${G - 2} ${z0} ${x0 + 4} ${G - 1} ${z0 + 4} water`]
            : [`fill ${x0} ${G - 1} ${z0} ${x0 + 4} ${G + 3} ${z0 + 4} stone`,
                `fill ${x0 + 1} ${G} ${z0 + 1} ${x0 + 3} ${G + 2} ${z0 + 3} water`,
                ...(lid === 'ice' ? [`fill ${x0 + 1} ${G + 3} ${z0 + 1} ${x0 + 3} ${G + 3} ${z0 + 3} ice`] : [`setblock ${x0 + 1} ${G + 3} ${z0 + 1} air`])];
        await build(x0 - 6, z0 - 6, x0 + 10, z0 + 10, lines);
        await ready(x0 - 3, z0 + 2);
        lost = 0; deaths = 0; lastHealth = bot.health;
        const [sx, sy, sz] = lid === 'open' ? [x0 + 2, G - 2, z0 + 2] : [x0 + 3, G, z0 + 3];
        await offTheTrail(sx, sz);
        const dropped = Date.now();
        await stage.dropIn(bot, sx + 0.5, sy, sz + 0.5);
        // The first breath: the eyes in the air, once they have been under water. Until the drop lands the bot is
        // still in the air, and an eye pressed into the lid is not a breath.
        let lowestAir = 20, headInAirAt = null, wentUnder = false, ashoreAt = null;
        const story = [];
        // The times the server set the bot's position (a correction of where it went), for the story.
        let teleports = 0;
        const onTeleport = () => { teleports++; };
        bot._client.on('position', onTeleport);
        // How many times the drowning reflex set off to swim for air: once a breath is had, it has no reason to
        // set off again.
        let swims = 0;
        const runAction = agent.actions.runAction;
        agent.actions.runAction = function (label, ...rest) {
            if (label === 'mode:drowning_safety') swims++;
            return runAction.call(this, label, ...rest);
        };
        while (Date.now() - dropped < seconds * 1000) {
            const air = bot.oxygenLevel;
            if (Number.isFinite(air)) lowestAir = Math.min(lowestAir, air);
            if (isWater(cellOf(1.62))) wentUnder = true;
            else if (wentUnder && /^(cave_)?air$/.test(cellOf(1.62) ?? '')) headInAirAt ??= Date.now();
            if (wentUnder && isAshore()) ashoreAt ??= Date.now();
            if (story.length < 120 && (Date.now() - dropped) % 1000 < 110) {
                const p = bot.entity.position;
                story.push(`${((Date.now() - dropped) / 1000).toFixed(1)} ${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)} ${cellOf(0.01)}/${cellOf(1.62)} air ${air} hp ${bot.health?.toFixed(1)} ground ${bot.entity.onGround} dig ${digging(bot)} keys ${held(bot)} vy ${bot.entity.velocity.y.toFixed(2)}${bot.pathfinder?.goal ? ' walking' : ''} tp ${teleports} ${agent.actions.currentActionLabel || 'idle'}`);
            }
            await delay(100);
        }
        bot._client.removeListener('position', onTeleport);
        agent.actions.runAction = runAction;
        const end = bot.entity.position;
        const outcome = {
            died: deaths > 0, lowestAir, endAir: bot.oxygenLevel, lost: round1(lost),
            firstBreathSeconds: headInAirAt === null ? null : round1((headInAirAt - dropped) / 1000),
            ashoreSeconds: ashoreAt === null ? null : round1((ashoreAt - dropped) / 1000),
            endHead: cellOf(1.62), endFrom: round1(Math.hypot(end.x - (sx + 0.5), end.z - (sz + 0.5))), swims,
            // The air each second, and whether the head was out then (^) or under (_).
            air: story.map(line => line.match(/air (-?\d+)/)?.[1] + (/\/air /.test(line) ? '^' : '_')).join(' '),
        };
        await after();
        try {
            assert.equal(outcome.died, false, `it drowned: ${JSON.stringify(outcome)}`);
            // The least air a scene may come down to: a player heads for a hole they can see at once, and has to
            // break through ice first.
            const leastAir = { open: 12, hole: 10, ice: 4 }[lid];
            assert.ok(outcome.lowestAir >= leastAir, `its air fell to ${outcome.lowestAir}: ${JSON.stringify(outcome)}`);
            assert.ok(outcome.endAir >= 15, `it ended short of air: ${JSON.stringify(outcome)}`);
            if (lid === 'open') assert.ok(isAshore() && outcome.endFrom <= 5, `it isn't on the bank: ${JSON.stringify(outcome)}`);
        } catch (error) {
            console.log(`the scene, a second at a time:\n  ${story.join('\n  ')}`);
            throw error;
        }
        return outcome;
    }

    await step('water 1: idle at the bottom of a pool under a stone lid with one hole, the bot swims to the hole for air', () =>
        waterScene({ z0: 140, lid: 'hole' }));
    await step('water 2: idle at the bottom of a pool under a lid of ice, the bot breaks through for air', () =>
        waterScene({ z0: 180, lid: 'ice' }));
    await step('water 3: idle at the bottom of an open pond, the bot comes up and swims ashore', () =>
        waterScene({ z0: 220, lid: 'open' }));

    // ---- Ashore ----
    // A lake two deep, its shore level with the top of the water. The bot starts afloat in its middle.
    const LAKE = { x: 30, z: 900, half: 15 };
    async function lake({ x, z, half } = LAKE) {
        const edge = half + 3;
        await build(x - edge, z - edge, x + edge, z + edge, [
            `fill ${x - edge} ${G - 1} ${z - edge} ${x + edge} ${G - 1} ${z + edge} stone`,
            `fill ${x - half} ${G - 2} ${z - half} ${x + half} ${G - 1} ${z + half} water`]);
        await ready(x - half - 2, z);
    }
    const float = ({ x, z } = LAKE) => stage.dropIn(bot, x + 0.5, G - 1, z + 0.5);
    const told = () => `at ${bot.entity.position}, ${isAshore() ? 'ashore' : 'in the water'}: ${bot.modes.behavior_log.trim()} | ${bot.output.trim()}`;
    /** Runs a skill the way a command does, and gives what it said. */
    async function command(name, skill) {
        bot.output = '';
        const result = await agent.actions.runAction(`action:${name}`, skill, { timeout: 1 });
        return result.message ?? '';
    }
    /** A step by the water. One that fails is told a second at a time: where the bot was, its keys, its routes and what was said. */
    const byWater = (name, scene) => step(name, async () => {
        const began = Date.now(), story = [], { runAction } = agent.actions;
        const tell = text => story.push(`${((Date.now() - began) / 1000).toFixed(1)} ${text}`);
        const cell = p => `${Math.floor(p.x)},${Math.floor(p.y)},${Math.floor(p.z)}`;
        const events = {
            goal_updated: goal => tell(goal ? `goal ${goal.constructor.name} ${goal.x},${goal.y},${goal.z}` : 'no goal'),
            path_reset: why => tell(`gave the route up: ${why}`),
            path_update: ({ status, path }) => { if (status !== 'partial') tell(`route ${status}: ${path.slice(0, 10).map(cell).join(' ')} of ${path.length}`); },
        };
        for (const [event, hear] of Object.entries(events)) bot.on(event, hear);
        agent.actions.runAction = async function (label, ...rest) {
            tell(`begins ${label}`);
            const result = await runAction.call(this, label, ...rest);
            tell(`ends ${label}: ${result?.message?.trim().replace(/\n/g, ' / ')}`);
            return result;
        };
        const clock = setInterval(() => {
            const { position: p, velocity: v } = bot.entity;
            tell(`at ${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)} v ${v.x.toFixed(2)},${v.y.toFixed(2)},${v.z.toFixed(2)} in ${cellOf(0.01)}/${cellOf(1.62)} keys ${held(bot)} dig ${digging(bot)}`);
        }, 1000);
        try { return await scene(); } catch (error) {
            console.log(`${name}, a second at a time:\n  ${story.join('\n  ')}`);
            throw error;
        } finally {
            clearInterval(clock);
            for (const [event, hear] of Object.entries(events)) bot.removeListener(event, hear);
            agent.actions.runAction = runAction;
        }
    });

    await byWater('shore 1: afloat in a lake, goToSurface ends on its shore', async () => {
        await lake();
        await float();
        const said = await command('goToSurface', () => skills.goToSurface(bot));
        await waitFor(isAshore, 3000, () => `${said} | ${told()}`);
        assert.match(said, /the surface at y=-?\d+: out of the water, at \(/);
        return { said: said.trim().slice(-200) };
    });

    await byWater('shore 2: afloat with nothing to do, the bot swims ashore by itself', async () => {
        await lake();
        await float();
        const started = Date.now();
        await waitFor(isAshore, 40000, told);
        return { seconds: round1((Date.now() - started) / 1000), said: bot.modes.behavior_log.trim() };
    });

    await byWater('shore 3: sent out into the lake it stays there, and a walk over the lake that is stopped half way ends ashore', async () => {
        await lake();
        await command('goToCoordinates', () => skills.goToPosition(bot, LAKE.x, G - 1, LAKE.z, 1));
        for (const until = Date.now() + 15000; Date.now() < until; await delay(250)) assert.ok(!isAshore(), told());
        const walk = command('goToCoordinates', () => skills.goToPosition(bot, LAKE.x + LAKE.half + 2, G, LAKE.z, 1));
        await delay(3000);
        await agent.actions.stop();
        await walk;
        assert.ok(!isAshore(), `stopped on the way: ${told()}`);
        await waitFor(isAshore, 40000, told);
    });

    await byWater('shore 4: far out on the water, goToSurface says that there is no shore in view', async () => {
        const sea = { x: 30, z: 1100, half: 55 };
        await lake(sea);
        await float(sea);
        const said = await command('goToSurface', () => skills.goToSurface(bot));
        assert.match(said, /the surface at y=-?\d+: afloat, no shore in view\./, `${said} | ${told()}`);
        await after();
        return { said };
    });

    // ---- Digging from the water ----
    // A pool seven by seven and ten deep in dirt that stands three blocks over the water. The bot starts afloat in its middle.
    await byWater('deep: sent up a bank three high from deep water, the bot digs its way in afloat', async () => {
        const x = 30, z = 1300, top = G + 10, bank = top + 3; // the first cells over the water and over the dirt
        await build(x - 12, z - 12, x + 12, z + 12, [
            `fill ${x - 7} ${G} ${z - 7} ${x + 7} ${bank - 1} ${z + 7} dirt`,
            `fill ${x - 3} ${G} ${z - 3} ${x + 3} ${bank - 1} ${z + 3} air`,
            `fill ${x - 3} ${G} ${z - 3} ${x + 3} ${top - 1} ${z + 3} water`]);
        await ready(x - 10, z);
        await stage.dropIn(bot, x + 0.5, top - 1, z + 0.5);
        const started = Date.now();
        let sank = 0, lowestAir = 20;
        const seen = () => ({ seconds: round1((Date.now() - started) / 1000), sank: round1(sank), lowestAir });
        const isOut = () => {
            sank = Math.max(sank, top - 1 - bot.entity.position.y);
            lowestAir = Math.min(lowestAir, bot.oxygenLevel ?? 20);
            return isAshore() && bot.entity.position.y > top - 0.5;
        };
        const walk = command('goToCoordinates', () => skills.goToPosition(bot, x + 5, bank, z, 1));
        await waitFor(isOut, 60000, () => `${JSON.stringify(seen())} ${told()}`).finally(() => agent.actions.stop());
        await walk;
        assert.ok(sank < 2 && lowestAir >= 15, `it sank as it dug: ${JSON.stringify(seen())}`);
        return seen();
    });

    // ---- A bucket through a doorway ----
    // A pool three by three, sunk one into the floor, under a roof and walled two high on every side with
    // cobblestone (which a walk with no pickaxe doesn't dig). The way in is a doorway one wide in its west wall, at
    // the end of a roofed corridor that runs along its south wall from the east. The bot starts at the corridor's
    // far end with an empty bucket: the nearest part of the pool is just through the wall beside the corridor. It
    // has seen the pool from the doorway before, as a player who passed by would have.
    // For a bucket scene that failed: the cells round the pool as the bot believes them, a layer at a time (# solid,
    // ~ the liquid, . open, ? unknown), and which cells of the pool the doorway and the corridor beside it count
    // as a place to use the bucket from.
    async function believedRound(Z) {
        const believed = pos => worldQueries(bot).believedAt(bot, new Vec3(pos.x, pos.y, pos.z));
        const lines = [];
        for (let y = G - 1; y <= G + 2; y++) {
            lines.push(`y ${y}:`);
            for (let z = Z - 3; z <= Z + 3; z++) {
                let row = '';
                for (let x = 6; x <= 17; x++) {
                    const block = believed({ x, y, z });
                    row += !block ? '?' : /lava|water/.test(block.name) ? '~' : block.boundingBox === 'empty' ? '.' : '#';
                }
                lines.push(`  z ${z} ${row}`);
            }
        }
        const reach = (stage.edition === 'bedrock' ? 5 : 4.5) - 0.3;
        // Run against code without the spot module (a stock baseline), this part is left out.
        const { standToUseGoal } = await import('../../src/agent/library/use_on_spot.js').catch(() => ({}));
        for (const spot of standToUseGoal ? [{ x: 9, y: G, z: Z + 1 }, { x: 8, y: G, z: Z + 1 }] : []) {
            const from = [];
            for (let x = 10; x <= 12; x++) for (let z = Z; z <= Z + 2; z++) {
                if (standToUseGoal(believed, { x, y: G - 1, z }, { reach, liquid: true }).isEnd(spot)) from.push(`${x},${z}`);
            }
            lines.push(`from ${spot.x},${spot.z}: ${from.join(' ') || 'none'}`);
        }
        // Whether the walk's search reaches the doorway and the corridor's bend from where the bot stands.
        const movements = bot.pathfinder.movements;
        for (const [x, z] of [[9, Z + 1], [8, Z + 1], [8, Z - 1], [8, Z - 2]]) {
            const plan = bot.pathfinder.getPathTo(movements, new pf.goals.GoalBlock(x, G, z), 5000);
            lines.push(`search to ${x},${z}: ${plan.status}, ${plan.path.length} steps, ${plan.visitedNodes} looked at`
                + `, ends ${plan.path.at(-1) ? `${plan.path.at(-1).x},${plan.path.at(-1).y},${plan.path.at(-1).z}` : '-'}`);
        }
        // What the walk's search is told about the corridor's floor and body cells by the doorway.
        for (const z of [Z - 1, Z, Z + 1]) for (const y of [G - 1, G, G + 1]) {
            const cell = movements.getBlock(new Vec3(8, y, z), 0, 0, 0);
            lines.push(`legs 8,${y},${z}: ${cell?.name} box ${cell?.boundingBox} physical ${cell?.physical} safe ${cell?.safe}`
                + ` unseen ${cell?.unseen ?? '-'} inferred ${cell?.inferred ?? '-'} liquid ${cell?.liquid}`);
        }
        const p = bot.entity.position;
        lines.push(`standing at ${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}; movements ${movements?.constructor?.name}, canDig ${movements?.canDig}`);
        return lines.join('\n');
    }

    // With `open`, the same pool with no walls or roof round it: the plain case, the bot a few steps off.
    async function bucketScene({ z0, liquid, open = false }) {
        const Z = z0;
        await build(2, Z - 8, 22, Z + 8, open
            ? [`fill 5 ${G - 3} ${Z - 4} 18 ${G - 1} ${Z + 4} stone`, `fill 10 ${G - 1} ${Z} 12 ${G - 1} ${Z + 2} ${liquid}`]
            : [
                `fill 5 ${G - 3} ${Z - 4} 18 ${G - 1} ${Z + 4} stone`,
                `fill 6 ${G} ${Z - 3} 17 ${G + 2} ${Z + 4} cobblestone`,
                `fill 10 ${G - 1} ${Z} 12 ${G - 1} ${Z + 2} ${liquid}`,
                `fill 10 ${G} ${Z} 12 ${G + 1} ${Z + 2} air`,
                `fill 8 ${G} ${Z - 2} 16 ${G + 1} ${Z - 2} air`,
                `fill 8 ${G} ${Z - 1} 8 ${G + 1} ${Z + 1} air`,
                `fill 9 ${G} ${Z + 1} 9 ${G + 1} ${Z + 1} air`,
            ]);
        // The bot has come this way before: along the corridor's north arm to the doorway, looking along it, and
        // from the doorway at the pool. So the scene is about where it stands to reach the pool, not about a
        // corner it has never looked round.
        await ready(8, Z - 1);
        await faceToward(bot, { x: 8.5, y: G - 1, z: Z + 1.5 });
        await delay(1500);
        await offTheTrail(9, Z + 1);
        await cmd(`tp ${NAME} 9.5 ${G} ${Z + 1.5}`);
        await faceToward(bot, { x: 11.5, y: G - 1, z: Z + 1.5 });
        await delay(2000);
        // The scene needs the bot to know of the pool: wait until it has really seen it from the doorway.
        const knowsPool = () => new RegExp(liquid).test(worldQueries(bot).believedAt(bot, new Vec3(11, G - 1, Z + 1))?.name ?? '');
        await waitFor(knowsPool, 8000, () => 'the bot never saw the pool from the doorway').catch(async error => {
            await faceToward(bot, { x: 11.5, y: G - 1, z: Z + 1.5 });
            await waitFor(knowsPool, 4000, () => error.message);
        });
        await offTheTrail(16, Z - 2);
        await cmd(`tp ${NAME} 16.5 ${G} ${Z - 1.5} 90 0`);
        await delay(2000);
        await cmd(`give ${NAME} bucket 1`);
        await delay(1000);
        lost = 0; deaths = 0; lastHealth = bot.health;
        let touched = 0, wasIn = false, ok = null;
        const watch = setInterval(() => {
            const touching = isLava(cellOf(0.01)) || isLava(cellOf(1.6)) || (liquid === 'water' && (isWater(cellOf(0.01)) || isWater(cellOf(1.6))));
            if (touching && !wasIn) touched++;
            wasIn = touching;
        }, 50);
        bot.output = '';
        // Where the bot stood and looked, and what its cursor met, when it used the bucket.
        let used = null;
        const activateItem = bot.activateItem;
        bot.activateItem = (...args) => {
            const hit = bot.blockAtCursor(5);
            used = { at: bot.entity.position.toString(), looking: `${bot.entity.yaw.toFixed(2)},${bot.entity.pitch.toFixed(2)}`,
                cursor: hit && `${hit.name}@${hit.position}`, held: bot.heldItem?.name ?? null };
            return activateItem.apply(bot, args);
        };
        // Every check of the cursor while the skill runs: where the bot stood and looked, and what the ray met.
        const looks = [];
        const blockAtCursor = bot.blockAtCursor;
        bot.blockAtCursor = (...args) => {
            const hit = blockAtCursor.apply(bot, args);
            const p = bot.entity.position;
            if (looks.length < 12) looks.push(`${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)} looking ${bot.entity.yaw.toFixed(3)},${bot.entity.pitch.toFixed(3)}: `
                + (hit ? `${hit.name}@${hit.position} at ${hit.intersect ? `${hit.intersect.x.toFixed(2)},${hit.intersect.y.toFixed(2)},${hit.intersect.z.toFixed(2)}` : '-'}` : 'nothing'));
            return hit;
        };
        const started = Date.now();
        let timer, ran = null;
        const deadline = new Promise(resolve => { timer = setTimeout(() => { agent.requestInterrupt(); resolve(); }, 120000); });
        await Promise.race([agent.actions.runAction('test:useOn', async () => { ok = await skills.useToolOn(bot, 'bucket', liquid); }, { timeout: 3 })
            .then(result => { ran = result; }), deadline]);
        clearTimeout(timer);
        clearInterval(watch);
        bot.activateItem = activateItem;
        bot.blockAtCursor = blockAtCursor;
        // The server answers the bucket's use a tick or more after it is sent.
        const hasFilled = () => bot.inventory.items().some(item => item.name === `${liquid}_bucket`);
        for (let waited = 0; waited < 3000 && !hasFilled(); waited += 100) await delay(100);
        const filled = hasFilled();
        const outcome = { ok, filled, seconds: round1((Date.now() - started) / 1000), steppedIn: touched, lost: round1(lost), died: deaths > 0,
            at: bot.entity.position.floored().toString(), used, looks, said: String(ran?.message ?? bot.output ?? '').trim().split('\n').slice(-6) };
        await after();
        if (!outcome.ok || !outcome.filled) console.log(`what the bot believed round the pool:\n${await believedRound(Z)}`);
        assert.equal(outcome.ok, true, `useToolOn said it failed: ${JSON.stringify(outcome)}`);
        assert.ok(outcome.filled, `no ${liquid} bucket: ${JSON.stringify(outcome)}`);
        assert.equal(outcome.steppedIn, 0, `it stepped into the ${liquid}: ${JSON.stringify(outcome)}`);
        assert.equal(outcome.lost, 0, `it was hurt: ${JSON.stringify(outcome)}`);
        return outcome;
    }

    await step('bucket 0: lava in the open, a few steps off, is scooped up from its edge', () =>
        bucketScene({ z0: 380, liquid: 'lava', open: true }));
    await step('bucket 1: lava seen through a doorway at the end of a corridor beside the pool is scooped up from the doorway', () =>
        bucketScene({ z0: 260, liquid: 'lava' }));
    await step('bucket 2: water the same way', () =>
        bucketScene({ z0: 300, liquid: 'water' }));

    // ---- A pickaxe that breaks part way ----
    // Four iron ore in a wall of stone, and a stone pickaxe with two uses left. Collecting all four must end soon,
    // with what it got and the reason it stopped, not run on once the pickaxe is gone.
    await step('pickaxe: collecting four iron ore with a stone pickaxe two uses from breaking stops at what it got, and says why', async () => {
        const Z = 340;
        await build(4, Z - 8, 22, Z + 8, [
            `fill 6 ${G - 3} ${Z - 4} 18 ${G - 1} ${Z + 4} stone`,
            `fill 14 ${G} ${Z - 3} 15 ${G + 2} ${Z + 3} stone`,
            `setblock 14 ${G} ${Z - 1} iron_ore`, `setblock 14 ${G + 1} ${Z - 1} iron_ore`,
            `setblock 14 ${G} ${Z + 1} iron_ore`, `setblock 14 ${G + 1} ${Z + 1} iron_ore`,
        ]);
        await ready(10, Z);
        // Two uses left: a stone pickaxe lasts 131 uses on Java and 132 on Bedrock.
        await stage.giveWorn(NAME, 'stone_pickaxe', stage.edition === 'bedrock' ? 130 : 129);
        await delay(1500);
        await faceToward(bot, { x: 14, y: G + 1, z: Z + 0.5 });
        await delay(1000);
        const heapBefore = process.memoryUsage().heapUsed;
        const started = Date.now();
        let result = null, timer;
        const deadline = new Promise(resolve => { timer = setTimeout(() => { agent.requestInterrupt(); resolve(); }, 90000); });
        await Promise.race([agent.actions.runAction('test:collect', async () => { result = await skills.collectBlockResult(bot, 'iron_ore', 4); }, { timeout: 3 }), deadline]);
        clearTimeout(timer);
        const count = name => bot.inventory.items().filter(item => item.name === name).reduce((n, item) => n + item.count, 0);
        const outcome = { seconds: round1((Date.now() - started) / 1000), status: result?.status ?? null, text: result?.text ?? null,
            rawIron: count('raw_iron'), pickaxe: count('stone_pickaxe'), heapGrewMb: round1((process.memoryUsage().heapUsed - heapBefore) / 1e6) };
        await after();
        assert.ok(result, `it never returned: ${JSON.stringify(outcome)}`);
        assert.ok(outcome.seconds <= 60, `it took ${outcome.seconds} s: ${JSON.stringify(outcome)}`);
        assert.equal(outcome.status, 'partial', JSON.stringify(outcome));
        assert.match(outcome.text, /Missing the required tool|tool/i, JSON.stringify(outcome));
        assert.ok(outcome.rawIron >= 1 && outcome.rawIron <= 2, JSON.stringify(outcome));
        assert.ok(outcome.heapGrewMb < 200, `memory ran away: ${JSON.stringify(outcome)}`);
        return outcome;
    });

    const carried = name => bot.inventory.items().filter(item => item.name === name).reduce((n, item) => n + item.count, 0);

    // ---- Eating to heal ----
    // Mindcraft-CE's self_preservation eats at once when the bot is hurt (12 or under) and not full enough for
    // health to come back (food under 18), with nothing hostile in reach: waiting for the hunger bar costs a
    // fight. Hunger, given for a while, takes the bot's food down first.
    await step('eat to heal: hurt and not full, with bread, the bot eats and its health comes back', async () => {
        const Z = 380;
        await build(4, Z - 6, 16, Z + 6, [`fill 4 ${G - 1} ${Z - 6} 16 ${G - 1} ${Z + 6} stone`]);
        await ready(10, Z);
        await stage.giveEffect(NAME, 'hunger', 60, 100);
        await waitFor(() => bot.food <= 15, 40000, () => `food still at ${bot.food}`);
        await stage.clearEffects(NAME);
        await cmd(`give ${NAME} bread 8`);
        await waitFor(() => carried('bread') === 8, 5000, () => `${carried('bread')} bread`);
        await stage.hurt(NAME, 10);
        await waitFor(() => bot.health <= 12, 5000, () => `health ${bot.health}`);
        const low = bot.health, foodBefore = bot.food;
        await waitFor(() => bot.food >= 18, 20000, () => `food ${bot.food}, health ${bot.health}, ${carried('bread')} bread left: ${bot.modes.behavior_log.trim().split('\n').slice(-4).join(' | ')}`);
        await waitFor(() => bot.health >= low + 2, 30000, () => `health ${bot.health} from ${low}, food ${bot.food}`);
        const outcome = { low, foodBefore, ate: 8 - carried('bread'), health: round1(bot.health), food: bot.food };
        await after();
        return outcome;
    });

    // Hurt and hungry, with a sword, watching a mob of a kind at x; and every meal it starts noted with how far off the
    // nearest of that kind is then (null with none left).
    async function hurtFacing(kind, x, Z, { health = 11 } = {}) {
        await ready(10, Z);
        for (const mode of ['idle_staring', 'hunting']) bot.modes.setOn(mode, false); // it would look elsewhere, and see to the cow by itself
        await lookRound(bot, () => delay(300)); // the ground about its feet, which it needs to have seen to walk on
        await cmd('time set midnight'); // no zombie burns
        await stage.giveEffect(NAME, 'hunger', 60, 100);
        await waitFor(() => bot.food <= 13, 40000, () => `food still at ${bot.food}`);
        await stage.clearEffects(NAME);
        await cmd(`give ${NAME} iron_sword 1`);
        await faceToward(bot, { x, y: G + 1, z: Z + 0.5 }); // before it is there: a bot that fights it turns its own head
        if (kind === 'cow') await stage.summonGrown(kind, x, G, Z + 0.5); else await stage.summon(kind, x, G, Z + 0.5);
        const meals = [], consume = bot.consume, fallen = new Set(), onFall = entity => fallen.add(entity.id);
        bot.on('entityDead', onFall);
        bot.consume = (...args) => {
            trace.note(`a meal, with in view ${world.getNearbyEntities(bot, 24).map(entity => `${entity.name} ${round1(entity.position.distanceTo(bot.entity.position))}${entity.lastSeenAt ? ' (just was)' : ''}`).join(', ') || 'nothing'}`);
            const near = Object.values(bot.entities).filter(entity => entity.name === kind && !fallen.has(entity.id))
                .map(entity => entity.position.distanceTo(bot.entity.position)).sort((a, b) => a - b)[0];
            meals.push(near === undefined ? null : round1(near));
            return consume.call(bot, ...args);
        };
        await stage.hurt(NAME, 20 - health);
        await waitFor(() => bot.health <= 12, 5000, () => `health ${bot.health}`);
        return { meals, done: async () => { bot.consume = consume; bot.off('entityDead', onFall); for (const mode of ['idle_staring', 'hunting']) bot.modes.setOn(mode, true); await stage.clearEntities(); await cmd('time set noon'); await after(); } };
    }
    // With the food in its hand a bot can't swing. A zombie that is coming is fought first, and the meal comes after.
    await step('eat to heal: a zombie on its way is dealt with first, and then the bot eats', async () => {
        const Z = 500;
        await build(-6, Z - 10, 26, Z + 10, [`fill -6 ${G - 1} ${Z - 10} 26 ${G - 1} ${Z + 10} stone`]);
        const { meals, done } = await hurtFacing('zombie', 17.5, Z);
        try {
            await cmd(`give ${NAME} bread 8`);
            await waitFor(() => bot.food >= 18, 60000, () => `food ${bot.food}, health ${bot.health}, meals ${JSON.stringify(meals)}: ${bot.modes.behavior_log.trim().split('\n').slice(-6).join(' | ')}`);
            const outcome = { meals, health: round1(bot.health), deaths };
            assert.equal(deaths, 0, JSON.stringify(outcome));
            assert.ok(meals.every(near => near === null || near > 8), `no meal with the zombie near: ${JSON.stringify(outcome)}`);
            return outcome;
        } finally { await done(); }
    });
    // One that can't get at the bot is no reason to go hungry for ever: it is passed over after a while.
    await step('eat to heal: a zombie behind glass holds the meal up for a few seconds, not for ever', async () => {
        const Z = 530;
        await build(4, Z - 6, 20, Z + 6, [`fill 4 ${G - 1} ${Z - 6} 20 ${G - 1} ${Z + 6} stone`,
            `fill 14 ${G} ${Z - 1} 16 ${G + 2} ${Z + 1} glass`, `fill 15 ${G} ${Z} 15 ${G + 1} ${Z} air`]);
        const { meals, done } = await hurtFacing('zombie', 15.5, Z);
        try {
            await cmd(`give ${NAME} bread 8`);
            const began = Date.now();
            await waitFor(() => meals.length > 0, 40000, () => `no meal at health ${bot.health}, food ${bot.food}: ${bot.modes.behavior_log.trim().split('\n').slice(-4).join(' | ')}`);
            const waited = round1((Date.now() - began) / 1000);
            await waitFor(() => bot.food >= 18, 20000, () => `food ${bot.food}, meals ${JSON.stringify(meals)}`);
            return { waited, meals };
        } finally { await done(); }
    });
    // A hurt bot that kills a cow has food from its first piece of beef on, and eats once the attack has told of the kill and
    // picked up what the cow left.
    await step('eat to heal: the attack that gets the meat ends with its kill told, and then the bot eats', async () => {
        const Z = 560;
        // In a lane, so that a cow that runs from the first blow stays in view.
        await build(4, Z - 6, 20, Z + 6, [`fill 4 ${G - 1} ${Z - 6} 20 ${G - 1} ${Z + 6} stone`,
            `fill 9 ${G} ${Z - 1} 16 ${G + 1} ${Z + 1} stone`, `fill 9 ${G} ${Z} 15 ${G + 1} ${Z} air`]);
        const { meals, done } = await hurtFacing('cow', 14.5, Z, { health: 9 });
        try {
            const result = await agent.actions.runAction('action:attack', () => skills.attackNearest(bot, 'cow', true));
            const outcome = { interrupted: Boolean(result.interrupted), said: result.message.trim().split('\n').slice(-3).join(' | '), meals };
            assert.equal(outcome.interrupted, false, JSON.stringify(outcome));
            assert.match(result.message, /Successfully killed cow/, JSON.stringify(outcome));
            if (carried('beef')) await waitFor(() => meals.length > 0, 15000, () => `beef and no meal: ${JSON.stringify(outcome)}`);
            return { ...outcome, beef: carried('beef') };
        } finally { await done(); }
    });

    // ---- What it carries for when it goes badly ----
    // A totem of undying goes in the off-hand of a bot that is badly hurt, in place of its shield, and the next blow
    // spends it instead of killing. The shield is back once the bot is whole.
    await step('totem: badly hurt, it is in the off-hand by itself, and saves the bot', async () => {
        const Z = 440;
        await build(4, Z - 6, 16, Z + 6, [`fill 4 ${G - 1} ${Z - 6} 16 ${G - 1} ${Z + 6} stone`]);
        await ready(10, Z);
        await cmd(`give ${NAME} shield 1`);
        await cmd(`give ${NAME} totem_of_undying 1`);
        await waitFor(() => carried('totem_of_undying') === 1 && carried('shield') === 1, 5000, () => 'the things never came');
        await bot.equip(bot.inventory.items().find(item => item.name === 'shield'), 'off-hand');
        const offHand = () => bot.inventory.slots[bot.getEquipmentDestSlot('off-hand')]?.name ?? null;
        await delay(1500);
        assert.equal(offHand(), 'shield', 'whole, it keeps its shield');
        const before = deaths;
        await stage.hurt(NAME, 14);
        await waitFor(() => offHand() === 'totem_of_undying', 5000, () => `the off-hand holds ${offHand()} at health ${bot.health}`);
        await delay(1000);
        // A blow, on Bedrock: what its console takes with no cause given, no totem stops.
        if (stage.edition === 'bedrock') await cmd(`damage ${NAME} 40 entity_attack`); else await stage.hurt(NAME, 40);
        await delay(1500);
        assert.equal(deaths, before, 'it is alive');
        assert.equal(carried('totem_of_undying') + (offHand() === 'totem_of_undying' ? 1 : 0), 0, 'the totem is spent');
        const outcome = { health: round1(bot.health), offHand: offHand() };
        await after();
        return outcome;
    });
    // A golden apple is kept while there is bread, and eaten when the bot is badly hurt with a mob about.
    await step('golden apple: bread for hunger, and the apple when badly hurt with a mob about', async () => {
        const Z = 460;
        await build(4, Z - 6, 24, Z + 6, [`fill 4 ${G - 1} ${Z - 6} 24 ${G - 1} ${Z + 6} stone`]);
        await ready(10, Z);
        bot.autoEat.setOpts({ minHunger: 14 });
        bot.autoEat.enableAuto();
        try {
            await cmd(`give ${NAME} golden_apple 1`);
            await cmd(`give ${NAME} bread 4`);
            await stage.giveEffect(NAME, 'hunger', 60, 100);
            await waitFor(() => carried('bread') < 4, 40000, () => `food ${bot.food}, ${carried('bread')} bread`);
            await stage.clearEffects(NAME);
            assert.equal(carried('golden_apple'), 1, 'the apple is kept');
            await waitFor(() => bot.food >= 14, 15000, () => `food ${bot.food}`);
            await stage.summonStill('zombie', 20.5, G, Z + 0.5);
            await faceToward(bot, { x: 20.5, y: G + 1, z: Z + 0.5 });
            await stage.hurt(NAME, Math.max(1, Math.round(bot.health) - 7));
            await waitFor(() => carried('golden_apple') === 0, 25000, () => `the apple is kept at health ${bot.health}`);
            const outcome = { health: round1(bot.health), bread: carried('bread') };
            await after();
            return outcome;
        } finally { bot.autoEat.disableAuto(); }
    });
    await step('poor food: rotten flesh is left alone until the bot starves with nothing else', async () => {
        const Z = 480;
        await build(4, Z - 6, 16, Z + 6, [`fill 4 ${G - 1} ${Z - 6} 16 ${G - 1} ${Z + 6} stone`]);
        await ready(10, Z);
        const eaten = [], consume = bot.consume;
        bot.consume = (...args) => { eaten.push(`${bot.heldItem?.name} at food ${bot.food}`); return consume.call(bot, ...args); };
        bot.autoEat.setOpts({ minHunger: 14, bannedFood: ['rotten_flesh', 'spider_eye', 'poisonous_potato', 'pufferfish', 'chicken'] });
        bot.autoEat.enableAuto();
        try {
            await delay(1000); // the bag emptied for the scene, before anything goes in
            await cmd(`give ${NAME} rotten_flesh 8`);
            await waitFor(() => carried('rotten_flesh') === 8, 5000, () => 'the flesh never came');
            await stage.giveEffect(NAME, 'hunger', 60, 100);
            await waitFor(() => bot.food <= 10, 40000, () => `food ${bot.food}`);
            assert.equal(carried('rotten_flesh'), 8, `hungry, it leaves it: food ${bot.food}, health ${bot.health}, deaths ${deaths}, in the bag ${bot.inventory.items().map(item => `${item.count} ${item.name}`)}, eaten ${eaten.join(', ')}`);
            await waitFor(() => carried('rotten_flesh') < 8, 40000, () => `food ${bot.food}, nothing eaten`);
            await stage.clearEffects(NAME);
            const outcome = { food: bot.food, left: carried('rotten_flesh') };
            await after();
            return outcome;
        } finally { bot.autoEat.disableAuto(); }
    });

    // ---- A torch where it is dark ----
    // The torch_placing mode sets one down where the bot stands when it is idle, has torches, and sees none
    // within 6 blocks; the torch is placed by hand, within reach, like any other block.
    await step('torches: idle with torches and none near, the bot sets one down where it stands', async () => {
        const Z = 400;
        await build(4, Z - 6, 16, Z + 6, [`fill 4 ${G - 1} ${Z - 6} 16 ${G - 1} ${Z + 6} stone`]);
        await ready(10, Z);
        await cmd(`give ${NAME} torch 4`);
        const torchesNear = () => {
            let n = 0;
            for (let x = 4; x <= 16; x++) for (let z = Z - 6; z <= Z + 6; z++) for (let y = G; y <= G + 2; y++)
                if (/torch/.test(rawName(x, y, z) ?? '')) n++;
            return n;
        };
        await waitFor(() => torchesNear() >= 1, 20000, () => `no torch set down, ${carried('torch')} held`);
        await delay(6000);
        const outcome = { placed: torchesNear(), held: carried('torch') };
        await after();
        assert.equal(outcome.placed, 1, `one torch, not one every few seconds: ${JSON.stringify(outcome)}`);
        return outcome;
    });

    // ---- No torch under icicles it would bring down ----
    // A hanging icicle breaks off and falls once a light reaches 5 in its own cell, every piece but the one against
    // the roof, and a falling icicle hurts by 6 a block (src/agent/library/icicle_falls.js). An icicle two long hangs
    // from a roof of packed ice five blocks ahead of the bot, where it can see it: a torch at its feet would light
    // the tip to 6. So the torch mode sets none down. Once the tip is gone the icicle is one long and holds under
    // any light, and the torch comes. A torch the bot is told to place by another icicle is placed, and the answer
    // says what its light does; set down under that icicle with nothing to do, the bot moves out from under it.
    await step('torches: none where its light would bring an icicle down, one where the icicles hold, a torch it is told to place comes with a warning, and it steps out from under the lit icicle', async () => {
        const Z = 420;
        const hang = (x, z) => [`setblock ${x} ${G + 4} ${z} ${stage.block('icicle', { vertical_direction: 'down', thickness: 'frustum', attached: true })}`,
            `setblock ${x} ${G + 3} ${z} ${stage.block('icicle', { vertical_direction: 'down', thickness: 'tip' })}`];
        await build(4, Z - 6, 20, Z + 6, [`fill 4 ${G - 1} ${Z - 6} 20 ${G - 1} ${Z + 6} stone`, `fill 4 ${G + 5} ${Z - 6} 20 ${G + 5} ${Z + 6} packed_ice`, ...hang(15, Z)]);
        await ready(10, Z);
        await faceToward(bot, { x: 15.5, y: G + 3.5, z: Z + 0.5 });
        const torchesNear = () => {
            let n = 0;
            for (let x = 4; x <= 20; x++) for (let z = Z - 6; z <= Z + 6; z++) for (let y = G; y <= G + 2; y++)
                if (/torch/.test(rawName(x, y, z) ?? '')) n++;
            return n;
        };
        assert.equal(rawName(15, G + 3, Z), 'icicle', 'the scene: an icicle hangs there');
        await cmd(`give ${NAME} torch 4`);
        await waitFor(() => carried('torch') === 4, 5000, () => `${carried('torch')} torches`);
        // the torch of the scene before came within a few seconds; three times the mode's wait between torches
        await delay(15000);
        const held = { placed: torchesNear(), torches: carried('torch'), tip: rawName(15, G + 3, Z) };
        assert.deepEqual(held, { placed: 0, torches: 4, tip: 'icicle' }, `no torch while the icicle would fall: ${JSON.stringify(held)}`);

        // the tip gone, what is left can't fall: now the torch comes
        await cmd(`setblock 15 ${G + 3} ${Z} air`);
        await waitFor(() => torchesNear() >= 1, 25000, () => `no torch set down under an icicle that holds, ${carried('torch')} held`);
        const lit = { placed: torchesNear(), root: rawName(15, G + 4, Z) };

        // told to place one by another icicle, it does, and says what the light does
        // (from two blocks off: from further the skill's own walk sometimes stops short of where its click reaches)
        for (const line of hang(15, Z + 4)) await cmd(line);
        await waitFor(() => !agent.actions.executing, 10000, () => `still running ${agent.actions.currentActionLabel}`);
        await cmd(`tp ${NAME} 11.5 ${G} ${Z + 4.5} -90 0`);
        await waitFor(() => Math.hypot(bot.entity.position.x - 11.5, bot.entity.position.z - (Z + 4.5)) < 0.3, 5000, () => `at ${bot.entity.position}`);
        await faceToward(bot, { x: 15.5, y: G + 3.5, z: Z + 4.5 });
        await delay(1000);
        bot.output = '';
        let placed = false;
        const ran = await agent.actions.runAction('test:placeTorch', async () => { placed = await skills.placeBlock(bot, 'torch', 13, G, Z + 4); }, { timeout: 1 });
        const said = String(ran?.message ?? bot.output ?? '').trim();

        // and set down under that lit icicle with nothing to do, it steps out from under it
        await waitFor(() => !agent.actions.executing, 10000, () => `still running ${agent.actions.currentActionLabel}`);
        bot.modes.behavior_log = '';
        await cmd(`tp ${NAME} 15.5 ${G} ${Z + 4.5} -90 0`);
        const off = () => Math.hypot(bot.entity.position.x - 15.5, bot.entity.position.z - (Z + 4.5));
        await delay(600);
        // what the bot knows of the cells over its head, for a failure: the icicle is out of its view there
        const overhead = () => [1, 2, 3, 4, 5].map(dy => { const b = worldQueries(bot).believedAt(bot, new Vec3(15, G + dy, Z + 4)); return b ? `${b.name}${b.rememberedAt === undefined ? '' : '(remembered)'}` : 'unknown'; }).join(' ');
        await waitFor(() => off() >= 1.5 && !agent.actions.executing, 15000, () => `still ${round1(off())} from under it, over its head ${overhead()}, lit ${JSON.stringify(litIcicleOver(bot))}, idle ${agent.isIdle()}, the torch ${rawName(13, G, Z + 4)}, said ${JSON.stringify(said)}: ${bot.modes.behavior_log.trim().split('\n').slice(-3).join(' | ')}`);
        const outcome = { held, lit, told: { placed, at: rawName(13, G, Z + 4), said }, steppedOut: { off: round1(off()), log: bot.modes.behavior_log.trim().split('\n').slice(-2) } };
        await after();
        assert.match(outcome.steppedOut.log.join(' '), /A lit icicle is hanging over me/, JSON.stringify(outcome));
        assert.equal(lit.root, 'icicle', `the piece against the roof stays: ${JSON.stringify(outcome)}`);
        assert.equal(placed, true, `the torch asked for is placed: ${JSON.stringify(outcome)}`);
        assert.match(said, new RegExp(`Placed torch at \\(13, ${G}, ${Z + 4}\\)\\. Its light reaches a hanging icicle \\(at 15, ${G + 3}, ${Z + 4}\\): a lit icicle breaks off and falls`), said);
        return outcome;
    });

    await step('after all of that, the bot issued no command of its own', () => {
        stage.sentNoCommand(bot);
    });

    const failed = results.filter(result => result.status === 'failed');
    console.log(JSON.stringify({ status: failed.length ? 'failed' : 'passed', steps: results.length, failed: failed.map(result => result.name) }));
    if (failed.length) process.exitCode = 1;
} catch (error) {
    console.error(error);
    console.log(JSON.stringify({ status: 'failed', error: error.message, passedSteps: results.length }));
    process.exitCode = 1;
} finally {
    running = false;
    bot?.quit();
    await stage.stop();
    process.exit(process.exitCode ?? 0);
}
