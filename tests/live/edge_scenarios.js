// SPDX-License-Identifier: CC0-1.0
// Live checks that a bot at an edge stays on its block (no model calls, free to run).
//   node tests/live/edge_scenarios.js [--edition=java|bedrock] [--port=55936] [--only=3] [--guard=off] [--story]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
// A bot whose keys are let go slides on: from a sprint, a third of a block. At an edge it holds sneak, as a player
// stopping there does (src/agent/fairplay/holds.js), and lets go of it by itself. The scenes drive the bot's keys by
// hand, so that each one comes to the edge with the speed and on the last bit of the block that a slide off it needs,
// and the game's own physics and the server take it from there:
//
//   1. Sneaking against the edges of a single block, forward, back and to both sides, from many facings.
//   2. Every key let go at a sprint on the last bit of a one-block-wide strip.
//   3. The same after a jump down a step, landing on the last bit of the strip.
//   4. That landing with a jump up at an angle next, which waits for the bot to turn: it stays on, then jumps.
//   5. The edge beside a pool of lava one block deep, and over a spike.
//   6. A chest it faces clicked at the edge with a block in hand, which opens it; and a block built against the
//      chest, which places it.
//   7. After all of it the bot walks off along the strip: nothing it held is left held.
//   8. A walk at full sprint down a step onto a strip one block wide that crosses its way.
//   9. Keys pressed for a moment, any of them, over and over, on a ragged ledge with holes and walls: --seconds= says for how
//      long, --seed= which keys.
//
// Each is repeated, and every try must stay on. --guard=off takes the bot's own sneak away (the presses that no
// scene asked for), and scenes 2 to 5 must then fail: that they do shows the slide is a real one.
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import { createRequire } from 'node:module';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { onTick } from '../../src/utils/tick.js';
import { openStage, delay, waitFor } from './stage.js';
import { fairPlaySettings, faceExactly, LIVE_VIEW, LIVE_TURN } from '../helpers/live_view.js';
import { tempDir } from '../helpers/temp_dir.js';

const { PlayerState } = createRequire(import.meta.url)('prismarine-physics');
const option = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const port = Number(option('port') || 55936);
const only = option('only')?.split(',');
const GUARD_OFF = option('guard') === 'off';
const STORY = process.argv.includes('--story');
const NAME = 'Edgar';
const EAST = -Math.PI / 2, NORTH = 0;
const results = [];
const step = async (name, fn) => {
    if (only && !/^after all/.test(name) && !only.some(n => name.startsWith(`${n}:`))) return;
    const started = Date.now();
    let result;
    try {
        result = { name, status: 'passed', durationMs: 0, ...((await fn()) || {}) };
    } catch (error) {
        result = { name, status: 'failed', durationMs: 0, error: error.message };
    }
    result.durationMs = Date.now() - started;
    results.push(result);
    console.log(JSON.stringify(result));
};

const stage = await openStage({ port });
let bot;
try {
    setSettings({ ...rootSettings, ...stage.settings, ...fairPlaySettings(), narrate_behavior: false });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { installTickReflexes } = await import('../../src/agent/tick_reflexes/index.js');
    const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
    const { MemoryBank } = await import('../../src/agent/memory_bank.js');
    const skills = await import('../../src/agent/library/skills.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    const cmd = stage.cmd;

    // Under --guard=off a sneak only goes down when a scene asked for it. Put on before fair play wraps the keys, so
    // that fair play's own presses come through here.
    let sneakAsked = false;
    if (GUARD_OFF) {
        const press = bot.setControlState;
        bot.setControlState = (control, down) => press.call(bot, control, control === 'sneak' ? down && sneakAsked : down);
    }

    // The parts of a CE agent that skills and fair play use, without a model behind them.
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [], memory_bank: new MemoryBank(),
        prompter: { profile: {}, getInitModes: () => ({}) },
        self_prompter: { isActive: () => false, stopLoop: () => {} },
        openChat: () => {}, handleMessage: () => {},
        clearBotLogs: () => { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt: () => {
            bot.interrupt_code = true; bot.stopDigging(); bot.pathfinder.setGoal(null); bot.clearControlStates(); bot.pvp?.stop();
        },
        isIdle: () => !agent.actions.executing,
    };
    agent.actions = new ActionManager(agent);
    initModes(agent);
    installTickReflexes(agent); // on the physics tick, as a start sets them up before fair play
    const handle = fairPlayAsAtStart(agent, { memoryDir: tempDir('edge-memory-') });
    assert.ok(handle, 'fair play is on');
    console.log(JSON.stringify({ view: LIVE_VIEW, turn: LIVE_TURN, guard: GUARD_OFF ? 'off' : 'on' }));

    const act = (label, fn, minutes = 2) => agent.actions.runAction(label, fn, { timeout: minutes });
    const rawName = (x, y, z) => bot.blockAt(new Vec3(x, y, z))?.name; // the test may peek at the truth
    const count = name => bot.inventory.items().filter(item => item.name === name).reduce((sum, item) => sum + item.count, 0);
    const KEYS = ['forward', 'back', 'left', 'right', 'jump', 'sprint', 'sneak'];
    const pressed = () => KEYS.filter(key => bot.getControlState(key)).join('+') || 'none';
    const at = () => { const p = bot.entity.position; return `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`; };

    await cmd(`tp ${NAME} 0.5 -60 0.5 -90 0`);
    await delay(2500);
    const G = Math.floor(bot.entity.position.y + 0.01);
    assert.equal(rawName(0, G - 1, 0), 'grass_block', `the bot stands on grass (feet at y ${G})`);
    // Everything stands in the air, so that coming off it is a fall: the strip's blocks are at H, the feet over them.
    const H = G + 9, FEET = H + 1;

    const build = async (x0, z0, x1, z1, commands) => {
        await stage.keepLoaded(x0, z0, x1, z1);
        await cmd(`fill ${x0} ${G} ${z0} ${x1} ${H + 7} ${z1} air`);
        for (const command of commands) await cmd(command);
        await stage.clearEntities();
        await stage.letGo();
    };
    /** Puts the bot down unhurt, at the exact spot and with every key up. */
    const putDown = async (x, y, z, facing = '-90 0') => {
        bot.pathfinder.setGoal(null);
        bot.clearControlStates();
        await cmd(`tp ${NAME} ${x.toFixed(3)} ${y} ${z.toFixed(3)} ${facing}`, 50);
        await stage.giveEffect(NAME, 'instant_health', 1, 10);
        await waitFor(() => Math.hypot(bot.entity.position.x - x, bot.entity.position.y - y, bot.entity.position.z - z) < 0.3 && bot.entity.onGround,
            10000, () => `the bot is at ${at()}, not ${x}, ${y}, ${z}`);
        await delay(600);
    };
    /**
     * Runs `each` once a game tick until it answers something: after everything else has had the tick, or with
     * `first`, before it, where the pathfinder's own turn is.
     */
    const everyTick = (each, seconds = 6, { first = false } = {}) => new Promise((resolve, reject) => {
        const timer = setTimeout(() => done(resolve, null), seconds * 1000);
        const done = (settle, value) => { clearTimeout(timer); stop(); settle(value); };
        const round = () => {
            try { const answer = each(); if (answer !== undefined) done(resolve, answer); } catch (error) { done(reject, error); }
        };
        if (!first) bot.on('physicsTick', round);
        const stop = first ? onTick(bot, 'a walk of the scene', round, { phase: 'early' }) : () => bot.off('physicsTick', round);
    });

    // ---- Coming to an edge at a sprint ----
    // A strip runs east along z and ends at x `edge`, one block wide.

    // A body stands on the last block until its middle is this far past the edge.
    const REST = 0.3;
    /** Sprints east and lets go of every key on the last tick the block still holds the body up. */
    const sprintToEdge = async edge => {
        let before = bot.entity.position.x;
        bot.setControlState('forward', true);
        bot.setControlState('sprint', true);
        const letGo = await everyTick(() => {
            const x = bot.entity.position.x, moved = x - before;
            before = x;
            if (x + moved < edge + REST - 0.02) return undefined;
            bot.clearControlStates();
            return { x: Number((x - edge).toFixed(3)), speed: Number(bot.entity.velocity.x.toFixed(3)) };
        });
        assert.ok(letGo, `the bot never came to the edge (${at()})`);
        return letGo;
    };
    // Where a sprinting jump taken now comes down, by the game's physics.
    const landing = () => {
        const world = { getBlock: pos => bot.blockAt(pos, false) };
        const state = new PlayerState(bot, { forward: true, back: false, left: false, right: false, jump: true, sprint: true, sneak: false });
        for (let ticks = 0; ticks < 40; ticks++) {
            bot.physics.simulatePlayer(state, world);
            state.control.jump = false;
            state.jumpQueued = false;
            if (ticks > 2 && state.onGround) return state.pos;
        }
        return null;
    };
    /**
     * Sprints east along the higher part of the strip and jumps down the step, from where that lands the body on the
     * last bit of the strip, and lets go of every key as it lands. Null when no tick of the run was one to jump from.
     */
    const jumpToEdge = async edge => {
        let jumped = false;
        bot.setControlState('forward', true);
        bot.setControlState('sprint', true);
        const landed = await everyTick(() => {
            const entity = bot.entity;
            if (!jumped) {
                const down = entity.onGround ? landing() : null;
                if (down && down.y < FEET + 0.01 && down.x > edge + 0.05 && down.x < edge + 0.24) {
                    jumped = true;
                    bot.setControlState('jump', true);
                    return undefined;
                }
                return entity.position.x > edge - 3.9 ? false : undefined; // no tick of this run was the one
            }
            if (!entity.onGround) { bot.setControlState('jump', false); return undefined; }
            if (entity.position.y > FEET + 0.5) return undefined; // the tick the jump is taken
            bot.clearControlStates();
            return { x: Number((entity.position.x - edge).toFixed(3)), speed: Number(entity.velocity.x.toFixed(3)) };
        });
        bot.clearControlStates();
        // The bot sneaks as it comes down on so little, which takes up to a tenth of a block off the jump.
        return landed && landed.x > -0.08 && bot.entity.position.y > FEET - 0.1 ? landed : null;
    };
    /** Watches the bot for a second and a half after it let go: the lowest it got, and every key it held. */
    const watch = async () => {
        let lowest = Infinity;
        const story = [];
        for (let ticks = 0; ticks < 30; ticks++) {
            await everyTick(() => {
                lowest = Math.min(lowest, bot.entity.position.y);
                story.push(`${at()} v ${bot.entity.velocity.x.toFixed(3)} ${pressed()}`);
                return true;
            });
        }
        await delay(300); // a server that has it elsewhere says so
        lowest = Math.min(lowest, bot.entity.position.y);
        return { stayed: lowest > FEET - 0.05, lowest: Number(lowest.toFixed(2)), left: pressed(), story };
    };
    /** Runs a try a number of times over and fails, with the story of each, if any came off. */
    const tries = async (times, once) => {
        const outcomes = [];
        for (let n = 0; n < times; n++) {
            const outcome = await once(n);
            outcomes.push(outcome);
            if (STORY) console.log(JSON.stringify(outcome));
        }
        const off = outcomes.filter(o => !o.stayed);
        const short = ({ story, ...rest }) => rest;
        assert.equal(off.length, 0, `${off.length} of ${times} came off: ${JSON.stringify(outcomes.map(short))}\n  ${(off[0]?.story ?? []).slice(0, 30).join('\n  ')}`);
        const held = outcomes.filter(o => o.left && o.left !== 'none');
        assert.equal(held.length, 0, `nothing is left held: ${JSON.stringify(outcomes.map(short))}`);
        return { times, stayed: outcomes.length, at: outcomes.map(o => o.x) };
    };

    // ---- 1. Sneaking against an edge ----
    {
        const Z = 100;
        await build(-4, Z - 4, 8, Z + 4, [`setblock 2 ${H} ${Z} stone`]);
        await step('1: sneaking against every edge of a single block, whichever way it faces and walks: never off it', async () => {
            await putDown(2.5, FEET, Z + 0.5);
            sneakAsked = true;
            bot.setControlState('sneak', true);
            const falls = [];
            let pushes = 0;
            for (const yaw of [0, 0.4, 0.8, 1.6, 2.5, 3.1, -0.6, -1.6, -2.4]) {
                await faceExactly(bot, yaw);
                for (const key of ['forward', 'back', 'left', 'right']) {
                    pushes++;
                    bot.setControlState(key, true);
                    await delay(1100); // from one edge of the block to the other, and on against it
                    bot.setControlState(key, false);
                    if (bot.entity.position.y > FEET - 0.05) continue;
                    falls.push(`${key} at yaw ${yaw}: ${at()}`);
                    await putDown(2.5, FEET, Z + 0.5);
                    bot.setControlState('sneak', true);
                    await faceExactly(bot, yaw);
                }
            }
            bot.setControlState('sneak', false);
            sneakAsked = false;
            assert.deepEqual(falls, [], `${falls.length} of ${pushes} pushes took it off the block`);
            return { pushes };
        });
    }

    // ---- 2. A sprint that ends at an edge ----
    const Z2 = 200, EDGE = 12;
    await build(-4, Z2 - 6, 24, Z2 + 6, [`fill 0 ${H} ${Z2} ${EDGE - 1} ${H} ${Z2} stone`]);
    await step('2: every key let go at a sprint on the last bit of a strip: it stays on', async () =>
        tries(8, async n => {
            await putDown(2.5 + n * 0.07, FEET, Z2 + 0.5);
            await faceExactly(bot, EAST);
            return { ...await sprintToEdge(EDGE), ...await watch() };
        }));

    // ---- 3 and 4. A landing on the last bit of a strip ----
    // The strip is a block higher until four blocks from its end, about as far as a sprinting jump down a step goes. Beside its end, one up and one off to the
    // north, is a ledge to jump up onto.
    const Z3 = 300;
    await build(-4, Z3 - 8, 24, Z3 + 6, [
        `fill -2 ${H + 1} ${Z3} ${EDGE - 5} ${H + 1} ${Z3} stone`, `fill ${EDGE - 4} ${H} ${Z3} ${EDGE - 1} ${H} ${Z3} stone`,
        `fill ${EDGE - 3} ${H + 1} ${Z3 - 5} ${EDGE + 2} ${H + 1} ${Z3 - 2} stone`,
    ]);
    // A jump that would not come down on the last bit is not taken: the run starts again from a little further on.
    const landOnEdge = async n => {
        for (let start = 0; start < 6; start++) {
            await putDown(-0.5 + n * 0.09 + start * 0.05, FEET + 1, Z3 + 0.5);
            await faceExactly(bot, EAST);
            const landed = await jumpToEdge(EDGE);
            if (landed) return landed;
        }
        throw new Error('no run came down on the last bit of the strip');
    };
    await step('3: landing from a jump down a step on the last bit of a strip, every key let go: it stays on', async () =>
        tries(6, async n => ({ ...await landOnEdge(n), ...await watch() })));

    await step('4: the same landing with a jump up to the side next: it stays on while it turns, and makes the jump', async () =>
        tries(6, async n => {
            const landed = await landOnEdge(n);
            // Asked for as the pathfinder asks, every tick: a look the way the jump goes, and the keys. A Bedrock bot that
            // stands jumps with no push from its sprint, too short for this one, so there the jump is asked for once it moves.
            const setsOff = () => bot.registry.type === 'bedrock' && Math.hypot(bot.entity.velocity.x, bot.entity.velocity.z) < 0.01;
            const story = [];
            let lowest = Infinity, waited = 0;
            const jumped = await everyTick(() => {
                lowest = Math.min(lowest, bot.entity.position.y);
                story.push(`${at()} v ${bot.entity.velocity.x.toFixed(3)} ${pressed()}`);
                if (bot.entity.position.y < FEET - 0.05 || bot.entity.position.y > FEET + 0.2) return true;
                waited++;
                void bot.look(NORTH, 0);
                bot.setControlState('forward', true);
                bot.setControlState('sprint', true);
                bot.setControlState('jump', !setsOff());
                return undefined;
            }, 3, { first: true });
            const on = await everyTick(() => {
                story.push(`${at()} ${pressed()}`);
                void bot.look(NORTH, 0);
                bot.setControlState('forward', true);
                bot.setControlState('jump', false);
                if (bot.entity.position.y < FEET - 0.05) return false;
                return bot.entity.onGround && bot.entity.position.y > FEET + 0.9 ? true : undefined;
            }, 3, { first: true });
            bot.clearControlStates();
            await delay(300);
            return { ...landed, waited, stayed: jumped === true && on === true && lowest > FEET - 0.05, left: pressed(), story };
        }));

    // ---- 5. What hurts under the edge ----
    // The lava guard among the reflexes works on the bot's speed beside lava. It is off here: the hold is what is asked.
    const modeIsOn = bot.modes.isOn('self_preservation');
    bot.modes.setOn('self_preservation', false);
    {
        const Z = 400;
        await build(-4, Z - 4, 24, Z + 4, [
            `fill 0 ${H} ${Z} ${EDGE - 1} ${H} ${Z} stone`,
            `fill ${EDGE - 1} ${H - 1} ${Z - 3} ${EDGE + 5} ${H} ${Z + 3} stone`, `fill ${EDGE} ${H} ${Z - 2} ${EDGE + 4} ${H} ${Z + 2} lava`,
            `fill 0 ${H} ${Z} ${EDGE - 1} ${H} ${Z} stone`,
        ]);
        await step('5a: a sprint let go beside a pool of lava one block deep: it stays out', async () =>
            tries(5, async n => {
                await putDown(2.5 + n * 0.07, FEET, Z + 0.5);
                await faceExactly(bot, EAST);
                const letGo = await sprintToEdge(EDGE);
                const watched = await watch();
                return { ...letGo, ...watched, stayed: watched.stayed && !bot.entity.isInLava };
            }));
        const S = 500;
        await build(-4, S - 4, 24, S + 4, [
            `fill 0 ${H} ${S} ${EDGE - 1} ${H} ${S} stone`, `fill ${EDGE} ${H - 4} ${S - 1} ${EDGE + 2} ${H - 4} ${S + 1} stone`,
            ...[0, 1, 2].flatMap(dx => [-1, 0, 1].map(dz => `setblock ${EDGE + dx} ${H - 3} ${S + dz} ${stage.block('pointed_dripstone', { vertical_direction: 'up' })}`)),
        ]);
        await step('5b: a sprint let go over a floor of spikes three blocks down: it stays on', async () => {
            await putDown(2.5, FEET, S + 0.5);
            assert.equal(rawName(EDGE, H - 3, S), 'pointed_dripstone', 'the spikes stand');
            return await tries(5, async n => {
                await putDown(2.5 + n * 0.07, FEET, S + 0.5);
                await faceExactly(bot, EAST);
                return { ...await sprintToEdge(EDGE), ...await watch() };
            });
        });
    }
    bot.modes.setOn('self_preservation', modeIsOn);

    // ---- 6. Clicks at the edge ----
    {
        const Z = 600, CHEST = new Vec3(EDGE + 3, FEET, Z);
        await build(-4, Z - 4, 24, Z + 4, [
            `fill 0 ${H} ${Z} ${EDGE - 1} ${H} ${Z} stone`,
            `setblock ${CHEST.x} ${H} ${Z} stone`, `setblock ${CHEST.x} ${CHEST.y} ${Z} ${stage.block('chest', { facing: 'west' })}`,
        ]);
        await cmd(`clear ${NAME}`);
        await cmd(`give ${NAME} cobblestone 32`);
        await delay(500);
        await bot.equip(bot.inventory.items().find(item => item.name === 'cobblestone'), 'hand');
        // Facing the chest already, so that the click has no turn to wait out the slide in.
        const runUp = async n => {
            await putDown(2.5 + n * 0.07, FEET, Z + 0.5);
            await bot.lookAt(new Vec3(CHEST.x, CHEST.y + 0.5, Z + 0.5), true);
            await faceExactly(bot, EAST, -0.36);
            return await sprintToEdge(EDGE);
        };
        const beside = new Vec3(CHEST.x - 1, CHEST.y, Z);
        await step('6a: a chest clicked at the edge with a block in hand: it opens, and nothing is placed', async () =>
            tries(5, async n => {
                const had = count('cobblestone');
                const letGo = await runUp(n);
                let opened = null, error = null;
                try {
                    opened = await Promise.race([bot.openContainer(bot.blockAt(CHEST)), delay(4000).then(() => null)]);
                } catch (thrown) { error = thrown.message; }
                const window = Boolean(opened ?? bot.currentWindow);
                if (bot.currentWindow) await bot.closeWindow(bot.currentWindow);
                const placed = rawName(beside.x, beside.y, beside.z) !== 'air' || count('cobblestone') !== had;
                await cmd(`setblock ${beside.x} ${beside.y} ${beside.z} air`);
                const watched = await watch();
                return { ...letGo, ...watched, window, placed, error, stayed: watched.stayed && window && !placed };
            }));
        await step('6b: a block placed against the chest at the edge: it is placed, and the chest stays shut', async () =>
            tries(5, async n => {
                const letGo = await runUp(n);
                let windows = 0;
                const onOpen = () => { windows++; };
                bot.on('windowOpen', onOpen);
                const result = await act('test:place', () => skills.placeBlock(bot, 'cobblestone', beside.x, beside.y, beside.z, 'side'));
                await delay(300);
                bot.off('windowOpen', onOpen);
                if (bot.currentWindow) await bot.closeWindow(bot.currentWindow);
                const placed = rawName(beside.x, beside.y, beside.z) === 'cobblestone';
                await cmd(`setblock ${beside.x} ${beside.y} ${beside.z} air`);
                const watched = await watch();
                return { ...letGo, ...watched, placed, windows, said: placed ? undefined : (result?.message ?? '').trim().slice(-200),
                    stayed: watched.stayed && placed && windows === 0 };
            }));
    }

    // ---- 7. The walk goes on ----
    await step('7: after a stop at the edge it walks back along the strip at a walk\'s pace, not a sneak\'s', async () => {
        await putDown(2.5, FEET, Z2 + 0.5);
        await faceExactly(bot, EAST);
        await sprintToEdge(EDGE);
        await watch();
        const started = Date.now();
        await act('test:walk', () => skills.goToPosition(bot, 2, FEET, Z2, 0.5));
        const seconds = (Date.now() - started) / 1000;
        const p = bot.entity.position;
        assert.ok(Math.hypot(p.x - 2.5, p.z - (Z2 + 0.5)) < 1.5 && p.y > FEET - 0.05, `it is at ${at()}: ${bot.output}`);
        assert.ok(seconds < 6, `ten blocks took ${seconds.toFixed(1)} s`); // sneaking, nearly eight
        return { seconds: Number(seconds.toFixed(1)) };
    });

    // ---- 8. A sprint down a step onto a strip that crosses the way ----
    {
        const Z = 700;
        await build(-4, Z - 12, 24, Z + 6, [
            `fill -2 ${H + 1} ${Z} ${EDGE - 1} ${H + 1} ${Z} stone`, `fill ${EDGE} ${H} ${Z - 8} ${EDGE} ${H} ${Z} stone`,
        ]);
        await step('8: a walk at a sprint down a step onto a strip one block wide across its way: it lands on it and goes on', async () =>
            tries(6, async n => {
                await putDown(-0.5 + n * 0.11, FEET + 1, Z + 0.5);
                const story = [];
                let lowest = Infinity;
                const onTick = () => {
                    lowest = Math.min(lowest, bot.entity.position.y);
                    if (bot.entity.position.x > EDGE - 1.5) story.push(`${at()} v ${bot.entity.velocity.x.toFixed(3)} ${pressed()}`);
                };
                bot.on('physicsTick', onTick);
                await act('test:walk', () => skills.goToPosition(bot, EDGE, FEET, Z - 7, 0.5), 0.7);
                bot.off('physicsTick', onTick);
                const p = bot.entity.position;
                const arrived = Math.hypot(p.x - EDGE - 0.5, p.z - Z + 6.5) < 1.5;
                return { lowest: Number(lowest.toFixed(2)), arrived, x: Number(p.x.toFixed(2)), left: pressed(), stayed: arrived && lowest > FEET - 0.05, story };
            }));
    }

    // ---- 9. Any key, for a moment, at any rim ----
    {
        // # stands, W is a wall on it, . is a hole. From most of them a step off along a wall has ground right beside it.
        const Z = 800, LEDGE = [
            '.#.#.#.',
            '#W#W#W#',
            '.#.#.#.',
            '###.###',
            '.##W##.',
            '..###..',
        ];
        const cells = LEDGE.flatMap((row, dz) => [...row].map((cell, dx) => ({ cell, x: dx, z: Z + dz }))).filter(({ cell }) => cell !== '.');
        const spots = cells.filter(({ cell }) => cell === '#');
        await build(-4, Z - 4, 12, Z + 8, cells.flatMap(({ cell, x, z }) => [`setblock ${x} ${H} ${z} stone`, ...(cell === 'W' ? [`fill ${x} ${H + 1} ${z} ${x} ${H + 2} ${z} stone`] : [])]));
        await step('9: any key pressed for a moment, over and over, on a ragged ledge: it never comes off', async () => {
            let draw = Number(option('seed') ?? 1);
            const any = list => { draw = (draw * 48271) % 2147483647; return list[draw % list.length]; };
            const WAYS = [['forward', 'sprint'], ['forward'], ['forward', 'left', 'sprint'], ['forward', 'right', 'sprint'], ['left'], ['right'], ['back'], ['back', 'left']];
            const until = Date.now() + Number(option('seconds') ?? 60) * 1000, ticks = [], falls = [];
            let keys = [], left = 0, pulses = 0;
            const press = () => {
                if (left-- <= 0) {
                    keys = keys.length ? [] : any(WAYS);
                    left = any([1, 1, 2, 3, 5, 8]);
                    if (keys.length) pulses++;
                    if (keys.length && any([true, false])) void bot.look(any([0, 0.8, 1.6, 2.4, 3.1, -0.8, -1.6, -2.4]), 0);
                }
                for (const key of ['forward', 'back', 'left', 'right', 'sprint']) bot.setControlState(key, keys.includes(key));
            };
            while (Date.now() < until) {
                const from = any(spots);
                await putDown(from.x + 0.5, FEET, from.z + 0.5);
                keys = [];
                ticks.length = 0;
                const fell = await everyTick(() => {
                    ticks.push(`${bot.entity.position.x.toFixed(3)},${bot.entity.position.y.toFixed(2)},${(bot.entity.position.z - Z).toFixed(3)} v ${bot.entity.velocity.x.toFixed(3)},${bot.entity.velocity.z.toFixed(3)} yaw ${bot.entity.yaw.toFixed(2)} ${pressed()}`);
                    if (bot.entity.position.y < FEET - 0.05) return true;
                    press();
                    return undefined;
                }, 10, { first: true });
                if (fell) falls.push(ticks.slice(-25));
            }
            bot.clearControlStates();
            assert.equal(falls.length, 0, `${falls.length} falls in ${pulses} presses\n  ${falls.slice(0, 4).map(fall => fall.join('\n  ')).join('\n\n  ')}`);
            return { pulses };
        });
    }

    await step('after all of that, the bot issued no command of its own', () => {
        stage.sentNoCommand(bot);
    });

    const failed = results.filter(r => r.status === 'failed').map(r => r.name);
    console.log(JSON.stringify({ status: failed.length ? 'failed' : 'passed', steps: results.length, failed, view: LIVE_VIEW, turn: LIVE_TURN }));
    if (failed.length) process.exitCode = 1;
} catch (error) {
    console.error(error);
    console.log(JSON.stringify({ status: 'failed', error: error.message, passedSteps: results.length, view: LIVE_VIEW, turn: LIVE_TURN }));
    process.exitCode = 1;
} finally {
    bot?.quit();
    await stage.stop();
}
