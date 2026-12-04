// SPDX-License-Identifier: CC0-1.0
// Walking past the blocks that hurt, slow or trap a player, on a real Bedrock Dedicated Server (no model calls,
// free to run).
//   BEDROCK_TEST_HOST=... BEDROCK_TEST_PORT=... BEDROCK_TEST_CONSOLE="..." node tests/live/bedrock_hazards.js [--only=<regex>]
// bedrock_fixture.js explains the variables; docs/bedrock.md shows a throwaway server to point them at.
// NEVER a world you care about: the scenes are built and torn down from the console.
//
// The Bedrock twin of hazard_scenarios.js: the same walks of 16 blocks across a platform with one hazard on
// the straight line, under Bedrock's names (a cobweb is `web`, the magma block `magma`, a berry bush's age is
// its `growth`). Each walk must get there with no health lost and no fall.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { bedrockTestServer, bedrockTestSettings, createReport, delay, freshStart } from './bedrock_fixture.js';
import { fairPlaySettings } from '../helpers/live_view.js';

const NAME = 'BedrockHazards';
const ONLY = process.argv.find(a => a.startsWith('--only='))?.split('=')[1];
// Every scene is tried, and a failure doesn't end the run: each hazard is its own question.
const { attempt, summary } = createReport();
const step = (name, fn) => (ONLY && !new RegExp(ONLY).test(name) ? Promise.resolve() : attempt(name, fn));
const server = bedrockTestServer();
if (!server.hasConsole) throw new Error('The scenes are built from the server console: set BEDROCK_TEST_CONSOLE');
const cmd = server.command;

let bot, origin;
const at = (dx, dy, dz) => origin.offset(dx, dy, dz);
const xyz = position => `${position.x} ${position.y} ${position.z}`;
const fill = (a, b, block) => cmd(`fill ${xyz(at(...a))} ${xyz(at(...b))} ${block}`);
// The middle of a cell, with the way to face: 0 is south, 90 west, 180 north, -90 east.
const tpTo = (cell, yaw = 0, settle = 1200) => cmd(`tp ${NAME} ${at(...cell).x + 0.5} ${at(...cell).y} ${at(...cell).z + 0.5} ${yaw} 0`, settle);

try {
    setSettings({ ...rootSettings, ...bedrockTestSettings(server), ...fairPlaySettings(), world_memory: true });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { installFairPlay } = await import('../../src/agent/fairplay/install.js');
    const skills = await import('../../src/agent/library/skills.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await Promise.race([once(bot, 'spawn'), delay(30000).then(() => { throw new Error('No spawn within 30 s'); })]);
    await delay(2500);
    await freshStart(server, [bot]); // the world as a script expects it, whatever the last run left
    // A platform high above the ground, straight above the bot, in chunks it already has.
    origin = bot.entity.position.floored().offset(0, 40, 0);
    await cmd('gamerule domobspawning false');
    await cmd('difficulty peaceful');
    await cmd('time set noon');

    // The parts of a Mindcraft agent that skills, reflexes and fair play use, without a model behind them.
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [],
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
    // What the bot remembers goes to a throwaway folder, never into this repository.
    const handle = installFairPlay(agent, { memoryDir: mkdtempSync(path.join(tmpdir(), 'bedrock-hazard-memory-')) });
    assert.ok(handle?.legs, 'routes are planned over what the bot has seen');

    // Health lost, from the server's word on it: peaceful heals it back, so each drop is counted as it comes.
    let lost = 0, lastHealth = bot.health;
    bot.on('health', () => { if (bot.health < lastHealth) lost += lastHealth - bot.health; lastHealth = bot.health; });

    // The arena: stone with a dirt top at the platform's level, open air above, 29 by 29. Start at x -8, goal
    // at x 8, on z 0; the hazard sits on the line between, from x -3 to 3 and z -2 to 2.
    const START = [-8, 1, 0], GOAL = [8, 1, 0];
    async function arena() {
        await fill([-14, -3, -14], [14, -1, 14], 'stone');
        await fill([-14, 0, -14], [14, 0, 14], 'dirt');
        await fill([-14, 1, -14], [14, 8, 14], 'air');
        await cmd(`clear ${NAME}`);
        await cmd(`effect ${NAME} instant_health 1 5`);
        await tpTo(START, -90, 1500);
    }

    /** Builds a scene, lets the bot see it, and walks it to the goal; what came of the walk. */
    async function walkAcross(build, { give = [], limitSeconds = 45 } = {}) {
        await arena();
        for (const [a, b, block] of build) await fill(a, b, block);
        for (const item of give) await cmd(`give ${NAME} ${item}`, 700);
        await delay(2500);
        lost = 0; lastHealth = bot.health;
        let lowest = bot.entity.position.y;
        const watch = setInterval(() => { lowest = Math.min(lowest, bot.entity.position.y); }, 100);
        const started = Date.now();
        const goal = at(...GOAL);
        const result = await agent.actions.runAction('test:walk', () => skills.goToPosition(bot, goal.x, goal.y, goal.z, 1), { timeout: Math.ceil(limitSeconds / 60) + 1 });
        clearInterval(watch);
        const seconds = Math.round((Date.now() - started) / 100) / 10;
        const p = bot.entity.position;
        const arrived = Math.hypot(p.x - (goal.x + 0.5), p.z - (goal.z + 0.5)) <= 2;
        return { arrived, seconds, lost: Math.round(lost * 10) / 10, fell: Math.round((at(...START).y - lowest) * 10) / 10, said: result.text?.trim().slice(0, 200), limitSeconds };
    }
    const unhurt = (walk, what) => {
        assert.ok(walk.arrived, `it didn't get there: ${walk.said}`);
        assert.ok(walk.seconds <= walk.limitSeconds, `it took ${walk.seconds} s`);
        assert.equal(walk.lost, 0, `${what} hurt it: ${walk.lost} health lost`);
        assert.ok(walk.fell < 1, `it fell ${walk.fell} blocks`);
        return walk;
    };
    const PATCH = [[-3, 1, -2], [3, 1, 2]];

    await step('sweet berry bushes on the way: the bot goes round them and is not pricked', async () =>
        unhurt(await walkAcross([[...PATCH, 'sweet_berry_bush ["growth"=3]']]), 'the bushes'));

    await step('cactus on the way: the bot goes round and is not pricked', async () => {
        // Cactus grows on sand and breaks with a block beside it, so it stands in single columns, a cell apart.
        const build = [[[-3, 0, -2], [3, 0, 2], 'sand']];
        for (let x = -3; x <= 3; x += 2) for (let z = -2; z <= 2; z += 2) build.push([[x, 1, z], [x, 2, z], 'cactus']);
        return unhurt(await walkAcross(build), 'the cactus');
    });

    await step('a magma floor on the way: the bot goes round it and is not burnt', async () =>
        unhurt(await walkAcross([[[-3, 0, -2], [3, 0, 2], 'magma']]), 'the magma'));

    await step('a lava pool on the way: the bot goes round it and is not burnt', async () =>
        unhurt(await walkAcross([[[-3, -1, -2], [3, 0, 2], 'lava']]), 'the lava'));

    await step('lit campfires on the way: the bot goes round them and is not burnt', async () =>
        unhurt(await walkAcross([[...PATCH, 'campfire']]), 'the campfires'));

    await step('cobwebs on the way, with a way round: the bot goes round them and is not held up', async () =>
        unhurt(await walkAcross([[[-1, 1, -2], [1, 2, 2], 'web']], { limitSeconds: 20 }), 'the cobwebs'));

    await step('a corridor full of cobweb, no way round, a sword at hand: the bot cuts its way through', async () =>
        unhurt(await walkAcross([[[-12, 1, -1], [12, 3, -1], 'stone'], [[-12, 1, 1], [12, 3, 1], 'stone'], [[-12, 3, 0], [12, 3, 0], 'stone'],
            [[-1, 1, 0], [1, 2, 0], 'web']], { give: ['iron_sword 1'], limitSeconds: 60 }), 'the cobwebs'));

    await step('a band of soul sand across the way, no way round: the bot wades through it', async () =>
        unhurt(await walkAcross([[[-14, 1, -3], [14, 3, -3], 'stone'], [[-14, 1, 3], [14, 3, 3], 'stone'], [[-3, 0, -2], [3, 0, 2], 'soul_sand']],
            { limitSeconds: 30 }), 'the soul sand'));

    await step('ice up to the goal with a pit just past it: the bot stops there instead of sliding in', async () =>
        unhurt(await walkAcross([[[-8, 0, -2], [8, 0, 2], 'packed_ice'], [[10, -3, -4], [13, 0, 4], 'air']]), 'the ice'));
} catch (error) {
    console.error(error);
    process.exitCode = 1;
} finally {
    try {
        if (origin) await fill([-14, -3, -14], [14, 8, 14], 'air');
    } catch (error) { console.error('Tear-down failed:', error.message); }
    bot?.quit();
    const result = summary();
    console.log(JSON.stringify(result));
    if (result.status !== 'passed') process.exitCode = 1;
    setTimeout(() => process.exit(), 1000).unref();
}
