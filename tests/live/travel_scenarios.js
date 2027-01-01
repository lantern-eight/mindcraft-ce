// SPDX-License-Identifier: CC0-1.0
// Live checks of ordinary travel (goToGoal) and of fetching dropped items, against a real server (no model
// calls, free to run).
//   node tests/live/travel_scenarios.js [--edition=java|bedrock] [--port=55930]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
// The travel scene is a tunnel one block wide cut into solid stone, shaped like a U: east along z = 0, north along
// x = ARM, then back west along z = ARM. Its two ends are ARM blocks apart through the stone and three times
// that on foot. Walking it means turning two inside corners, where the stock pathfinder plans a diagonal step
// it cannot take and stands still. And with digging dear (as goToGoal's first choice of settings makes it)
// the walk is cheaper than tunnelling, but the route is long enough that finding it takes the pathfinder more
// than one 40 ms slice.
//
// The pickup scene is a flat stone floor with one dropped item on it, either on top of a lone block (as a drop
// comes to rest on the lip of the hole its ore left), down in a pit one block deep, or on top of a pillar two
// blocks high (as a drop that hops up comes to rest on a boulder). The bot should fetch it by walking to where
// it can reach it, without placing a block to climb into the item's own cell or digging. These steps check
// that "near enough to pick up" matches the server (the lip case ends with the bot one block over and one below
// the item, the pillar case one over and two below) and that a pit still means stepping down. They do not
// reproduce the old fault itself: here the older pickup also got the item, handed over by the server as the bot
// walked past. The unit tests in tests/pickup_items_from_beside.test.js cover that.
//
// The shut-in scene is a cell two blocks high inside solid rock, with a second cell three blocks east of it, and a
// bot with empty hands. No walk leads out, and a walk digs nothing its tools can't harvest, so without stuck
// recovery the trip fails at once. With it, the bot digs the two columns between the cells by hand. Built again
// with cobblestone between the cells and sandstone beside it, the way out goes through the sandstone: only the
// rock the land is made of is dug by hand.
//
// Built again with tools in the bag, it checks tool care: with a pickaxe enchanted with Silk Touch and a plain
// iron one, the walk out digs with the iron one; with only an iron pickaxe down to its last five uses, the
// walk leaves it be and stuck recovery digs out by hand; and with the makings of a stone pickaxe besides, the bot digs
// out a place for its crafting table, makes one and digs out with that. And it checks a trip that says how it may get there: told
// to go on foot only, the bot shut in with a pickaxe digs nothing and says it was told not to dig.
//
// The pickup scene, built again with a hill of steps on it, checks a trip to a place by x and z alone: it ends on
// top of the hill, at whatever height that is, without placing a block.
//
// The stuck scene is a tunnel through stone with deep snow across it: a block's height of snow layers, which the
// pathfinder takes for something to walk through and a body can't. With fair play off nothing knows better, so
// the bot walks into it and sticks, and plans the same walk again. Without stuck recovery it stands there for
// as long as it is left. With it, the bot looks round, backs out and tries again, and then ends the walk, saying
// where it is stuck and what would help.
//
// Last, the bot is sent to the Nether and back, twice: it stands on the ground after each crossing, and walks.
//
// No world memory and no fair play here: this is the travel every command ends in, as Mindcraft-CE has it, and
// stuck recovery on its own.
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import pf from 'mineflayer-pathfinder';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor } from './stage.js';
import { repeated } from '../helpers/step_repeat.js';

const port = Number(process.argv.find(a => a.startsWith('--port='))?.split('=')[1] || 55930);
const NAME = 'Walker';
const results = [];
// --only=tunnel,pillar runs only the steps with one of the words in their name; with --repeat=10 each is made that
// often on the one server (tests/helpers/step_repeat.js).
const only = process.argv.find(a => a.startsWith('--only='))?.split('=')[1].split(',');
const step = async (name, fn) => {
    if (only && !only.some(word => name.includes(word))) return;
    const started = Date.now();
    const details = await repeated(fn);
    const result = { name, status: 'passed', durationMs: Date.now() - started, ...(details || {}) };
    results.push(result);
    console.log(JSON.stringify(result));
};

const ARM = 32;
const Y = 70;
const START = { x: 0, y: Y, z: 0 };   // the open end of the first arm
const END = { x: 0, y: Y, z: ARM };   // the open end of the last arm: ARM blocks away through stone
const inTunnel = (x, y, z) => (y === Y || y === Y + 1) && (
    (z === 0 && x >= 0 && x <= ARM) || (x === ARM && z >= 0 && z <= ARM) || (z === ARM && x >= 0 && x <= ARM));

const stage = await openStage({ port });
let bot;
try {
    setSettings({ ...rootSettings, ...stage.settings, fair_play: 'off', world_memory: false });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const skills = await import('../../src/agent/library/skills.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    // What the modules set up here are handed as their agent: one for the bot, as a kernel is one agent's.
    const agent = { bot };
    await stage.join(bot);
    const cmd = stage.cmd;
    const rawName = (x, y, z) => bot.blockAt(new Vec3(x, y, z))?.name;
    const goal = spot => new pf.goals.GoalNear(spot.x, spot.y, spot.z, 1);
    const distanceTo = spot => bot.entity.position.distanceTo(new Vec3(spot.x + 0.5, spot.y, spot.z + 0.5));
    // Counts the pathfinder's "stuck" resets: it stood still for a few seconds and planned again.
    const stuckCounter = () => {
        let count = 0;
        const onReset = reason => { if (reason === 'stuck') count++; };
        bot.on('path_reset', onReset);
        return { get count() { return count; }, stop: () => bot.off('path_reset', onReset) };
    };
    // Keeps how each search for a route ended (the walk's own planning too): its status, places looked at, and time.
    const searchesTold = () => {
        const search = bot.pathfinder.getPathFromTo;
        const told = [];
        bot.pathfinder.getPathFromTo = function* (...args) {
            const entry = {};
            if (told.length < 8) told.push(entry);
            for (const slice of search.apply(this, args)) {
                Object.assign(entry, { digs: args[0].canDig, status: slice.result.status, places: slice.result.visitedNodes, ms: Math.round(slice.result.time) });
                yield slice;
            }
        };
        return { told, stop: () => { bot.pathfinder.getPathFromTo = search; } };
    };
    // Gives up on a walk after `ms`, so a hang is measured instead of waited out.
    const withDeadline = async (walk, ms) => {
        let timer;
        const deadline = new Promise(resolve => { timer = setTimeout(() => { bot.pathfinder.setGoal(null); resolve('deadline'); }, ms); });
        try { return await Promise.race([walk().then(() => 'arrived', error => `error: ${error.message}`), deadline]); }
        finally { clearTimeout(timer); }
    };

    const build = async () => {
        await cmd(`fill -3 ${Y - 1} -3 ${ARM + 3} ${Y + 3} ${ARM + 3} stone`);
        await cmd(`fill 0 ${Y} 0 ${ARM} ${Y + 1} 0 air`);
        await cmd(`fill ${ARM} ${Y} 0 ${ARM} ${Y + 1} ${ARM} air`);
        await cmd(`fill 0 ${Y} ${ARM} ${ARM} ${Y + 1} ${ARM} air`);
        await cmd('kill @e[type=item]');
    };
    /** Every cell of the scene that is not as built. */
    const changed = () => {
        const cells = [];
        for (let x = -3; x <= ARM + 3; x++) for (let y = Y - 1; y <= Y + 3; y++) for (let z = -3; z <= ARM + 3; z++) {
            const name = rawName(x, y, z);
            if (name !== (inTunnel(x, y, z) ? 'air' : 'stone')) cells.push(`${x},${y},${z}:${name}`);
        }
        return cells;
    };
    // Whether the bot has all of the scene's land yet: it comes in by and by, on a slow computer over many seconds.
    const isHere = () => {
        for (let x = -3; x <= ARM + 3; x += 6) for (let z = -3; z <= ARM + 3; z += 6) if (!rawName(x, Y, z)) return false;
        return true;
    };
    const placeAt = async spot => {
        await cmd(`tp ${NAME} ${spot.x + 0.5} ${spot.y} ${spot.z + 0.5}`);
        await delay(1500);
    };

    await build();
    await placeAt(START);
    await waitFor(isHere, 60000, () => 'the land of the scene did not come');
    assert.deepEqual(changed(), [], 'the scene is as built');

    await step('for comparison: the old check reads one 40 ms slice of the search', async () => {
        // What goToGoal used to ask. Recorded, not asserted: whether this route fits in one slice depends on
        // the machine. When it does not, the old goToGoal fell back to digging.
        const movements = new pf.Movements(bot);
        movements.digCost = 10;
        movements.placeCost = 2;
        const started = Date.now();
        const firstSlice = bot.pathfinder.getPathTo(movements, goal(END), 1000).status;
        return { firstSlice, ms: Date.now() - started };
    });

    await step('for comparison: the stock pathfinder in the same tunnel, no digging', async () => {
        // The step goToGoal now avoids. Recorded, not asserted, so a change in the pathfinder shows up here
        // as a number instead of a failure.
        const movements = new pf.Movements(bot);
        movements.canDig = false;
        bot.pathfinder.setMovements(movements);
        const stuck = stuckCounter();
        const started = Date.now();
        const outcome = await withDeadline(() => bot.pathfinder.goto(goal(END)), 30000);
        stuck.stop();
        const result = { outcome, stuck: stuck.count, seconds: Number(((Date.now() - started) / 1000).toFixed(1)), left: Number(distanceTo(END).toFixed(1)) };
        bot.pathfinder.setGoal(null);
        bot.clearControlStates();
        return result;
    });

    await step('goToGoal walks the tunnel round both corners, never stuck, breaking nothing', async () => {
        await placeAt(START);
        await build();
        // Told when the step fails: where the walk set out from, what of the tunnel the bot didn't see as built, and
        // how each search for a way ended.
        const from = bot.entity.position.clone(), unlikeBuilt = changed().slice(0, 5), searches = searchesTold();
        bot.output = '';
        const stuck = stuckCounter();
        const started = Date.now();
        const outcome = await withDeadline(() => skills.goToGoal(bot, goal(END)), 60000);
        stuck.stop();
        searches.stop();
        const said = bot.output.trim().split('\n');
        const seconds = Number(((Date.now() - started) / 1000).toFixed(1));
        assert.equal(outcome, 'arrived', `goToGoal ended with ${outcome}; it said ${JSON.stringify(said)}`);
        assert.ok(distanceTo(END) <= 2, `it stopped ${distanceTo(END).toFixed(1)} blocks from the end`);
        // A walk that digs nothing: one that places nothing either, when there is one, or one that may place.
        assert.ok(said.some(line => /^Found (?:non-destructive path|a path that breaks no blocks)\.$/.test(line)), `it found the walk: ${JSON.stringify(said)}; from ${from}, in ${rawName(Math.floor(from.x), Math.floor(from.y), Math.floor(from.z))}, unlike as built: ${unlikeBuilt.join(' ') || 'nothing'}; searches: ${JSON.stringify(searches.told)}`);
        assert.equal(stuck.count, 0, 'the pathfinder never stood still at a corner');
        assert.deepEqual(changed(), [], 'nothing was dug or placed');
        return { seconds, said, searches: searches.told };
    });

    // The pickup scene, well away from the tunnel: a floor at Y - 1 with open air above it.
    const PX = 60, PZ = 60;
    const LIP = { x: PX + 4, y: Y, z: PZ };     // a lone block standing on the floor
    const pickupScene = async ({ pit, wall = false }) => {
        // Kept loaded while it is built: the bot is still at the tunnel, too far off for the console to build here.
        await stage.keepLoaded(PX - 4, PZ - 4, PX + 8, PZ + 4);
        await cmd(`fill ${PX - 4} ${Y - 3} ${PZ - 4} ${PX + 8} ${Y - 1} ${PZ + 4} stone`);
        await cmd(`fill ${PX - 4} ${Y} ${PZ - 4} ${PX + 8} ${Y + 4} ${PZ + 4} air`);
        if (pit) await cmd(`setblock ${LIP.x} ${Y - 1} ${LIP.z} air`);
        else await cmd(`fill ${LIP.x} ${LIP.y} ${LIP.z} ${LIP.x} ${LIP.y + (wall ? 1 : 0)} ${LIP.z} stone`);
        await cmd('kill @e[type=item]');
        await cmd(`clear ${NAME}`);
        // Blocks the bot could place to climb, so "it placed nothing" means something.
        await cmd(`give ${NAME} dirt 16`);
        await placeAt({ x: PX, y: Y, z: PZ });
        await stage.letGo();
    };
    // Every cell of the pickup scene that is not as built.
    const pickupChanged = ({ pit, wall = false }) => {
        const cells = [];
        for (let x = PX - 4; x <= PX + 8; x++) for (let y = Y - 3; y <= Y + 4; y++) for (let z = PZ - 4; z <= PZ + 4; z++) {
            const isPit = pit && x === LIP.x && y === Y - 1 && z === LIP.z;
            const isLip = !pit && x === LIP.x && (y === LIP.y || (wall && y === LIP.y + 1)) && z === LIP.z;
            const expected = isLip || (y < Y && !isPit) ? 'stone' : 'air';
            const name = rawName(x, y, z);
            if (name !== expected) cells.push(`${x},${y},${z}:${name}`);
        }
        return cells;
    };
    const count = name => bot.inventory.items().filter(item => item.name === name).reduce((sum, item) => sum + item.count, 0);

    // The item lies on top of a lone block, down in a pit, or on top of a lone pillar two blocks high: over the
    // bot's head, and within a player's reach from the pillar's foot.
    for (const { pit, wall } of [{ pit: false }, { pit: true }, { pit: false, wall: true }]) {
        const where = pit ? 'down in a pit one block deep' : wall ? 'on top of a pillar two blocks high' : 'on top of a lone block, one up';
        await step(`an item ${where} is fetched by walking, nothing dug or placed`, async () => {
            await pickupScene({ pit, wall });
            assert.equal(count('diamond'), 0);
            await stage.dropDiamond(LIP.x, pit ? Y - 1 : Y + (wall ? 2 : 1), LIP.z);
            const item = Object.values(bot.entities).find(entity => entity.name === 'item');
            assert.ok(item, 'the item is there to fetch');
            const lying = item.position.clone();
            bot.output = '';
            const started = Date.now();
            // Digging allowed, as after mining: it should still not be needed.
            const outcome = await withDeadline(() => skills.pickupNearbyItems(bot, true), 20000);
            assert.equal(outcome, 'arrived', `pickup ended with ${outcome}`);
            await delay(500);
            const said = bot.output.trim();
            assert.equal(count('diamond'), 1, `it picked the diamond up; it said ${JSON.stringify(said)}`);
            assert.equal(count('dirt'), 16, 'it placed no blocks');
            assert.deepEqual(pickupChanged({ pit, wall }), [], 'nothing was dug or placed');
            const at = bot.entity.position;
            return {
                said, seconds: Number(((Date.now() - started) / 1000).toFixed(1)),
                item: [lying.x, lying.y, lying.z].map(n => Number(n.toFixed(2))),
                botEndedAt: [at.x, at.y, at.z].map(n => Number(n.toFixed(2))),
            };
        });
    }

    // The shut-in scene, well away from both: a block of stone with two cells in it.
    const SX = -60, SZ = 60;
    const CELL = { x: SX, y: Y, z: SZ };
    const OUT = { x: SX + 3, y: Y, z: SZ };
    const between = (x, y, z) => (y === Y || y === Y + 1) && z === SZ && (x === SX + 1 || x === SX + 2);
    const beside = (x, y, z) => (y === Y || y === Y + 1) && z === SZ + 1 && x >= SX && x <= SX + 3;
    const isCell = (x, y, z) => (y === Y || y === Y + 1) && z === SZ && (x === CELL.x || x === OUT.x);
    const shutInScene = async ({ built }) => {
        await stage.keepLoaded(SX - 4, SZ - 4, SX + 7, SZ + 4);
        await cmd(`fill ${SX - 4} ${Y - 2} ${SZ - 4} ${SX + 7} ${Y + 4} ${SZ + 4} stone`);
        if (built) {
            await cmd(`fill ${SX + 1} ${Y} ${SZ} ${SX + 2} ${Y + 1} ${SZ} cobblestone`);
            await cmd(`fill ${SX} ${Y} ${SZ + 1} ${SX + 3} ${Y + 1} ${SZ + 1} sandstone`);
        }
        for (const cell of [CELL, OUT]) await cmd(`fill ${cell.x} ${Y} ${cell.z} ${cell.x} ${Y + 1} ${cell.z} air`);
        await cmd('kill @e[type=item]');
        await cmd(`clear ${NAME}`);
        await placeAt(CELL);
        await stage.letGo();
    };
    // Every cell of the shut-in scene that is not as built, by what it was built of.
    const shutInChanged = ({ built }) => {
        const cells = { stone: [], cobblestone: [], sandstone: [], air: [] };
        for (let x = SX - 4; x <= SX + 7; x++) for (let y = Y - 2; y <= Y + 4; y++) for (let z = SZ - 4; z <= SZ + 4; z++) {
            const expected = isCell(x, y, z) ? 'air' : built && between(x, y, z) ? 'cobblestone' : built && beside(x, y, z) ? 'sandstone' : 'stone';
            if (rawName(x, y, z) !== expected) cells[expected].push(`${x},${y},${z}`);
        }
        return cells;
    };
    const { installStuckRecovery } = await import('../../src/agent/recovery/install.js');
    const { kernelOf } = await import('../../src/agent/framework/index.js');
    // Takes stuck recovery off the bot again, for the steps that walk without it.
    const noStuckRecovery = () => kernelOf(bot)?.remove('stuck_recovery');
    // Puts it on, where it isn't on already: a step run by itself has none yet.
    const withStuckRecovery = () => assert.ok(kernelOf(bot)?.module('stuck_recovery') ?? installStuckRecovery(agent, { config: { stuck_recovery: true } }), 'stuck recovery is installed');
    // goToPosition, the walk a command makes: it is the one that stops a walk digging what the tools can't harvest.
    // It asks the bot's modes whether to teleport instead, and this bot has none.
    bot.modes ??= { isOn: () => false };
    const walkOut = async ms => {
        bot.output = '';
        const started = Date.now();
        const outcome = await withDeadline(() => skills.goToPosition(bot, OUT.x, OUT.y, OUT.z, 1).then(arrived => { if (!arrived) throw new Error('not reached'); }), ms);
        return { outcome, said: bot.output.trim().split('\n'), seconds: Number(((Date.now() - started) / 1000).toFixed(1)), left: Number(distanceTo(OUT).toFixed(1)) };
    };

    await step('shut in by stone with empty hands and no stuck recovery, the walk fails and digs nothing', async () => {
        noStuckRecovery();
        await shutInScene({ built: false });
        const walk = await walkOut(20000);
        assert.equal(walk.outcome, 'error: not reached', `the walk ended with ${walk.outcome}; it said ${JSON.stringify(walk.said)}`);
        assert.ok(walk.said.some(line => /No path/.test(line)), `it found no path: ${JSON.stringify(walk.said)}`);
        const changed = shutInChanged({ built: false });
        assert.deepEqual(changed.stone, [], 'no stone was dug');
        return walk;
    });

    await step('with stuck recovery, it digs the stone between by hand and walks out', async () => {
        withStuckRecovery();
        await shutInScene({ built: false });
        const walk = await walkOut(120000);
        assert.equal(walk.outcome, 'arrived', `the walk ended with ${walk.outcome}, ${walk.left} away; it said ${JSON.stringify(walk.said)}`);
        assert.ok(walk.said.some(line => /digging rock by hand/.test(line)), `it said what it was doing: ${JSON.stringify(walk.said)}`);
        const changed = shutInChanged({ built: false });
        assert.ok(changed.stone.length >= 2 && changed.stone.length <= 4, `it dug the few blocks between and no more: ${changed.stone}`);
        return { ...walk, dug: changed.stone };
    });

    await step('it digs out through the sandstone beside, not the cobblestone between', async () => {
        await shutInScene({ built: true });
        const walk = await walkOut(180000);
        assert.equal(walk.outcome, 'arrived', `the walk ended with ${walk.outcome}, ${walk.left} away; it said ${JSON.stringify(walk.said)}`);
        const changed = shutInChanged({ built: true });
        assert.deepEqual(changed.cobblestone, [], 'the cobblestone stands');
        assert.ok(changed.sandstone.length > 0, 'the way out went through the sandstone');
        return { ...walk, dug: [...changed.sandstone, ...changed.stone] };
    });
    // Tool care, in the shut-in scene with tools in the bag: which pickaxe the walk out digs with.
    const { installToolCare } = await import('../../src/agent/toolcare/install.js');
    const held = name => bot.inventory.items().find(item => item.name === name);
    // A pickaxe given with this much wear: Java writes it as the item's damage, Bedrock as its data value.
    const giveWorn = (name, damage) => cmd(stage.edition === 'bedrock' ? `give ${NAME} ${name} 1 ${damage}` : `give ${NAME} ${name}[damage=${damage}]`);

    await step('with tool care, a walk out through stone digs with the plain pickaxe and keeps the enchanted one', async () => {
        assert.ok(installToolCare(agent, { config: { tool_care: true } }), 'tool care is in place');
        await shutInScene({ built: false });
        // The enchanted one is given first, held and enchanted where it is held, as the console enchants.
        await cmd(`give ${NAME} diamond_pickaxe`);
        await delay(800);
        await bot.equip(held('diamond_pickaxe'), 'hand');
        await cmd(`enchant ${NAME} silk_touch 1`);
        await cmd(`give ${NAME} iron_pickaxe`);
        await delay(1200);
        assert.ok(held('diamond_pickaxe')?.enchants?.length, 'the diamond pickaxe is enchanted');
        const walk = await walkOut(60000);
        assert.equal(walk.outcome, 'arrived', `the walk ended with ${walk.outcome}, ${walk.left} away; it said ${JSON.stringify(walk.said)}`);
        const dug = shutInChanged({ built: false }).stone;
        assert.ok(dug.length >= 2, `it dug its way out: ${dug}`);
        assert.ok(held('iron_pickaxe')?.durabilityUsed > 0, 'the iron pickaxe did the digging');
        assert.equal(held('diamond_pickaxe')?.durabilityUsed ?? 0, 0, 'the enchanted pickaxe was kept');
        return { ...walk, dug, ironUsed: held('iron_pickaxe').durabilityUsed };
    });

    await step('with tool care, a pickaxe down to its last uses is not used: the bot digs out by hand', async () => {
        withStuckRecovery();
        await shutInScene({ built: false });
        await giveWorn('iron_pickaxe', 245);
        await cmd(`give ${NAME} cobblestone 4`);
        await delay(1200);
        const before = held('iron_pickaxe')?.durabilityUsed;
        assert.equal(before, 245, 'the pickaxe has five uses left');
        const walk = await walkOut(120000);
        assert.equal(walk.outcome, 'arrived', `the walk ended with ${walk.outcome}, ${walk.left} away; it said ${JSON.stringify(walk.said)}`);
        assert.ok(walk.said.some(line => /digging rock by hand/.test(line)), `it dug by hand: ${JSON.stringify(walk.said)}`);
        assert.equal(held('iron_pickaxe')?.durabilityUsed, before, 'the worn pickaxe was not used');
        return walk;
    });

    await step('with tool care, shut in with the makings of a pickaxe: it makes one and digs out with it', async () => {
        withStuckRecovery();
        await shutInScene({ built: false });
        await giveWorn('iron_pickaxe', 245);
        await cmd(`give ${NAME} cobblestone 4`);
        await cmd(`give ${NAME} oak_planks 2`);
        await cmd(`give ${NAME} crafting_table`);
        await delay(1200);
        const walk = await walkOut(120000);
        assert.equal(walk.outcome, 'arrived', `the walk ended with ${walk.outcome}, ${walk.left} away; it said ${JSON.stringify(walk.said)}`);
        assert.ok(walk.said.some(line => /You made a stone_pickaxe for it/.test(line)), `it made one: ${JSON.stringify(walk.said)}`);
        assert.ok(!walk.said.some(line => /digging rock by hand/.test(line)), `and dug no more by hand: ${JSON.stringify(walk.said)}`);
        assert.equal(held('iron_pickaxe')?.durabilityUsed, 245, 'the worn pickaxe was not used');
        assert.ok(held('crafting_table'), `the table is back in the bag: ${bot.inventory.items().map(item => item.name)}`);
        return { ...walk, used: held('stone_pickaxe')?.durabilityUsed };
    });

    // Trips that say how the bot may get there (src/agent/trips/).
    const { tripBy, goToColumn } = await import('../../src/agent/trips/commands.js');

    await step('a trip on foot only, shut in by stone with a pickaxe in the bag, digs nothing and says why it stopped', async () => {
        await shutInScene({ built: false });
        await cmd(`give ${NAME} iron_pickaxe`);
        await delay(1200);
        bot.output = '';
        const started = Date.now();
        const outcome = await withDeadline(() => tripBy(bot, 'walk', () => skills.goToPosition(bot, OUT.x, OUT.y, OUT.z, 1))
            .then(arrived => { if (!arrived) throw new Error('not reached'); }), 60000);
        const said = bot.output.trim().split('\n');
        assert.equal(outcome, 'error: not reached', `the trip ended with ${outcome}; it said ${JSON.stringify(said)}`);
        assert.ok(said.some(line => /told not to dig/.test(line)), `it said it was told not to dig: ${JSON.stringify(said)}`);
        assert.deepEqual(shutInChanged({ built: false }).stone, [], 'no stone was dug');
        assert.equal(held('iron_pickaxe')?.durabilityUsed ?? 0, 0, 'the pickaxe was not used');
        return { outcome, said, seconds: Number(((Date.now() - started) / 1000).toFixed(1)) };
    });

    // A hill on the pickup scene's floor: steps up one block at a time to a top three blocks high, x PX+6 to PX+8.
    const TOP = { x: PX + 7, z: PZ, y: Y + 3 };
    await step('a trip to a column by x and z alone ends on top of the hill there, on foot, placing nothing', async () => {
        await pickupScene({ pit: false });
        await stage.keepLoaded(PX - 4, PZ - 4, PX + 8, PZ + 4);
        await cmd(`setblock ${LIP.x} ${LIP.y} ${LIP.z} air`);
        await cmd(`fill ${PX + 4} ${Y} ${PZ - 4} ${PX + 4} ${Y} ${PZ + 4} stone`);
        await cmd(`fill ${PX + 5} ${Y} ${PZ - 4} ${PX + 5} ${Y + 1} ${PZ + 4} stone`);
        await cmd(`fill ${PX + 6} ${Y} ${PZ - 4} ${PX + 8} ${Y + 2} ${PZ + 4} stone`);
        await cmd(`fill ${PX + 4} ${Y + 3} ${PZ - 4} ${PX + 8} ${Y + 6} ${PZ + 4} air`);
        await stage.letGo();
        await delay(800);
        bot.output = '';
        const started = Date.now();
        const outcome = await withDeadline(() => tripBy(bot, 'walk', () => goToColumn(bot, TOP.x, TOP.z, { way: 'walk' }))
            .then(arrived => { if (!arrived) throw new Error('not reached'); }), 60000);
        const said = bot.output.trim().split('\n');
        const at = bot.entity.position;
        assert.equal(outcome, 'arrived', `the trip ended with ${outcome}; it said ${JSON.stringify(said)}`);
        assert.ok(Math.hypot(at.x - (TOP.x + 0.5), at.z - (TOP.z + 0.5)) <= 2, `it stopped by the column: ${at}`);
        assert.equal(Math.floor(at.y), TOP.y, `it stands on top of the hill: ${at}`);
        assert.ok(said.some(line => new RegExp(`on the ground at height ${TOP.y}`).test(line)), `it said where it ended: ${JSON.stringify(said)}`);
        assert.equal(count('dirt'), 16, 'it placed no blocks');
        return { said, seconds: Number(((Date.now() - started) / 1000).toFixed(1)), at: [at.x, at.y, at.z].map(n => Number(n.toFixed(2))) };
    });

    // The stuck scene, beside the shut-in one: a tunnel east through stone, with deep snow across it.
    const TZ = 20, SNOW_X = SX + 12;
    const TUNNEL = { x: SX, y: Y, z: TZ };
    const FAR = { x: SX + 16, y: Y, z: TZ };
    const stuckScene = async () => {
        await stage.keepLoaded(SX - 4, TZ - 4, SX + 20, TZ + 4);
        await cmd(`fill ${SX - 4} ${Y - 2} ${TZ - 4} ${SX + 20} ${Y + 4} ${TZ + 4} stone`);
        await cmd(`fill ${SX} ${Y} ${TZ} ${SX + 16} ${Y + 1} ${TZ} air`);
        await cmd(`setblock ${SNOW_X} ${Y} ${TZ} ${stage.block('snow', { layers: 8 })}`);
        await cmd('kill @e[type=item]');
        await cmd(`clear ${NAME}`);
        await placeAt(TUNNEL);
        await stage.letGo();
    };
    const walkTunnel = async ms => {
        bot.output = '';
        const stuck = stuckCounter();
        const started = Date.now();
        const outcome = await withDeadline(() => skills.goToPosition(bot, FAR.x, FAR.y, FAR.z, 1).then(arrived => { if (!arrived) throw new Error('not reached'); }), ms);
        stuck.stop();
        bot.pathfinder.setGoal(null);
        bot.clearControlStates();
        return { outcome, stuck: stuck.count, said: bot.output.trim().split('\n'), seconds: Number(((Date.now() - started) / 1000).toFixed(1)), left: Number(distanceTo(FAR).toFixed(1)) };
    };

    await step('for comparison: stuck against deep snow with no stuck recovery, the walk never ends', async () => {
        // Recorded, not asserted beyond its not arriving: how a walk with nothing to fall back on spends its time.
        noStuckRecovery();
        await stuckScene();
        const walk = await walkTunnel(30000);
        assert.notEqual(walk.outcome, 'arrived', 'the snow is in the way');
        return walk;
    });

    await step('with stuck recovery, it looks round, backs out and tries again, and then says it is stuck', async () => {
        withStuckRecovery();
        await stuckScene();
        const walk = await walkTunnel(120000);
        assert.equal(walk.outcome, 'error: not reached', `the walk ended with ${walk.outcome}; it said ${JSON.stringify(walk.said)}`);
        assert.ok(walk.said.some(line => /backed out to try another way/.test(line)), `it backed out: ${JSON.stringify(walk.said)}`);
        assert.ok(walk.said.some(line => /stuck at .*looked round, backed out/.test(line)), `it said it was stuck, and what it had tried: ${JSON.stringify(walk.said)}`);
        assert.ok(walk.seconds < 100, `it gave up in good time: ${walk.seconds} s`);
        assert.equal(rawName(SNOW_X - 1, Y, TZ), 'air', 'and it dug nothing on the way');
        return walk;
    });
    noStuckRecovery();

    // Each crossing ends with a short walk: a Bedrock server takes up the bot's movement in the new dimension only once
    // the bot has told it that it is there, and a bot that hasn't falls through the ground.
    await step('it goes to the Nether and back twice, stands on the ground each time and walks there', async () => {
        const ROOM = { x: 0, y: 70, z: 0 };
        await stage.netherRoom(ROOM.x, ROOM.y, ROOM.z);
        await build();
        const heights = [];
        for (const [dimension, name, spot] of [...Array(2)].flatMap(() => [[stage.nether, 'the_nether', ROOM], ['overworld', 'overworld', START]])) {
            await cmd(`execute in ${dimension} run tp ${NAME} ${spot.x + 0.5} ${spot.y} ${spot.z + 0.5}`);
            await delay(4000);
            assert.equal(bot.game.dimension, name);
            assert.ok(Math.abs(bot.entity.position.y - spot.y) < 0.1, `in ${name} it is at height ${bot.entity.position.y}, over a floor at ${spot.y}`);
            assert.ok(await skills.goToPosition(bot, spot.x + 3, spot.y, spot.z, 0), `it walks in ${name}`);
            heights.push(Number(bot.entity.position.y.toFixed(2)));
        }
        return { heights };
    });

    console.log(JSON.stringify({ status: 'passed', steps: results.length }));
} catch (error) {
    console.error(error);
    console.log(JSON.stringify({ status: 'failed', steps: results.length, error: error.message }));
    process.exitCode = 1;
} finally {
    bot?.quit?.();
    await delay(500);
    await stage.stop();
    process.exit(process.exitCode ?? 0);
}
