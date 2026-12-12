// SPDX-License-Identifier: CC0-1.0
// Live scenarios for good-neighbor rules: the bot doesn't break what other players built (no model calls, free to run).
//   node tests/live/neighbor_scenarios.js [--edition=java|bedrock] [--port=55939] [--only=<regex>]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker and the `bedrock` branch's libraries (stage.js).
//
// The scenes put a player's build in the bot's way (a plank wall, a dirt wall it watched go up, a log cabin
// beside a tree, planks put across a corridor it walked, walls the bot built itself, for a player or across its
// own way) and check that the bot gets on with its job without breaking any of it, while what it placed only to
// get somewhere (a pillar) or to use (a crafting table) it takes back. The test peeks at the real blocks to
// check; the bot never may.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Vec3 from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { storeOf } from '../../src/agent/memory/handle.js';

const port = Number(process.argv.find(a => a.startsWith('--port='))?.split('=')[1] || 55939);
const NAME = 'Neighbor';
const results = [];
const ONLY = process.argv.find(a => a.startsWith('--only='))?.split('=')[1];
const step = async (name, fn) => {
    if (ONLY && !new RegExp(ONLY).test(name)) return;
    const started = Date.now();
    const details = await fn();
    const result = { name, status: 'passed', durationMs: Date.now() - started, ...(details || {}) };
    results.push(result);
    console.log(JSON.stringify(result));
};

const stage = await openStage({ port });
let bot;
try {
    const config = { ...rootSettings, ...stage.settings,
        ...fairPlaySettings(), world_memory: true, good_neighbor: { protect_builds: true, protect_chests: true, protect_animals: true, protected_areas: [] } };
    setSettings(config);
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { installFairPlay } = await import('../../src/agent/fairplay/install.js');
    const { installGoodNeighbor } = await import('../../src/agent/neighbor/install.js');
    const skills = await import('../../src/agent/library/skills.js');

    const cmd = stage.cmd;
    // One folder for world memory, kept across a restart of the bot, as a real bot's is.
    const memoryDir = mkdtempSync(path.join(tmpdir(), 'neighbor-memory-'));
    let agent, handle, neighbor;
    /** Joins the bot and gives it the parts of a CE agent that skills, reflexes and fair play use, without a model. */
    async function startBot() {
        bot = initBot(NAME);
        bot.on('error', error => console.error('Bot error:', error.message));
        await stage.join(bot);
        agent = {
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
        handle = installFairPlay(agent, { memoryDir });
        assert.ok(handle, 'fair play installed');
        neighbor = installGoodNeighbor(agent, { config });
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
            return await act('test:build', async () => {
                for (const [x, y, z] of cells) await skills.placeBlock(bot, name, x, y, z);
            }, 3);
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
        assert.deepEqual(missing('oak_log', [-3, 70, -1], [-3, 71, 1]), [], `the wall was built: ${built.text}`);
        await waitFor(() => wall.every(([x, y, z]) => handle.memory?.cells?.tagOf(x, y, z) === 'kept'), 5000,
            () => `memory has the wall tagged ${wall.map(([x, y, z]) => handle.memory?.cells?.tagOf(x, y, z)).join(',')}`);
        assert.equal(handle.memory.cells.ownerOf(-3, 71, 0), 'Steve', 'kept for the player who asked');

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
        const pillarTags = climbed.map(p => handle.memory?.cells?.tagOf(p.x, p.y, p.z));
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
            tags = [70, 71, 72].map(y => handle.memory?.cells?.tagOf(0, y, 0));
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
        await waitFor(() => handle.memory?.cells?.ownerOf(-3, 70, 0) === 'Steve', 5000, () => 'memory never tagged the wall Steve\'s');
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
        assert.equal(handle.memory.cells.ownerOf(-3, 70, 0), 'Steve', 'read back from disk');
        const told = await act('test:break', () => skills.breakBlockAt(bot, -3, 70, 0));
        assert.equal(rawName(-3, 70, 0), 'oak_log', `the wall stands: ${told.text}`);
        assert.match(told.text, /refused: I built it for Steve\. It is Steve's/);
        return { refused: told.text.trim() };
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
    await stage.stop();
    process.exit(process.exitCode ?? 0);
}
