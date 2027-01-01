// SPDX-License-Identifier: CC0-1.0
// Live scenarios for walking past the blocks of the natural world that hurt, slow or trap a player (no model
// calls, free to run).
//   node tests/live/hazard_scenarios.js [--edition=java|bedrock] [--port=55927] [--only=<regex>]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
// Each scene is a walk of 16 blocks across a stone arena with one hazard on the straight line between start
// and goal, as a player meets them on a trip: sweet berry bushes in a taiga, cactus in a desert, magma on a
// ravine floor, a lava pool, campfires, cobwebs in a mineshaft, soul sand, and ice that carries a walker on
// past where it means to stop. Where there is a way round, a player takes it and is never hurt; where there
// isn't (a corridor full of cobweb, a band of soul sand), they get through. The bot walks with fair play on,
// as in the head-to-head, and each scene checks that it got there, how long it took, that it lost no health,
// and that it never fell.
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { tempDir } from '../helpers/temp_dir.js';

const port = Number(process.argv.find(a => a.startsWith('--port='))?.split('=')[1] || 55927);
const NAME = 'Hazards';
const results = [];
const ONLY = process.argv.find(a => a.startsWith('--only='))?.split('=')[1];
const step = async (name, fn) => {
    if (ONLY && !new RegExp(ONLY).test(name)) return;
    const started = Date.now();
    try {
        const details = await fn();
        const result = { name, status: 'passed', durationMs: Date.now() - started, ...(details || {}) };
        results.push(result);
        console.log(JSON.stringify(result));
    } catch (error) {
        // Every scene runs, and the failures are listed at the end: each hazard is its own question.
        const result = { name, status: 'failed', durationMs: Date.now() - started, error: error.message };
        results.push(result);
        console.log(JSON.stringify(result));
    }
};

const stage = await openStage({ port });
let bot;
try {
    setSettings({ ...rootSettings, ...stage.settings, ...fairPlaySettings(), world_memory: true });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
    const { fairLegsOf } = await import('../../src/agent/legs/points.js');
    const skills = await import('../../src/agent/library/skills.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    const cmd = stage.cmd;
    const block = stage.block;

    // The parts of a CE agent that skills, reflexes and fair play use, without a model behind them.
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [],
        prompter: { profile: {}, getInitModes: () => ({}) },
        openChat: () => {}, handleMessage: () => {},
        clearBotLogs: () => { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt: () => {
            bot.interrupt_code = true; bot.stopDigging(); bot.pathfinder.setGoal(null); bot.clearControlStates(); bot.pvp?.stop();
        },
        isIdle: () => !agent.actions.executing,
    };
    agent.actions = new ActionManager(agent);
    initModes(agent);
    // The reflexes on the physics tick, as a start sets them up before fair play.
    (await import('../../src/agent/tick_reflexes/index.js')).installTickReflexes(agent);
    const handle = fairPlayAsAtStart(agent, { memoryDir: tempDir('hazard-memory-') });
    assert.ok(handle, 'fair play installed');
    await stage.freezeDay();
    await waitFor(() => handle.wiring && handle.wiring.status !== 'skipped', 12000, () => `the wiring check said: ${handle.wiring?.reason}`);

    // Health lost, from the server's word on it: peaceful heals it back, so each drop is counted as it comes.
    let lost = 0, lastHealth = bot.health;
    bot.on('health', () => { if (bot.health < lastHealth) lost += lastHealth - bot.health; lastHealth = bot.health; });

    // The arena: stone with a grass top at y 69, open air above, 25 by 25. Start at x -8, goal at x 8, on z 0;
    // the hazard sits on the line between, from x -3 to 3 and z -2 to 2, with open ground round it.
    const START = [-8, 70, 0], GOAL = [8, 70, 0];
    // Down on the flat world's ground under the arena first, so the server has the arena's chunks to build in.
    await cmd(`tp ${NAME} ${START[0] + 0.5} ${GROUND_Y} ${START[2] + 0.5} -90 0`);
    await delay(2500);
    async function arena() {
        await cmd('fill -14 56 -14 14 68 14 stone');
        await cmd('fill -14 69 -14 14 69 14 grass_block');
        await cmd('fill -14 70 -14 14 90 14 air');
        await cmd(`clear ${NAME}`);
        await stage.giveEffect(NAME, 'instant_health', 1, 5);
        await cmd(`tp ${NAME} ${START[0] + 0.5} ${START[1]} ${START[2] + 0.5} -90 0`);
    }

    /** Builds a scene, lets the bot see it, and walks it to the goal; what came of the walk. */
    async function walkAcross(build, { give = [], limitSeconds = 45, ready = async () => {} } = {}) {
        await arena();
        for (const line of build) await cmd(line);
        for (const item of give) await cmd(`give ${NAME} ${item}`);
        await ready();
        await delay(2500);
        lost = 0; lastHealth = bot.health;
        let lowest = bot.entity.position.y;
        const watch = setInterval(() => { lowest = Math.min(lowest, bot.entity.position.y); }, 100);
        const started = Date.now();
        // What the walk planned, for a failure to tell: each route the pathfinder settled on, and each time it began again.
        const story = [];
        const tell = line => { if (story.length < 120) story.push(`${((Date.now() - started) / 1000).toFixed(1)} ${line}`); };
        const cell = node => `${Math.floor(node.x)},${Math.floor(node.y)},${Math.floor(node.z)}`;
        const onPath = r => tell(`${r.status} cost ${r.cost.toFixed(1)} in ${Math.round(r.time)} ms, ${r.path.length} steps${r.path.length ? ` ${cell(r.path[0])} to ${cell(r.path[r.path.length - 1])}` : ''}, at ${cell(bot.entity.position)}, goal ${bot.pathfinder.goal ? `${bot.pathfinder.goal.x},${bot.pathfinder.goal.z}` : 'none'}, dead ends ${JSON.stringify(fairLegsOf(bot)?.deadEnds() ?? [])}`);
        const onReset = why => tell(`reset ${why}`);
        // And the ticks before it was hurt: where it was, how fast, and the keys it held.
        const ticks = [];
        const onTick = () => {
            const { position: p, velocity: v, yaw } = bot.entity, keys = Object.keys(bot.controlState).filter(key => bot.controlState[key]);
            ticks.push(`${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)} v ${v.x.toFixed(2)},${v.z.toFixed(2)} yaw ${yaw.toFixed(2)} ${keys.join('+')}`);
            if (ticks.length > 30) ticks.shift();
        };
        const onHealth = () => { if (lost) for (const line of ticks.splice(0)) tell(line); };
        bot.on('path_update', onPath); bot.on('path_reset', onReset); bot.on('physicsTick', onTick); bot.on('health', onHealth);
        const result = await agent.actions.runAction('test:walk', () => skills.goToPosition(bot, GOAL[0], GOAL[1], GOAL[2], 1), { timeout: Math.ceil(limitSeconds / 60) + 1 });
        bot.off('path_update', onPath); bot.off('path_reset', onReset); bot.off('physicsTick', onTick); bot.off('health', onHealth);
        clearInterval(watch);
        const seconds = Math.round((Date.now() - started) / 100) / 10;
        const at = bot.entity.position;
        const arrived = Math.hypot(at.x - (GOAL[0] + 0.5), at.z - (GOAL[2] + 0.5)) <= 2;
        return { arrived, seconds, lost: Math.round(lost * 10) / 10, fell: Math.round((START[1] - lowest) * 10) / 10, said: result.text?.trim().slice(0, 600), limitSeconds, story };
    }
    const unhurt = ({ story, ...walk }, what) => {
        try {
            assert.ok(walk.arrived, `it didn't get there: ${walk.said}`);
            assert.ok(walk.seconds <= walk.limitSeconds, `it took ${walk.seconds} s: ${walk.said}`);
            assert.equal(walk.lost, 0, `${what} hurt it: ${walk.lost} health lost: ${walk.said}`);
            assert.ok(walk.fell < 1, `it fell ${walk.fell} blocks: ${walk.said}`);
        } catch (error) {
            console.log(`the walk's routes:\n  ${story.join('\n  ')}`);
            throw error;
        }
        return walk;
    };

    await step('sweet berry bushes on the way: the bot goes round them and is not pricked', async () =>
        unhurt(await walkAcross([`fill -3 70 -2 3 70 2 ${block('sweet_berry_bush', { age: 3 })}`]), 'the bushes'));

    await step('cactus on the way: the bot goes round and is not pricked', async () => {
        // Cactus grows on sand and breaks with a block beside it, so it stands in single columns, a cell apart.
        const build = ['fill -3 69 -2 3 69 2 sand'];
        for (let x = -3; x <= 3; x += 2) for (let z = -2; z <= 2; z += 2) build.push(`fill ${x} 70 ${z} ${x} 71 ${z} cactus`);
        return unhurt(await walkAcross(build), 'the cactus');
    });

    await step('a magma floor on the way: the bot goes round it and is not burnt', async () =>
        unhurt(await walkAcross([`fill -3 69 -2 3 69 2 ${block('magma_block')}`]), 'the magma'));

    await step('a lava pool on the way: the bot goes round it and is not burnt', async () =>
        unhurt(await walkAcross(['fill -3 68 -2 3 69 2 lava']), 'the lava'));

    // A trench beside the way, a block deep, with lava springing at both ends of it and running along it. On Bedrock
    // lava that a command sets down lies still until a block beside it changes, so the stone between the two ends is
    // taken away last.
    const FLOW = ['setblock -3 69 1 lava', 'setblock 3 69 1 lava', 'fill -2 69 1 2 69 1 air'];
    const flowing = () => waitFor(() => [-2, -1, 0, 1, 2].every(x => /lava/.test(bot.blockAt(new Vec3(x, 69, 1))?.name ?? '')), 15000, () => 'the scene: the lava runs along the trench');
    await step('lava running beside the way: the bot walks past it and is not burnt', async () =>
        unhurt(await walkAcross(FLOW, { ready: flowing }), 'the lava'));

    // The walking keys held a little toward the lava, as a walk that drifts: the lava guard keeps the bot beside it.
    await step('a bot carried toward running lava by its own steps is kept out of it', async () => {
        await arena();
        for (const line of FLOW) await cmd(line);
        await flowing();
        await cmd(`tp ${NAME} -3.5 70 0.3 -78 0`);
        await delay(1500);
        lost = 0; lastHealth = bot.health; bot.lava_guarded = 0;
        const track = [];
        const watch = () => { const p = bot.entity.position; track.push(`${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`); };
        bot.on('physicsTick', watch);
        await agent.actions.runAction('test:drift', async () => {
            bot.setControlState('forward', true);
            await delay(1500);
            bot.setControlState('forward', false);
        });
        await delay(1000);
        bot.off('physicsTick', watch);
        const seen = `at ${bot.entity.position}, ${lost} health lost; ${track.join(' ')}`;
        assert.ok(bot.lava_guarded, `the scene: it never came near the lava: ${seen}`);
        assert.equal(lost, 0, seen);
        assert.ok(bot.entity.position.y > 69.9, seen);
        return { ended: bot.entity.position.toString() };
    });

    await step('lit campfires on the way: the bot goes round them and is not burnt', async () =>
        unhurt(await walkAcross([`fill -3 70 -2 3 70 2 ${block('campfire', { lit: true })}`]), 'the campfires'));

    await step('cobwebs on the way, with a way round: the bot goes round them and is not held up', async () =>
        unhurt(await walkAcross([`fill -1 70 -2 1 71 2 ${block('cobweb')}`], { limitSeconds: 20 }), 'the cobwebs'));

    await step('a corridor full of cobweb, no way round, a sword at hand: the bot cuts its way through', async () =>
        unhurt(await walkAcross(['fill -12 70 -1 12 72 -1 stone', 'fill -12 70 1 12 72 1 stone', 'fill -12 72 0 12 72 0 stone', `fill -1 70 0 1 71 0 ${block('cobweb')}`],
            { give: ['iron_sword 1'], limitSeconds: 60 }), 'the cobwebs'));

    await step('a band of soul sand across the way, no way round: the bot wades through it', async () =>
        unhurt(await walkAcross(['fill -14 70 -3 14 72 -3 stone', 'fill -14 70 3 14 72 3 stone', 'fill -3 69 -2 3 69 2 soul_sand'], { limitSeconds: 30 }), 'the soul sand'));

    await step('ice up to the goal with a pit just past it: the bot stops there instead of sliding in', async () =>
        unhurt(await walkAcross(['fill -8 69 -2 8 69 2 packed_ice', 'fill 10 66 -4 13 69 4 air']), 'the ice'));

    const failed = results.filter(result => result.status === 'failed');
    console.log(JSON.stringify({ status: failed.length ? 'failed' : 'passed', steps: results.length, failed: failed.map(result => result.name) }));
    if (failed.length) process.exitCode = 1;
} catch (error) {
    console.error(error);
    console.log(JSON.stringify({ status: 'failed', error: error.message, passedSteps: results.length }));
    process.exitCode = 1;
} finally {
    bot?.quit();
    await stage.stop();
    process.exit(process.exitCode ?? 0);
}
