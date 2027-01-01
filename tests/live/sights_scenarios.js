// SPDX-License-Identifier: CC0-1.0
// Live checks of what the bot says it came across, against a real server (no model calls, free to run).
//   node tests/live/sights_scenarios.js [--edition=java|bedrock] [--port=55941] [--only=<part of a scene's name>] [--repeat=10]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
// The unit tests group made-up cells. Here the bot walks past things as it does in play, under strict fair play, and what
// its models would be told is read at every few blocks, as they read it under a tool's result. Each thing is to be told
// of once however long the bot is at it: no note at each step through a village, along a lake, in a cave or down a vein.
// Each scene stands in a strip of the flat world of its own, built while the bot is elsewhere:
//
//   1. A village street: it is told of as a village, once, and no house of it by itself.
//   2. A hill with a big cave in it, seen from outside and then walked through: the way in, the ore in its walls and the
//      lava on its floor, once each.
//   3. The shore of a lava lake.
//   4. A vein the bot digs along.
//   5. More kinds at once than are told at a time: the rarest first, and the rest by name.
//   6. A chest and a cave seen for the first time in a look round the model asked for: the answer names them, so the model that
//      reads it is not told of them again, and the other one is. (Through a player's screen; all around there is no such command.)
import assert from 'node:assert/strict';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, EDITION } from './stage.js';
import { failedStep, repeated } from '../helpers/step_repeat.js';
import { fairPlaySettings, lookRound } from '../helpers/live_view.js';
import { recorderOf, storeOf } from '../../src/agent/memory/handle.js';
import { tempDir } from '../helpers/temp_dir.js';
import { handling } from '../helpers/turn.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const port = Number(arg('port') || 55941), only = arg('only'), NAME = 'Beholder', results = [];
const step = async (name, fn) => {
    if (only && !name.includes(only)) return;
    const started = Date.now();
    const details = await repeated(fn).catch(error => failedStep(name, error));
    const result = { name, status: 'passed', durationMs: Date.now() - started, ...(details || {}) };
    results.push(result);
    console.log(JSON.stringify(result));
};
const SPAWNER = EDITION === 'bedrock' ? 'mob_spawner' : 'spawner';

const stage = await openStage({ port });
let bot;
try {
    setSettings({ ...rootSettings, ...stage.settings, ...fairPlaySettings(), world_memory: true });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
    const { MemoryBank } = await import('../../src/agent/memory_bank.js');
    const skills = await import('../../src/agent/library/skills.js');
    const { newsFor } = await import('../../src/agent/turn/news.js');
    const { getCommand } = await import('../../src/agent/commands/index.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    const cmd = stage.cmd;
    await stage.noSpawning();
    await stage.freezeDay();

    // The parts of a CE agent that skills and fair play use, without a model behind them.
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [], memory_bank: new MemoryBank(),
        prompter: { profile: {}, getInitModes: () => ({}) },
        openChat: () => {}, handleMessage: handling(() => {}),
        clearBotLogs: () => { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt: () => {
            bot.interrupt_code = true; bot.stopDigging(); bot.pathfinder.setGoal(null); bot.clearControlStates(); bot.pvp?.stop();
        },
        isIdle: () => !agent.actions.executing,
    };
    agent.actions = new ActionManager(agent);
    initModes(agent);
    fairPlayAsAtStart(agent, { memoryDir: tempDir('sights-live-') });
    assert.ok(storeOf(agent), 'world memory is on');
    const settled = async () => { await delay(400); await waitFor(() => !recorderOf(agent).busy, 20000, () => 'the look-around never finished'); await delay(300); };

    // The flat world's ground: the bot stands on grass, with two blocks of dirt and then bedrock under it.
    await cmd(`tp ${NAME} 0.5 -60 0.5 -90 0`);
    await delay(2500);
    const G = Math.floor(bot.entity.position.y + 0.01);
    const placeAt = async (x, z, yaw = -90) => {
        bot.pathfinder.setGoal(null);
        bot.clearControlStates();
        await cmd(`tp ${NAME} ${x + 0.5} ${G} ${z + 0.5} ${yaw} 0`);
        await delay(2500);
        await settled();
    };
    /** Builds a scene while the bot is far away. `place` is called with the land loaded. */
    const build = async (x0, z0, x1, z1, place) => {
        await stage.keepLoaded(x0, z0, x1, z1);
        await place();
        await stage.letGo();
    };
    const fill = (x0, y0, z0, x1, y1, z1, block) => cmd(`fill ${x0} ${y0} ${z0} ${x1} ${y1} ${z1} ${block}`);

    /** Walks from spot to spot, and reads at each what a model would be told under the result of that. */
    const walkAndRead = async spots => {
        const told = newsFor(agent, 'task');
        for (const [x, z] of spots) {
            await agent.actions.runAction('action:goToPosition', () => skills.goToPosition(bot, x + 0.5, G, z + 0.5, 2));
            await lookRound(bot, settled);
            told.push(...newsFor(agent, 'task'));
        }
        const p = bot.entity.position, [x, z] = spots.at(-1);
        assert.ok(Math.hypot(p.x - x, p.z - z) < 6, `it walked all the way: at ${p}, not ${x}, ${z}`);
        // Some of it waits a few seconds, for what belongs to it to come into view.
        await delay(9000);
        return [...told, ...newsFor(agent, 'task')];
    };
    /** What !lookAround answers, and what is told under it; or null for a bot that sees all around, which has no such command. */
    const lookAround = async () => {
        const command = getCommand('!lookAround', agent);
        if (!command) return null;
        const said = String(await command.perform(agent));
        return { said, under: newsFor(agent, 'task', said) };
    };
    const about = (told, pattern) => told.filter(line => pattern.test(line));
    const once = (told, pattern) => assert.equal(about(told, pattern).length, 1, `${pattern} once: ${JSON.stringify(told)}`);
    const steps = (from, to, z, by = 10) => Array.from({ length: Math.ceil((to - from) / by) + 1 }, (_, i) => [Math.min(from + i * by, to), z]);
    let strips = 0;
    /** Where the next scene's strip lies: each time it is played, one of its own, as the bot remembers the last. */
    const strip = () => 300 + 200 * strips++;

    await step('1: a village is told of as one, once', async () => {
        const Z = strip();
        await build(20, Z - 14, 130, Z + 14, async () => {
            for (const [i, x] of [26, 44, 62, 80, 98, 116].entries()) {
                const side = i % 2 ? 1 : -1, z = Z + side * 6, front = z - side * 2;
                await fill(x - 2, G, z - 2, x + 2, G + 3, z + 2, 'oak_planks');
                await fill(x - 1, G, z - 1, x + 1, G + 2, z + 1, 'air');
                await fill(x, G, front, x, G + 1, front, 'air');
                await stage.door(x, G, front);
                await stage.bed(x - 1, G, z);
                await cmd(`setblock ${x + 1} ${G} ${z + side} ${['composter', 'barrel', 'smoker'][i % 3]}`);
                await cmd(`setblock ${x + 2} ${G} ${front - side} ${['lectern', 'loom', 'chest'][i % 3]}`);
            }
            await cmd(`setblock 71 ${G} ${Z} bell`);
            for (const x of [66, 76]) {
                await fill(x - 1, G, Z + 9, x + 1, G, Z + 11, 'oak_fence');
                await cmd(`setblock ${x} ${G} ${Z + 10} air`);
                await stage.summonVillager(x, G, Z + 10, { job: 'mason' });
            }
        });
        await placeAt(0, Z);
        const told = await walkAndRead(steps(6, 130, Z + 1, 12));
        once(told, /a village at/);
        // From the first house alone it may not be a village yet.
        assert.ok(told.length <= 2, JSON.stringify(told));
        const looked = await lookAround();
        if (looked) assert.match(looked.said, /\nStanding there: a village at \d+, -?\d+, \d+, \d+ blocks [a-z-]+\.(\n|$)/);
        return { told, looked };
    });

    await step('2: a big cave: its way in, its ore and its lava, once each', async () => {
        const Z = strip();
        await build(20, Z - 17, 86, Z + 17, async () => {
            await fill(20, G - 1, Z - 16, 84, G + 13, Z + 16, 'stone');
            await fill(20, G, Z - 1, 36, G + 2, Z + 1, 'air');
            await fill(36, G, Z - 11, 80, G + 7, Z + 11, 'air');
            for (const x of [40, 50, 60, 70, 78]) await fill(x, G + 1, Z - 12, x + 1, G + 2, Z - 12, 'coal_ore');
            await fill(58, G, Z + 12, 60, G + 1, Z + 12, 'iron_ore');
            await fill(72, G - 1, Z + 4, 77, G - 1, Z + 8, 'lava');
        });
        await placeAt(4, Z);
        await lookRound(bot, settled);
        const outside = newsFor(agent, 'task');
        once(outside, /You came across a cave opening at (1\d|2\d), /);
        const inside = await walkAndRead([...steps(14, 70, Z, 8), [70, Z - 6], [56, Z + 6], [44, Z - 4], [60, Z]]);
        for (const pattern of [/coal_ore/, /iron_ore at/, /a lava lake/]) once(inside, pattern);
        assert.equal(inside.length, 3, JSON.stringify(inside));
        const { openings } = storeOf(agent).places.toJSON();
        assert.equal(openings.filter(({ z }) => Math.abs(z - Z) < 40).length, 1, JSON.stringify(openings));
        return { outside, inside };
    });

    await step('3: a lava lake walked along is told of once', async () => {
        const Z = strip();
        await build(10, Z - 24, 90, Z + 4, () => fill(14, G - 1, Z - 20, 84, G - 1, Z - 5, 'lava'));
        await placeAt(0, Z);
        const told = await walkAndRead(steps(8, 92, Z + 1, 8));
        once(told, /You came across (a lava lake, \d+ blocks of it seen,|lava) at/);
        assert.equal(told.length, 1, JSON.stringify(told));
        return { told };
    });

    await step('4: a vein is told of once, however long the bot digs along it', async () => {
        const Z = strip();
        await build(8, Z - 6, 50, Z + 6, async () => {
            await fill(10, G, Z - 5, 46, G + 5, Z + 5, 'stone');
            await fill(13, G, Z - 2, 42, G + 2, Z + 2, 'iron_ore');
        });
        await cmd(`give ${NAME} diamond_pickaxe 1`);
        await placeAt(7, Z);
        const told = newsFor(agent, 'task');
        for (let x = 10; x <= 24; x++) {
            await agent.actions.runAction('action:dig', async () => {
                for (const y of [G + 1, G]) await skills.breakBlockAt(bot, x, y, Z);
                await skills.goToPosition(bot, x + 0.5, G, Z + 0.5, 1);
            });
            await settled();
            told.push(...newsFor(agent, 'task'));
        }
        await delay(2500);
        told.push(...newsFor(agent, 'task'));
        assert.ok(bot.entity.position.x > 20, `it dug its way in: ${bot.entity.position}`);
        once(told, /\biron_ore at/);
        assert.equal(told.length, 1, JSON.stringify(told));
        return { told };
    });

    await step('5: with more in view than is told at a time the rarest come first, to each that reads', async () => {
        const Z = strip(), ROW = [SPAWNER, 'diamond_ore', 'crying_obsidian', 'redstone_ore', 'chest', 'obsidian', 'coal_ore', 'pumpkin', 'bee_nest'];
        await build(10, Z - 12, 20, Z + 12, async () => { for (const [i, block] of ROW.entries()) await cmd(`setblock 14 ${G} ${Z - 8 + 2 * i} ${block}`); });
        newsFor(agent, 'brain');
        await placeAt(4, Z);
        await lookRound(bot, settled);
        await delay(8500);
        const [told, toBrain] = ['task', 'brain'].map(reader => newsFor(agent, reader));
        assert.equal(told.length, 6, JSON.stringify(told));
        assert.match(told.slice(0, 2).join(' '), /a monster spawner/);
        assert.match(told.slice(0, 2).join(' '), /diamond_ore/);
        assert.match(told[2], /chest at/);
        assert.match(told.at(-1), /^You came across more, and !recall has where: /);
        for (const name of ['coal_ore', 'pumpkin']) assert.match(told.at(-1), new RegExp(`\\b${name}\\b`));
        assert.deepEqual(toBrain, told);
        assert.deepEqual([newsFor(agent, 'task'), newsFor(agent, 'brain')], [[], []], 'and it is told once');
        return { told };
    });

    await step('6: what a look round answers is told once to who reads it, and to the other as any sight', async () => {
        const Z = strip();
        await build(-20, Z - 17, 64, Z + 17, async () => {
            await cmd(`setblock -10 ${G} ${Z} chest`);
            await fill(20, G - 1, Z - 16, 62, G + 13, Z + 16, 'stone');
            await fill(20, G, Z - 1, 50, G + 2, Z + 1, 'air');
        });
        newsFor(agent, 'task');
        newsFor(agent, 'brain');
        await placeAt(4, Z);
        const first = await lookAround();
        if (!first) return { skipped: 'the bot sees all around' };
        const CHEST = /\nStanding there: 1 chest 1\d blocks west\./, CAVE = /\nCave openings: at [12]\d, -?\d+, \d+, [12]\d blocks (north-|south-)?east\.(\n|$)/;
        for (const pattern of [CHEST, CAVE]) assert.match(first.said, pattern);
        await delay(9000);
        assert.deepEqual([first.under, newsFor(agent, 'task')].flat(), [], 'the answer has told of both');
        const toBrain = newsFor(agent, 'brain');
        for (const pattern of [/You came across chest at/, /You came across a cave opening at/]) once(toBrain, pattern);
        const again = await lookAround();
        for (const pattern of [CHEST, CAVE]) assert.match(again.said, pattern, 'they still stand there');
        assert.deepEqual(again.under, []);
        return { ...first, toBrain };
    });

    await step('after all of that, the bot issued no command of its own', () => {
        stage.sentNoCommand(bot);
    });

    console.log(JSON.stringify({ status: 'passed', steps: results.length }));
} catch (error) {
    console.error(error);
    console.log(JSON.stringify({ status: 'failed', error: error.message, passedSteps: results.length }));
    process.exitCode = 1;
} finally {
    bot?.quit();
    await stage.stop();
    process.exit(process.exitCode ?? 0);
}
