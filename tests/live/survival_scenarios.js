// SPDX-License-Identifier: CC0-1.0
// Live scenarios for staying alive in lava and water (no model calls, free to run).
//   node tests/live/survival_scenarios.js [--edition=java|bedrock] [--port=55945] [--only=<regex>]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker and the `bedrock` branch's libraries (stage.js).
//
// The bot runs under strict fair play with world memory and the threat reflexes, its reflexes ticking as an
// agent's do, and no model behind it. Each scene puts it somewhere a player can die without doing anything
// wrong, and checks that it gets out on its own:
//   - dropped into a lava pool cut into stone, with no water and no bucket: at its edge, in its middle, and two
//     deep. It must be out quickly, alive, and never step back in;
//   - at the bottom of a pool of water under a stone lid with one hole in a corner, idle: it must swim to the
//     hole before its air runs out, and keep its head in the air;
//   - the same under a lid of ice: it must break through;
//   - at the bottom of an open pond: it must come up and stay there, not wander off.
// The test peeks at raw world data to check; the bot never may.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Vec3 from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { fairPlaySettings, faceToward } from '../helpers/live_view.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const port = Number(arg('port') || 55945);
const NAME = 'Survivor';
const ONLY = arg('only');
const results = [];
// Every scene runs, and the failures are listed at the end: each one is its own question.
const step = async (name, fn) => {
    if (ONLY && !new RegExp(ONLY).test(name)) return null;
    const started = Date.now();
    let result;
    try {
        const details = await fn();
        result = { name, status: 'passed', durationMs: Date.now() - started, ...(details || {}) };
    } catch (error) {
        result = { name, status: 'failed', durationMs: Date.now() - started, error: error.message };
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
    const { installFairPlay } = await import('../../src/agent/fairplay/install.js');
    const { installThreatReflexes } = await import('../../src/agent/reflexes/install.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    const cmd = stage.cmd;
    const G = GROUND_Y;

    // The parts of a CE agent that skills, fair play and the reflexes use, without a model behind them.
    const messages = [];
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [],
        prompter: { profile: {}, getInitModes: () => defaultModes },
        self_prompter: { isActive: () => false, stopLoop: () => {} },
        openChat: () => {}, handleMessage: (role, text) => messages.push(text),
        clearBotLogs: () => { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt: () => {
            bot.interrupt_code = true; bot.stopDigging(); bot.pathfinder.setGoal(null); bot.clearControlStates(); bot.pvp?.stop();
        },
        isIdle: () => !agent.actions.executing,
    };
    agent.actions = new ActionManager(agent);
    initModes(agent);
    const fair = installFairPlay(agent, { memoryDir: mkdtempSync(path.join(tmpdir(), 'survival-memory-')) });
    assert.ok(fair, 'fair play installed');
    const reflexes = installThreatReflexes(agent, { ordersDir: mkdtempSync(path.join(tmpdir(), 'survival-orders-')) });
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

    /** Builds a scene in its own strip of the world, keeping it loaded while the console builds. */
    async function build(x0, z0, x1, z1, lines) {
        await stage.keepLoaded(x0, z0, x1, z1);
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
        let lowestAir = 20, headInAirAt = null, wentUnder = false;
        const story = [];
        while (Date.now() - dropped < seconds * 1000) {
            const air = bot.oxygenLevel;
            if (Number.isFinite(air)) lowestAir = Math.min(lowestAir, air);
            if (isWater(cellOf(1.62))) wentUnder = true;
            else if (wentUnder && /^(cave_)?air$/.test(cellOf(1.62) ?? '')) headInAirAt ??= Date.now();
            if (story.length < 120 && (Date.now() - dropped) % 1000 < 110) {
                const p = bot.entity.position;
                story.push(`${((Date.now() - dropped) / 1000).toFixed(1)} ${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)} ${cellOf(0.01)}/${cellOf(1.62)} air ${air} hp ${bot.health?.toFixed(1)} ground ${bot.entity.onGround} dig ${digging(bot)} ${agent.actions.currentActionLabel || 'idle'}`);
            }
            await delay(100);
        }
        const end = bot.entity.position;
        const outcome = {
            died: deaths > 0, lowestAir, endAir: bot.oxygenLevel, lost: round1(lost),
            firstBreathSeconds: headInAirAt === null ? null : round1((headInAirAt - dropped) / 1000),
            endHead: cellOf(1.62), endFrom: round1(Math.hypot(end.x - (sx + 0.5), end.z - (sz + 0.5))),
            said: bot.modes.behavior_log.trim().split('\n').slice(-4),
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
            if (lid === 'open') assert.ok(outcome.endFrom <= 2.5, `it wandered ${outcome.endFrom} blocks off: ${JSON.stringify(outcome)}`);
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
    await step('water 3: idle at the bottom of an open pond, the bot comes up and stays there', () =>
        waterScene({ z0: 220, lid: 'open' }));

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
}
