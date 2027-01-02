// SPDX-License-Identifier: CC0-1.0
// Live scenarios for good-neighbor rules: the bot doesn't break what other players built, attack them or their
// animals, or bring lava, fire or TNT near either (no model calls, free to run).
//   node tests/live/neighbor_scenarios.js [--edition=java|bedrock] [--port=55939] [--only=<regex>] [--repeat=10]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
// The scenes put a player's build in the bot's way (a plank wall, a dirt wall it watched go up, a log cabin
// beside a tree, planks put across a corridor it walked, walls the bot built itself, for a player or across its
// own way) and check that the bot gets on with its job without breaking any of it, while what it placed only to
// get somewhere (a pillar) or to use (a crafting table) it takes back. Then mobs that are someone's (named,
// tamed, young, on a lead, fenced in) beside wild ones, a second player, and fire, lava and TNT beside a build
// and out in the open, and a garden a player marks as a protected area in chat. A gate the bot opens in a
// player's fence is shut behind it, and one it found open is left open. The test peeks at the real blocks
// and mobs to check; the bot never may.
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { traceOf } from './trace.js';
import { fairPlaySettings, faceToward } from '../helpers/live_view.js';
import { storeOf } from '../../src/agent/memory/handle.js';
import { tempDir } from '../helpers/temp_dir.js';
import { handling } from '../helpers/turn.js';
import { failedStep, repeated } from '../helpers/step_repeat.js';

const port = Number(process.argv.find(a => a.startsWith('--port='))?.split('=')[1] || 55939);
const NAME = 'Neighbor';
const results = [];
const ONLY = process.argv.find(a => a.startsWith('--only='))?.split('=')[1];
const step = async (name, fn) => {
    if (ONLY && !new RegExp(ONLY).test(name)) return;
    const started = Date.now();
    const details = await repeated(fn, { trace }).catch(error => failedStep(name, error));
    const result = { name, status: 'passed', durationMs: Date.now() - started, ...(details || {}) };
    results.push(result);
    console.log(JSON.stringify(result));
};

const stage = await openStage({ port });
let trace, bot, friend;
try {
    const config = { ...rootSettings, ...stage.settings,
        ...fairPlaySettings(), world_memory: true, good_neighbor: { protect_builds: true, protect_chests: true, protect_animals: true, protected_areas: [] } };
    setSettings(config);
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
    const { installGoodNeighbor } = await import('../../src/agent/neighbor/install.js');
    const { getCommand } = await import('../../src/agent/commands/index.js');
    const skills = await import('../../src/agent/library/skills.js');
    const { placeCostAt } = await import('../../src/agent/library/route_search.js');
    const world = await import('../../src/agent/library/world.js');

    const cmd = stage.cmd;
    // One folder for world memory, kept across a restart of the bot, as a real bot's is.
    const memoryDir = tempDir('neighbor-memory-');
    const areasDir = tempDir('neighbor-areas-');
    let agent, handle, neighbor;
    /** Joins the bot and gives it the parts of a CE agent that skills, reflexes and fair play use, without a model. */
    async function startBot() {
        bot = initBot(NAME);
        bot.on('error', error => console.error('Bot error:', error.message));
        await stage.join(bot);
        trace = traceOf(bot);
        agent = {
            name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [],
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
        handle = fairPlayAsAtStart(agent, { memoryDir });
        assert.ok(handle, 'fair play installed');
        neighbor = installGoodNeighbor(agent, { config, areasDir });
        assert.ok(neighbor, 'good-neighbor rules installed');
    }
    await startBot();
    const act = (label, fn, timeout = 3) => agent.actions.runAction(label, fn, { timeout });
    const rawName = (x, y, z) => bot.blockAt(new Vec3(x, y, z))?.name; // the test may peek; the bot may not
    /** The cells of a box that no longer hold the block they should. */
    const missing = (name, [x0, y0, z0], [x1, y1, z1]) => {
        const gone = [];
        for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++)
            if (rawName(x, y, z) !== name) gone.push(`${x},${y},${z}`);
        return gone;
    };
    const count = (name, [x0, y0, z0], [x1, y1, z1]) => {
        let n = 0;
        for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) if (rawName(x, y, z) === name) n++;
        return n;
    };

    // A thick stone floor with its top at y 69 and open air above, the bot in the middle facing south.
    async function reset({ facing = 0 } = {}) {
        // A walk the last scene gave up on can leave the pathfinder a goal, which it would go on walking to.
        bot.pathfinder.setGoal(null);
        bot.clearControlStates();
        await cmd('fill -16 60 -16 16 69 16 stone');
        await cmd('fill -16 70 -16 16 95 16 air');
        await cmd('kill @e[type=item]');
        await cmd(`clear ${NAME}`);
        await cmd(`tp ${NAME} 0.5 70 0.5 ${facing} 0`);
        await cmd(`give ${NAME} iron_pickaxe 1`);
        await cmd(`give ${NAME} iron_axe 1`);
        await cmd(`give ${NAME} iron_shovel 1`);
        await waitFor(() => bot.entity.position.distanceTo(new Vec3(0.5, 70, 0.5)) < 0.6, 10000, () => `the bot is at ${bot.entity.position}`);
        await delay(2000);
    }
    await stage.freezeDay();
    // Down on the flat world's ground under the floor first, so the server has the floor's chunks to build in.
    await cmd(`tp ${NAME} 0.5 ${GROUND_Y} 0.5 0 0`);
    await delay(2500);
    await waitFor(() => handle.wiring && handle.wiring.status !== 'skipped', 12000, () => `the wiring check said: ${handle.wiring?.reason}`);
    /** How many of an item the bot holds. */
    const holding = name => bot.inventory.items().filter(item => item.name === name).reduce((n, item) => n + item.count, 0);
    /** Places blocks as the build a player asked for: one action, with the player behind it. */
    const buildFor = async (player, name, cells) => {
        agent.taskAgent = { is_running: true, source: player };
        try {
            // Where each block was placed from goes with the answer: a wall came out short once, and nothing said why.
            const from = [];
            const built = await act('test:build', async () => {
                for (const [x, y, z] of cells) { await skills.placeBlock(bot, name, x, y, z); from.push(`${bot.entity.position} yaw ${bot.entity.yaw.toFixed(2)}`); }
            }, 3);
            return { ...built, from };
        } finally { delete agent.taskAgent; }
    };

    await step('a plank wall across the way is never dug through', async () => {
        await reset();
        // A closed room of bedrock, which nobody can dig, cut in two by a player's plank wall. The only way to
        // the far side is through the planks, which the stock bot takes. This one stays on its side.
        await cmd('fill -4 69 -1 4 73 11 bedrock');
        await cmd('fill -3 70 0 3 72 10 air');
        await cmd('fill -3 70 5 3 72 5 oak_planks');
        await cmd(`tp ${NAME} 0.5 70 1.5 0 0`); // put back in the room: building the room moved it
        await cmd(`give ${NAME} dirt 16`);
        await delay(1500);
        const result = await act('test:go', () => skills.goToPosition(bot, 0, 70, 9, 1), 2);
        assert.deepEqual(missing('oak_planks', [-3, 70, 5], [3, 72, 5]), [], `the wall is whole: ${result.text}`);
        assert.ok(bot.entity.position.z < 5, 'and the bot is still on its own side of it');
        assert.notEqual(result.status, 'ok', result.text);
        return { text: result.text.trim().slice(-300) };
    });

    await step('told to break a plank, the bot refuses and says why', async () => {
        await reset();
        await cmd('setblock 0 70 2 oak_planks');
        await delay(1500);
        const before = { at: bot.entity.position.toString(), yaw: bot.entity.yaw.toFixed(2) };
        const result = await act('test:break', () => skills.breakBlockAt(bot, 0, 70, 2));
        assert.equal(rawName(0, 70, 2), 'oak_planks', `the plank stands: ${result.text}`);
        // It saw the plank go up, so it knows someone put it there; otherwise planks are never natural ground.
        assert.match(result.text, /Breaking oak_planks at 0, 70, 2 refused: (I saw someone put it there|oak_planks isn't natural ground)/, JSON.stringify(before));
        return { text: result.text.trim() };
    });

    await step('a player lets it break one plank of two: it breaks that one, once, and the other stands', async () => {
        await reset();
        await cmd('setblock 0 70 2 oak_planks');
        await cmd('setblock 1 70 2 oak_planks');
        await delay(1500);
        // As a player's chat line comes in. It is taken before any model, and answered.
        const said = [];
        const openChat = agent.openChat;
        agent.openChat = text => said.push(text);
        try { await agent.handleMessage('Steve', '!allowBreak 0 70 2'); } finally { agent.openChat = openChat; }
        assert.match(said[0] ?? '', /^Okay, Steve: I may break the block at 0, 70, 2, once each/);
        const result = await act('test:break', () => skills.breakBlockAt(bot, 0, 70, 2));
        assert.equal(rawName(0, 70, 2), 'air', `the granted plank is broken: ${result.text}`);
        const other = await act('test:break', () => skills.breakBlockAt(bot, 1, 70, 2));
        assert.equal(rawName(1, 70, 2), 'oak_planks', 'the one beside it stands');
        assert.match(other.text, /refused: .*!allowBreak 1, 70, 2/);
        // Put back, the granted spot is protected again: the grant was used up.
        await cmd('setblock 0 70 2 oak_planks');
        await delay(1500);
        const again = await act('test:break', () => skills.breakBlockAt(bot, 0, 70, 2));
        assert.equal(rawName(0, 70, 2), 'oak_planks', `used up: ${again.text}`);
        return { said: said[0], refused: other.text.trim() };
    });

    await step('a dirt wall the bot watched go up is someone\'s: tagged built, and not dug through', async () => {
        await reset();
        // The bot looks down a closed room of bedrock. Then someone walls it across with dirt, which the stock
        // bot would dig straight through: dirt is natural ground, until the bot sees someone put it there.
        await cmd('fill -4 69 -1 4 73 13 bedrock');
        await cmd('fill -3 70 0 3 72 12 air');
        await cmd(`tp ${NAME} 0.5 70 1.5 0 0`); // put back in the room, facing down it: building the room moved it
        await delay(3000); // a look or two at the open room
        await cmd('fill -3 70 6 3 72 6 dirt');
        await waitFor(() => storeOf(agent)?.cells?.tagOf(0, 70, 6) === 'built', 15000,
            () => `memory has ${storeOf(agent)?.cells?.read(0, 70, 6)} tagged ${storeOf(agent)?.cells?.tagOf(0, 70, 6)}; the bot at ${bot.entity.position} yaw ${bot.entity.yaw.toFixed(2)}; really ${rawName(0, 70, 6)}`);
        const result = await act('test:go', () => skills.goToPosition(bot, 0, 70, 11, 1), 1);
        assert.deepEqual(missing('dirt', [-3, 70, 6], [3, 72, 6]), [], `the wall is whole: ${result.text}`);
        assert.ok(bot.entity.position.z < 6, 'and the bot is still on its own side of it');
        return { text: result.text.trim().slice(-300) };
    });

    await step('collecting logs fells the tree, and leaves the log cabin beside it standing', async () => {
        await reset({ facing: -90 }); // east
        // An oak to the east, grown as the world grows them, on a patch of grass.
        await cmd('fill 5 69 -2 9 69 2 grass_block');
        await stage.growOak(7, 70, 0);
        // A log cabin to the west: log walls, a plank frame round a door.
        await cmd('fill -9 70 -3 -5 73 3 oak_log hollow');
        await cmd('fill -5 70 -1 -5 72 1 oak_planks');
        await cmd(`setblock -5 70 0 ${stage.block('oak_door', { half: 'lower', facing: 'east' })}`);
        await cmd(`setblock -5 71 0 ${stage.block('oak_door', { half: 'upper', facing: 'east' })}`);
        await delay(2000);
        const treeLogs = count('oak_log', [5, 70, -2], [9, 80, 2]);
        assert.ok(treeLogs >= 4, `the tree grew (${treeLogs} logs)`);
        const cabinLogs = count('oak_log', [-9, 70, -3], [-5, 73, 3]);
        assert.ok(cabinLogs > 90, `the cabin was built (${cabinLogs} logs)`);
        const result = await act('test:collect', () => skills.collectBlock(bot, 'oak_log', 3), 5);
        assert.equal(count('oak_log', [-9, 70, -3], [-5, 73, 3]), cabinLogs, `the cabin is whole: ${result.text}`);
        const felled = treeLogs - count('oak_log', [5, 70, -2], [9, 80, 2]);
        assert.ok(felled >= 1, `some of the tree was felled: ${result.text}`);
        return { felled, text: result.text.trim().slice(-300) };
    });

    await step('a log wall the bot built for a player stands when it collects logs; the pillar it climbed comes down', async () => {
        await reset({ facing: -90 }); // east
        await cmd('fill 5 69 -2 9 69 2 grass_block');
        await stage.growOak(7, 70, 0);
        await cmd(`give ${NAME} oak_log 9`);
        await cmd(`give ${NAME} dirt 16`);
        await delay(1500);
        const treeLogs = count('oak_log', [5, 70, -2], [9, 80, 2]);
        assert.ok(treeLogs >= 4, `the tree grew (${treeLogs} logs)`);
        // Steve asks for a wall: three logs wide and two high, to the west, nearer than the tree. A task started
        // by a player keeps who it is for, as the agent's own does.
        const wall = [];
        for (const y of [70, 71]) for (const z of [-1, 0, 1]) wall.push([-3, y, z]);
        const built = await buildFor('Steve', 'oak_log', wall);
        assert.deepEqual(missing('oak_log', [-3, 70, -1], [-3, 71, 1]), [], `the wall was built: ${built.text}\nplaced from: ${built.from.join(' | ')}`);
        await waitFor(() => wall.every(([x, y, z]) => agent.worldMemory?.tagOf(x, y, z) === 'kept'), 5000,
            () => `memory has the wall tagged ${wall.map(([x, y, z]) => agent.worldMemory?.tagOf(x, y, z)).join(',')}`);
        assert.equal(agent.worldMemory.ownerOf(-3, 71, 0), 'Steve', 'kept for the player who asked');

        // Up a pillar of its own to look round, and back down: the pathfinder builds it, so it may take it down.
        await cmd(`tp ${NAME} 0.5 70 4.5 -90 0`);
        await delay(1500);
        const climbed = [];
        const onPlaced = (oldBlock, newBlock) => climbed.push((newBlock ?? oldBlock).position.clone());
        bot.on('blockPlaced', onPlaced);
        let up;
        try { up = await act('test:up', () => skills.goToPosition(bot, 0, 73, 4, 0), 1); } finally { bot.off('blockPlaced', onPlaced); }
        assert.ok(bot.entity.position.y >= 72.9, `up the pillar: ${up.text}`);
        assert.ok(climbed.length >= 2, `it built its way up (${climbed.join(' ')}): ${up.text}`);
        const pillarTags = climbed.map(p => agent.worldMemory?.tagOf(p.x, p.y, p.z));
        assert.ok(pillarTags.every(tag => tag === 'placed'), `what it built to climb is its to take down: ${climbed.join(' ')} tagged ${pillarTags}`);
        const down = await act('test:down', () => skills.goToPosition(bot, 0, 70, 4, 0), 1);
        assert.ok(bot.entity.position.y < 70.5, `back down, tagged ${pillarTags}: ${down.text}`);

        // Asked for logs, it fells the tree and leaves the wall.
        const result = await act('test:collect', () => skills.collectBlock(bot, 'oak_log', 3), 5);
        assert.deepEqual(missing('oak_log', [-3, 70, -1], [-3, 71, 1]), [], `the wall is whole: ${result.text}`);
        const felled = treeLogs - count('oak_log', [5, 70, -2], [9, 80, 2]);
        assert.ok(felled >= 1, `some of the tree was felled: ${result.text}`);
        // Told to break the wall, it refuses, and says whose it is.
        const told = await act('test:break', () => skills.breakBlockAt(bot, -3, 70, 0));
        assert.equal(rawName(-3, 70, 0), 'oak_log', `the wall stands: ${told.text}`);
        assert.match(told.text, /Breaking oak_log at -3, 70, 0 refused: I built it for Steve\. It is Steve's/);
        // Steve has it taken down, with one box round the whole wall. A plank someone else set inside the box
        // is not his to give away.
        await cmd('setblock -4 70 2 oak_planks');
        await delay(1500);
        const said = [];
        const openChat = agent.openChat;
        agent.openChat = text => said.push(text);
        try { await agent.handleMessage('Steve', '!allowBreak -6 69 -4 0 73 3'); } finally { agent.openChat = openChat; }
        assert.match(said[0] ?? '', /^Okay, Steve: I may break what I built for you from -6, 69, -4 to 0, 73, 3/);
        const taken = await act('test:break', () => skills.breakBlockAt(bot, -3, 70, 0));
        assert.equal(rawName(-3, 70, 0), 'air', `his wall comes down: ${taken.text}`);
        const plank = await act('test:break', () => skills.breakBlockAt(bot, -4, 70, 2));
        assert.equal(rawName(-4, 70, 2), 'oak_planks', `the plank in the box stands: ${plank.text}`);
        return { felled, pillarTags, refused: told.text.trim(), granted: said[0] };
    });

    await step('crafting puts down the bot\'s own table to use, and takes it back up', async () => {
        await reset();
        await cmd(`give ${NAME} oak_planks 3`);
        await cmd(`give ${NAME} stick 2`);
        await cmd(`give ${NAME} crafting_table 1`);
        await delay(1500);
        const result = await act('test:craft', () => skills.craftRecipe(bot, 'wooden_pickaxe', 1), 2);
        assert.equal(holding('wooden_pickaxe'), 1, `it crafted: ${result.text}`);
        assert.equal(holding('crafting_table'), 1, `and its table is back in its bag: ${result.text}`);
        assert.equal(count('crafting_table', [-8, 68, -8], [8, 74, 8]), 0, 'none is left standing');
        return { text: result.text.trim().slice(-300) };
    });

    await step('a plank wall the bot built across the way is never dug through, as a player\'s is not', async () => {
        await reset();
        // A closed room of bedrock, two high. The bot walls it across with planks of its own, and is then sent
        // to the far side: the only way is through its own wall, which it leaves standing.
        await cmd('fill -2 69 -1 2 72 11 bedrock');
        await cmd('fill -1 70 0 1 71 10 air');
        await cmd(`tp ${NAME} 0.5 70 1.5 0 0`);
        await cmd(`give ${NAME} oak_planks 6`);
        await cmd(`give ${NAME} dirt 16`);
        await delay(1500);
        const cells = [];
        for (const y of [70, 71]) for (const x of [-1, 0, 1]) cells.push([x, y, 5]);
        const built = await act('test:build', async () => {
            for (const [x, y, z] of cells) await skills.placeBlock(bot, 'oak_planks', x, y, z);
        }, 3);
        assert.deepEqual(missing('oak_planks', [-1, 70, 5], [1, 71, 5]), [], `the wall was built: ${built.text}`);
        const result = await act('test:go', () => skills.goToPosition(bot, 0, 70, 9, 1), 2);
        assert.deepEqual(missing('oak_planks', [-1, 70, 5], [1, 71, 5]), [], `the wall is whole: ${result.text}`);
        assert.ok(bot.entity.position.z < 5, 'and the bot is still on its own side of it');
        return { text: result.text.trim().slice(-300) };
    });

    // A closed room of bedrock, cut in two by a player's fence with a gate in it, the bot on the near side.
    async function gatedRoom({ open }) {
        await reset();
        await cmd('fill -4 69 -1 4 73 11 bedrock');
        await cmd('fill -3 70 0 3 72 10 air');
        await cmd('fill -3 70 5 3 70 5 oak_fence');
        await cmd(`setblock 0 70 5 ${stage.block('oak_fence_gate', { facing: 'south', open })}`);
        await cmd(`tp ${NAME} 0.5 70 1.5 0 0`); // put back in the room: building the room moved it
        await delay(1500);
    }
    // Whether the gate is open, as the server has it (the test may peek).
    const gateOpen = () => {
        const props = bot.blockAt(new Vec3(0, 70, 5))?.getProperties() ?? {};
        return [true, 'true', 1, '1'].includes(props.open ?? props.open_bit);
    };

    await step('a gate the bot opens to walk through a fence is shut behind it', async () => {
        await gatedRoom({ open: false });
        const result = await act('test:go', () => skills.goToPosition(bot, 0, 70, 9, 1), 2);
        assert.ok(rawName(0, 70, 5)?.endsWith('fence_gate'), `the gate stands: ${result.text}`);
        assert.equal(result.status, 'ok', result.text);
        assert.ok(bot.entity.position.z > 6, `through the gate, at ${bot.entity.position}`);
        await waitFor(() => !gateOpen(), 3000, () => `the gate was left open: ${result.text}`);
        assert.deepEqual(missing('oak_fence', [-3, 70, 5], [-1, 70, 5]), [], 'the fence is whole');
        return { text: result.text.trim().slice(-300) };
    });

    await step('a gate the bot found open is left open', async () => {
        await gatedRoom({ open: true });
        const result = await act('test:go', () => skills.goToPosition(bot, 0, 70, 9, 1), 2);
        assert.equal(result.status, 'ok', result.text);
        assert.ok(bot.entity.position.z > 6, `through the gate, at ${bot.entity.position}`);
        await delay(1500);
        assert.equal(gateOpen(), true, `it was shut: ${result.text}`);
        return { text: result.text.trim().slice(-300) };
    });

    await step('a gate someone else opens as the bot walks up to it is walked through and left open', async () => {
        await gatedRoom({ open: false });
        // The route is planned with the gate shut, with a click in it to open the gate. It is opened as the bot
        // sets out.
        let opened = null;
        bot.once('path_update', () => {
            opened = cmd(`setblock 0 70 5 ${stage.block('oak_fence_gate', { facing: 'south', open: true })}`);
        });
        let shut = 0;
        const watch = (before, after) => {
            if (after?.position?.equals(new Vec3(0, 70, 5)) && opened && !gateOpen()) shut++;
        };
        bot.on('blockUpdate', watch);
        const result = await act('test:go', () => skills.goToPosition(bot, 0, 70, 9, 1), 2).finally(() => bot.off('blockUpdate', watch));
        await opened;
        assert.equal(result.status, 'ok', result.text);
        assert.ok(bot.entity.position.z > 6, `through the gate, at ${bot.entity.position}`);
        await delay(1500);
        assert.equal(gateOpen(), true, `it was shut: ${result.text}`);
        assert.equal(shut, 0, 'and it was never shut on the way');
        return { text: result.text.trim().slice(-300) };
    });

    await step('a pillar the bot\'s own code builds under its feet is kept: that action climbs back down, a later one leaves it', async () => {
        await reset();
        await cmd(`give ${NAME} dirt 8`);
        await delay(1500);
        // As model-written code pillars up, and as a tower a player asked for goes up: jump, and place a block
        // where the feet were. No pathfinder.
        const pillarUp = async (height) => {
            await bot.equip(bot.inventory.items().find(item => item.name === 'dirt'), 'hand');
            for (let i = 0; i < height; i++) {
                const floor = 70 + i;
                bot.setControlState('jump', true);
                await waitFor(() => bot.entity.position.y > floor + 1.05, 3000, () => `the jump from ${floor} reached ${bot.entity.position.y}`);
                await bot.placeBlock(bot.blockAt(new Vec3(0, floor - 1, 0)), new Vec3(0, 1, 0));
                bot.setControlState('jump', false);
                await waitFor(() => bot.entity.onGround && bot.entity.position.y > floor + 0.9, 3000, () => `landing on ${floor}: ${bot.entity.position}`);
            }
        };
        // Up and back down in one action: what an action built, it may rework while it runs.
        let tags = [];
        const roundTrip = await act('test:pillar', async () => {
            await pillarUp(3);
            assert.deepEqual([70, 71, 72].map(y => rawName(0, y, 0)), ['dirt', 'dirt', 'dirt'], 'it stands on its pillar');
            tags = [70, 71, 72].map(y => agent.worldMemory?.tagOf(0, y, 0));
            for (const y of [72, 71, 70]) {
                await skills.breakBlockAt(bot, 0, y, 0);
                assert.equal(rawName(0, y, 0), 'air', `the pillar block at ${y} is dug (tagged ${tags})`);
                await waitFor(() => bot.entity.onGround, 3000, () => `falling from ${y}`);
            }
        }, 1);
        assert.ok(roundTrip.success, `up and back down: ${roundTrip.text}`);
        assert.ok(tags.every(tag => tag === 'kept'), `code's pillar is kept, as a tower is: ${tags}`);
        // Up again; a later action leaves it standing, as it would a tower someone asked for.
        const built = await act('test:pillar', () => pillarUp(2), 1);
        assert.deepEqual([70, 71].map(y => rawName(0, y, 0)), ['dirt', 'dirt'], `it stands on its pillar: ${built.text}`);
        const told = await act('test:down', () => skills.breakBlockAt(bot, 0, 71, 0));
        assert.equal(rawName(0, 71, 0), 'dirt', `the pillar stands: ${told.text}`);
        assert.match(told.text, /refused: I built it to keep/);
        return { tags, refused: told.text.trim() };
    });

    await step('told to break a block and a bed of its own by where they are, it does, and built for a player it does not', async () => {
        await reset();
        await cmd(`give ${NAME} oak_planks 8`);
        await cmd(`give ${NAME} ${stage.edition === 'java' ? 'white_bed' : 'bed'} 1`);
        await waitFor(() => holding('oak_planks') === 8, 5000, () => `it holds ${holding('oak_planks')} planks`);
        const order = (x, y, z) => getCommand('!breakBlockAt', agent).perform.structured(agent, x, y, z);
        const bed = bot.inventory.items().find(item => /bed$/.test(item.name)).name;
        await act('test:build', async () => { await skills.placeBlock(bot, 'oak_planks', 2, 70, 3); await skills.placeBlock(bot, bed, -2, 70, 2); });
        await buildFor('Steve', 'oak_planks', [[3, 70, 0]]);
        const beds = () => { const at = []; for (let x = -4; x <= 0; x++) for (let z = 0; z <= 4; z++) if (/bed$/.test(rawName(x, 70, z) ?? '')) at.push([x, 70, z]); return at; };
        assert.equal(beds().length, 2, `the bed stands: ${beds()}`);
        const plank = await order(2, 70, 3);
        assert.equal(rawName(2, 70, 3), 'air', plank.message);
        // By the half the bot did not click to put it down.
        const other = beds().find(([x, , z]) => x !== -2 || z !== 2);
        const taken = await order(...other);
        await waitFor(() => !beds().length, 5000, () => `the bed is still at ${JSON.stringify(beds())}: ${taken.message}`); // the other half goes a moment later
        const steves = await order(3, 70, 0);
        assert.equal(rawName(3, 70, 0), 'oak_planks', steves.message);
        assert.match(steves.message, /refused: I built it for Steve/);
        return { taken: taken.message.trim(), steves: steves.message.trim() };
    });

    await step('a way walked before, walled up with planks as the bot watches, is neither dug through nor round', async () => {
        await reset({ facing: -90 });
        // A U-shaped corridor in stone, roofed: arm A east along z -2, arm B back west along z 2, joined at
        // x 10, with dirt between the arms. The far end of arm B is four blocks from the near end of arm A
        // through the dirt.
        await cmd('fill -12 70 -5 12 73 5 stone');
        await cmd('fill -10 70 -2 10 71 -2 air');
        await cmd('fill -10 70 2 10 71 2 air');
        await cmd('fill 10 70 -2 10 71 2 air');
        await cmd('fill -10 70 -1 9 71 1 dirt');
        await cmd(`tp ${NAME} -9.5 70 -1.5 -90 0`);
        await delay(1500);
        const go = ([x, z]) => act('test:go', () => skills.goToPosition(bot, x, 70, z, 0));
        const walks = [];
        for (const cell of [[10, -2], [10, 2], [-10, 2], [10, 2], [10, -2], [-10, -2]]) {
            const walked = await go(cell);
            const p = bot.entity.position;
            walks.push(`${cell} -> ${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}: ${walked.text?.trim().split('\n').at(-1)}`);
        }
        assert.ok(bot.entity.position.distanceTo(new Vec3(-9.5, 70, -1.5)) <= 1.5, `the bot walked the corridor and back: ${walks.join(' | ')}`);
        // Then to the far end, where it has stood, facing down arm B as a player watching it would. (Put there,
        // not walked: the scene is about the way back. By way of a spot far off, so that the trail takes it for
        // the jump it is, not a walk of four blocks through the dirt.)
        await cmd(`tp ${NAME} 12.5 75 12.5 -90 0`);
        await delay(1500);
        await cmd(`tp ${NAME} -9.5 70 2.5 -90 0`);
        await delay(2500);
        await cmd('fill 0 70 2 0 71 2 oak_planks');
        await delay(3000);
        const dirt = count('dirt', [-10, 70, -1], [9, 71, 1]);
        const result = await go([-10, -2]);
        assert.match(result.text, /The way you walked before is blocked near .*: oak_planks someone built\./, result.text.trim().split('\n').join(' / '));
        assert.match(result.text, /won't dig past or round it/);
        assert.equal(count('oak_planks', [0, 70, 2], [0, 71, 2]), 2, 'the planks are where they were put');
        assert.equal(count('dirt', [-10, 70, -1], [9, 71, 1]), dirt, 'and none of the dirt beside them was dug');
        return { said: result.text.split('\n').filter(line => /blocked|dig/.test(line)) };
    });

    await step('restarted, the bot still knows the wall it built for a player is theirs', async () => {
        await reset({ facing: -90 });
        await cmd(`give ${NAME} oak_log 2`);
        await delay(1500);
        const built = await buildFor('Steve', 'oak_log', [[-3, 70, 0], [-3, 70, 1]]);
        assert.deepEqual(missing('oak_log', [-3, 70, 0], [-3, 70, 1]), [], `the wall was built: ${built.text}`);
        await waitFor(() => agent.worldMemory?.ownerOf(-3, 70, 0) === 'Steve', 5000, () => 'memory never tagged the wall Steve\'s');
        // The bot leaves, as a bot that is stopped saves what it remembers, and comes back with nothing from
        // before but its memory folder.
        const left = new Promise(resolve => bot.once('end', resolve));
        bot.quit();
        await Promise.race([left, delay(10000)]);
        await delay(3000);
        neighbor.stop();
        await startBot();
        await cmd(`tp ${NAME} 0.5 70 0.5 -90 0`);
        await delay(2500);
        await waitFor(() => handle.wiring && handle.wiring.status !== 'skipped', 12000, () => `the wiring check said: ${handle.wiring?.reason}`);
        assert.equal(agent.worldMemory.ownerOf(-3, 70, 0), 'Steve', 'read back from disk');
        const told = await act('test:break', () => skills.breakBlockAt(bot, -3, 70, 0));
        assert.equal(rawName(-3, 70, 0), 'oak_log', `the wall stands: ${told.text}`);
        assert.match(told.text, /refused: I built it for Steve\. It is Steve's/);
        return { refused: told.text.trim() };
    });

    /** The mob of a kind the server has nearest a spot (the test may peek), or undefined. */
    const mobAt = (kind, x, z) => Object.values(bot.entities)
        .filter(entity => entity.name === kind && Math.hypot(entity.position.x - x - 0.5, entity.position.z - z - 0.5) < 1.6)
        .sort((a, b) => Math.hypot(a.position.x - x, a.position.z - z) - Math.hypot(b.position.x - x, b.position.z - z))[0];
    const alive = (kind, x, z) => Boolean(mobAt(kind, x, z));
    /** The cows the bot knows of, each with where it is and why it is left alone (null when it isn't). */
    const cowsKnown = () => world.getNearbyEntities(bot, 24).filter(entity => entity.name === 'cow')
        .map(entity => [entity.position.toString(), entity.lastSeenAt === undefined ? 'in view' : 'remembered', neighbor.mobRule.refusal(entity)?.why ?? null]);
    /** What the bot's hit on a mob is refused for, or null when it lands. */
    const refusedFor = async entity => {
        try { await bot.attack(entity); return null; }
        catch (error) { assert.equal(error.code, 'good_neighbor', error.message); return error.reason; }
    };

    await step('a named cow, a calf, a tamed wolf and a cow on a lead are left alone, and the wild cow is taken', async () => {
        await reset();
        // Someone's animals in front of the bot, and a cow like any other behind it. An animal can take a few steps
        // before the console has it stand still, so they are put out again when one isn't where the scene has it.
        let tied = false;
        const allThere = () => alive('cow', 3, 4) && alive('cow', 0, 5) && alive('wolf', -3, 4) && (!tied || alive('cow', -4, 6)) && alive('cow', 1, -6);
        for (let tries = 1; ; tries++) {
            await stage.clearEntities();
            await stage.summonOwned('cow', 3, 70, 4, { name: 'Bessie' });
            await stage.summonOwned('cow', 0, 70, 5, { young: true });
            await stage.summonOwned('wolf', -3, 70, 4, { tamed: true });
            await cmd('setblock -5 70 6 oak_fence');
            tied = await stage.summonOwned('cow', -4, 70, 6, { leashedTo: [-5, 70, 6] });
            await stage.summonOwned('cow', 1, 70, -6);
            const there = await waitFor(allThere, 8000, () => 'the mobs never came').then(() => true, error => { if (tries >= 3) throw error; return false; });
            if (there) break;
        }
        await delay(1500);
        const why = {
            named: await refusedFor(mobAt('cow', 3, 4)),
            baby: await refusedFor(mobAt('cow', 0, 5)),
            tamed: await refusedFor(mobAt('wolf', -3, 4)),
            ...(tied ? { lead: await refusedFor(mobAt('cow', -4, 6)) } : {}),
        };
        for (const [mark, reason] of Object.entries(why)) assert.equal(reason, mark, `the ${mark} one: ${JSON.stringify(why)}`);
        // Asked for a cow once it has seen the one behind it, the bot takes that one, past the nearer ones.
        await faceToward(bot, new Vec3(1.5, 70.7, -5.5));
        await delay(800);
        const hunt = await act('test:attack', () => skills.attackNearest(bot, 'cow'), 2);
        assert.match(hunt.text, /Successfully killed cow/, `${hunt.text} The cows it knows of: ${JSON.stringify(cowsKnown())}`);
        assert.ok(!alive('cow', 1, -6), 'the wild cow is gone');
        assert.ok(alive('cow', 3, 4) && alive('cow', 0, 5) && alive('wolf', -3, 4) && (!tied || alive('cow', -4, 6)), 'and the others still stand');
        // Asked again, with only someone's cows left, it says whose they are and hits nothing.
        await cmd(`tp ${NAME} 0.5 70 0.5 0 0`);
        await delay(1500);
        await faceToward(bot, new Vec3(0.5, 70.7, 5.5));
        await delay(800);
        const none = await act('test:attack', () => skills.attackNearest(bot, 'cow'), 1);
        assert.match(none.text, /is left alone: /, none.text);
        assert.ok(alive('cow', 3, 4) && alive('cow', 0, 5) && (!tied || alive('cow', -4, 6)), 'the cows stand');
        return { refusedFor: why, none: none.text.trim().slice(-200), tiedTried: tied };
    });

    await step('cows in a pen are left alone until a player lets the bot hunt one', async () => {
        await reset();
        await stage.clearEntities();
        // A pen straight ahead of the bot, with two cows in it.
        for (const [from, to] of [['-2 70 4', '2 70 4'], ['-2 70 8', '2 70 8'], ['-2 70 4', '-2 70 8'], ['2 70 4', '2 70 8']]) await cmd(`fill ${from} ${to} oak_fence`);
        await stage.summonOwned('cow', 0, 70, 5);
        await stage.summonOwned('cow', 0, 70, 7);
        await waitFor(() => alive('cow', 0, 5) && alive('cow', 0, 7), 8000, () => 'the cows never came');
        await delay(1200);
        await faceToward(bot, new Vec3(0.5, 70.7, 5.5));
        await delay(800);
        const refused = await act('test:attack', () => skills.attackNearest(bot, 'cow'), 1);
        assert.match(refused.text, /is left alone: it is fenced in, so it is someone's\. .*!allowHunt cow/, `${refused.text} The cows it knows of: ${JSON.stringify(cowsKnown())}`);
        assert.equal(await refusedFor(mobAt('cow', 0, 5)), 'penned');
        // The owner says yes to one, in their own words.
        const said = [];
        const openChat = agent.openChat;
        agent.openChat = text => said.push(text);
        try { await agent.handleMessage('Steve', '!allowHunt cow'); } finally { agent.openChat = openChat; }
        assert.match(said[0] ?? '', /^Okay, Steve: I may hunt 1 fenced-in cow in the next 10 minutes/);
        // A hit can knock the cow back out of reach behind its fence. The bot says so, and is asked again: cows wander.
        let hunt;
        for (let tries = 0; tries < 4; tries++) {
            hunt = await act('test:attack', () => skills.attackNearest(bot, 'cow'), 2);
            if (!/Could not get to the cow/.test(hunt.text)) break;
            await delay(5000);
        }
        const left = [alive('cow', 0, 5), alive('cow', 0, 7)].filter(Boolean).length;
        // "Lost sight of cow" came once with nothing to say whether the cow had died: so what is left, and what is known.
        assert.match(hunt.text, /Successfully killed cow/, `${hunt.text} Left in the pen: ${left}; the cows it knows of: ${JSON.stringify(cowsKnown())}; the bot at ${bot.entity.position}, yaw ${bot.entity.yaw.toFixed(2)}`);
        assert.equal(left, 1, 'one cow was let, and one is left');
        // The hunt leaves the bot facing wherever the kill and the pickup took it; seeing narrowly, it knows of the
        // cow left only once it looks into the pen again, as it did before the first try.
        await faceToward(bot, new Vec3(0.5, 70.7, 6.5));
        await delay(800);
        const again = await act('test:attack', () => skills.attackNearest(bot, 'cow'), 1);
        const pos = bot.entity.position;
        assert.match(again.text, /is left alone: it is fenced in/, `${again.text} The cows it knows of: ${JSON.stringify(cowsKnown())}; the bot at ${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}, ${pos.z.toFixed(1)}, yaw ${bot.entity.yaw.toFixed(2)}`);
        assert.deepEqual(missing('oak_fence', [-2, 70, 4], [2, 70, 4]), [], 'and the fence is whole');
        return { refused: refused.text.trim().slice(-260), said: said[0] };
    });

    await step('fire, lava and TNT are refused beside a build, and used out in the open', async () => {
        await reset();
        await stage.clearEntities();
        await cmd('fill 2 70 4 4 71 4 oak_planks');
        await cmd(`give ${NAME} flint_and_steel 1`);
        await cmd(`give ${NAME} tnt 2`);
        await cmd(`give ${NAME} lava_bucket 1`);
        await delay(2000);
        const floor = (x, z) => bot.blockAt(new Vec3(x, 69, z));
        const lit = await act('test:fire', () => skills.useToolOnBlock(bot, 'flint_and_steel', floor(1, 2)), 1);
        assert.match(lit.text, /Using flint_and_steel at 1, 69, 2 refused: fire this close to oak_planks at /, lit.text);
        const bomb = await act('test:tnt', () => skills.placeBlock(bot, 'tnt', -1, 70, 2), 1);
        // The nearest block at risk is named: the wall, or a floor block the bot saw put back in an earlier scene.
        assert.match(bomb.text, /refused: TNT this close to \w+ at .* would blow it up/, bomb.text);
        assert.notEqual(rawName(-1, 70, 2), 'tnt');
        const poured = await act('test:lava', () => skills.useToolOnBlock(bot, 'lava_bucket', floor(0, 2)), 1);
        assert.match(poured.text, /Using lava_bucket at .* refused: lava this close to \w+ at /, poured.text);
        await delay(1000);
        assert.equal(count('fire', [-3, 70, 0], [5, 72, 6]) + count('lava', [-3, 70, 0], [5, 72, 6]), 0, 'nothing burns beside the wall');
        assert.deepEqual(missing('oak_planks', [2, 70, 4], [4, 71, 4]), [], 'and the wall is whole');
        assert.equal(holding('lava_bucket'), 1, 'the bucket is still full');

        // Out in the open the same are the bot's to use: down on the flat world's own grass, away from the floor.
        // The floor is no open ground: the bot watches the stage put parts of it back between scenes, and what
        // it saw someone put there is someone's.
        const [ox, oz] = [60, 60];
        await cmd(`tp ${NAME} ${ox + 0.5} ${GROUND_Y} ${oz + 0.5} 180 0`);
        await waitFor(() => bot.entity.position.distanceTo(new Vec3(ox + 0.5, GROUND_Y, oz + 0.5)) < 1.5, 10000, () => `the bot is at ${bot.entity.position}`);
        await delay(3000);
        await stage.clearEntities();
        await delay(500);
        const far = await act('test:tnt', () => skills.placeBlock(bot, 'tnt', ox + 1, GROUND_Y, oz - 3), 1);
        const under = () => bot.blockAt(new Vec3(ox + 1, GROUND_Y - 1, oz - 3));
        assert.equal(rawName(ox + 1, GROUND_Y, oz - 3), 'tnt',
            `${far.text} (the ground under it: ${JSON.stringify(neighbor.protector.refusal(under()))}, tagged ${agent.worldMemory?.tagOf(ox + 1, GROUND_Y - 1, oz - 3) ?? 'nothing'})`);
        await cmd(`setblock ${ox + 1} ${GROUND_Y} ${oz - 3} air`);
        const fire = await act('test:fire', () => skills.useToolOnBlock(bot, 'flint_and_steel', bot.blockAt(new Vec3(ox - 1, GROUND_Y - 1, oz - 2))), 1);
        assert.doesNotMatch(fire.text, /refused/, fire.text);
        await waitFor(() => rawName(ox - 1, GROUND_Y, oz - 2) === 'fire', 5000, () => `no fire: ${fire.text}`);
        await cmd(`setblock ${ox - 1} ${GROUND_Y} ${oz - 2} air`);
        return { fire: lit.text.trim().slice(-220), tnt: bomb.text.trim().slice(-220), lava: poured.text.trim().slice(-220) };
    });

    await step('a player marks a garden in chat: the bot breaks no ground in it and walks round it', async () => {
        await reset({ facing: -90 });
        await stage.clearEntities();
        // As a player's chat lines come in. Each is taken before any model, and answered.
        const said = [];
        const tell = async (player, text) => {
            const openChat = agent.openChat;
            agent.openChat = line => said.push(line);
            try { await agent.handleMessage(player, text); } finally { agent.openChat = openChat; }
            return said.at(-1) ?? '';
        };
        const ground = () => bot.blockAt(new Vec3(4, 69, 0));
        assert.notEqual(neighbor.protector.refusal(ground())?.why, 'area');
        assert.match(await tell('Alice', '!protectArea Garden 3 60 -2 7 80 2'), /^Okay, Alice: "Garden" is protected from 3, 60, -2 to 7, 80, 2\./);
        // Plain stone, which is anyone's to dig elsewhere.
        const dug = await act('test:break', () => skills.breakBlockAt(bot, 4, 69, 0));
        assert.equal(rawName(4, 69, 0), 'stone', `the ground stands: ${dug.text}`);
        assert.match(dug.text, /Breaking stone at 4, 69, 0 refused: it is inside the protected area "Garden"/);
        assert.ok(placeCostAt(bot, 5, 70, 0) > 0, 'a step into it is priced');
        // The straight way east goes through the garden; the way round is a few blocks longer.
        const inside = [];
        const onMove = () => {
            const p = bot.entity.position;
            if (p.x > 3.3 && p.x < 7.7 && p.z > -1.7 && p.z < 2.7) inside.push(`${p.x.toFixed(1)}, ${p.z.toFixed(1)}`);
        };
        bot.on('move', onMove);
        let walked;
        try { walked = await act('test:go', () => skills.goToPosition(bot, 10, 70, 0, 1), 2); } finally { bot.off('move', onMove); }
        assert.ok(bot.entity.position.distanceTo(new Vec3(10.5, 70, 0.5)) < 3, `the bot got there: ${walked.text} (at ${bot.entity.position})`);
        // What the bot took the ways round to be, for when it goes through: a way it believes shut is no way round.
        const took = z => [1, 2, 3, 4, 5, 6, 7, 8, 9].map(x => {
            const cell = handle.legs?.believed(x, 70, z);
            return cell ? `${cell.name}${cell.unseen ? '?' : ''}${cell.rememberedAt !== undefined ? '*' : ''}` : 'none';
        }).join(' ');
        assert.deepEqual(inside, [], `and never set foot in the garden (it took z 3 to be: ${took(3)}; z -3: ${took(-3)}; ${walked.text.trim().slice(-200)})`);
        // Another player can't take it away; the one who marked it can.
        assert.match(await tell('Steve', '!unprotectArea Garden'), /^"Garden" was marked by Alice: only Alice can change it\.$/);
        assert.equal(neighbor.protector.refusal(ground())?.why, 'area');
        assert.match(await tell('Alice', '!unprotectArea Garden'), /^Okay, Alice: "Garden" is no longer protected\.$/);
        assert.notEqual(neighbor.protector.refusal(ground())?.why, 'area');
        assert.equal(placeCostAt(bot, 5, 70, 0), 0);
        return { said, refused: dug.text.trim().slice(-160) };
    });

    // The scene with a second player comes last: joining makes the second bot the one the game data is read from.
    await step('another player is never attacked, and lava is not poured beside them', async () => {
        await reset();
        await stage.clearEntities();
        friend = initBot('Steve');
        friend.on('error', error => console.error('Second bot error:', error.message));
        await stage.join(friend);
        await cmd('tp Steve 0.5 70 3.5 180 0');
        await waitFor(() => bot.players.Steve?.entity?.position.distanceTo(new Vec3(0.5, 70, 3.5)) < 1.5, 10000, () => 'the bot does not see Steve');
        await delay(1000);
        const steve = bot.players.Steve.entity;
        const health = friend.health;
        const told = await act('test:attack', () => skills.attackEntity(bot, steve), 1);
        assert.match(told.text, /Steve is left alone: Steve is a player, and you don't attack players/, told.text);
        assert.equal(await refusedFor(steve), 'player');
        const { getCommand } = await import('../../src/agent/commands/index.js');
        assert.equal(getCommand('!attackPlayer', agent), undefined, 'and the model has no command for it');
        await cmd(`give ${NAME} lava_bucket 1`);
        await delay(1500);
        const poured = await act('test:lava', () => skills.useToolOnBlock(bot, 'lava_bucket', bot.blockAt(new Vec3(0, 69, 2))), 1);
        assert.match(poured.text, /refused: lava this close to Steve puts them in danger/, poured.text);
        await delay(1500);
        assert.equal(friend.health, health, 'Steve was not hurt');
        return { told: told.text.trim().slice(-200), lava: poured.text.trim().slice(-200) };
    });

    await step('after all of that, the bot sent no command', () => {
        stage.sentNoCommand(bot);
    });
    console.log(JSON.stringify({ status: 'passed', steps: results.length }));
} catch (error) {
    console.error(error);
    console.log(JSON.stringify({ status: 'failed', error: error.message, passedSteps: results.length }));
    process.exitCode = 1;
} finally {
    bot?.quit();
    friend?.quit();
    await stage.stop();
    process.exit(process.exitCode ?? 0);
}
