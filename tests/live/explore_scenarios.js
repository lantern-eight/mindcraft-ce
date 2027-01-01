// SPDX-License-Identifier: CC0-1.0
// Live checks of exploring against a real server (no model calls, free to run).
//   node tests/live/explore_scenarios.js [--edition=java|bedrock] [--port=55940] [--only=<part of a scene's name>] [--repeat=10]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
// The unit tests run the exploring loop on a pretend world. These run !explore and !exploreFor as the model
// calls them, under strict fair play with world memory, on the flat ground of a fresh world: real legs, the
// real pathfinder planned by fair legs, the real look round. Each scene has a strip of the world of its own,
// built while the bot is elsewhere, so that it can't have seen it:
//
//   1. Told a direction, the bot walks that way; told "on", it carries on the same way.
//   2. A stone wall across the way, out of sight at the start: the bot goes round it, and digs none of it.
//   3. A lake across the way: the bot walks round it rather than swimming across.
//   4. Sand behind the bot as it sets out: exploring for sand finds it and stops.
//   5. Sand the bot remembers, farther than a search looks: it says where, and doesn't set out.
//   6. A lake the bot saw from its shore earlier: exploring that way, it turns aside before reaching it.
//   7. A tunnel that bends, under a stone roof: the bot follows the passage it sees, and digs none of it.
//   8. Killed on its way east: told "on", the bot takes another way, and going east again it is told of the death.
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor } from './stage.js';
import { failedStep, repeated } from '../helpers/step_repeat.js';
import { fairPlaySettings, LIVE_VIEW } from '../helpers/live_view.js';
import { recorderOf, storeOf } from '../../src/agent/memory/handle.js';
import { tempDir } from '../helpers/temp_dir.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const port = Number(arg('port') || 55940);
const only = arg('only');
const NAME = 'Wayfarer';
const results = [];
const step = async (name, fn) => {
    if (only && !name.includes(only)) return;
    const started = Date.now();
    const details = await repeated(fn).catch(error => failedStep(name, error));
    const result = { name, status: 'passed', durationMs: Date.now() - started, ...(details || {}) };
    results.push(result);
    console.log(JSON.stringify(result));
};

const stage = await openStage({ port });
let bot;
try {
    setSettings({ ...rootSettings, ...stage.settings,
        ...fairPlaySettings(), world_memory: true, explore: true });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
    const { MemoryBank } = await import('../../src/agent/memory_bank.js');
    const { exploreCommands } = await import('../../src/agent/explore/commands.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    const cmd = stage.cmd;

    // The parts of a CE agent that skills and fair play use, without a model behind them.
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [], memory_bank: new MemoryBank(),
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
    const handle = fairPlayAsAtStart(agent, { memoryDir: tempDir('explore-live-') });
    assert.ok(storeOf(agent), 'world memory is on');
    const [exploreCommand, exploreForCommand] = exploreCommands({ memoryOf: () => agent.worldMemory });

    const rawName = (x, y, z) => bot.blockAt(new Vec3(x, y, z))?.name; // the test may peek at the truth
    const settled = async () => { await delay(400); await waitFor(() => !recorderOf(agent).busy, 20000, () => 'the look-around never finished'); await delay(300); };

    /** Runs a command as the model would, with a deadline, and notes where the bot went and how long it swam. */
    const run = async (command, args, { deadlineMs = 150000 } = {}) => {
        const start = bot.entity.position.clone();
        let maxX = -Infinity, swimMs = 0, longestSwimMs = 0, swimStart = null, last = Date.now();
        const wet = [];
        const onMove = () => {
            const now = Date.now();
            const p = bot.entity.position;
            if (/water/.test(rawName(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)) ?? '')) {
                swimMs += now - last;
                swimStart ??= now;
                longestSwimMs = Math.max(longestSwimMs, now - swimStart);
                wet.push({ x: p.x, z: p.z });
            } else swimStart = null;
            last = now;
            maxX = Math.max(maxX, p.x);
        };
        bot.on('move', onMove);
        let timer;
        const deadline = new Promise(resolve => { timer = setTimeout(() => { agent.requestInterrupt(); resolve({ status: 'deadline', text: 'deadline' }); }, deadlineMs); });
        const started = Date.now();
        const result = await Promise.race([command.perform.structured(agent, ...args), deadline]);
        clearTimeout(timer);
        bot.off('move', onMove);
        const end = bot.entity.position;
        const trip = { outcome: result.status, text: result.text, seconds: Number(((Date.now() - started) / 1000).toFixed(1)),
            dx: Math.round(end.x - start.x), dz: Math.round(end.z - start.z), maxX: Math.round(maxX), swimSeconds: Number((swimMs / 1000).toFixed(1)),
            longestSwimSeconds: Number((longestSwimMs / 1000).toFixed(1)),
            endsWet: /water/.test(rawName(Math.floor(end.x), Math.floor(end.y), Math.floor(end.z)) ?? '') };
        Object.defineProperty(trip, 'wet', { value: wet }); // where it swam, for the lake scene; too long to print
        return trip;
    };

    // The flat world's ground: the bot stands on grass, with two blocks of dirt and then bedrock under it.
    await cmd(`tp ${NAME} 0.5 -60 0.5 -90 0`);
    await delay(2500);
    const G = Math.floor(bot.entity.position.y + 0.01);
    assert.equal(rawName(0, G - 1, 0), 'grass_block', `the bot stands on grass (feet at y ${G})`);

    /** Moves the bot to a scene's starting spot, facing the given yaw (-90 is east in commands), and waits for the chunks. */
    const placeAt = async (x, z, yaw = -90) => {
        bot.pathfinder.setGoal(null);
        bot.clearControlStates();
        await cmd(`tp ${NAME} ${x + 0.5} ${G} ${z + 0.5} ${yaw} 0`);
        await delay(2500);
    };
    /** Builds a scene while the bot is far away, keeping the chunks loaded so the console can build there. */
    const build = async (x0, z0, x1, z1, commands) => {
        await stage.keepLoaded(x0, z0, x1, z1);
        for (const command of commands) await cmd(command);
        await stage.clearEntities();
        await stage.letGo();
    };

    // ---- 1. A heading kept from one call to the next ----
    await step('1: told east the bot walks east, and told "on" it carries on east', async () => {
        await placeAt(0, 0, 0); // facing south: the way it is told, not the way it faces, is the way it goes
        await settled();
        const first = await run(exploreCommand, ['east', 48]);
        assert.equal(first.outcome, 'ok', first.text);
        assert.ok(first.dx >= 40 && Math.abs(first.dz) <= 12, JSON.stringify(first));
        const second = await run(exploreCommand, ['on', 48]);
        assert.equal(second.outcome, 'ok', second.text);
        assert.ok(second.dx >= 40 && Math.abs(second.dz) <= 12, `still east: ${JSON.stringify(second)}`);
        assert.match(second.text, /heading east/);
        return { first, second };
    });

    // ---- 2. A wall across the way ----
    await step('2: a stone wall across the way is gone round, and none of it is dug', async () => {
        const Z = 300, X = 24;
        await build(X - 2, Z - 14, X + 2, Z + 14, [`fill ${X} ${G} ${Z - 10} ${X} ${G + 3} ${Z + 10} stone`]);
        await placeAt(0, Z);
        await settled();
        const trip = await run(exploreCommand, ['east', 64]);
        let wall = 0;
        for (let z = Z - 10; z <= Z + 10; z++) for (let y = G; y <= G + 3; y++) if (rawName(X, y, z) === 'stone') wall++;
        assert.equal(wall, 21 * 4, 'the wall is whole');
        assert.ok(trip.dx > X + 6, `got past the wall: ${JSON.stringify(trip)}`);
        assert.ok(['ok', 'blocked'].includes(trip.outcome), trip.text);
        return trip;
    });

    // ---- 3. A lake across the way ----
    await step('3: a lake across the way is walked round, not swum across', async () => {
        const Z = 600, X = 20;
        await build(X, Z - 50, X + 120, Z + 50, [
            `fill ${X} ${G - 3} ${Z - 50} ${X + 60} ${G - 1} ${Z + 50} water`,
            `fill ${X + 61} ${G - 3} ${Z - 50} ${X + 120} ${G - 1} ${Z + 50} water`,
        ]);
        await placeAt(0, Z);
        await settled();
        const trip = await run(exploreCommand, ['east', 96]);
        // Beyond what it plans over (24 blocks), the lake is ground the bot hasn't seen, so a stretch may wade in
        // before turning back. What must not happen: swimming on and on, out of reach of the shore, or ending the
        // walk in the water. Either it went round an end of the lake (fifty blocks to either side) or it turned
        // back saying so.
        const { wet } = trip, shown = { ...trip };
        const fromShore = Math.max(0, ...wet.map(p => Math.min(p.x - X, X + 120 - p.x, p.z - (Z - 50), Z + 50 - p.z)));
        shown.farthestFromShore = Math.round(fromShore);
        assert.ok(trip.longestSwimSeconds <= 7, `it swam on for ${trip.longestSwimSeconds} s: ${JSON.stringify(shown)}`);
        assert.ok(fromShore <= 14, `it swam ${Math.round(fromShore)} blocks out from the shore: ${JSON.stringify(shown)}`);
        assert.ok(!trip.endsWet, `it ended the walk in the water: ${JSON.stringify(shown)}`);
        const round = trip.dx > X + 20 && Math.abs(trip.dz) >= 50;
        assert.ok(round || /water to the/.test(trip.text), `round the lake or turned from it: ${JSON.stringify(shown)}`);
        return shown;
    });

    // ---- 4. Exploring for sand ----
    const SAND = { x: 60, z: 900 };
    await step('4: exploring for sand, it finds the sand and stops there', async () => {
        await build(SAND.x - 2, SAND.z - 2, SAND.x + 2, SAND.z + 2, [`setblock ${SAND.x} ${G - 1} ${SAND.z} sand`]);
        await placeAt(0, SAND.z, 90); // facing west: the sand is behind it
        await settled();
        const trip = await run(exploreForCommand, ['sand', 'east', 160]);
        assert.equal(trip.outcome, 'ok', trip.text);
        // Through a player's screen the sand is behind the bot, and it has to explore to see it. Seeing all
        // around it may be in view from the start, and then the bot says so without setting out; one block
        // flush with flat ground that far off may also not be, and then it is found on the way.
        const found = new RegExp(`^Found sand .* at ${SAND.x}, ${G - 1}, ${SAND.z}, after exploring`);
        if (LIVE_VIEW === 'narrow') assert.match(trip.text, found);
        else assert.ok(found.test(trip.text) || new RegExp(`^sand is .* at ${SAND.x}, ${G - 1}, ${SAND.z}\\. No need to explore`).test(trip.text), trip.text);
        assert.ok(trip.dx < SAND.x + 24, `stopped instead of walking on: ${JSON.stringify(trip)}`);
        // Through a player's screen, the sand was out of sight at the start: it is something the walk came across.
        if (LIVE_VIEW === 'narrow') assert.match(trip.text, /Came across: (.*, )?sand\b/);
        return trip;
    });

    // ---- 5. Sand it remembers ----
    await step('5: sand it remembers farther off than a search looks is said, and it doesn\'t set out', async () => {
        await placeAt(SAND.x - 110, SAND.z);
        await settled();
        const trip = await run(exploreForCommand, ['sand', 'west', 200]);
        assert.equal(trip.outcome, 'ok', trip.text);
        assert.match(trip.text, new RegExp(`^You remember sand 1\\d\\d blocks east, at ${SAND.x}, ${G - 1}, ${SAND.z}`));
        assert.ok(Math.abs(trip.dx) <= 1 && Math.abs(trip.dz) <= 1, 'it stayed where it was');
        return trip;
    });

    // ---- 6. A lake it remembers ----
    await step('6: a lake the bot saw earlier is turned from before it gets there, not waded into', async () => {
        const Z = 1200, X = 40;
        await build(X, Z - 12, X + 60, Z + 12, [`fill ${X} ${G - 3} ${Z - 12} ${X + 60} ${G - 1} ${Z + 12} water`]);
        await placeAt(X - 3, Z);    // on the shore, facing the lake: it sees the water and remembers it
        await settled();
        await placeAt(X - 34, Z);   // then away from it, out of sight of the water's edge
        await settled();
        const trip = await run(exploreCommand, ['east', 96]);
        assert.match(trip.text, /water to the east/, trip.text);
        assert.ok(trip.swimSeconds <= 1, `it waded in for ${trip.swimSeconds} s: ${JSON.stringify(trip)}`);
        return trip;
    });

    // ---- 7. A cave ----
    let caves = 0;
    await step('7: underground, the bot follows a tunnel that bends, and digs none of it', async () => {
        // Made more than once (--repeat=), each cave is in a strip of its own: the bot remembers the last one.
        const Z = 1500 + 100 * caves++;
        // A block of stone over the ground, with a tunnel three wide and two high carved through it: east 20,
        // north 30, then east again to its end.
        await build(-6, Z - 36, 70, Z + 4, [
            `fill -6 ${G} ${Z - 36} 70 ${G + 5} ${Z + 4} stone`,
            `fill -2 ${G} ${Z - 1} 21 ${G + 1} ${Z + 1} air`,
            `fill 19 ${G} ${Z - 31} 21 ${G + 1} ${Z} air`,
            `fill 19 ${G} ${Z - 31} 66 ${G + 1} ${Z - 29} air`,
        ]);
        await placeAt(0, Z);
        await settled();
        const trip = await run(exploreCommand, ['east', 96], { deadlineMs: 240000 });
        const holes = [];
        for (let x = -6; x <= 70; x += 4) for (let z = Z - 36; z <= Z + 4; z += 4) {
            // A chunk the bot has gone far from may be unloaded on its side (no block): not a hole.
            const name = rawName(x, G + 3, z);
            if (name !== undefined && name !== 'stone') holes.push(`${x},${z}:${name}`);
        }
        const tunnel = [];
        for (let x = -6; x <= 70; x++) for (let z = Z - 36; z <= Z + 4; z++) for (const y of [G, G + 1]) {
            const open = (x >= -2 && x <= 21 && z >= Z - 1 && z <= Z + 1) || (x >= 19 && x <= 21 && z >= Z - 31 && z <= Z)
                || (x >= 19 && x <= 66 && z >= Z - 31 && z <= Z - 29);
            const name = rawName(x, y, z);
            if (!open && name !== undefined && name !== 'stone') tunnel.push([x, y, z]);
        }
        assert.deepEqual(holes, [], 'the rock above is whole');
        assert.deepEqual(tunnel.slice(0, 5), [], 'nothing dug out of the rock beside the tunnel');
        // Said if it didn't: the last arm's floor as the world has it, from the bend on, and as the bot believes it.
        const lastArm = () => {
            const xs = [20, 22, 24, 26, 28, 30, 34, 40, 50, 60, 66];
            return JSON.stringify({ at: bot.entity.position.floored(), world: xs.map(x => rawName(x, G, Z - 30) ?? '?'), believed: xs.map(x => handle.perception.blockAt(new Vec3(x, G, Z - 30))?.name ?? '?') });
        };
        assert.ok(trip.dx >= 30 && trip.dz <= -25, `followed the tunnel round its bend: ${JSON.stringify(trip)}; the last arm: ${lastArm()}`);
        assert.ok(['ok', 'blocked'].includes(trip.outcome), trip.text);
        return trip;
    });

    // ---- 8. A death on the way ----
    await step('8: killed on its way east and told "on", the bot takes another way, and is told of the death when it goes east again', async () => {
        const { installExplore } = await import('../../src/agent/explore/install.js');
        const { installDeathRecovery } = await import('../../src/agent/death_recovery/install.js');
        const { getCommand } = await import('../../src/agent/commands/index.js');
        const config = { ...rootSettings, ...stage.settings, explore: true, death_recovery: true };
        installExplore(agent, { config });
        installDeathRecovery(agent, { config, dir: tempDir('explore-deaths-') });
        const explore = getCommand('!explore', agent);
        await placeAt(0, 0);
        // A death stops what the bot was doing, as it does in the agent (agent.js).
        bot.once('death', () => { agent.actions.stop().catch(error => console.error('Error stopping after death:', error)); });
        const back = new Promise(resolve => bot.once('death', () => bot.once('spawn', resolve)));
        const going = run(explore, ['east', 96]);
        await waitFor(() => bot.entity.position.x > 20, 30000, () => `at ${bot.entity.position}`);
        await cmd(`kill ${NAME}`);
        await Promise.all([back, going]);
        await delay(2500);
        const on = await run(explore, ['on', 32]);
        await placeAt(0, 0); // "on" may have gone north or south, from where the place is no longer to the east
        const east = await run(explore, ['east', 16]);
        const told = { on: on.text, east: east.text };
        assert.doesNotMatch(on.text, /heading east[;.]/, JSON.stringify(told));
        assert.match(east.text, /You died once that way in the last (minute|\d minutes), about \d+ blocks on\./, JSON.stringify(told));
        return told;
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
    process.exit(process.exitCode ?? 0); // the modules a step sets up keep timers of their own
}
