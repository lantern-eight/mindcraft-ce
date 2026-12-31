// SPDX-License-Identifier: CC0-1.0
// Live checks of work that a player's turning could slow or spoil (no model calls, free to run).
//   node tests/live/turning_scenarios.js [--edition=java|bedrock] [--port=55936] [--only=3] [--story] [--repeat=10]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
// Strict fair play turns the bot's head as a player on a controller does, a half turn in a second, and sees
// through a player's screen. Every look takes time, and what is beside or behind the bot is unknown until it
// turns. These scenes do ordinary work that turns a lot, and say how long it took and whether anything went
// wrong on the way:
//
//   1. Gathering: logs from two small trees, one ahead and one behind, then stone from a boulder to the side.
//   2. A bridge one block wide over a drop.
//   3. A ladder up a tower.
//   4. A gap of two blocks to jump, high up.
//   5. Vines up a tree trunk.
//   6. Back down the vines of 5, the way it came up: climbed down, not jumped, nor dug.
//   7. A stone shaft with the bot at its bottom, blocks in its bag and no pickaxe: it builds a pillar up and out.
//   8. A ladder up a shaft to a shut trapdoor over its top: clicked open, and out onto the floor above, not dug.
//   9. A ladder up a shaft that ends a block under the floor above, with nothing over it.
//  10. The gap of 4 and a bridge round it, the bot too hungry to sprint: it goes by the bridge, on no sprint, and
//      sprints back once it has eaten.
//  11. A gap of four blocks with nothing but netherrack in the bag: bridged with it.
//  12. Down a ladder from the floor above, as in a house of two storeys: from in front of it and from both sides.
//
// Each must succeed in any view and at any turn speed: slower is fine, a fall or a stall is not. Run it with
// MC_TEST_TURN=instant (and MC_TEST_VIEW=all) to compare: tests/helpers/live_view.js reads both. Each scene is
// in a place of its own, built while the bot is elsewhere, and the bot is put down facing its work, as a
// player who walked up to it would be.
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import WalkPhysics from 'mineflayer-pathfinder/lib/physics.js';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, EDITION } from './stage.js';
import { fairPlaySettings, LIVE_VIEW, LIVE_TURN } from '../helpers/live_view.js';
import { recorderOf, storeOf } from '../../src/agent/memory/handle.js';
import { tempDir } from '../helpers/temp_dir.js';
import { repeated } from '../helpers/step_repeat.js';

const port = Number(process.argv.find(a => a.startsWith('--port='))?.split('=')[1] || 55936);
const NAME = 'Turner';
const results = [];
// A scene that fails is recorded and the next one runs: they are measurements as much as checks, and each is
// built in a place of its own.
// --only=3,4 runs only the scenes named (by the number their steps start with); --story prints, for a walk that
// goes wrong, where the bot was and what it pressed four times a second.
const only = process.argv.find(a => a.startsWith('--only='))?.split('=')[1].split(',');
const STORY = process.argv.includes('--story');
const step = async (name, fn) => {
    if (only && !/^after all/.test(name) && !only.some(n => name.startsWith(`${n}:`))) return;
    const started = Date.now();
    let result;
    try {
        result = { name, status: 'passed', durationMs: Date.now() - started, ...((await repeated(fn)) || {}) };
    } catch (error) {
        result = { name, status: 'failed', durationMs: Date.now() - started, ...(error.tries ? { tries: error.tries } : {}), error: error.message };
    }
    result.durationMs = Date.now() - started;
    results.push(result);
    console.log(JSON.stringify(result));
};

const stage = await openStage({ port });
let bot;
try {
    setSettings({ ...rootSettings, ...stage.settings,
        ...fairPlaySettings(), world_memory: true, narrate_behavior: false });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
    const { MemoryBank } = await import('../../src/agent/memory_bank.js');
    const skills = await import('../../src/agent/library/skills.js');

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
    const handle = fairPlayAsAtStart(agent, { memoryDir: tempDir('turning-live-') });
    assert.ok(handle, 'fair play is on');
    console.log(JSON.stringify({ view: LIVE_VIEW, turn: LIVE_TURN, turnSpeed: handle.policy?.turn_speed ?? null }));

    const act = (label, fn, minutes = 4) => agent.actions.runAction(label, fn, { timeout: minutes });
    const rawName = (x, y, z) => bot.blockAt(new Vec3(x, y, z))?.name; // the test may peek at the truth
    const settled = async () => { await delay(400); await waitFor(() => !recorderOf(agent).busy, 20000, () => 'the look-around never finished'); await delay(300); };
    const count = name => bot.inventory.items().filter(item => item.name === name).reduce((sum, item) => sum + item.count, 0);
    const health = () => bot.health;

    // The flat world's ground: the bot stands on grass, with two blocks of dirt and then bedrock under it.
    await cmd(`tp ${NAME} 0.5 -60 0.5 -90 0`);
    await delay(2500);
    const G = Math.floor(bot.entity.position.y + 0.01);
    assert.equal(rawName(0, G - 1, 0), 'grass_block', `the bot stands on grass (feet at y ${G})`);

    /** Puts the bot down at a spot facing a way (yaw in the game's degrees: -90 is east), on a clean slate. */
    const placeAt = async (x, y, z, yaw = -90) => {
        bot.pathfinder.setGoal(null);
        bot.clearControlStates();
        await cmd(`tp ${NAME} ${x + 0.5} ${y} ${z + 0.5} ${yaw} 0`);
        await stage.giveEffect(NAME, 'instant_health', 1, 10);
        await delay(2500);
    };
    /** Builds a scene while the bot is somewhere else: flat ground over the box, then the scene's blocks. */
    const build = async (x0, z0, x1, z1, commands) => {
        await stage.keepLoaded(x0, z0, x1, z1);
        await cmd(`fill ${x0} ${G} ${z0} ${x1} ${G + 14} ${z1} air`);
        await cmd(`fill ${x0} ${G - 1} ${z0} ${x1} ${G - 1} ${z1} grass_block`);
        for (const command of commands) await cmd(command);
        // Twice: the second takes the loot the mobs the first killed dropped, which the bot would go and pick up.
        await stage.clearEntities();
        await delay(300);
        await stage.clearEntities();
        await stage.letGo();
    };
    /**
     * Walks the bot to a spot with the travel skill, and says what happened on the way: how long it took, how
     * often the route was planned again, the lowest the bot got and the damage it took.
     */
    const walk = async (spot, { deadlineMs = 90000 } = {}) => {
        let lowest = Infinity;
        const onMove = () => { lowest = Math.min(lowest, bot.entity.position.y); };
        bot.on('move', onMove);
        // Why the route was planned again, counted, and each route as it was handed out: said when a walk goes wrong.
        const resets = {}, routes = [];
        // The route being walked: the pathfinder walks the array it hands out, dropping each step as it reaches it.
        // Once the route is reset, stopped or done with, there is none until the next one is handed out.
        let walking = null;
        const onReset = reason => { resets[reason] = (resets[reason] ?? 0) + 1; walking = null; };
        const onEnd = () => { walking = null; };
        const onPath = result => {
            walking = result.path;
            const p = bot.entity.position;
            routes.push(`${((Date.now() - started) / 1000).toFixed(1)}s at ${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}: ${result.status}, ${result.path.length} steps`
                + ` ${result.path.slice(0, 8).map(n => `${n.x},${n.y},${n.z}${n.toBreak?.length ? `d${n.toBreak.length}` : ''}${n.toPlace?.length ? `p${n.toPlace.length}` : ''}`).join(' ')}`);
            // What a route digs, as the bot took each block to be (? never seen, ~ only taken for it) and as it is.
            const digs = result.path.flatMap(n => n.toBreak ?? []).slice(0, 6).map(b => {
                const took = handle.legs?.believed?.(b.x, b.y, b.z);
                return `${b.x},${b.y},${b.z} ${took?.name}${took?.unseen ? '?' : ''}${took?.inferred ? '~' : ''} is ${rawName(b.x, b.y, b.z)}`;
            });
            if (digs.length) routes.push(`     digs ${digs.join('; ')}`);
        };
        bot.on('path_reset', onReset); bot.on('path_update', onPath); bot.on('path_stop', onEnd); bot.on('goal_reached', onEnd);
        // And where the bot was four times a second, which way it faced, the keys it held and what it was pressed
        // against: a walk that stood still says what it was doing meanwhile.
        // On a ladder or a vine, also the shapes the bot's world gives the block its feet are in, and with no key
        // held, the next step and whether the pathfinder's walk simulation says the bot can get to it.
        const sim = new WalkPhysics(bot);
        const climbing = (p, held) => {
            const block = bot.blockAt(p.floored());
            if (!block || !['ladder', 'vine'].includes(block.name)) return '';
            const shapes = JSON.stringify((block.shapes ?? []).map(shape => shape.map(n => Number(n.toFixed(3)))));
            const next = walking?.[0];
            if (held.length || !next) return ` shapes ${shapes}`;
            let can;
            try { can = `straight ${sim.canStraightLine(walking)} walkJump ${sim.canWalkJump(walking)}`; } catch (err) { can = `sim failed: ${err.message}`; }
            return ` shapes ${shapes} next ${next.x},${next.y},${next.z} ${can}`;
        };
        const sampler = setInterval(() => {
            const p = bot.entity.position, held = ['forward', 'back', 'left', 'right', 'jump', 'sprint', 'sneak'].filter(key => bot.getControlState(key));
            routes.push(`${((Date.now() - started) / 1000).toFixed(1)}s   at ${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)} yaw ${(bot.entity.yaw * 180 / Math.PI).toFixed(0)} pitch ${(bot.entity.pitch * 180 / Math.PI).toFixed(0)}`
                + ` keys ${held.join('+') || 'none'} ground ${bot.entity.onGround} against ${Boolean(bot.entity.isCollidedHorizontally)} in ${rawName(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z))}${climbing(p, held)} why ${JSON.stringify(handle.legs?.replanWhy ?? {})}`);
        }, 250);
        const replansBefore = handle.legs?.replans ?? 0;
        const healthBefore = health();
        const started = Date.now();
        let timer;
        const deadline = new Promise(resolve => { timer = setTimeout(() => { agent.requestInterrupt(); resolve({ text: 'deadline' }); }, deadlineMs); });
        const result = await Promise.race([act('test:walk', () => skills.goToPosition(bot, spot.x, spot.y, spot.z, 0.5)), deadline]);
        clearTimeout(timer);
        bot.off('move', onMove); bot.off('path_reset', onReset); bot.off('path_update', onPath);
        bot.off('path_stop', onEnd); bot.off('goal_reached', onEnd);
        clearInterval(sampler);
        const at = bot.entity.position;
        const trip = {
            resets,
            text: (result.text ?? result.message ?? '').trim().slice(0, 200), seconds: Number(((Date.now() - started) / 1000).toFixed(1)),
            replans: (handle.legs?.replans ?? 0) - replansBefore, lowest: Number(lowest.toFixed(2)), damage: Math.max(0, healthBefore - health()),
            left: Number(at.distanceTo(new Vec3(spot.x + 0.5, spot.y, spot.z + 0.5)).toFixed(1)),
        };
        // Kept off the printed result, which a step returns whole: only a failed check says the routes.
        Object.defineProperty(trip, 'routes', { value: routes });
        if (STORY) console.log(JSON.stringify({ story: routes }));
        return trip;
    };

    // ---- 1. Gathering ----
    {
        const Z = 100;
        // A tree of three logs under a cap of leaves, as a small oak is: every log within reach from the ground.
        const tree = (x, z) => [
            `fill ${x} ${G} ${z} ${x} ${G + 2} ${z} oak_log`,
            `fill ${x - 1} ${G + 3} ${z - 1} ${x + 1} ${G + 3} ${z + 1} ${stage.block('oak_leaves', { persistent: true })}`,
            `setblock ${x} ${G + 4} ${z} ${stage.block('oak_leaves', { persistent: true })}`,
        ];
        await build(-16, Z - 16, 16, Z + 16, [
            ...tree(6, Z), // ahead, to the east
            ...tree(-7, Z + 1), // behind
            `fill -1 ${G} ${Z - 9} 1 ${G + 1} ${Z - 7} stone`, // a boulder to the north, beside the bot
        ]);
        await placeAt(0, G, Z);
        await cmd(`clear ${NAME}`);
        await cmd(`give ${NAME} wooden_pickaxe`);
        await settled();

        await step('1: gathering six logs from a tree ahead and one behind, then four stone from beside: all of it', async () => {
            const startedLogs = Date.now();
            const logs = await act('test:logs', () => skills.collectBlock(bot, 'oak_log', 6));
            const logSeconds = Number(((Date.now() - startedLogs) / 1000).toFixed(1));
            await skills.pickupNearbyItems(bot).catch(() => {});
            const gotLogs = count('oak_log');
            const startedStone = Date.now();
            const stone = await act('test:stone', () => skills.collectBlock(bot, 'stone', 4));
            const stoneSeconds = Number(((Date.now() - startedStone) / 1000).toFixed(1));
            await skills.pickupNearbyItems(bot).catch(() => {});
            const gotStone = count('cobblestone');
            // Whether world memory ever had the tree behind: a search answers from memory for what is out of view.
            const behind = [0, 1, 2].map(dy => storeOf(agent)?.cells.read(-7, G + dy, Z + 1) ?? null);
            // What is left lying about and what the bag holds, which the test may peek at: said when something is short.
            const lying = Object.values(bot.entities).filter(e => e.name === 'item').map(e => `${e.getDroppedItem?.()?.name ?? '?'}@${e.position.floored()}`);
            const bag = bot.inventory.items().map(item => `${item.name}x${item.count}@${item.slot}`);
            const boulder = [];
            for (let x = -1; x <= 1; x++) for (let y = G; y <= G + 1; y++) for (let z = Z - 9; z <= Z - 7; z++) if (rawName(x, y, z) !== 'stone') boulder.push(`${x},${y},${z}:${rawName(x, y, z)}`);
            const details = { logs: gotLogs, logSeconds, stone: gotStone, stoneSeconds, treeBehindInMemory: behind,
                logText: (logs?.message ?? '').trim().slice(-400), stoneText: (stone?.message ?? '').trim().slice(-400),
                ...(gotLogs >= 6 && gotStone >= 4 ? {} : { lying, bag, boulder, at: String(bot.entity.position.floored()) }) };
            assert.ok(gotLogs >= 6, `six logs gathered: ${JSON.stringify(details)}`);
            assert.ok(gotStone >= 4, `four stone gathered: ${JSON.stringify(details)}`);
            return details;
        });
    }

    // Hard ground is built in the air, H blocks up, so a step wrong is a fall.
    const H = G + 8;

    // ---- 2. A bridge one block wide ----
    {
        const Z = 200;
        await build(-4, Z - 6, 30, Z + 6, [
            `fill 0 ${H} ${Z - 2} 4 ${H} ${Z + 2} stone`,
            `fill 5 ${H} ${Z} 18 ${H} ${Z} stone`,
            `fill 19 ${H} ${Z - 2} 23 ${H} ${Z + 2} stone`,
        ]);
        await placeAt(2, H + 1, Z);
        await settled();

        await step('2: across a bridge one block wide, high up: no fall', async () => {
            const trip = await walk({ x: 21, y: H + 1, z: Z });
            assert.ok(trip.left <= 1.5, `it stopped ${trip.left} blocks short: ${JSON.stringify(trip)}`);
            assert.ok(trip.lowest >= H + 0.9, `it never left the bridge: ${JSON.stringify(trip)}`);
            return trip;
        });
    }

    // ---- 3. A ladder up a tower ----
    {
        const Z = 300;
        await build(-4, Z - 6, 20, Z + 6, [
            `fill 10 ${G} ${Z - 1} 12 ${G + 5} ${Z + 1} stone`,
            `fill 9 ${G} ${Z} 9 ${G + 5} ${Z} ${stage.block('ladder', { facing: 'west' })}`,
        ]);
        await placeAt(2, G, Z);
        await settled();

        await step('3: up a ladder to the top of a tower', async () => {
            const trip = await walk({ x: 11, y: G + 6, z: Z });
            assert.ok(trip.left <= 1.5, `it stopped ${trip.left} blocks short: ${JSON.stringify(trip)}`);
            // By the ladder: the tower and the ladder are as built, and nothing was put up beside them.
            const changed = [];
            for (let y = G; y <= G + 5; y++) {
                if (rawName(9, y, Z) !== 'ladder') changed.push(`9,${y},${Z}:${rawName(9, y, Z)}`);
                for (let x = 10; x <= 12; x++) for (let z = Z - 1; z <= Z + 1; z++) if (rawName(x, y, z) !== 'stone') changed.push(`${x},${y},${z}:${rawName(x, y, z)}`);
                for (const [x, z] of [[8, Z], [9, Z - 1], [9, Z + 1]]) if (rawName(x, y, z) !== 'air') changed.push(`${x},${y},${z}:${rawName(x, y, z)}`);
            }
            assert.deepEqual(changed, [], `it climbed the ladder, digging and placing nothing: ${JSON.stringify(trip)}\n  ${trip.routes.join('\n  ')}`);
            return trip;
        });
    }

    // ---- 4. A gap to jump ----
    {
        const Z = 400;
        await build(-4, Z - 6, 24, Z + 6, [
            `fill 0 ${H} ${Z - 1} 6 ${H} ${Z + 1} stone`,
            `fill 9 ${H} ${Z - 1} 15 ${H} ${Z + 1} stone`,
        ]);
        await placeAt(3, H + 1, Z);
        await settled();

        await step('4: over a gap of two blocks, high up: no fall', async () => {
            const trip = await walk({ x: 12, y: H + 1, z: Z });
            assert.ok(trip.left <= 1.5, `it stopped ${trip.left} blocks short: ${JSON.stringify(trip)}`);
            assert.ok(trip.lowest >= H + 0.5, `it made the jump: ${JSON.stringify(trip)}`);
            return trip;
        });
    }

    // ---- 5. Vines up a trunk ----
    {
        const Z = 500;
        await build(-4, Z - 6, 20, Z + 6, [
            `fill 10 ${G} ${Z - 1} 12 ${G + 5} ${Z + 1} dark_oak_log`,
            `fill 9 ${G} ${Z} 9 ${G + 5} ${Z} ${stage.block('vine', { east: true })}`,
        ]);
        await placeAt(2, G, Z);
        await settled();

        await step('5: up the vines on a trunk to its top', async () => {
            const trip = await walk({ x: 11, y: G + 6, z: Z });
            assert.ok(trip.left <= 1.5, `it stopped ${trip.left} blocks short: ${JSON.stringify(trip)}\n  ${trip.routes.join('\n  ')}`);
            // By the vines: the trunk and the vines are as built, and nothing was put up beside them.
            const changed = [];
            for (let y = G; y <= G + 5; y++) {
                if (rawName(9, y, Z) !== 'vine') changed.push(`9,${y},${Z}:${rawName(9, y, Z)}`);
                for (let x = 10; x <= 12; x++) for (let z = Z - 1; z <= Z + 1; z++) if (rawName(x, y, z) !== 'dark_oak_log') changed.push(`${x},${y},${z}:${rawName(x, y, z)}`);
                // Beside the vines there is air, or a vine that grew there while the scene ran: the bot holds none to place.
                for (const [x, z] of [[8, Z], [9, Z - 1], [9, Z + 1]]) if (!['air', 'vine'].includes(rawName(x, y, z))) changed.push(`${x},${y},${z}:${rawName(x, y, z)}`);
            }
            assert.deepEqual(changed, [], `it climbed the vines, digging and placing nothing: ${JSON.stringify(trip)}\n  ${trip.routes.join('\n  ')}`);
            return trip;
        });

        // ---- 6. Back down the vines ----
        // On top of the trunk, six blocks up: more than the pathfinder drops in one go. The bot saw the foot of the
        // trunk and the vines on its way up, as a player who climbed up knows the way down.
        await step('6: back down the vines it came up: climbed down, unhurt, nothing dug', async () => {
            const trip = await walk({ x: 2, y: G, z: Z });
            assert.ok(trip.left <= 1.5, `it stopped ${trip.left} blocks short: ${JSON.stringify(trip)}\n  ${trip.routes.join('\n  ')}`);
            assert.equal(trip.damage, 0, `it took no fall: ${JSON.stringify(trip)}\n  ${trip.routes.join('\n  ')}`);
            const changed = [];
            for (let y = G; y <= G + 5; y++) for (let x = 10; x <= 12; x++) for (let z = Z - 1; z <= Z + 1; z++) {
                if (rawName(x, y, z) !== 'dark_oak_log') changed.push(`${x},${y},${z}:${rawName(x, y, z)}`);
            }
            assert.deepEqual(changed, [], `the trunk is as built: ${JSON.stringify(trip)}`);
            return trip;
        });
    }

    // ---- 7. A pillar up out of a shaft ----
    {
        const Z = 700, DEPTH = 5;
        // A shaft one block across in a block of stone DEPTH high, its floor at the ground: the top is G + DEPTH.
        await build(-4, Z - 6, 20, Z + 6, [
            `fill 8 ${G} ${Z - 2} 12 ${G + DEPTH - 1} ${Z + 2} stone`,
            `fill 10 ${G} ${Z} 10 ${G + DEPTH - 1} ${Z} air`,
        ]);
        await placeAt(10, G, Z);
        await cmd(`clear ${NAME}`);
        await cmd(`give ${NAME} dirt 16`);
        await settled();

        await step('7: up out of a stone shaft with blocks and no pickaxe: a pillar, unhurt', async () => {
            const trip = await walk({ x: 11, y: G + DEPTH, z: Z }, { deadlineMs: 120000 });
            assert.ok(trip.left <= 1.5, `it stopped ${trip.left} blocks short: ${JSON.stringify(trip)}\n  ${trip.routes.join('\n  ')}`);
            assert.equal(trip.damage, 0, `it took no harm: ${JSON.stringify(trip)}`);
            // The pillar as it stands in the shaft: the bag can still hold the last block for a moment after the bot
            // has stepped off it onto the top, until the server's word of the placing comes.
            let pillar = 0;
            for (let y = G; y < G + DEPTH; y++) if (rawName(10, y, Z) === 'dirt') pillar++;
            assert.ok(pillar >= DEPTH - 1, `it built its way up: ${pillar} dirt in the shaft`);
            return { ...trip, used: 16 - count('dirt'), pillar };
        });
    }

    // ---- 8. and 9. Up a ladder that ends a block under the floor above: under a shut trapdoor, and in the open ----
    for (const { name, Z, hatched } of [
        { name: '8: up a ladder through a shut trapdoor: clicked open and out onto the floor, nothing dug', Z: 800, hatched: true },
        { name: '9: up a ladder that ends a block under the floor above: out onto it, nothing dug', Z: 900, hatched: false },
    ]) {
        const TOP = G + 5;
        // A block of stone five high with a shaft one block across and a ladder up its south wall. In 8, an oak
        // trapdoor is shut in the top over it, facing the ladder's way: open, it is climbed like the ladder on Java.
        // On Bedrock it isn't, so there, as in 9, the way out is a step onto the ladder's top, and a jump from it.
        await build(-4, Z - 6, 20, Z + 6, [
            `fill 8 ${G} ${Z - 2} 12 ${TOP} ${Z + 2} stone`,
            `fill 10 ${G} ${Z} 10 ${TOP - 1} ${Z} ${stage.block('ladder', { facing: 'north' })}`,
            `setblock 10 ${TOP} ${Z} ${hatched ? stage.block('oak_trapdoor', { facing: 'north', half: 'top' }) : 'air'}`,
        ]);
        await placeAt(10, G, Z, 0);
        await cmd(`clear ${NAME}`);
        await settled();

        await step(name, async () => {
            await placeAt(10, G, Z, 0);
            const hatch = bot.blockAt(new Vec3(10, TOP, Z));
            const trip = await walk({ x: 11, y: TOP + 1, z: Z }, { deadlineMs: 60000 });
            assert.ok(trip.left <= 0.9, `it stopped ${trip.left} blocks short (the hatch as built: ${hatch?.name} ${JSON.stringify(hatch?.getProperties?.())}): ${JSON.stringify(trip)}\n  ${trip.routes.join('\n  ')}`);
            assert.equal(trip.damage, 0, `it took no fall: ${JSON.stringify(trip)}`);
            const changed = [];
            if (hatched && !rawName(10, TOP, Z).endsWith('trapdoor')) changed.push(`10,${TOP},${Z}:${rawName(10, TOP, Z)}`);
            for (let y = G; y < TOP; y++) if (rawName(10, y, Z) !== 'ladder') changed.push(`10,${y},${Z}:${rawName(10, y, Z)}`);
            assert.deepEqual(changed, [], `the hatch and the ladder are as built: ${JSON.stringify(trip)}\n  ${trip.routes.join('\n  ')}`);
            return trip;
        });
    }

    // ---- 12. Down a ladder from the floor above ----
    {
        const Z = 1200, TOP = G + 5;
        // The ladder ends level with the floor above, and the wall it hangs on goes on up behind it.
        await build(-4, Z - 6, 20, Z + 6, [
            `fill 7 ${G} ${Z - 3} 13 ${TOP} ${Z + 1} stone`,
            `fill 7 ${TOP + 1} ${Z + 1} 13 ${TOP + 3} ${Z + 1} stone`,
            `fill 10 ${G} ${Z} 10 ${TOP} ${Z} ${stage.block('ladder', { facing: 'north' })}`,
        ]);
        await placeAt(10, G, Z, 0);
        await cmd(`clear ${NAME}`);
        await settled();

        await step('12: down a ladder from the floor above, from in front of it and from both sides, nothing dug', async () => {
            await placeAt(10, G, Z, 0);
            const seconds = [];
            for (const [side, x, z] of [['in front', 10, Z - 2], ['west', 8, Z], ['east', 12, Z]]) {
                // First to the ladder's head: from the foot of the shaft, the floor up there is out of sight.
                const head = await walk({ x: 10, y: TOP + 1, z: Z - 1 }, { deadlineMs: 60000 });
                assert.ok(head.left <= 0.9, `on the way up the ladder it stopped ${head.left} blocks short: ${JSON.stringify(head)}\n  ${head.routes.join('\n  ')}`);
                await settled();
                const up = await walk({ x, y: TOP + 1, z }, { deadlineMs: 60000 });
                assert.ok(up.left <= 0.9, `on the way up to the spot ${side} it stopped ${up.left} blocks short: ${JSON.stringify(up)}\n  ${up.routes.join('\n  ')}`);
                await settled();
                // A walk is over within a block of its end: here, on the ladder's lowest rung.
                const down = await walk({ x: 10, y: G, z: Z }, { deadlineMs: 60000 });
                assert.ok(down.left <= 1.2, `from ${side} it stopped ${down.left} blocks short of the ladder's foot: ${JSON.stringify(down)}\n  ${down.routes.join('\n  ')}`);
                assert.equal(head.damage + up.damage + down.damage, 0, `it took no fall from ${side}: ${JSON.stringify(down)}`);
                seconds.push(`${side} ${down.seconds}`);
            }
            const changed = [];
            for (let y = G; y <= TOP; y++) if (rawName(10, y, Z) !== 'ladder') changed.push(`10,${y},${Z}:${rawName(10, y, Z)}`);
            assert.deepEqual(changed, [], 'the ladder is as built');
            return { seconds };
        });
    }

    // ---- 10. Too hungry to sprint ----
    {
        const Z = 1000;
        await build(-4, Z - 4, 24, Z + 10, [
            `fill 0 ${H} ${Z - 1} 6 ${H} ${Z + 6} stone`,
            `fill 9 ${H} ${Z - 1} 15 ${H} ${Z + 6} stone`,
            `fill 7 ${H} ${Z + 5} 8 ${H} ${Z + 6} stone`, // the way round, at the far side
        ]);
        await placeAt(3, H + 1, Z);
        await settled();

        await step('10: too hungry to sprint, it goes round the gap by the bridge without a sprint; fed, it sprints again', async () => {
            await placeAt(3, H + 1, Z);
            await cmd(`clear ${NAME}`);
            await stage.noSpawning();
            await cmd('difficulty easy'); // nobody gets hungry in a peaceful world
            await stage.giveEffect(NAME, 'hunger', 60, 255);
            await waitFor(() => bot.food <= 6, 60000, () => `the bot has ${bot.food} food still`);
            await stage.clearEffects(NAME);
            await delay(500);
            // Every sprint the server is told of, as each edition's client tells it.
            let sprints = 0;
            const send = EDITION === 'bedrock' ? 'queue' : 'write', sent = bot._client[send].bind(bot._client);
            bot._client[send] = (name, params, ...rest) => {
                if (name === 'entity_action' && params.actionId === 'start_sprinting') sprints++;
                if (name === 'player_auth_input' && (Array.isArray(params.input_data) ? params.input_data.includes('start_sprinting') : params.input_data?.start_sprinting)) sprints++;
                return sent(name, params, ...rest);
            };
            try {
                const food = bot.food, trip = await walk({ x: 12, y: H + 1, z: Z });
                assert.ok(trip.left <= 1.5, `it stopped ${trip.left} blocks short: ${JSON.stringify(trip)}\n  ${trip.routes.join('\n  ')}`);
                assert.ok(trip.lowest >= H + 0.9, `it went round, not over: ${JSON.stringify(trip)}\n  ${trip.routes.join('\n  ')}`);
                assert.equal(sprints, 0, `no sprint at ${food} food: ${JSON.stringify(trip)}`);
                await cmd(`give ${NAME} cooked_beef 2`);
                await delay(700);
                const meal = await act('test:eat', () => skills.consume(bot, 'cooked_beef'));
                await waitFor(() => bot.food > 6, 5000, () => `the meal left the bot at ${bot.food} food: ${meal.text}`);
                const back = await walk({ x: 3, y: H + 1, z: Z });
                assert.ok(back.left <= 1.5, `it stopped ${back.left} blocks short: ${JSON.stringify(back)}\n  ${back.routes.join('\n  ')}`);
                assert.ok(sprints > 0, `it sprints again at ${bot.food} food: ${JSON.stringify(back)}`);
                return { food, seconds: trip.seconds, fed: bot.food, secondsBack: back.seconds, sprintsBack: sprints };
            } finally {
                bot._client[send] = sent;
                await cmd('difficulty peaceful');
            }
        });
    }

    // ---- 11. A bridge of netherrack ----
    {
        const Z = 1100;
        await build(-4, Z - 6, 24, Z + 6, [
            `fill 0 ${H} ${Z - 1} 6 ${H} ${Z + 1} stone`,
            `fill 11 ${H} ${Z - 1} 17 ${H} ${Z + 1} stone`,
        ]);
        await placeAt(3, H + 1, Z);
        await cmd(`clear ${NAME}`);
        await cmd(`give ${NAME} netherrack 16`);
        await settled();

        await step('11: over a gap of four blocks with only netherrack in the bag: a bridge of it, no fall', async () => {
            const trip = await walk({ x: 14, y: H + 1, z: Z });
            assert.ok(trip.left <= 1.5, `it stopped ${trip.left} blocks short: ${JSON.stringify(trip)}\n  ${trip.routes.join('\n  ')}`);
            assert.ok(trip.lowest >= H + 0.5, `it never fell: ${JSON.stringify(trip)}`);
            const laid = [];
            for (let x = 7; x <= 10; x++) for (let z = Z - 1; z <= Z + 1; z++) if (rawName(x, H, z) === 'netherrack') laid.push(`${x},${z}`);
            assert.ok(laid.length > 0, `on netherrack: ${JSON.stringify(trip)}`);
            return { ...trip, laid };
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
