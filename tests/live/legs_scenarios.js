// SPDX-License-Identifier: CC0-1.0
// Live checks of fair legs against a real server, on either edition (no model calls, free to run).
//   node tests/live/legs_scenarios.js [--edition=java|bedrock] [--port=55932] [--only=7,8] [--story] [--repeat=10]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
// The unit tests run the pathfinder's search on hand-built worlds. These run the whole thing: real chunk
// data, the real recorder filling world memory on its own timer, the real travel skill a command would
// call, and the pathfinder actually walking. Scenes on the flat ground of a fresh world, each in a
// place of its own so that what the bot remembers of one says nothing about the next:
//
//   1. A bank of dirt across the way, hollow or solid, which look alike from outside. The route the bot
//      plans must be the same for both. (Stock planning tells them apart; that is recorded for contrast.)
//   2. A stone wall across the way, too far off to have been seen when the bot sets out. It plans
//      straight at the goal, sees the wall as it comes near, plans again and walks round. Nothing is dug.
//   3. A trench across the way, the same. The bot must go round it without falling in.
//   4. A trip to somewhere well beyond the chunks the server has sent. Stock planning cannot plan into
//      chunks it has not been sent; fair legs treat them as what they are to the bot, country not seen yet.
//   5. A drift of powder snow across the way, which the bot walks round; and a wide one it has sunk into,
//      which it digs its way out of.
//   6. A frozen pond over a sealed chamber the bot starts in, never having seen the pond. Digging up toward a
//      goal on the ice, it opens into the pond; it plugs the hole and does not drown.
//   7. Gravel fallen onto the bot, at its feet and head, in a deposit with gravel over every block round it.
//      It digs its way out.
//   8. A frozen pond, with the bot in the water under the ice. It breaks through the ice and climbs out.
//   9. Deep snow across the way and on the steps of a hill. The bot digs the snow it can't step up onto.
//   9b. A wall of snow blocks across a corridor, with empty hands. The bot digs through it.
//   9c. Snow three layers deep in under low leaves. The bot clears the snow it has no room to stand on.
//  10. A stone pit with the bot at its bottom and nothing in its hands. It digs its way out by hand.
//  10b. A log left of a felled trunk, four blocks over the grass under a tree's leaves, with the bot on top of it. A
//      walk drops three blocks at most, so it hops down only because stuck recovery lets it.
//  10c. The same nine blocks up. It takes the fall it can stand once nothing else led out.
//  10d. A stair dug from a tunnel into a hill of stone up to a chamber in it, with a pickaxe that breaks halfway. The bot
//      digs the rest of the way by hand, one block after another, though the stair behind it leads out to the whole plain.
//  11. A corridor a block wide that bends, the bot short of the bend, never having looked round it. It walks
//      up to the bend and on round it.
//  12. The bot on a pillar it stands on beside a mass of stone, with the goal on top of the mass. It bridges or
//      builds a little higher, never on up into the sky.
//  13. A staircase the bot climbed, up to just under a frozen pond, and then the pond let down it. From the ice
//      the bot gets back down to where it started, its own way under water and shut at the top.
//  15. A crevasse roofed with brittle ice, which cracks under whoever stands on it and then gives way. The bot
//      walks round it; walled in with it, it crosses in one go; and left standing on it, it steps off.
//  16. An ice crystal in shallow water, less than half a block high, with the bot standing on it. It walks off
//      through the water to the firm ground.
//  17. A stone tunnel shut off from the daylight. It is dark to the bot, and no longer once it has set a torch down.
//  18. The Nether and the End, which have no sky. Having looked about under a high roof, or none, the bot takes itself for out
//      in the open, and in a small hollow in the rock for deep in it.
//
// The trail is switched off here (no travel guide), so every walk is planned by the pathfinder and what is
// checked is the legs alone. tests/live/navigator_scenarios.js runs the trail and the legs together.
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import pf from 'mineflayer-pathfinder';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor } from './stage.js';
import { traceOf } from './trace.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { recorderOf, storeOf } from '../../src/agent/memory/handle.js';
import { tempDir } from '../helpers/temp_dir.js';
import { failedStep, repeated } from '../helpers/step_repeat.js';

const port = Number(process.argv.find(a => a.startsWith('--port='))?.split('=')[1] || 55932);
const NAME = 'Strider';
const results = [];
// --only=7,8 runs only the scenes named (by the number their steps start with), to look into one of them.
const only = process.argv.find(a => a.startsWith('--only='))?.split('=')[1].split(',');
// --story prints the story of scenes 7 and 8 (what happened, second by second) even when they pass.
const STORY = process.argv.includes('--story');
const step = async (name, fn) => {
    if (only && !/^after all/.test(name) && !only.some(n => name.startsWith(`${n}:`) || new RegExp(`^${n}[b-z]:`).test(name))) return;
    const started = Date.now();
    const details = await repeated(fn, { trace }).catch(error => failedStep(name, error));
    const result = { name, status: 'passed', durationMs: Date.now() - started, ...(details || {}) };
    results.push(result);
    console.log(JSON.stringify(result));
};

const stage = await openStage({ port });
let bot, trace;
try {
    setSettings({ ...rootSettings, ...stage.settings, ...fairPlaySettings(), world_memory: true });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
    const { fairLegsOf } = await import('../../src/agent/legs/points.js');
    const { installRouting, routing } = await import('../../src/agent/corridor/install.js');
    const { kernelOf } = await import('../../src/agent/framework/index.js');
    const { STRETCH_FROM } = await import('../../src/agent/legs/stretches.js');
    const { MemoryBank } = await import('../../src/agent/memory_bank.js');
    const { TRAVEL_GUIDE } = await import('../../src/agent/library/points.js');
    const { silence } = await import('../helpers/slots.js');
    const skills = await import('../../src/agent/library/skills.js');
    const { onBrittleIce } = await import('../../src/agent/library/brittle_ice.js');
    const { editionOf } = await import('../../src/agent/edition/index.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    await stage.noSpawning(); // an animal that wanders over brittle ice cracks it as a player does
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
    const handle = fairPlayAsAtStart(agent, { memoryDir: tempDir('legs-live-') });
    assert.ok(handle?.legs && fairLegsOf(bot) === handle.legs, 'strict fair play gives the bot fair legs');
    silence(bot, TRAVEL_GUIDE); // the legs alone: no walk here follows the trail
    trace = traceOf(bot);

    const act = (label, fn) => agent.actions.runAction(label, fn, { timeout: 3 });
    const rawName = (x, y, z) => bot.blockAt(new Vec3(x, y, z))?.name; // the test may peek at the truth
    const settled = async () => { await delay(400); await waitFor(() => !recorderOf(agent).busy, 20000, () => 'the look-around never finished'); await delay(300); };
    const distanceTo = spot => bot.entity.position.distanceTo(new Vec3(spot.x + 0.5, spot.y, spot.z + 0.5));

    // The flat world's ground: the bot stands on grass, with two blocks of dirt and then bedrock under it.
    await cmd(`tp ${NAME} 0.5 -60 0.5 -90 0`);
    await delay(2500);
    const G = Math.floor(bot.entity.position.y + 0.01);
    assert.equal(rawName(0, G - 1, 0), 'grass_block', `the bot stands on grass (feet at y ${G})`);

    /** Moves the bot to a scene's starting spot, facing east, and waits for the chunks there. */
    const placeAt = async (x, z) => {
        bot.pathfinder.setGoal(null);
        bot.clearControlStates();
        await cmd(`tp ${NAME} ${x + 0.5} ${G} ${z + 0.5} -90 0`);
        // The move shows on the bot when the server's word of it has come, which on a busy machine can be late.
        await waitFor(() => Math.hypot(bot.entity.position.x - (x + 0.5), bot.entity.position.z - (z + 0.5)) < 1, 20000, () => `the bot was never moved to ${x}, ${z}`);
        await delay(2500);
    };
    /**
     * Builds a scene while the bot is somewhere else: bare flat ground over the box, whatever the world put
     * there, and then the scene's own blocks. The bot must not watch. A bot that saw the bare ground and then
     * the bank go up on it would remember the ground under the bank as open, and that memory, not the bank,
     * would be what the test measured. So the server is told to keep the scene's chunks loaded, which is
     * what lets the console build there with no player near.
     */
    const build = async (x0, z0, x1, z1, commands) => {
        await stage.keepLoaded(x0, z0, x1, z1);
        await cmd(`fill ${x0} ${G} ${z0} ${x1} ${G + 5} ${z1} air`);
        await cmd(`fill ${x0} ${G - 1} ${z0} ${x1} ${G - 1} ${z1} grass_block`);
        await cmd(`fill ${x0} ${G - 3} ${z0} ${x1} ${G - 2} ${z1} dirt`);
        for (const command of commands) await cmd(command);
        await stage.clearEntities();
        await stage.letGo();
    };
    /** The whole of a route search, as the cells of the route. */
    const plan = (goal, movements = new pf.Movements(bot)) => {
        let last = null;
        for (const { result } of bot.pathfinder.getPathFromTo(movements, bot.entity.position, goal, { timeout: 5000, tickTimeout: 5000 })) last = result;
        return { status: last.status, cost: Number(last.cost.toFixed(1)), cells: last.path.map(node => node.hash), dug: last.path.flatMap(node => node.toBreak.map(p => `${p.x},${p.y},${p.z}`)) };
    };
    /**
     * Walks the bot to a spot with the travel skill, and says what happened on the way: the first route
     * the pathfinder took up, how often the route was planned again and why, how low the bot got.
     */
    const walk = async (spot, { deadlineMs = 90000 } = {}) => {
        // The first route the pathfinder hands out, and the first one that is a search's whole answer: a search
        // that takes longer than one tick hands out how far it has got first, and goes on.
        let firstRoute = null, firstWhole = null, lowest = Infinity;
        const resets = {};
        const onUpdate = result => {
            const cells = result.path.map(node => node.hash);
            firstRoute ??= cells;
            if (result.status !== 'partial') firstWhole ??= cells;
        };
        const onReset = reason => { resets[reason] = (resets[reason] ?? 0) + 1; };
        const onMove = () => { lowest = Math.min(lowest, bot.entity.position.y); };
        bot.on('path_update', onUpdate); bot.on('path_reset', onReset); bot.on('move', onMove);
        const replansBefore = handle.legs?.replans ?? 0;
        const started = Date.now();
        let timer;
        const deadline = new Promise(resolve => { timer = setTimeout(() => { agent.requestInterrupt(); resolve({ text: 'deadline' }); }, deadlineMs); });
        const result = await Promise.race([act('test:walk', () => skills.goToPosition(bot, spot.x, spot.y, spot.z, 1)), deadline]);
        clearTimeout(timer);
        bot.off('path_update', onUpdate); bot.off('path_reset', onReset); bot.off('move', onMove);
        const trip = {
            text: (result.text ?? result.message ?? '').trim(), firstRoute, firstWholeSteps: firstWhole?.length ?? null, resets, lowest: Number(lowest.toFixed(2)),
            replans: (handle.legs?.replans ?? 0) - replansBefore, seconds: Number(((Date.now() - started) / 1000).toFixed(1)),
            left: Number(distanceTo(spot).toFixed(1)),
        };
        // The way the bot set out: the first search's whole answer, which it stands and waits for. Kept out of
        // the trip's listed fields, as a scene's result is the trip spread out.
        Object.defineProperty(trip, 'setOut', { value: firstWhole ?? firstRoute ?? [] });
        return trip;
    };
    /** Every cell in a box that is not what `expected(x, y, z)` says was built. */
    const changed = (x0, z0, x1, z1, expected) => {
        const cells = [];
        for (let x = x0; x <= x1; x++) for (let y = G - 3; y <= G + 4; y++) for (let z = z0; z <= z1; z++) {
            const name = rawName(x, y, z), want = expected(x, y, z);
            // Grass under a wall turns to dirt by itself: not a change anyone made.
            if (name !== want && !(want === 'grass_block' && name === 'dirt')) cells.push(`${x},${y},${z}:${name}`);
        }
        return cells;
    };
    const ground = y => (y === G - 1 ? 'grass_block' : y < G - 1 ? 'dirt' : 'air');
    /**
     * Waits for the server to have sent every chunk of a box. A scene's far edge can be in the last chunk the
     * server's view distance reaches, and on a busy machine that chunk came a few seconds after the bot was put
     * in place: its blocks read as nothing, and the scene was taken for not built.
     */
    const sent = (x0, z0, x1, z1) => waitFor(() => {
        for (let x = x0; x <= x1 + 15; x += 16) for (let z = z0; z <= z1 + 15; z += 16) {
            if (rawName(Math.min(x, x1), G - 1, Math.min(z, z1)) === undefined) return false;
        }
        return true;
    }, 20000, () => `the chunks from ${x0}, ${z0} to ${x1}, ${z1} never came`);

    // ---- 1. The bank: hollow or solid, the plan is the same ----
    {
        const Z = 100;
        const inBank = (x, y, z) => x >= 6 && x <= 14 && z >= Z - 14 && z <= Z + 14 && y >= G && y <= G + 3;
        const inHollow = (x, y, z) => x >= 7 && x <= 13 && z >= Z - 13 && z <= Z + 13 && y >= G && y <= G + 2;
        const goal = new pf.goals.GoalNear(20, G, Z, 1);
        await build(-6, Z - 20, 26, Z + 20, [`fill 6 ${G} ${Z - 14} 14 ${G + 3} ${Z + 14} dirt`]);
        await placeAt(0, Z);
        // These plans are asked of the route search directly, not through a walk, so the bot doesn't glance
        // at the ground ahead first as it does when it sets off: it looks down that way here, as a player would.
        await bot.look(-Math.PI / 2, -0.6, true);
        await settled();

        // What the bot takes the ground round the bank for, as rows of runs ("x from..to: what"), with where it
        // stands: the two ways round the bank cost the same, so which a plan takes turns on this alone.
        const picture = () => {
            const rows = [`at ${bot.entity.position.x.toFixed(2)}, ${bot.entity.position.z.toFixed(2)}`];
            for (const z of [Z - 16, Z - 15, Z - 14, Z - 1, Z, Z + 1, Z + 14, Z + 15, Z + 16]) {
                const runs = [];
                for (let x = 0; x <= 21; x++) {
                    const note = `${handle.legs.cellNote(x, G, z)} / ${handle.legs.cellNote(x, G - 1, z)}`;
                    if (runs.at(-1)?.note === note) runs.at(-1).to = x; else runs.push({ from: x, to: x, note });
                }
                rows.push(`z ${z}: ${runs.map(run => `${run.from}..${run.to} ${run.note}`).join('; ')}`);
            }
            return rows.join('\n');
        };

        await step('1: a solid bank and a hollow one look alike, and the bot plans the same way through both', async () => {
            const before = picture();
            const solid = plan(goal);
            await cmd(`fill 7 ${G} ${Z - 13} 13 ${G + 2} ${Z + 13} air`); // hollow it out, unseen
            await settled();
            assert.equal(rawName(10, G, Z), 'air', 'the bank really is hollow now');
            const hollow = plan(goal);
            assert.equal(solid.status, 'success');
            // The bank lies evenly to either side of the bot and of the goal, so the ways round its two ends are
            // one as good as the other, cell for cell: a plan may take either.
            const roundTheOtherEnd = cells => cells.map(cell => { const [x, y, z] = cell.split(',').map(Number); return `${x},${y},${2 * Z - z}`; });
            const sameWay = hollow.cells.join() === solid.cells.join() || hollow.cells.join() === roundTheOtherEnd(solid.cells).join();
            if (!sameWay) {
                console.log(`the plans differ: solid cost ${solid.cost}, hollow cost ${hollow.cost}\nbefore the solid plan:\n${before}\nbefore the hollow plan:\n${picture()}`);
                assert.deepEqual(hollow.cells, solid.cells, 'the same route');
            }
            assert.equal(hollow.cost, solid.cost);
            assert.equal(storeOf(agent).cells.read(10, G, Z), null, 'the inside of the bank is not in memory');
            // Behind the face it sees, the bot takes the bank to go on (a player can't see into it either), so a
            // route through it digs its way; it never walks through the hollow as though it knew. The bank is taken
            // to go on only so deep behind its face (eight blocks), and past that it is open ground the bot has
            // never seen, as land past a ridge is: a route seeing all round may cut a far corner of a long bank
            // there. Such a cell is walked through as unknown, never as known to be hollow, in both banks alike.
            const dug = new Set(solid.dug);
            const walkedIn = solid.cells.filter(cell => inBank(...cell.split(',').map(Number))
                && !(dug.has(cell) && dug.has(cell.replace(/^(-?\d+),(-?\d+),/, (all, x, y) => `${x},${Number(y) + 1},`))));
            const known = walkedIn.filter(cell => !handle.legs.believed(...cell.split(',').map(Number)).unseen);
            assert.deepEqual(known, [], `every cell of the route inside the bank is dug, or never seen: ${solid.dug}`);

            // For contrast, the same two searches as stock Mindcraft makes them, over every loaded block.
            kernelOf(agent).remove(routing.name);
            const stockHollow = plan(goal);
            await cmd(`fill 7 ${G} ${Z - 13} 13 ${G + 2} ${Z + 13} dirt`);
            await delay(800);
            const stockSolid = plan(goal);
            installRouting(agent);
            assert.notDeepEqual(stockHollow.cells, stockSolid.cells, 'stock planning knows which bank is hollow');
            return {
                fair: { cost: solid.cost, steps: solid.cells.length, dug: solid.dug },
                stock: { hollow: { cost: stockHollow.cost, steps: stockHollow.cells.length, throughBank: stockHollow.cells.some(cell => inHollow(...cell.split(',').map(Number))) },
                    solid: { cost: stockSolid.cost, steps: stockSolid.cells.length, throughBank: stockSolid.cells.some(cell => inHollow(...cell.split(',').map(Number))) } },
            };
        });
    }

    // ---- 2. A wall not seen from the start ----
    {
        const Z = 200;
        const inWall = (x, y, z) => x === 30 && z >= Z - 10 && z <= Z + 10 && y >= G && y <= G + 2;
        const expected = (x, y, z) => (inWall(x, y, z) ? 'stone' : ground(y));
        const goal = { x: 42, y: G, z: Z };
        await build(-6, Z - 16, 48, Z + 16, [`fill 30 ${G} ${Z - 10} 30 ${G + 2} ${Z + 10} stone`]);
        await placeAt(0, Z);
        await settled();

        await step('2: a wall too far off to see is planned straight through, then seen, and walked round', async () => {
            await sent(-6, Z - 16, 48, Z + 16);
            assert.deepEqual(changed(-6, Z - 16, 48, Z + 16, expected), [], 'the scene is as built');
            assert.equal(storeOf(agent).cells.read(30, G, Z), null, 'the bot has not seen the wall');
            const trip = await walk(goal);
            assert.ok(trip.left <= 2, `it stopped ${trip.left} blocks short: ${trip.text}`);
            // Through the wall anywhere along it: a route that steps a cell aside and back costs the same as one
            // that doesn't, and the search may hand over either.
            assert.ok(trip.setOut.some(cell => inWall(...cell.split(',').map(Number))), `it set out for the goal through where the wall is: ${trip.setOut.join(' ')}`);
            // Planned again when it saw the wall: by fair legs' own look at the way ahead, or by the pathfinder
            // itself when a block near the route changed (grass the flat world turns to dirt, say) and the new
            // plan was made over what the bot had seen by then. Either is a new plan; a route that went through
            // the wall and a walk that dug nothing show it came after the wall was seen.
            const resets = Object.values(trip.resets ?? {}).reduce((a, b) => a + b, 0);
            assert.ok(trip.replans + resets >= 1, `and planned again when it saw the wall: ${JSON.stringify({ ...trip, firstRoute: trip.firstRoute.length, why: handle.legs?.replanWhy })}`);
            assert.deepEqual(changed(-6, Z - 16, 48, Z + 16, expected), [], 'nothing was dug or placed');
            assert.equal(storeOf(agent).cells.read(30, G, Z), 'stone', 'the wall is in memory now');
            const { firstRoute, ...rest } = trip;
            return { ...rest, firstRouteSteps: firstRoute.length };
        });

        await step('2b: sent again from the start, it remembers the wall and plans round it from the first step', async () => {
            await placeAt(0, Z);
            await settled();
            const trip = await walk(goal);
            assert.ok(trip.left <= 2, `it stopped ${trip.left} blocks short: ${trip.text}`);
            assert.ok(!trip.firstRoute.some(cell => inWall(...cell.split(',').map(Number))), 'the first route does not cross the wall');
            assert.deepEqual(changed(-6, Z - 16, 48, Z + 16, expected), [], 'nothing was dug or placed');
            const { firstRoute, ...rest } = trip;
            return { ...rest, firstRouteSteps: firstRoute.length };
        });
    }

    // ---- 3. A trench not seen from the start ----
    {
        const Z = 300;
        const inTrench = (x, y, z) => x >= 30 && x <= 34 && z >= Z - 8 && z <= Z + 8 && y >= G - 3 && y <= G - 1;
        const expected = (x, y, z) => (inTrench(x, y, z) ? 'air' : ground(y));
        const goal = { x: 44, y: G, z: Z };
        await build(-6, Z - 16, 50, Z + 16, [`fill 30 ${G - 3} ${Z - 8} 34 ${G - 1} ${Z + 8} air`]);
        await placeAt(0, Z);
        await settled();

        await step('3: a trench across the way is seen in time and walked round, not fallen into', async () => {
            await sent(-6, Z - 16, 50, Z + 16);
            assert.deepEqual(changed(-6, Z - 16, 50, Z + 16, expected), [], 'the scene is as built');
            const trip = await walk(goal);
            assert.ok(trip.left <= 2, `it stopped ${trip.left} blocks short: ${trip.text}`);
            assert.ok(trip.setOut.some(cell => { const [x, y, z] = cell.split(',').map(Number); return inTrench(x, y - 1, z); }), `it set out for the goal over where the trench is: ${trip.setOut.join(' ')}`);
            assert.ok(trip.replans >= 1, 'and planned again when it saw the trench');
            assert.ok(trip.lowest >= G - 0.1, `it never left the level ground (lowest y ${trip.lowest})`);
            assert.deepEqual(changed(-6, Z - 16, 50, Z + 16, expected), [], 'nothing was dug or placed');
            const { firstRoute, ...rest } = trip;
            return { ...rest, firstRouteSteps: firstRoute.length };
        });
    }

    // ---- 4. Beyond what the server has sent ----
    {
        const Z = 400;
        // The bot starts at the east side of its chunk, and the goal is in the first chunk east of it that the
        // server has not sent: as near as a goal beyond the loaded chunks can be, so that on either edition's
        // view distance it is walked as one trip, not a stretch at a time.
        const START_X = 15;
        await placeAt(START_X, Z);
        await settled();
        let edge = 16;
        while (edge < 400 && bot.blockAt(new Vec3(edge, G - 1, Z)) !== null) edge += 16;
        const goal = { x: edge + 10, y: G, z: Z };
        const far = goal.x - START_X;

        await step('4: a trip to beyond the loaded chunks is planned at once and walked', async () => {
            assert.equal(bot.blockAt(new Vec3(goal.x, G - 1, Z)), null, 'the goal is in a chunk the server has not sent');
            assert.ok(far <= STRETCH_FROM, `the goal, ${far} blocks off, is near enough to be one trip`);
            const trip = await walk(goal, { deadlineMs: 120000 });
            assert.ok(trip.left <= 2, `it stopped ${trip.left} blocks short: ${trip.text}`);
            // A walk that digs nothing: one that places nothing either, when there is one, or one that may place.
            assert.match(trip.text, /Found (?:non-destructive path|a path that breaks no blocks)/);
            // One search, to the goal: not a route to the edge of the loaded chunks and another from there. How
            // many ticks the search took is the machine's speed, so it is the first whole answer that counts.
            assert.ok(trip.firstWholeSteps >= far - 10, `the first search already led to the goal (${trip.firstWholeSteps} steps; ${trip.firstRoute?.length} in its first tick)`);
            const { firstRoute, ...rest } = trip;
            return { ...rest, far, firstRouteSteps: firstRoute.length };
        });

        await step('for comparison: the same trip as stock Mindcraft plans it', async () => {
            // Recorded, not asserted: it is here to show what scene 4 changes.
            kernelOf(agent).remove(routing.name);
            await placeAt(START_X, Z + 60);
            const trip = await walk({ x: goal.x, y: G, z: Z + 60 }, { deadlineMs: 120000 });
            installRouting(agent);
            const { firstRoute, ...rest } = trip;
            return { ...rest, firstRouteSteps: firstRoute?.length ?? 0 };
        });
    }

    // ---- 5. Powder snow ----
    {
        // Powder snow looks like snow and holds nobody up: a player who walks onto it sinks in. Snowy slopes
        // have it level with the ground round it, so here it fills a pit two blocks deep in the grass.
        const Z = 500;
        const drift = (x0, z0, x1, z1) => `fill ${x0} ${G - 2} ${z0} ${x1} ${G - 1} ${z1} powder_snow`;
        const powderAt = (x0, z0, x1, z1) => {
            let count = 0;
            for (let x = x0; x <= x1; x++) for (let y = G - 2; y <= G - 1; y++) for (let z = z0; z <= z1; z++) if (rawName(x, y, z) === 'powder_snow') count++;
            return count;
        };
        /** Walks to a spot, noting every time the bot's feet or head are in powder snow on the way. */
        const walkWatchingSnow = async spot => {
            let inSnow = 0;
            const onMove = () => {
                const p = bot.entity.position;
                if (rawName(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)) === 'powder_snow'
                    || rawName(Math.floor(p.x), Math.floor(p.y + 1.6), Math.floor(p.z)) === 'powder_snow') inSnow++;
            };
            bot.on('move', onMove);
            const trip = await walk(spot);
            bot.off('move', onMove);
            const { firstRoute, ...rest } = trip;
            return { ...rest, inSnow };
        };
        await build(-6, Z - 16, 50, Z + 46, [drift(20, Z - 6, 26, Z + 6), drift(20, Z + 30, 34, Z + 44)]);

        await step('5: a drift of powder snow across the way is walked round, not waded through', async () => {
            await placeAt(0, Z);
            await settled();
            const trip = await walkWatchingSnow({ x: 40, y: G, z: Z });
            assert.ok(trip.left <= 2, `it stopped ${trip.left} blocks short: ${trip.text}`);
            assert.equal(trip.inSnow, 0, 'it never set foot in the powder snow');
            assert.equal(powderAt(20, Z - 6, 26, Z + 6), 7 * 2 * 13, 'and dug none of it');
            return trip;
        });

        await step('5b: sunk into a wide drift, the bot digs its own way out', async () => {
            await placeAt(0, Z + 37);
            await cmd(`tp ${NAME} 27.5 ${G - 2} ${Z + 37.5} -90 0`);
            await delay(2500);
            await settled();
            assert.equal(rawName(27, G - 1, Z + 37), 'powder_snow', 'its head is in the snow');
            const trip = await walkWatchingSnow({ x: 44, y: G, z: Z + 37 });
            assert.ok(trip.left <= 2, `it stopped ${trip.left} blocks short: ${trip.text}`);
            const dug = 15 * 2 * 15 - powderAt(20, Z + 30, 34, Z + 44);
            assert.ok(dug >= 2, `it dug its way through the snow (${dug} blocks)`);
            return { ...trip, dug };
        });
    }

    // ---- 6. A frozen pond over a cave ----
    {
        // A mass of stone with a pond on top, frozen over, and a sealed chamber in the stone under it: four
        // blocks of rock between the chamber's roof and the pond's bed. The bot starts in the chamber, never
        // having seen the pond, with the goal on the ice above. Its route digs up, through ground it takes for
        // rock, and opens into the pond. A player puts a block back into a hole water runs in by and goes
        // another way. A bot that dug up into a frozen lake this way dug on along its own flooding tunnel, under
        // the water, and drowned.
        const Z = 600;
        const pondCell = (x, y, z) => x >= 12 && x <= 18 && z >= Z - 3 && z <= Z + 3 && y >= G + 6 && y <= G + 7;
        await build(4, Z - 10, 26, Z + 10, [
            `fill 10 ${G} ${Z - 5} 20 ${G + 8} ${Z + 5} stone`,
            `fill 12 ${G + 6} ${Z - 3} 18 ${G + 7} ${Z + 3} water`,
            `fill 12 ${G + 8} ${Z - 3} 18 ${G + 8} ${Z + 3} ice`,
            `fill 15 ${G} ${Z} 15 ${G + 1} ${Z} air`,
        ]);

        await step('6: digging up into a pond it never saw, the bot plugs the hole the water comes in by, and does not drown', async () => {
            await cmd(`clear ${NAME}`);
            await cmd(`give ${NAME} stone_pickaxe`);
            await cmd(`give ${NAME} cobblestone 64`);
            await placeAt(15, Z);
            await settled();
            assert.equal(rawName(15, G + 6, Z), 'water', 'the pond is there');
            assert.equal(storeOf(agent).cells.read(15, G + 6, Z), null, 'and the bot has not seen it');
            let died = false, lowestAir = Infinity;
            const onDeath = () => { died = true; };
            const onAir = () => { if (Number.isFinite(bot.oxygenLevel)) lowestAir = Math.min(lowestAir, bot.oxygenLevel); };
            bot.on('death', onDeath); bot.on('breath', onAir); bot.on('move', onAir);
            // What happened, second by second, and every water or plug change in the stone: printed, for a
            // failure to be read from.
            const started = Date.now(), story = [];
            // Water outside the pond, as the bot's world has it: the holes open at this moment.
            const leaksNow = () => {
                const cells = [];
                for (let x = 10; x <= 20; x++) for (let y = G; y <= G + 5; y++) for (let z = Z - 5; z <= Z + 5; z++)
                    if (!pondCell(x, y, z) && /water/.test(rawName(x, y, z) ?? '')) cells.push(`${x},${y},${z}`);
                return cells;
            };
            let lastLeaks = '';
            // When each hole was first seen open, by the second.
            const openSince = new Map();
            const at = () => ((Date.now() - started) / 1000).toFixed(1);
            const sampler = setInterval(() => {
                const p = bot.entity.position;
                story.push(`${at()} feet ${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)} head ${rawName(Math.floor(p.x), Math.floor(p.y + 1.6), Math.floor(p.z))} air ${bot.oxygenLevel} hp ${bot.health?.toFixed(1)} breach ${handle.legs.replanWhy.breach ?? 0} underground ${handle.legs.underground() ?? 'no'}`);
                const open = leaksNow();
                for (const cell of open) if (!openSince.has(cell)) openSince.set(cell, Date.now());
                for (const cell of openSince.keys()) if (!open.includes(cell)) openSince.delete(cell);
                const leaking = open.join(' ');
                if (leaking !== lastLeaks) story.push(`${at()} open ${leaking || 'none'}`);
                lastLeaks = leaking;
            }, 1000);
            const onChange = (before, now) => {
                const q = now?.position;
                if (!before || !q || q.x < 10 || q.x > 20 || q.z < Z - 5 || q.z > Z + 5 || q.y < G || q.y > G + 8) return;
                if (/water|ice/.test(now.name) || /water|ice/.test(before.name) || before.name === 'air' && now.name !== 'air')
                    story.push(`${at()} block ${q.x},${q.y},${q.z} ${before.name} -> ${now.name}`);
            };
            bot.on('blockUpdate', onChange);
            // Each dig as it ends, and each time the pathfinder drops its route, with why.
            const onDug = kind => block => story.push(`${at()} ${kind} ${block?.name} with ${bot.heldItem?.name ?? 'hand'} ${block?.position}`);
            const digEnds = ['diggingCompleted', 'diggingAborted'].map(kind => [kind, onDug(kind)]);
            for (const [kind, fn] of digEnds) bot.on(kind, fn);
            const onReset = why => story.push(`${at()} reset ${why}`);
            bot.on('path_reset', onReset);
            // A route is printed when it changes: the pathfinder hands the same one on every tick while it works.
            let lastPath = '';
            const onPath = r => {
                const text = `path ${r.status} cost ${r.cost?.toFixed?.(1)} steps ${r.path?.length} `
                    + `cells ${r.path?.slice(0, 12).map(n => `${n.x - 0.5},${n.y},${n.z - 0.5}${n.toBreak?.length ? 'd' + n.toBreak.length : ''}${n.toPlace?.length ? 'p' : ''}`).join(' ')}`;
                if (text !== lastPath) story.push(`${at()} ${text}`);
                lastPath = text;
            };
            bot.on('path_update', onPath);
            const breachesBefore = handle.legs.replanWhy.breach ?? 0;
            const trip = await walk({ x: 15, y: G + 9, z: Z }, { deadlineMs: 150000 });
            clearInterval(sampler);
            bot.off('blockUpdate', onChange);
            bot.off('path_update', onPath);
            bot.off('path_reset', onReset);
            for (const [kind, fn] of digEnds) bot.off(kind, fn);
            console.log(`scene 6 story (G ${G}):\n  ` + story.slice(0, 600).join('\n  '));
            bot.off('death', onDeath); bot.off('breath', onAir); bot.off('move', onAir);
            const breaches = (handle.legs.replanWhy.breach ?? 0) - breachesBefore;
            // Water left where the pond's bed was dug through, outside the pond itself: a hole left open. Only
            // while the bot is still under the stone. With the goal on the ice, swimming up through the pond and
            // breaking out is a way a player takes too, two blocks of water deep; the pond then runs down into the
            // tunnels left behind, where nobody is.
            const wentUp = bot.entity.position.y > G + 7;
            // A hole opened in the last moments may be one the bot was plugging when the scene's deadline stopped
            // it: only one open for more than the second or two a plug takes counts.
            const ended = Date.now();
            let leaks = leaksNow().filter(cell => openSince.has(cell) && ended - openSince.get(cell) > 2000);
            // Water a plugged hole let in runs on down the tunnels for some seconds before it is gone, and water
            // under a hole still open stays: only what is still there once the rest has drained is a leak.
            for (let waited = 0; leaks.length && waited < 15000; waited += 500) {
                await delay(500);
                const open = leaksNow();
                leaks = leaks.filter(cell => open.includes(cell));
            }
            assert.equal(died, false, `the bot did not die (${trip.text})`);
            assert.ok(lowestAir > 0, `it never ran out of air (lowest ${lowestAir})`);
            if (!wentUp) assert.deepEqual(leaks, [], 'no hole into the pond was left open');
            assert.ok(breaches >= 1, 'the water broke in, and the bot saw it');
            const { firstRoute, ...rest } = trip;
            return { ...rest, breaches, lowestAir, wentUp, leaks: leaks.length };
        });
    }

    /** Walks to a spot, noting whether the bot died on the way and the least air it had. */
    const walkAlive = async (spot, options) => {
        let died = false, lowestAir = Infinity;
        const onDeath = () => { died = true; };
        const onAir = () => { if (Number.isFinite(bot.oxygenLevel)) lowestAir = Math.min(lowestAir, bot.oxygenLevel); };
        // What happened, second by second, and each route as it changes: printed when the scene fails.
        const started = Date.now(), story = [];
        const at = () => ((Date.now() - started) / 1000).toFixed(1);
        const sampler = setInterval(() => {
            const p = bot.entity.position, cell = dy => rawName(Math.floor(p.x), Math.floor(p.y + dy), Math.floor(p.z));
            story.push(`${at()} feet ${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)} ${cell(0.01)}/${cell(1.6)} ground ${bot.entity.onGround} yaw ${bot.entity.yaw?.toFixed(2)} `
                + `water ${bot.entity.isInWater} air ${bot.oxygenLevel} hp ${bot.health?.toFixed(1)} why ${JSON.stringify(handle.legs?.replanWhy ?? {})}`);
        }, 1000);
        const onDig = kind => block => story.push(`${at()} ${kind} ${block?.name} with ${bot.heldItem?.name ?? 'hand'} ${block?.position}`);
        const digEvents = ['diggingStarted', 'diggingCompleted', 'diggingAborted'].map(kind => [kind, onDig(kind)]);
        let lastHealth = bot.health;
        digEvents.push(['health', () => { if (bot.health !== lastHealth) story.push(`${at()} health ${lastHealth?.toFixed(1)} -> ${bot.health?.toFixed(1)}`); lastHealth = bot.health; }]);
        for (const [kind, fn] of digEvents) bot.on(kind, fn);
        let lastPath = '';
        const onPath = r => {
            const cellsOf = nodes => nodes.map(n => `${Math.floor(n.x)},${n.y},${Math.floor(n.z)}${n.toBreak?.length ? 'd' + n.toBreak.length : ''}${n.toPlace?.length ? 'p' : ''}`).join(' ');
            // Where a long route begins and where it ends: a route that leads away is told by its far end.
            const text = `path ${r.status} cost ${r.cost?.toFixed?.(1)} steps ${r.path?.length} cells ${cellsOf(r.path?.slice(0, 10) ?? [])}`
                + (r.path?.length > 10 ? ` ... ${cellsOf(r.path.slice(Math.max(10, r.path.length - 8)))}` : '');
            const was = lastPath;
            if (text !== lastPath) story.push(`${at()} ${text}`);
            lastPath = text;
            if (moveNotes++ < 3) story.push(`${at()} ${movesNote()}`);
            // What the bot takes the first cells of a new route for, and by which rule where it hasn't seen them.
            if (text !== was && handle.legs?.cellNote) {
                story.push(`${at()} takes ${(r.path ?? []).slice(0, 8).map(n => `${Math.floor(n.x)},${n.y},${Math.floor(n.z)}=${handle.legs.cellNote(Math.floor(n.x), n.y, Math.floor(n.z))}`).join(' | ')}`);
            }
        };
        // The steps open to the bot from the cell it is in, each with its price, and what the prices rest on: what
        // it carries, what effects it is under, and the pathfinder's own prices.
        let moveNotes = 0;
        const movesNote = () => {
            try {
                const m = bot.pathfinder.movements, here = bot.entity.position.floored();
                const steps = m.getNeighbors({ x: here.x, y: here.y, z: here.z, remainingBlocks: m.countScaffoldingItems() })
                    .map(n => `${n.x},${n.y},${n.z}:${n.cost.toFixed(1)}${n.toBreak?.length ? 'd' + n.toBreak.length : ''}${n.toPlace?.length ? 'p' : ''}`);
                const effects = Object.keys(bot.entity.effects ?? {}).join(',') || 'none';
                return `moves from ${here.x},${here.y},${here.z}: ${steps.join(' ')}; holds ${bot.inventory.items().map(i => `${i.name}x${i.count}`).join(',')}`
                    + `; effects ${effects}; food ${bot.food}; prices liquid ${m.liquidCost} dig ${m.digCost} place ${m.placeCost} entity ${m.entityCost}`;
            } catch (error) { return `moves: ${error.message}`; }
        };
        const onReset = reason => story.push(`${at()} reset ${reason}`);
        // Each block it tries to place, and what the game said when it would not go.
        const place = bot.placeBlock;
        bot.placeBlock = async (reference, face, ...rest) => {
            const what = `${bot.heldItem?.name ?? 'nothing'} on ${reference?.name} ${reference?.position} face ${face}`;
            try { const done = await place.call(bot, reference, face, ...rest); story.push(`${at()} placed ${what}`); return done; }
            catch (error) { story.push(`${at()} place failed: ${what}: ${error?.message}`); throw error; }
        };
        bot.on('death', onDeath); bot.on('breath', onAir); bot.on('move', onAir); bot.on('path_update', onPath); bot.on('path_reset', onReset);
        try {
            const { firstRoute, ...rest } = await walk(spot, options);
            return { ...rest, died, lowestAir, story: story.slice(0, 3000) };
        } finally {
            clearInterval(sampler);
            bot.placeBlock = place;
            for (const [kind, fn] of digEvents) bot.off(kind, fn);
            bot.off('death', onDeath); bot.off('breath', onAir); bot.off('move', onAir); bot.off('path_update', onPath); bot.off('path_reset', onReset);
        }
    };

    // ---- 7. Buried in gravel ----
    {
        // A deposit of gravel in a mass of stone, and gravel fallen onto the bot: at its feet, its head, and over
        // every block round it. The pathfinder alone digs nothing with gravel over it, and a bot buried this way
        // in a cave had no step it could take, and suffocated.
        const Z = 700;
        await build(4, Z - 10, 30, Z + 10, [
            `fill 10 ${G} ${Z - 4} 18 ${G + 6} ${Z + 4} stone`,
            `fill 13 ${G + 1} ${Z - 1} 15 ${G + 6} ${Z + 1} gravel`,
            `fill 14 ${G} ${Z} 14 ${G} ${Z} gravel`,
        ]);

        await step('7: buried in gravel, the bot digs its way out', async () => {
            await cmd(`clear ${NAME}`);
            await cmd(`give ${NAME} stone_pickaxe`);
            await cmd(`give ${NAME} stone_shovel`);
            await cmd(`give ${NAME} cobblestone 64`);
            await stage.clearEffects(NAME);
            await placeAt(0, Z);
            await stage.dropIn(bot, 14.5, G, Z + 0.5);
            assert.equal(rawName(14, G + 1, Z), 'gravel', 'its head is in the gravel');
            const trip = await walkAlive({ x: 24, y: G, z: Z });
            if (STORY || trip.died || trip.left > 2) console.log(`scene 7 story (G ${G}):\n  ${trip.story.join('\n  ')}`);
            assert.equal(trip.died, false, `the bot did not die (${trip.text})`);
            assert.ok(trip.left <= 2, `it stopped ${trip.left} blocks short: ${trip.text}`);
            const { story, ...rest } = trip;
            return rest;
        });
    }

    // ---- 8. Under the ice of a pond ----
    {
        // A pond four blocks deep in a stone basin, frozen over, and the bot in the water just under the ice, with
        // the goal on the grass beside the basin. There is no air anywhere under the ice: the way out is up
        // through it. A bot that swam in under a frozen lake had no way up, and drowned against the ice.
        const Z = 800;
        await build(4, Z - 10, 30, Z + 10, [
            `fill 10 ${G} ${Z - 4} 18 ${G + 5} ${Z + 4} stone`,
            `fill 11 ${G + 1} ${Z - 3} 17 ${G + 4} ${Z + 3} water`,
            `fill 11 ${G + 5} ${Z - 3} 17 ${G + 5} ${Z + 3} ice`,
        ]);

        await step('8: in water under ice, the bot breaks through and climbs out', async () => {
            await cmd(`clear ${NAME}`);
            await cmd(`give ${NAME} stone_pickaxe`);
            await cmd(`give ${NAME} cobblestone 64`);
            await placeAt(0, Z);
            await stage.dropIn(bot, 14.5, G + 3, Z + 0.5);
            assert.equal(rawName(14, G + 5, Z), 'ice', 'ice over its head');
            const trip = await walkAlive({ x: 24, y: G, z: Z });
            // Out of the water, it went down without digging into the basin's walls beside the pond, which it saw
            // through the ice: a dig there lets the pond out onto the bot.
            const opened = [];
            for (let y = G + 1; y <= G + 4; y++) {
                for (let z = Z - 3; z <= Z + 3; z++) for (const x of [10, 18]) if (rawName(x, y, z) !== 'stone') opened.push(`${x},${y},${z}`);
                for (let x = 11; x <= 17; x++) for (const z of [Z - 4, Z + 4]) if (rawName(x, y, z) !== 'stone') opened.push(`${x},${y},${z}`);
            }
            if (STORY || trip.died || trip.lowestAir <= 0 || trip.left > 2 || opened.length) console.log(`scene 8 story (G ${G}):\n  ${trip.story.join('\n  ')}`);
            assert.equal(trip.died, false, `the bot did not die (${trip.text})`);
            assert.ok(trip.lowestAir > 0, `it never ran out of air (lowest ${trip.lowestAir})`);
            assert.ok(trip.left <= 2, `it stopped ${trip.left} blocks short: ${trip.text}`);
            assert.deepEqual(opened, [], 'the walls beside the pond are whole');
            const { story, ...rest } = trip;
            return rest;
        });
    }

    // ---- 9. Deep snow ----
    {
        // Snow lies in layers, and a body stands on top of them: deep snow is most of a block higher than the
        // ground beside it. Thin snow, then deep snow right across the way, then a hill that rises a block a
        // step with deep and thin snow on its steps by turns, and the goal on top.
        const Z = 900;
        const thin = stage.block('snow', { layers: 2 }), deep = stage.block('snow', { layers: 8 });
        const hill = [];
        for (let i = 0; i < 5; i++) {
            hill.push(`fill ${16 + i} ${G} ${Z - 8} ${16 + i} ${G + i} ${Z + 8} stone`);
            hill.push(`fill ${16 + i} ${G + i + 1} ${Z - 8} ${16 + i} ${G + i + 1} ${Z + 8} ${i % 2 ? thin : deep}`);
        }
        await build(4, Z - 10, 30, Z + 10, [
            `fill 8 ${G} ${Z - 8} 11 ${G} ${Z + 8} ${thin}`,
            `fill 12 ${G} ${Z - 8} 15 ${G} ${Z + 8} ${deep}`,
            ...hill,
            `fill 21 ${G} ${Z - 8} 26 ${G + 4} ${Z + 8} stone`,
        ]);

        await step('9: over deep snow and up a snowy hill, the bot clears the snow it can\'t step onto and never sticks', async () => {
            await cmd(`clear ${NAME}`);
            await placeAt(0, Z);
            await settled();
            // Where the bot was each time the walk gave a step up as stuck, and the snow there and a block on.
            const stuckAt = [];
            const lying = (x, y, z) => { const block = bot.blockAt(new Vec3(x, y, z)); return `${block?.name}${JSON.stringify(block?.getProperties?.() ?? {})}`; };
            const onReset = reason => {
                if (reason !== 'stuck') return;
                const p = bot.entity.position, x = Math.floor(p.x), y = Math.floor(p.y), z = Math.floor(p.z);
                // What the bot takes each of those cells for: in view, remembered, or never seen.
                const known = (cx, cy, cz) => { const block = handle.perception.believedAt(cx, cy, cz); return !block ? 'unseen' : `${block.name} ${block.rememberedAt === undefined ? 'in view' : 'remembered'}`; };
                stuckAt.push(`at ${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)} in ${lying(x, y, z)} (${known(x, y, z)}), east of it ${lying(x + 1, y, z)} (${known(x + 1, y, z)}) under ${lying(x + 1, y + 1, z)} (${known(x + 1, y + 1, z)})`);
            };
            bot.on('path_reset', onReset);
            const trip = await walkAlive({ x: 24, y: G + 5, z: Z }, { deadlineMs: 60000 });
            bot.off('path_reset', onReset);
            if (STORY || trip.resets.stuck || trip.left > 2) console.log(`scene 9 story (G ${G}):\n  ${trip.story.join('\n  ')}`);
            assert.ok(trip.left <= 2, `it stopped ${trip.left} blocks short: ${trip.text}`);
            assert.ok(!trip.resets.stuck, `it never stuck against the snow: ${JSON.stringify(trip.resets)} ${stuckAt.join('; ')}`);
            assert.ok(trip.seconds < 40, `it took ${trip.seconds} s`);
            const { story, ...rest } = trip;
            return rest;
        });
    }

    // ---- 9c. Snow under low branches ----
    {
        // A walled strip across flat ground, snow three layers deep all along it, and leaves over the middle of it with
        // two blocks of room under them. On that snow a body stands a quarter of a block up and has no room there:
        // a player clears the snow and walks through. Snowy woods are full of such spots.
        const Z = 975;
        const snow = stage.block('snow', { layers: 3 });
        await build(4, Z - 6, 30, Z + 6, [
            `fill 8 ${G} ${Z - 5} 20 ${G + 4} ${Z + 5} stone`,
            `fill 8 ${G} ${Z - 1} 20 ${G + 4} ${Z + 1} air`,
            `fill 8 ${G} ${Z - 1} 20 ${G} ${Z + 1} ${snow}`,
            `fill 12 ${G + 2} ${Z - 1} 16 ${G + 2} ${Z + 1} ${stage.block('oak_leaves', { persistent: true })}`,
        ]);

        await step('9c: over snow three layers deep and in under leaves two blocks up, the bot clears the snow and never sticks', async () => {
            await cmd(`clear ${NAME}`);
            await placeAt(0, Z);
            await settled();
            const trip = await walkAlive({ x: 24, y: G, z: Z }, { deadlineMs: 60000 });
            if (STORY || trip.resets.stuck || trip.left > 2) console.log(`scene 9c story (G ${G}):\n  ${trip.story.join('\n  ')}`);
            assert.ok(trip.left <= 2, `it stopped ${trip.left} blocks short: ${trip.text}`);
            assert.ok(!trip.resets.stuck, `it never stuck under the leaves: ${JSON.stringify(trip.resets)}`);
            const { story, ...rest } = trip;
            return rest;
        });
    }

    // ---- 9b. Snow blocks across a corridor ----
    {
        // A dead-end corridor one wide into a block of stone, with a wall of snow blocks two high across it, the goal
        // past the snow at the corridor's end, and the bot with empty hands. Snow drops nothing without a shovel, but
        // it breaks by hand in a moment, so a player digs through: "can't harvest" is not "can't break".
        const Z = 950;
        await build(4, Z - 16, 30, Z + 16, [
            `fill 8 ${G} ${Z - 15} 20 ${G + 2} ${Z + 15} stone`,
            `fill 8 ${G} ${Z} 18 ${G + 1} ${Z} air`,
            `fill 14 ${G} ${Z} 14 ${G + 1} ${Z} snow_block`,
        ]);

        await step('9b: a wall of snow blocks across a corridor, with empty hands: the bot digs through it', async () => {
            await cmd(`clear ${NAME}`);
            await placeAt(0, Z);
            await settled();
            const trip = await walkAlive({ x: 17, y: G, z: Z }, { deadlineMs: 60000 });
            const dug = [G, G + 1].filter(y => !/snow/.test(rawName(14, y, Z) ?? '')).length;
            if (STORY || trip.left > 2 || dug < 2) console.log(`scene 9b story (G ${G}):\n  ${trip.story.join('\n  ')}`);
            assert.ok(trip.left <= 2, `it stopped ${trip.left} blocks short: ${trip.text}`);
            assert.equal(dug, 2, 'it dug through both snow blocks');
            assert.doesNotMatch(trip.text, /Cannot break/, trip.text);
            const { story, ...rest } = trip;
            return { ...rest, dug };
        });
    }

    // ---- 10. A stone pit, with empty hands ----
    {
        // A shaft four blocks deep in a block of stone, the bot at the bottom of it with nothing in its hands, and
        // the goal on the grass outside. Nothing leads out: the walls are too high to climb, there is nothing to
        // build with, and a walk digs no stone without a pickaxe. With stuck recovery on, a walk that finds no
        // route at all digs plain rock by hand: two blocks of wall, twice over, and it is out.
        const Z = 1000;
        const { installStuckRecovery } = await import('../../src/agent/recovery/install.js');
        const { kernelOf } = await import('../../src/agent/framework/index.js');
        const inBlock = (x, y, z) => x >= 12 && x <= 16 && z >= Z - 2 && z <= Z + 2 && y >= G && y <= G + 4;
        const inShaft = (x, y, z) => x === 14 && z === Z && y >= G + 1 && y <= G + 4;
        await build(4, Z - 10, 30, Z + 10, [
            `fill 12 ${G} ${Z - 2} 16 ${G + 4} ${Z + 2} stone`,
            `fill 14 ${G + 1} ${Z} 14 ${G + 4} ${Z} air`,
        ]);

        await step('10: at the bottom of a stone pit with empty hands, the bot digs out by hand', async () => {
            assert.ok(installStuckRecovery(agent, { config: { stuck_recovery: true } }), 'stuck recovery is installed');
            try {
                await cmd(`clear ${NAME}`);
                await placeAt(0, Z);
                await stage.dropIn(bot, 14.5, G + 1, Z + 0.5);
                assert.equal(rawName(15, G + 1, Z), 'stone', 'stone round it');
                // A trip that fails is made again, as whoever sent the bot would: the first may end on a wall the bot
                // had not yet turned to see.
                const started = Date.now(), story = [];
                let trip = null, trips = 0;
                while (Date.now() - started < 150000 && !(trip && trip.left <= 2)) {
                    trip = await walkAlive({ x: 24, y: G, z: Z }, { deadlineMs: 150000 - (Date.now() - started) });
                    story.push(`--- trip ${++trips}: ${trip.text}`, ...trip.story);
                }
                const dug = [];
                for (let x = 12; x <= 16; x++) for (let y = G; y <= G + 4; y++) for (let z = Z - 2; z <= Z + 2; z++) {
                    if (inBlock(x, y, z) && !inShaft(x, y, z) && rawName(x, y, z) !== 'stone') dug.push(`${x},${y},${z}`);
                }
                if (STORY || trip.left > 2) console.log(`scene 10 story (G ${G}):\n  ${story.join('\n  ')}`);
                assert.ok(trip.left <= 2, `it stopped ${trip.left} blocks short after ${trips} trips: ${trip.text}`);
                assert.ok(dug.length >= 2 && dug.length <= 8, `it dug a few blocks of the wall and no more: ${dug}`);
                const { story: last, ...rest } = trip;
                return { ...rest, trips, seconds: Number(((Date.now() - started) / 1000).toFixed(1)), dug };
            } finally {
                kernelOf(agent)?.remove('stuck_recovery');
            }
        });
    }

    // ---- 10b and 10c. Left up in a tree ----
    {
        // The last log of a trunk whose lower half is felled, with the bot on it, leaves all round over its head and
        // nothing but air beside it. It holds planks and a crafting table, as a bot that has just cut its wood does.
        const { installStuckRecovery } = await import('../../src/agent/recovery/install.js');
        const { kernelOf } = await import('../../src/agent/framework/index.js');
        for (const [name, Z, up, least] of [['10b: on a log four blocks over the grass, the bot hops down and walks on', 1040, 4, 18],
            ['10c: on a log nine blocks up, it takes the fall it can stand', 1070, 9, 12]]) {
            const leaves = stage.block('oak_leaves', { persistent: true });
            await build(4, Z - 10, 30, Z + 10, [
                `fill 12 ${G + up + 2} ${Z - 2} 16 ${G + up + 4} ${Z + 2} ${leaves}`,
                `fill 14 ${G + up + 2} ${Z} 14 ${G + up + 3} ${Z} oak_log`,
                `setblock 14 ${G + up - 1} ${Z} oak_log`,
            ]);
            await step(name, async () => {
                assert.ok(installStuckRecovery(agent, { config: { stuck_recovery: true } }), 'stuck recovery is installed');
                try {
                    await cmd(`clear ${NAME}`);
                    await stage.healing?.(false);
                    await placeAt(0, Z);
                    await cmd(`give ${NAME} oak_planks 5`);
                    await stage.dropIn(bot, 14.5, G + up, Z + 0.5);
                    await settled();
                    assert.equal(Math.floor(bot.entity.position.y + 0.01), G + up, 'it stands on the log');
                    const before = bot.health;
                    const trip = await walkAlive({ x: 24, y: G, z: Z }, { deadlineMs: 60000 });
                    if (STORY || trip.left > 2) console.log(`scene ${name.split(':')[0]} story (G ${G}):\n  ${trip.text}\n  ${trip.story.join('\n  ')}`);
                    assert.ok(trip.left <= 2, `it stopped ${trip.left} blocks short: ${trip.text}`);
                    assert.match(trip.text, /a longer drop/, 'an ordinary walk found no way');
                    assert.equal(rawName(14, G + up - 1, Z), 'oak_log', 'the log stands');
                    assert.ok(bot.health >= least - (20 - before), `it lost ${before - bot.health} health`);
                    const { story, ...rest } = trip;
                    return { ...rest, health: [before, bot.health] };
                } finally {
                    kernelOf(agent)?.remove('stuck_recovery');
                    await stage.healing?.(true);
                }
            });
        }
    }

    // ---- 10d. The last pickaxe breaks deep in rock ----
    {
        // A mass of stone on the plain, with a tunnel into it at the foot that ends past where any daylight comes, and a closed
        // chamber ten blocks up and ten along from that end. The pickaxe has uses left for the first half of the stair up. From
        // there every way on is through stone, a good seven seconds a block by hand, and the stair behind the bot leads out to
        // the whole plain: a search finds more and more land that way, and never that there is no way.
        const Z = 1200, TOP = G + 24, END = 36, UP = 10, USES = 16;
        const { installStuckRecovery } = await import('../../src/agent/recovery/install.js');
        const { kernelOf } = await import('../../src/agent/framework/index.js');
        const chamber = { x: END + UP, y: G + UP, z: Z };
        await build(0, Z - 14, 64, Z + 14, [
            `fill 4 ${G} ${Z - 12} 32 ${TOP - 1} ${Z + 12} stone`,
            `fill 33 ${G} ${Z - 12} 60 ${TOP - 1} ${Z + 12} stone`,
            `fill 4 ${G} ${Z} ${END} ${G + 1} ${Z} air`,
            `fill ${chamber.x} ${chamber.y} ${Z} ${chamber.x + 1} ${chamber.y + 1} ${Z} air`,
        ]);

        await step('10d: when the last pickaxe breaks on a stair up through rock, the bot digs on by hand', async () => {
            assert.ok(installStuckRecovery(agent, { config: { stuck_recovery: true } }), 'stuck recovery is installed');
            try {
                await cmd(`clear ${NAME}`);
                await placeAt(0, Z);
                await cmd(stage.edition === 'bedrock' ? `give ${NAME} iron_pickaxe 1 ${250 - USES}` : `give ${NAME} iron_pickaxe[damage=${250 - USES}]`);
                await stage.dropIn(bot, END - 0.5, G, Z + 0.5);
                await settled();
                const started = Date.now(), digs = [], texts = [];
                const onDug = block => digs.push({ at: (Date.now() - started) / 1000, by: bot.heldItem?.name ?? 'hand', cell: `${block.position}` });
                bot.on('diggingCompleted', onDug);
                let trip = null;
                // As in scene 10, a trip that fails is made again.
                while (Date.now() - started < 400000 && !(trip && trip.left <= 2)) {
                    trip = await walkAlive(chamber, { deadlineMs: 400000 - (Date.now() - started) });
                    texts.push(`--- ${trip.text}`, ...trip.story);
                }
                bot.off('diggingCompleted', onDug);
                const byHand = digs.filter(dig => !dig.by.endsWith('_pickaxe')), waits = byHand.slice(1).map((dig, i) => dig.at - byHand[i].at);
                if (STORY || trip.left > 2) console.log(`scene 10d story (G ${G}):\n  ${texts.join('\n  ')}`);
                assert.ok(trip.left <= 2, `it stopped ${trip.left} blocks short: ${trip.text}`);
                assert.ok(!bot.inventory.items().some(item => item.name.endsWith('_pickaxe')), 'the pickaxe broke on the way');
                assert.ok(byHand.length <= 30, `it dug ${byHand.length} blocks by hand`);
                const { story, ...rest } = trip;
                return { ...rest, seconds: Math.round((Date.now() - started) / 1000), byHand: byHand.length, longestWait: Math.round(Math.max(0, ...waits)) };
            } finally {
                kernelOf(agent)?.remove('stuck_recovery');
            }
        });
    }

    // ---- 11. Round the bend of a corridor ----
    {
        // A corridor a block wide, open to the sky, cut into a mass of cobblestone three blocks high: it runs south
        // and turns east, and the goal is down the east arm. The bot is set down in the south arm two blocks short of
        // the bend, facing the wall, having never looked round the bend: the floor of the east arm is hidden by the
        // corner of the wall. With nothing in its hands it digs no cobblestone, so the only way is round the bend.
        const Z = 1100;
        const inCorridor = (x, y, z) => y >= G && y <= G + 2 && ((x === 14 && z >= Z - 4 && z <= Z) || (z === Z && x >= 14 && x <= 20));
        const inMass = (x, y, z) => x >= 10 && x <= 22 && z >= Z - 6 && z <= Z + 4 && y >= G && y <= G + 2;
        const expected = (x, y, z) => (inCorridor(x, y, z) ? 'air' : inMass(x, y, z) ? 'cobblestone' : ground(y));
        const goal = { x: 19, y: G, z: Z };
        await build(4, Z - 10, 30, Z + 10, [
            `fill 10 ${G} ${Z - 6} 22 ${G + 2} ${Z + 4} cobblestone`,
            `fill 14 ${G} ${Z - 4} 14 ${G + 2} ${Z} air`,
            `fill 14 ${G} ${Z} 20 ${G + 2} ${Z} air`,
        ]);

        await step('11: two blocks short of a bend it has never looked round, the bot walks up to it and on round', async () => {
            await cmd(`clear ${NAME}`);
            await placeAt(0, Z);
            await stage.dropIn(bot, 14.5, G, Z - 1.5);
            await settled();
            await sent(4, Z - 10, 30, Z + 10);
            assert.deepEqual(changed(4, Z - 10, 30, Z + 10, expected), [], 'the scene is as built');
            // The first cell of floor round the bend shows past the corner, at a slant, to a bot that sees all around;
            // the one after it is behind the corner from here whichever way the bot looks.
            assert.equal(storeOf(agent).cells.read(16, G - 1, Z), null, 'the bot has not seen the floor round the bend');
            const trip = await walkAlive(goal, { deadlineMs: 60000 });
            if (STORY || trip.left > 2) console.log(`scene 11 story (G ${G}):\n  ${trip.story.join('\n  ')}`);
            assert.ok(trip.left <= 2, `it stopped ${trip.left} blocks short: ${trip.text}`);
            assert.deepEqual(changed(4, Z - 10, 30, Z + 10, expected), [], 'nothing was dug or placed');
            const { story, ...rest } = trip;
            return rest;
        });
    }

    // ---- 12. On top of a pillar beside a mass of stone ----
    {
        // The stone mass of scene 6 again, a pond frozen over on its top, and four blocks off its side a pillar of
        // cobblestone six high with the bot on top, cobblestone and a pickaxe in its bag. The goal is on the ice. The
        // bot sees the drop round the pillar and the side of the mass, and none of the sky over them: it bridges
        // across or builds a little higher, never on up into the sky.
        const Z = 1300;
        await build(4, Z - 10, 26, Z + 14, [
            `fill 10 ${G} ${Z - 5} 20 ${G + 8} ${Z + 5} stone`,
            `fill 12 ${G + 6} ${Z - 3} 18 ${G + 7} ${Z + 3} water`,
            `fill 12 ${G + 8} ${Z - 3} 18 ${G + 8} ${Z + 3} ice`,
            `fill 13 ${G} ${Z + 9} 13 ${G + 5} ${Z + 9} cobblestone`,
        ]);
        await step('12: from the top of a pillar beside a mass of stone onto the ice on its top: never higher than a block over the goal', async () => {
            await cmd(`clear ${NAME}`);
            await cmd(`give ${NAME} stone_pickaxe`);
            await cmd(`give ${NAME} cobblestone 64`);
            await placeAt(0, Z + 10);
            await stage.dropIn(bot, 13.5, G + 6, Z + 9.5);
            await settled();
            let highest = -Infinity;
            const onMove = () => { if (bot.entity.onGround) highest = Math.max(highest, Math.floor(bot.entity.position.y)); };
            bot.on('move', onMove);
            const trip = await walkAlive({ x: 15, y: G + 9, z: Z }, { deadlineMs: 90000 });
            bot.off('move', onMove);
            if (STORY || trip.left > 2) console.log(`scene 12 story (G ${G}):\n  ${trip.story.join('\n  ')}`);
            assert.ok(trip.left <= 2, `it stopped ${trip.left} blocks short: ${trip.text}`);
            assert.equal(trip.died, false, 'it did not fall');
            assert.ok(highest <= G + 10, `it stood ${highest - G - 9} blocks over the goal at the most`);
            const { story, ...rest } = trip;
            return { ...rest, highest: highest - G };
        });
    }

    // ---- 13. Back down a staircase the pond came down ----
    {
        // A wide mass of stone with a pond on its top, frozen over, a room at its foot, and a staircase from the
        // room up to just under the pond's bed. The bot climbs the stair, so it is a way it knows. Then it is set on
        // the ice, the block of the bed over the top of the stair is taken out, as if the bot had dug on up through
        // it and swum out, and the pond comes down the stair. The ice is whole again. Sent back to the room, the bot
        // finds the way it knows under water, and shut at the top, and has to find its own way down through the stone.
        // The room is thirty blocks under the top of the mass and forty in from each of its sides. The top is the
        // ground as far as the bot is concerned: with a side nearer than the room is deep, the cells beyond the rim,
        // which it has never seen, are a way down to a route, and the bot walks to the rim to look.
        const Z = 1500, H = 24, HALF = 40;
        const X0 = 6, X1 = X0 + 2 * HALF, MID = X0 + HALF;
        const room = { x: MID, y: G + 1, z: Z + 3 };
        const foot = MID + 1;
        const top = { x: foot + H - 1, y: G + H - 1, z: Z };
        const steps = Array.from({ length: H }, (_, i) => i);
        // The mass is more than one fill holds: it goes up four layers at a time.
        const layers = [];
        for (let y = G; y <= G + H + 5; y += 4) layers.push(`fill ${X0} ${y} ${Z - HALF} ${X1} ${Math.min(y + 3, G + H + 5)} ${Z + HALF} stone`);
        await stage.keepLoaded(X0, Z - HALF, X1, Z + HALF);
        for (const command of [
            ...layers,
            `fill ${top.x - 2} ${G + H + 3} ${Z - 3} ${top.x + 4} ${G + H + 4} ${Z + 3} water`,
            `fill ${top.x - 2} ${G + H + 5} ${Z - 3} ${top.x + 4} ${G + H + 5} ${Z + 3} ice`,
            // The room, its far end a block higher than the foot of the stair, so that it stays dry.
            `fill ${MID - 1} ${G} ${Z} ${foot} ${G + 2} ${Z + 1} air`,
            `fill ${MID - 1} ${G + 1} ${Z + 2} ${foot} ${G + 3} ${Z + 3} air`,
            ...steps.map(i => `fill ${foot + i} ${G + i} ${Z} ${foot + i} ${Math.min(G + i + 2, G + H + 1)} ${Z} air`),
        ]) await cmd(command);
        await stage.clearEntities();
        await stage.letGo();

        await step('13: back down a staircase the pond came down, its hole frozen over, the bot gets down again', async () => {
            await cmd(`clear ${NAME}`);
            await cmd(`give ${NAME} iron_pickaxe`);
            await cmd(`give ${NAME} cobblestone 16`);
            await stage.clearEffects(NAME);
            await placeAt(0, Z);
            // At the foot of the stair, facing up it: the way up is in view, so it is the way the bot takes.
            await stage.dropIn(bot, foot + 0.5, G, Z + 0.5);
            await settled();
            const up = await walkAlive(top, { deadlineMs: 90000 });
            const filled = steps.filter(i => !/air/.test(rawName(foot + i, G + i, Z) ?? ''));
            if (STORY || up.left > 1.5 || filled.length) console.log(`scene 13, up the stair (G ${G}):\n  ${up.story.join('\n  ')}`);
            assert.ok(up.left <= 1.5, `it climbed the stair (${up.left} blocks short: ${up.text})`);
            assert.deepEqual(filled.map(i => `${foot + i},${G + i},${Z} ${rawName(foot + i, G + i, Z)}`), [], 'the stair is left open as it was built');
            await settled();
            await stage.dropIn(bot, top.x + 1.5, G + H + 6, Z + 0.5);
            await cmd(`setblock ${top.x} ${G + H + 2} ${Z} air`);
            await waitFor(() => /water/.test(rawName(foot, G, Z) ?? ''), 90000, () => 'the pond never came down the stair');
            const dry = steps.filter(i => !/water/.test(rawName(foot + i, G + i, Z) ?? ''));
            assert.deepEqual(dry, [], `every step of the stair is under water (dry: ${dry.map(i => `${foot + i},${G + i},${Z} ${rawName(foot + i, G + i, Z)}`).join('; ')})`);
            assert.equal(rawName(top.x, G + H + 5, Z), 'ice', 'and the ice over it is whole');
            await settled();
            // A walk is an action, and an action is stopped after three minutes: the bot is sent again, as an agent
            // sends it again, for seven minutes in all.
            const started = Date.now(), walks = [];
            let died = false, lowestAir = Infinity;
            while (!walks.length || (!died && walks.at(-1).left > 2 && Date.now() - started < 420000)) {
                const down = await walkAlive(room, { deadlineMs: Math.min(170000, 420000 - (Date.now() - started)) });
                walks.push(down);
                died ||= down.died;
                lowestAir = Math.min(lowestAir, down.lowestAir);
            }
            const last = walks.at(-1);
            if (STORY || died || lowestAir <= 0 || last.left > 2) for (const [i, down] of walks.entries()) console.log(`scene 13, the way back, walk ${i + 1} (G ${G}):\n  ${down.story.join('\n  ')}`);
            assert.equal(died, false, `the bot did not die on the way back (${last.text})`);
            assert.ok(lowestAir > 0, `it never ran out of air (lowest ${lowestAir})`);
            assert.ok(last.left <= 2, `on the way back it stopped ${last.left} blocks short after ${walks.length} walks: ${last.text}`);
            const { story, ...rest } = last;
            return { ...rest, walks: walks.length, seconds: Math.round((Date.now() - started) / 1000), lowestAir };
        });
    }

    // ---- 14. A wide frozen pond over the way up ----
    {
        // A wide mass of stone with a pond in its top, fifteen blocks across, on a bed of sand and frozen over,
        // and a sealed room deep in the stone under the pond's near side. The goal is on the top, well past the
        // pond's far side, so the stair the bot digs toward it comes up under the middle of the pond. It has never
        // seen the pond. The first hole says a lake is overhead: a player plugs it, backs off and comes up
        // somewhere clear of the lake, and does not try the lake's bed again every few blocks along.
        const Z = 1700, H = 14;
        const X0 = 10, X1 = 80, HALF = 20;
        const room = { x: 30, y: G, z: Z };
        const pond = { x0: 36, x1: 50, z0: Z - 7, z1: Z + 7, bed: G + H - 4 };
        const goal = { x: 70, y: G + H, z: Z };
        const layers = [];
        for (let y = G; y <= G + H - 1; y += 4) layers.push(`fill ${X0} ${y} ${Z - HALF} ${X1} ${Math.min(y + 3, G + H - 1)} ${Z + HALF} stone`);
        await stage.keepLoaded(X0, Z - HALF, X1, Z + HALF);
        for (const command of [
            ...layers,
            `fill ${pond.x0} ${pond.bed} ${pond.z0} ${pond.x1} ${pond.bed} ${pond.z1} sand`,
            `fill ${pond.x0} ${pond.bed + 1} ${pond.z0} ${pond.x1} ${pond.bed + 2} ${pond.z1} water`,
            `fill ${pond.x0} ${pond.bed + 3} ${pond.z0} ${pond.x1} ${pond.bed + 3} ${pond.z1} ice`,
            `fill ${room.x} ${room.y} ${room.z} ${room.x} ${room.y + 1} ${room.z} air`,
        ]) await cmd(command);
        await stage.clearEntities();
        await stage.letGo();

        await step('14: a stair dug up under a wide frozen pond: after the water breaks in, the bot comes up clear of the pond', async () => {
            await cmd(`clear ${NAME}`);
            await cmd(`give ${NAME} iron_pickaxe`);
            await cmd(`give ${NAME} cobblestone 16`);
            await stage.clearEffects(NAME);
            await placeAt(0, Z);
            await stage.dropIn(bot, room.x + 0.5, room.y, room.z + 0.5);
            await settled();
            assert.equal(storeOf(agent).cells.read(pond.x0 + 4, pond.bed + 1, Z), null, 'the bot has not seen the pond');
            const breachesBefore = handle.legs.replanWhy.breach ?? 0;
            // A walk is an action, and an action is stopped after three minutes: the bot is sent again, as an agent
            // sends it again, for six minutes in all.
            const started = Date.now(), walks = [];
            let died = false, lowestAir = Infinity;
            while (!walks.length || (!died && walks.at(-1).left > 2 && walks.length < 6 && Date.now() - started < 360000)) {
                const up = await walkAlive(goal, { deadlineMs: Math.min(170000, 360000 - (Date.now() - started)) });
                walks.push(up);
                died ||= up.died;
                lowestAir = Math.min(lowestAir, up.lowestAir);
            }
            const last = walks.at(-1);
            const breaches = (handle.legs.replanWhy.breach ?? 0) - breachesBefore;
            if (STORY || died || lowestAir <= 0 || last.left > 2 || breaches > 3) for (const [i, up] of walks.entries()) console.log(`scene 14, walk ${i + 1} (G ${G}):\n  ${up.story.filter(line => !/ path partial | takes /.test(line)).join('\n  ')}`);
            assert.equal(died, false, `the bot did not die (${last.text})`);
            assert.ok(lowestAir > 0, `it never ran out of air (lowest ${lowestAir})`);
            assert.ok(last.left <= 2, `it stopped ${last.left} blocks short after ${walks.length} walks: ${last.text}`);
            // One hole on the way in, one more before it is past the pond's far side, and at most a third where
            // it comes up just outside and clips the pond's corner. Trying the bed every few blocks was five or more.
            assert.ok(breaches <= 3, `it dug into the pond's bed ${breaches} times`);
            const { story, ...rest } = last;
            return { ...rest, walks: walks.length, seconds: Math.round((Date.now() - started) / 1000), lowestAir, breaches };
        });
    }

    // ---- 15. Brittle ice ----
    // Brittle ice cracks a stage each time a player comes to stand on a block of it and a stage more for every
    // 1.2 seconds they stay, and gives way after three: it is the roof of an ice cave's crevasse, level with the
    // floor, with air under it and then water. The flat world's ground is three blocks deep, so these crevasses
    // are two: the ice in the grass's place, a block of air, and water on the bedrock. A game version without
    // the block (Java before 26.4) has nothing to show here.
    if (bot.registry.blocksByName.brittle_ice) {
        const Z = 1900, ICE = G - 1;
        const crevasse = (x0, z0, x1, z1) => [
            `fill ${x0} ${G - 3} ${z0} ${x1} ${G - 3} ${z1} water`,
            `fill ${x0} ${G - 2} ${z0} ${x1} ${G - 2} ${z1} air`,
            `fill ${x0} ${ICE} ${z0} ${x1} ${ICE} ${z1} brittle_ice`,
        ];
        /** How far each block of the ice in a box has cracked, by cell: 0 to 3, or the name of what is there now. */
        const cracks = (x0, z0, x1, z1) => {
            const cells = {};
            for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
                const block = bot.blockAt(new Vec3(x, ICE, z));
                cells[`${x},${z}`] = block?.name === 'brittle_ice' ? Number(block.getProperties().age) : block?.name;
            }
            return cells;
        };
        const onIce = () => onBrittleIce(bot);
        /** Walks to a spot, counting the moves the bot made with brittle ice under its feet, and how low it got. */
        const walkWatchingIce = async spot => {
            let moves = 0;
            const spots = [];
            const onMove = () => { if (onIce()) { moves++; spots.push(['x', 'y', 'z'].map(k => bot.entity.position[k].toFixed(2)).join(',')); } };
            bot.on('move', onMove);
            const trip = await walk(spot);
            bot.off('move', onMove);
            const { firstRoute, ...rest } = trip;
            return { ...rest, movesOnIce: moves, spots };
        };
        await cmd(`clear ${NAME}`);

        await build(-6, Z - 16, 50, Z + 16, crevasse(20, Z - 6, 23, Z + 6));
        await step('15: a crevasse under brittle ice across the way is walked round, and not one block of it cracks', async () => {
            await placeAt(0, Z);
            await settled();
            await sent(-6, Z - 16, 50, Z + 16);
            assert.equal(rawName(21, ICE, Z), 'brittle_ice', 'the scene is as built');
            const trip = await walkWatchingIce({ x: 40, y: G, z: Z });
            assert.ok(trip.left <= 2, `it stopped ${trip.left} blocks short: ${trip.text}`);
            assert.equal(trip.movesOnIce, 0, `it never set foot on the ice: ${trip.spots.join(' ')}`);
            assert.ok(trip.lowest >= G - 0.1, `it never left the level ground (lowest y ${trip.lowest})`);
            const cracked = Object.entries(cracks(20, Z - 6, 23, Z + 6)).filter(([, age]) => age !== 0);
            assert.deepEqual(cracked, [], 'the ice is as it was');
            delete trip.spots;
            return trip;
        });

        // A room walled all round, four blocks high, with the crevasse from wall to wall across it: the ice is
        // the only way to the far end for a bot with empty hands.
        const R = Z + 40;
        await build(6, R - 8, 38, R + 8, [
            `fill 11 ${G} ${R - 2} 33 ${G + 3} ${R + 2} stone`,
            `fill 12 ${G} ${R - 1} 32 ${G + 3} ${R + 1} air`,
            ...crevasse(20, R - 1, 23, R + 1),
        ]);
        await step('15b: with no other way, it crosses the ice in one go: the ice cracks a stage and holds', async () => {
            await placeAt(13, R);
            await settled();
            assert.equal(rawName(21, ICE, R), 'brittle_ice', 'the scene is as built');
            const trip = await walkWatchingIce({ x: 31, y: G, z: R });
            const ice = cracks(20, R - 1, 23, R + 1);
            const ages = Object.values(ice);
            assert.ok(trip.left <= 2, `it stopped ${trip.left} blocks short: ${trip.text}; the ice: ${JSON.stringify(ice)}`);
            assert.ok(trip.lowest >= G - 0.1, `it did not fall through (lowest y ${trip.lowest}); the ice: ${JSON.stringify(ice)}`);
            assert.ok(trip.movesOnIce > 0, 'it went over the ice');
            assert.ok(ages.every(age => typeof age === 'number' && age < 3), `no block broke or cracked through: ${JSON.stringify(ice)}`);
            // Four when it walks across; it may jump the first two, and then only the ones it lands on and walks off by crack.
            assert.ok(ages.filter(age => age >= 1).length >= 2, `the blocks it crossed show it: ${JSON.stringify(ice)}`);
            delete trip.spots;
            return { ...trip, cracked: ages.filter(age => age >= 1).length, deepest: Math.max(...ages) };
        });

        // A sheet of it five blocks square with firm ground all round, and the bot sent to its middle. Arrived, it
        // has nothing to do, and the ice it stands on cracks: self-preservation walks it off.
        const S = Z + 80;
        await build(6, S - 10, 34, S + 10, crevasse(18, S - 2, 22, S + 2));
        await step('15c: left standing on brittle ice with nothing to do, it steps off before the ice gives way', async () => {
            await placeAt(10, S);
            await settled();
            assert.equal(rawName(20, ICE, S), 'brittle_ice', 'the scene is as built');
            const trip = await walkWatchingIce({ x: 20, y: G, z: S });
            assert.ok(onIce(), `it stands on the ice (${trip.text})`);
            let lowest = Infinity;
            const onMove = () => { lowest = Math.min(lowest, bot.entity.position.y); };
            bot.on('move', onMove);
            const started = Date.now();
            // The agent's loop runs the modes a few times a second; here the scene does.
            while (Date.now() - started < 8000 && (onIce() || agent.actions.executing)) {
                await bot.modes.update();
                await delay(150);
            }
            bot.off('move', onMove);
            const ice = cracks(18, S - 2, 22, S + 2);
            assert.ok(!onIce(), `it is off the ice (at ${bot.entity.position.floored()}); the ice: ${JSON.stringify(ice)}`);
            assert.ok(lowest === Infinity || lowest >= G - 0.1, `it did not fall through (lowest y ${lowest}); the ice: ${JSON.stringify(ice)}`);
            assert.ok(Object.values(ice).every(age => typeof age === 'number'), `no block of the ice broke: ${JSON.stringify(ice)}`);
            return { seconds: Number(((Date.now() - started) / 1000).toFixed(1)), at: `${bot.entity.position.floored()}`, deepest: Math.max(...Object.values(ice)) };
        });
    }

    // ---- 16. Standing on an ice crystal in shallow water ----
    // A crystal is 0.44 high. The firm ground is four blocks from it, straight on across the water: a jump the bot
    // makes off a full block and not off this. An ice cave has them in its pools.
    if (bot.registry.blocksByName.ice_crystal) {
        const Z = 2100, POOL = G - 1;
        await build(-6, Z - 16, 40, Z + 16, [
            `fill 17 ${POOL} ${Z - 3} 23 ${POOL} ${Z + 3} water`,
            `setblock 20 ${POOL} ${Z} ${stage.block('ice_crystal', { facing: 'up' })}`,
        ]);
        await step('16: standing on an ice crystal in shallow water, it walks off it to the firm ground', async () => {
            await placeAt(20, Z);
            await settled();
            await sent(-6, Z - 16, 40, Z + 16);
            // It has looked at the pool and at the ground across it, as a bot that came this way has.
            for (const pitch of [-1.1, -0.7, -0.35]) { await bot.look(-Math.PI / 2, pitch, true); await settled(); }
            const from = bot.entity.position.clone();
            assert.equal(rawName(20, POOL, Z), 'ice_crystal', 'the scene is as built');
            assert.ok(Math.abs(from.y - (POOL + 0.4375)) < 0.02, `it stands on the crystal (at ${from})`);
            const trip = await walk({ x: 32, y: G, z: Z }, { deadlineMs: 30000 });
            assert.ok(trip.left <= 2, `it stopped ${trip.left} blocks short, at ${bot.entity.position}: ${JSON.stringify(trip)}`);
            assert.ok(!trip.resets.stuck, `it never stood at a step it can't make: ${JSON.stringify(trip)}`);
            return trip;
        });
    }

    // ---- 17. A torch the bot sets down in the dark ----
    {
        const Z = 2200;
        await build(-6, Z - 16, 40, Z + 16, [
            `fill 0 ${G} ${Z - 2} 24 ${G + 4} ${Z + 2} stone`,
            `fill 2 ${G} ${Z} 22 ${G + 1} ${Z} air`,
        ]);
        await step('17: a dark tunnel is dark to the bot, and lit once it has set a torch down in it', async () => {
            await cmd(`setblock 6 ${G} ${Z} air`);
            await cmd(`clear ${NAME}`);
            await placeAt(4, Z);
            await settled();
            const dark = () => handle.legs.isDark(9, G, Z);
            await waitFor(() => dark() === true, 10000, () => `the tunnel reads ${dark()} with no lamp in it`);
            await cmd(`give ${NAME} torch 1`);
            await waitFor(() => bot.inventory.items().some(item => item.name === 'torch'), 10000, () => 'the torch never came');
            await act('test:torch', () => skills.placeBlock(bot, 'torch', 6, G, Z, 'bottom'));
            assert.equal(rawName(6, G, Z), 'torch', 'the torch stands');
            await waitFor(() => dark() === false, 10000, () => 'the tunnel is still dark by the torch');
        });
    }

    // ---- 18. Where there is no sky ----
    {
        // A hall in the Nether with its roof 34 blocks over the floor, a floor of end stone in the void of the End, and in each a
        // hollow three blocks wide in the middle of ten blocks of rock.
        const HALL = { x: 0, y: 50, z: 0 }, CELL = { x: 48, y: 50, z: 0 }, FLOOR = { x: 400, y: 60, z: 0 }, LUMP = { x: 448, y: 60, z: 0 };
        const mass = ({ x, y, z }, rock) => `fill ${x - 11} ${y - 10} ${z - 11} ${x + 11} ${y + 12} ${z + 11} ${rock}`;
        const hollow = ({ x, y, z }) => `fill ${x - 1} ${y} ${z - 1} ${x + 1} ${y + 2} ${z + 1} air`;
        const SPOTS = [
            { in: stage.nether, name: 'the_nether', at: HALL, where: 'a high hall', isDeep: false },
            { in: stage.nether, name: 'the_nether', at: CELL, where: 'a hollow', isDeep: true },
            { in: stage.end, name: 'the_end', at: FLOOR, where: 'the open', isDeep: false },
            { in: stage.end, name: 'the_end', at: LUMP, where: 'a hollow', isDeep: true },
        ];
        await step('18: in the Nether and the End, the bot is deep in rock in a hollow of it, and not in the open', async () => {
            const build = { [stage.nether]: [
                `fill ${HALL.x - 13} ${HALL.y - 2} ${HALL.z - 13} ${HALL.x + 13} ${HALL.y + 35} ${HALL.z + 13} netherrack`,
                `fill ${HALL.x - 12} ${HALL.y} ${HALL.z - 12} ${HALL.x + 12} ${HALL.y + 33} ${HALL.z + 12} air`,
                mass(CELL, 'netherrack'), hollow(CELL),
            ], [stage.end]: [`fill ${FLOOR.x - 8} ${FLOOR.y - 1} ${FLOOR.z - 8} ${FLOOR.x + 8} ${FLOOR.y - 1} ${FLOOR.z + 8} end_stone`, mass(LUMP, 'end_stone'), hollow(LUMP)] };
            for (const { in: dimension, at } of SPOTS) await stage.keepLoadedIn(dimension, at.x, at.y, at.z);
            for (const [dimension, commands] of Object.entries(build)) for (const command of commands) await cmd(`execute in ${dimension} run ${command}`);
            const found = [];
            try {
                for (const { in: dimension, name, at, where, isDeep } of SPOTS) {
                    await cmd(`execute in ${dimension} run tp ${NAME} ${at.x + 0.5} ${at.y} ${at.z + 0.5}`);
                    await waitFor(() => bot.game.dimension === name && bot.entity.position.distanceTo(new Vec3(at.x + 0.5, at.y, at.z + 0.5)) < 1, 30000, () => `it never came to ${where} of ${name}: ${bot.game.dimension} ${bot.entity.position}`);
                    await delay(4000);
                    await settled();
                    // It knows a roof once it has seen one: a look about, level and then up.
                    for (const pitch of [0, Math.PI / 3]) for (let turn = 0; turn < 4; turn++) {
                        await bot.look(turn * Math.PI / 2, pitch, true);
                        await delay(400);
                    }
                    found.push({ name, where, isDeep, sky: editionOf(bot.registry).lightAt(bot, bot.entity.position.offset(0, 1, 0))?.sky, underground: handle.legs.underground() });
                }
            } finally {
                await cmd(`execute in overworld run tp ${NAME} 0.5 ${G} 0.5`);
                await waitFor(() => bot.game.dimension === 'overworld', 30000, () => 'it never came back');
            }
            for (const spot of found) assert.equal(spot.underground !== null, spot.isDeep, `in ${spot.where} of ${spot.name}: ${JSON.stringify(found)}`);
            return { found };
        });
    }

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
}
