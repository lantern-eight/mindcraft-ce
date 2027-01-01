// SPDX-License-Identifier: CC0-1.0
// A plan written down, built a stretch at a time from what is in the bag, and gone on with from what stands there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { initBot } from '../../src/utils/mcdata.js';
import { GAME_VERSION } from '../helpers/game_version.js';
import { tempDir } from '../helpers/temp_dir.js';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { asStructure } from '../helpers/schematic_files.js';
import { openShelf } from '../../src/agent/build_plans/schematic_shelf.js';
import { layers } from '../../src/agent/build_plans/order.js';
import { noteStep } from '../../src/agent/build_plans/climb.js';
import { tripWayOf } from '../../src/agent/library/trip_way.js';
import { buildPlan, buildPlans, planBuilding, planSchematic, schematics } from '../../src/agent/build_plans/commands.js';
import { LAST_SEEN } from '../../src/agent/library/points.js';
import { WORLD_QUERIES } from '../../src/agent/library/world_queries.js';
import { PROTECTOR } from '../../src/agent/neighbor/points.js';
import { answer } from '../helpers/slots.js';
import { installBuildPlans } from '../../src/agent/build_plans/install.js';
import { TaskAgent } from '../../src/agent/agents/task.js';
import { createPlanBook, planName } from '../../src/agent/build_plans/plan_book.js';

// The game data as a bot that logged in has it.
setSettings({ ...rootSettings, minecraft_version: GAME_VERSION, minecraft_edition: 'java', host: '127.0.0.1', port: 1, auth: 'offline' });
const { registry } = (() => { const bot = initBot('GameData'); bot.on('error', () => {}); bot.emit('login'); bot.end(); return bot; })();

/** A bot on a stone floor (top at y 64) with a bag, in a world where it reaches everything from where it stands. */
function builder(bag, blocks = {}) {
    const world = new Map(Object.entries(blocks)), order = [];
    const key = ({ x, y, z }) => `${x},${y},${z}`;
    let held = null;
    const put = (against, face) => {
        const spot = against.position.plus(face);
        world.set(key(spot), held.name);
        order.push([held.name, key(spot)]);
        if (--bag[held.name] === 0) delete bag[held.name];
        if (order.length === bot.stopAfter) bot.interrupt_code = true;
        return Promise.resolve();
    };
    const bot = {
        registry, output: '', game: { gameMode: 'survival' }, interrupt_code: false, modes: { isOn: () => false }, heldItem: null,
        entity: { position: new Vec3(-1.5, 64, -1.5), eyeHeight: 1.62 }, waitForTicks: () => Promise.resolve(),
        inventory: { items: () => Object.entries(bag).map(([name, count]) => ({ name, count })), findInventoryItem: name => (bag[name] ? { name } : null) },
        blockAt: pos => { const name = world.get(key(pos)) ?? (pos.y < 64 ? 'stone' : 'air'); return { name, position: pos.clone(), boundingBox: name === 'air' ? 'empty' : 'block', getProperties: () => ({}), diggable: true, hardness: 1, canHarvest: () => true }; },
        equip: item => { held = item; return Promise.resolve(); }, lookAt: () => Promise.resolve(),
        tool: { equipForBlock: () => Promise.resolve() },
        dig: block => { world.set(key(block.position), 'air'); order.push(['dug', key(block.position)]); return Promise.resolve(); },
        getControlState: () => false, setControlState() {}, clearControlStates() {},
        // It walks anywhere in one step, and stands beside where it was to go.
        pathfinder: {
            movements: null, setMovements() {}, setGoal() {}, stop() {},
            *getPathFromTo() { yield { result: { status: 'success', path: [], cost: 1 } }; },
            goto: goal => { bot.entity.position = new Vec3((goal.x ?? 0) - 1.5, 64, (goal.z ?? 0) - 1.5); return Promise.resolve(); },
        },
        placeBlock: put, canDigBlock: () => true, digTime: () => 1,
    };
    return { bot, order, world, bag };
}
const bookIn = (dir = tempDir('plans-')) => createPlanBook(dir, () => 'world:overworld');
const WALL = 'cobblestone 0 0 0 to 3 1 0; torch 1 2 0';

test('a plan is written down with what it takes, what is short, and what is in its way', () => {
    const { bot } = builder({ cobblestone: 5 }, { '10,65,10': 'dirt' }), book = bookIn();
    const { status, text } = planBuilding(bot, book, ' "Low Wall" ', 10, 64, 10, WALL);
    assert.equal(status, 'ok', text);
    assert.match(text, /^The plan "low wall" is written down: 9 blocks, 4 x 1 and 3 high, from \(10, 64, 10\) to \(13, 66, 10\)\. It takes 8 cobblestone, 1 torch\. You are short of 3 cobblestone, 1 torch\. Get that first, or write the plan anew with less of it\. 1 blocks stand in its way/);
    assert.match(text, /!buildPlan\("low wall"\)/);
    assert.equal(book.find('low_wall').parts, WALL);
});

test('a plan the game can\'t have is not written down', () => {
    const { bot } = builder({}), book = bookIn();
    const said = parts => planBuilding(bot, book, 'hut', 0, 64, 0, parts).text;
    assert.match(said('oak_plank 0 0 0'), /not a block type.*oak_planks/);
    assert.match(said('oak_stairs[facing=up] 0 0 0'), /no state facing=up; its facing is one of north/);
    assert.match(said('oak_door[hinge=left] 0 0 0'), /can't give hinge=left/);
    assert.match(said('air 0 0 0 to 3 3 3'), /only air/);
    assert.equal(book.all().length, 0);
    assert.match(said('stone 0 0 0; stone 0 4 0'), /Nothing would hold up 1 of its blocks: \(0, 68, 0\)/);
});

test('a plan is built as far as the bag goes, and gone on with from there', async () => {
    const { bot, order, bag } = builder({ cobblestone: 5 }), book = bookIn();
    planBuilding(bot, book, 'wall', 0, 64, 0, WALL);
    const first = await buildPlan(bot, book, 'wall');
    assert.equal(first.status, 'partial', first.text);
    assert.equal(first.code, 'missing_items');
    assert.match(first.text, /^Placed 5\. 5 of the 9 blocks of "wall" are in place\. You are short of 3 cobblestone, 1 torch\. Get those, then/);
    assert.deepEqual(order.slice(0, 4).map(([, where]) => where), ['3,64,0', '2,64,0', '1,64,0', '0,64,0'], 'the ground layer first, its far end first');
    Object.assign(bag, { cobblestone: 3, torch: 1 });
    const second = await buildPlan(bot, book, 'wall');
    assert.equal(second.status, 'ok', second.text);
    assert.match(second.text, /"wall" is finished: all 9 blocks are in place\. Placed 4 just now/);
    assert.equal(order.at(-1)[0], 'torch', 'what stands on it comes last');
    assert.match((await buildPlan(bot, book, 'wall')).text, /finished: all 9 blocks are in place\.$/);
});

test('what stands in the way is dug out, and a stop leaves the rest for the next call', async () => {
    const { bot, order } = builder({ cobblestone: 64 }, { '1,65,1': 'dirt' }), book = bookIn();
    planBuilding(bot, book, 'room', 0, 64, 0, 'cobblestone 0 0 0 to 2 1 2 walls; air 1 0 1 to 1 1 1');
    bot.stopAfter = 4;
    const stopped = await buildPlan(bot, book, 'room');
    assert.deepEqual(order[0], ['dug', '1,65,1']);
    assert.equal(stopped.status, 'partial');
    assert.match(stopped.text, /Stopped on the way\. !buildPlan\("room"\) goes on\./);
    bot.interrupt_code = false;
    assert.equal((await buildPlan(bot, book, 'room')).status, 'ok');
    assert.match(buildPlans(bot, book), /- "room" at \(0, 64, 0\): finished, 16 blocks/);
});

test('what a plan is short of is told with the chests that hold some of it', async () => {
    const { bot } = builder({ cobblestone: 5 }), book = bookIn(), asked = [];
    const known = 'You remember 9 cobblestone in the chest at 40, 64, 0.';
    answer(bot, LAST_SEEN, what => { asked.push(what); return known; });
    assert.match(planBuilding(bot, book, 'wall', 10, 64, 10, WALL).text, new RegExp(`or write the plan anew with less of it\\. ${known} Build it with`));
    assert.match((await buildPlan(bot, book, 'wall')).text, new RegExp(`You are short of 3 cobblestone, 1 torch\\. ${known} Get those, then`));
    assert.deepEqual(asked, Array(2).fill({ item: ['cobblestone', 'torch'] }));
});

test('nothing goes over a block the bag is short of, which it would shut in', async () => {
    const { bot, order, bag } = builder({ oak_planks: 3, dirt: 2, cobblestone: 3 }), book = bookIn();
    planBuilding(bot, book, 'loft', 0, 64, 0, 'oak_planks 0 0 0 to 2 0 0; dirt 0 1 0 to 2 1 0; cobblestone 0 2 0 to 2 2 0');
    const { status, text } = await buildPlan(bot, book, 'loft');
    assert.equal(status, 'partial');
    assert.match(text, /7 of the 9 blocks.*short of 1 dirt/);
    const gap = [0, 1, 2].find(x => !placedAt(order).includes(`${x},65,0`));
    assert.ok(!placedAt(order).includes(`${gap},66,0`));
    bag.dirt = 1;
    assert.equal((await buildPlan(bot, book, 'loft')).status, 'ok');
});

test('one call places so many and no more', async () => {
    const { bot, order } = builder({ cobblestone: 640 }), book = bookIn();
    planBuilding(bot, book, 'floor', 0, 64, 0, 'cobblestone 0 0 0 to 12 0 12');
    const { status, text } = await buildPlan(bot, book, 'floor');
    assert.equal(status, 'partial');
    assert.equal(order.length, 150);
    assert.match(text, /150 of the 169 blocks of "floor" are in place\. !buildPlan\("floor"\) goes on\./);
});

test('a block that won\'t go in is told of with why, and doesn\'t hold up the rest', async () => {
    const { bot } = builder({ cobblestone: 64 }), book = bookIn();
    planBuilding(bot, book, 'row', 0, 64, 0, 'cobblestone 0 0 0 to 2 0 0');
    const put = bot.placeBlock;
    bot.placeBlock = (against, face) => (against.position.x === 1 ? Promise.reject(new Error('the server said no')) : put(against, face));
    const { status, text } = await buildPlan(bot, book, 'row');
    assert.equal(status, 'partial', text);
    assert.match(text, /2 of the 3 blocks.*Could not do 1: cobblestone at \(1, 64, 0\) \(.*the server said no/);
});

test('a hole the bot sees only once it has passed it is filled in the same call', async () => {
    const { bot, order } = builder({ cobblestone: 64 }), book = bookIn();
    planBuilding(bot, book, 'wall', 0, 64, 0, 'cobblestone 0 0 0 to 2 1 0');
    await buildPlan(bot, book, 'wall');
    // The bottom row lost a block that the bot remembers as standing, until it works on the row above it.
    const read = bot.blockAt, hole = new Vec3(1, 64, 0), before = order.length;
    await bot.dig(read(hole));
    await bot.dig(read(new Vec3(0, 65, 0)));
    let seen = false;
    const put = bot.placeBlock;
    bot.placeBlock = (against, face) => { seen = true; return put(against, face); };
    bot.blockAt = pos => (!seen && pos.equals(hole) ? { ...read(pos), name: 'cobblestone', boundingBox: 'block' } : read(pos));
    const { status, text } = await buildPlan(bot, book, 'wall');
    assert.equal(status, 'ok', text);
    assert.match(text, /finished.*Placed 2 just now/);
    assert.deepEqual(order.slice(before + 2).map(([, where]) => where), ['0,65,0', '1,64,0']);
});

// A world whose blocks have states, some of them only remembered: by name, as memory keeps an ordinary block.
const LOGS = 'oak_log[axis=x] 0 0 0 to 2 0 0';
function remembering(bag, axis) {
    const made = builder(bag), { bot } = made, read = bot.blockAt, looked = [];
    let inView = false;
    bot.blockAt = pos => {
        if (pos.y !== 64 || pos.z !== 0 || pos.x < 0 || pos.x > 2) return read(pos);
        const block = { ...read(pos), name: 'oak_log', boundingBox: 'block', getProperties: () => ({ axis: inView ? axis : 'y' }) };
        return inView ? block : { ...block, rememberedAt: 1, stateRemembered: false };
    };
    bot.lookAt = aim => { looked.push(aim); inView = true; return Promise.resolve(); };
    return { ...made, looked, leave: () => { inView = false; } };
}

test('a turned block that is only remembered counts as standing, and is looked at before the plan is finished', async () => {
    const { bot, order, looked, leave } = remembering({}, 'x'), book = bookIn();
    const { text } = planBuilding(bot, book, 'beam', 0, 64, 0, LOGS);
    assert.match(text, /3 are in place\./);
    assert.doesNotMatch(text, /short of/);
    assert.match((await buildPlan(bot, book, 'beam')).text, /finished: all 3 blocks are in place\.$/);
    assert.ok(looked.length > 0);
    assert.deepEqual(order, []);
    leave();
    looked.length = 0;
    assert.match((await buildPlan(bot, book, 'beam')).text, /finished/, 'how they are turned is known from the last time');
});

test('one that turns out to be turned another way is not finished', async () => {
    const { bot } = remembering({}, 'z'), book = bookIn();
    planBuilding(bot, book, 'beam', 0, 64, 0, LOGS);
    assert.match((await buildPlan(bot, book, 'beam')).text, /0 of the 3 blocks of "beam" are in place\. You are short of 3 oak_log/);
});

test('a block that stands there already is not counted as placed', async () => {
    const { bot, order } = builder({ cobblestone: 9 }), book = bookIn(), read = bot.blockAt;
    let seen = false;
    planBuilding(bot, book, 'post', 0, 64, 0, 'cobblestone 0 0 0');
    bot.blockAt = pos => (pos.equals(new Vec3(0, 64, 0)) ? seen ? { ...read(pos), name: 'cobblestone', boundingBox: 'block' } : null : read(pos));
    bot.lookAt = () => { seen = true; return Promise.resolve(); };
    assert.match((await buildPlan(bot, book, 'post')).text, /finished: all 1 blocks are in place\.$/);
    assert.deepEqual(order, []);
});

test('water where the plan is open is told of, and the rest is built', async () => {
    const wet = Object.fromEntries([1, 2, 3].flatMap(x => [1, 2, 3].map(z => [`${x},64,${z}`, 'water'])));
    const { bot, order } = builder({ cobblestone: 64 }, wet), book = bookIn();
    const plan = planBuilding(bot, book, 'hut', 0, 64, 0, 'cobblestone 0 0 0 to 4 0 4 walls; air 1 0 1 to 3 0 3');
    assert.match(plan.text, /9 of the spots that are to be open hold water or lava/);
    const { status, text } = await buildPlan(bot, book, 'hut');
    assert.equal(status, 'ok', text);
    assert.match(text, /finished: all 16 blocks are in place\. Placed 16 just now\. 9 of the spots/);
    assert.ok(!order.some(([what]) => what === 'dug'));
});

test('open spots nobody can see don\'t keep a building from being finished', async () => {
    const { bot } = builder({ cobblestone: 90 }), book = bookIn(), read = bot.blockAt;
    planBuilding(bot, book, 'hut', 0, 64, 0, 'cobblestone 0 0 0 to 4 3 4 shell; air 1 1 1 to 3 2 3');
    answer(bot, WORLD_QUERIES, { blockAt: (_, { x, y, z }) => (x > 0 && x < 4 && z > 0 && z < 4 && (y === 65 || y === 66) ? null : read(new Vec3(x, y, z))) });
    const { status, text } = await buildPlan(bot, book, 'hut');
    assert.equal(status, 'ok', text);
    assert.match(text, /is finished.*18 of the spots that are to be open are out of sight/);
});

test('what can\'t be dug out doesn\'t keep the rest from being built', async () => {
    const inside = Object.fromEntries([1, 2, 3].flatMap(x => [1, 2, 3].map(z => [`${x},64,${z}`, 'dirt'])));
    const { bot, order } = builder({ cobblestone: 64 }, inside), book = bookIn();
    planBuilding(bot, book, 'hut', 0, 64, 0, 'cobblestone 0 0 0 to 4 0 4 walls; air 1 0 1 to 3 0 3');
    bot.dig = () => Promise.reject(new Error('not yours'));
    const { text } = await buildPlan(bot, book, 'hut');
    assert.match(text, /16 of the 16 blocks of "hut" are in place, and 9 spots are still to be cleared/);
    assert.equal(order.length, 16);
});

test('blocks that hang from a layer to come wait for it, in open air the bot only remembers', async () => {
    const { bot } = builder({ cobblestone: 64 }, Object.fromEntries([64, 65, 66].map(y => [`0,${y},0`, 'stone']))), book = bookIn();
    // Six posts hanging from a beam that is held by the pillar at its end. Open space is known as such, but not in view.
    planBuilding(bot, book, 'row', 0, 64, 0, 'cobblestone 1 2 0 to 7 2 0; cobblestone 2 1 0 to 7 1 0');
    const read = bot.blockAt;
    let aim = null;
    bot.lookAt = at => { aim = at.floored(); return Promise.resolve(); };
    answer(bot, WORLD_QUERIES, { blockAt: (_, pos) => { const block = read(pos); return block.name === 'air' && !aim?.equals(pos) ? null : block; }, believedAt: (_, pos) => read(pos) });
    const { status, text } = await buildPlan(bot, book, 'row');
    assert.equal(status, 'ok', text);
});

test('a torch on a wall takes a torch, and states a block has by itself are no trouble', () => {
    const { bot } = builder({ torch: 1, furnace: 1, oak_stairs: 1 }), book = bookIn();
    const { status, text } = planBuilding(bot, book, 'nook', 0, 64, 0, 'wall_torch[facing=east] 0 1 0; furnace[facing=north,lit=false] 2 0 0; oak_stairs[facing=east,shape=straight] 3 0 0; oak_door[facing=north,open=false] 5 0 0');
    assert.equal(status, 'ok', text);
    assert.match(text, /It takes .*1 torch/);
    assert.match(text, /short of 1 oak_door\./);
});

test('what stands where the other half of a door or a bed goes is taken away first', async () => {
    const { bot, order } = builder({ oak_door: 1 }, { '0,65,0': 'torch', '4,64,0': 'torch' }), book = bookIn();
    assert.match(planBuilding(bot, book, 'nook', 0, 64, 0, 'oak_door 0 0 0; red_bed[facing=east] 3 0 0').text, /: 2 blocks, .*2 blocks stand in its way/);
    const { text } = await buildPlan(bot, book, 'nook');
    assert.deepEqual(order.slice(0, 2).map(([what]) => what), ['dug', 'dug'], text);
    assert.deepEqual(order.slice(2), [['oak_door', '0,64,0']], text);
});

test('a job given a few actions by name can build the plan it writes down', async () => {
    const { bot } = builder({}), seen = [];
    Object.assign(bot, { on: () => {}, off: () => {}, removeListener: () => {} });
    const agent = { name: 'Andy', bot, routeResponse: async () => {}, prompter: { profile: {}, requestTools: (_history, _prompt, tools) => {
        seen.push(tools.map(tool => tool.function.name));
        return ['', [{ id: 'done', name: 'taskDone', arguments: { summary: 'done' } }]];
    } } };
    installBuildPlans(agent, { config: { build_plans: true }, planDir: tempDir('plans-'), schematicDir: tempDir('schematics-') });
    await new TaskAgent(agent).performTask('Build a hut', '', { tools: ['placeHere'] });
    for (const name of ['planBuilding', 'buildPlan', 'putInChest', 'placeHere']) assert.ok(seen[0].includes(name), name);
    assert.ok(!seen[0].includes('fillBlocks'), 'the other actions are left out still');
});

test('a door nobody could walk through is told of when the plan is written', () => {
    const { bot } = builder({}), said = parts => planBuilding(bot, bookIn(), 'house', 0, 64, 0, parts).text;
    const floor = 'oak_planks 0 0 0 to 6 0 6', walls = 'cobblestone 0 1 0 to 6 3 6 walls', door = 'oak_door[facing=north] 3 1 6';
    assert.doesNotMatch(said([floor, walls, door, 'oak_stairs[facing=north] 3 0 7', 'torch 3 1 5'].join('; ')), /walk through/);
    // The shell has a floor of its own on top of the first, right behind the door.
    assert.match(said([floor, walls.replace('walls', 'shell'), door].join('; ')), /Nobody can walk through the door at \(3, 65, 6\): the plan has cobblestone right next to it, at \(3, 65, 5\)/);
    // Over that floor the ceiling is at the head.
    assert.match(said([floor, walls.replace('walls', 'shell'), door.replace('3 1 6', '3 2 6')].join('; ')), /door at \(3, 66, 6\).*at \(3, 67, 5\)/);
});

test('stairs that face away from the next step up are told of when the plan is written', () => {
    const { bot } = builder({}), roof = (north, south, half = 'bottom') => planBuilding(bot, bookIn(), 'roof', 0, 64, 0, ['oak_planks 0 0 0 to 4 0 6',
        ...[0, 1, 2].flatMap(i => [`oak_stairs[facing=${north},half=${half}] 0 ${i} ${i} to 4 ${i} ${i}`, `oak_stairs[facing=${south},half=${half}] 0 ${i} ${6 - i} to 4 ${i} ${6 - i}`])].join('; ')).text;
    assert.doesNotMatch(roof('south', 'north'), /face away/);
    assert.match(roof('north', 'south'), /20 of its stairs face away from the next step up, like those at \(0, 64, 0\): they are facing=north and should be facing=south/);
    assert.doesNotMatch(roof('north', 'south', 'top'), /face away/);
});

test('a ladder that would hang on a window or on nothing is told of when the plan is written', () => {
    const { bot } = builder({}), said = (...parts) => planBuilding(bot, bookIn(), 'tower', 0, 64, 0, ['cobblestone 0 0 0 to 4 4 4 walls', ...parts].join('; ')).text;
    assert.doesNotMatch(said('ladder[facing=east] 1 0 2 to 1 4 2', 'glass_pane 4 2 2'), /hang/);
    assert.match(said('ladder[facing=east] 1 0 2 to 1 4 2', 'glass_pane 0 2 2'), /1 of its blocks would have nothing to hang on: the ladder at \(1, 66, 2\) is facing=east, so it hangs on the block to its west, and glass_pane is there/);
    assert.match(said('ladder[facing=north] 1 0 2 to 1 4 2'), /5 of its blocks.*to its south, and nothing is there/);
    assert.doesNotMatch(said('ladder[facing=north] 1 -1 2', 'wall_torch[facing=west] -1 1 2', 'torch 2 0 2'), /hang/, 'what stands there already holds it too');
});

test('what the bot put down itself gives way to a plan, and what is another\'s stops one block and not the build', async () => {
    const { bot, order } = builder({ cobblestone: 64 }, { '1,64,0': 'torch', '2,64,0': 'oak_planks', '3,64,0': 'chest', '4,64,0': 'oak_planks' }), book = bookIn(), permits = new Set();
    const built = { 1: { own: 'kept', owner: null }, 2: { own: 'kept', owner: 'Steve' }, 3: { own: 'kept', owner: null }, 4: { own: 'kept', owner: 'Alex' } };
    answer(bot, PROTECTOR, { permit: fn => { permits.add(fn); return () => permits.delete(fn); } });
    const dig = bot.dig;
    bot.dig = block => ([...permits].some(say => say({ ...block.position, name: block.name, ...built[block.position.x] })?.ok) ? dig(block) : Promise.reject(new Error(`Breaking ${block.name} refused`)));
    planBuilding(bot, book, 'row', 0, 64, 0, 'cobblestone 0 0 0 to 5 0 0', 'Steve');
    const { text } = await buildPlan(bot, book, 'row');
    assert.match(text, /4 of the 6 blocks/);
    assert.match(text, /cobblestone at \(3, 64, 0\) \(Breaking chest refused\)/, 'and why');
    assert.deepEqual(order.filter(([what]) => what === 'dug').map(([, where]) => where).sort(), ['1,64,0', '2,64,0'], 'its torch, and what it built for the one who asks; not a chest, nor what is Alex\'s');
    assert.equal(permits.size, 0);
});

test('plans are kept by world, and an unknown one is told from those there are', async () => {
    const dir = tempDir('plans-'), { bot } = builder({});
    let world = 'a:overworld';
    const book = createPlanBook(dir, () => world);
    planBuilding(bot, book, 'hut', 0, 64, 0, 'stone 0 0 0');
    assert.match((await buildPlan(bot, book, 'house')).text, /no plan "house" here\. The plans here: "hut"/);
    world = 'a:the_nether';
    assert.match(buildPlans(bot, book), /no building plans/);
    assert.match((await buildPlan(bot, book, 'hut')).text, /Write one down first/);
    assert.equal(planName('My_big-House '), 'my big house');
});

const placedAt = order => order.filter(([what]) => what !== 'dug').map(([, where]) => where);
const dugAt = order => order.filter(([what]) => what === 'dug').map(([, where]) => where);

test('land inside a building is dug out though the plan says nothing of the room, and what someone put there is not', async () => {
    const { bot, order } = builder({ cobblestone: 64 }, { '1,65,1': 'dirt', '1,66,1': 'grass_block', '2,65,1': 'crafting_table', '9,65,1': 'dirt' }), book = bookIn();
    const { text } = planBuilding(bot, book, 'hut', 0, 64, 0, 'cobblestone 0 0 0 to 3 3 2 shell');
    assert.match(text, /3 high|4 high/);
    assert.match(text, /2 blocks stand in its way/);
    assert.equal((await buildPlan(bot, book, 'hut')).status, 'ok');
    assert.deepEqual(dugAt(order), ['1,66,1', '1,65,1']);
});

test('what is covered on every side is dug out once a side of it is open, and until then the bot walks to none of it', async () => {
    const hill = Object.fromEntries([0, 1, 2].flatMap(x => [64, 65, 66].flatMap(y => [0, 1, 2].map(z => [`${x},${y},${z}`, 'dirt']))));
    const { bot, order, world } = builder({}, hill), book = bookIn(), goto = bot.pathfinder.goto;
    const isShut = (x, y, z) => [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].every(([dx, dy, dz]) => (world.get(`${x + dx},${y + dy},${z + dz}`) ?? (y + dy < 64 ? 'stone' : 'air')) !== 'air');
    bot.pathfinder.goto = goal => { assert.ok(goal.x === undefined || !isShut(goal.x, goal.y, goal.z), `${goal.x} ${goal.y} ${goal.z}`); return goto(goal); };
    planBuilding(bot, book, 'room', 0, 64, 0, 'air 0 0 0 to 2 2 2; stone 0 -1 0');
    assert.equal((await buildPlan(bot, book, 'room')).status, 'ok');
    assert.equal(dugAt(order).length, 27);
});

test('land over a spot that is to be built goes first, or the bot would never see that spot', async () => {
    const { bot, order } = builder({ cobblestone: 64 }, { '0,64,0': 'dirt', '0,65,0': 'dirt', '0,66,0': 'grass_block' }), book = bookIn();
    planBuilding(bot, book, 'post', 0, 64, 0, 'cobblestone 0 0 0 to 0 2 0');
    assert.equal((await buildPlan(bot, book, 'post')).status, 'ok');
    assert.deepEqual(order.map(([what, where]) => `${what === 'dug' ? '-' : '+'}${where}`), ['-0,66,0', '-0,65,0', '-0,64,0', '+0,64,0', '+0,65,0', '+0,66,0']);
});

test('a foundation fills what is open under the lowest layer, and nothing where the ground is', async () => {
    const pit = Object.fromEntries([2, 3].flatMap(x => [63, ...(x === 3 ? [62] : [])].map(y => [`${x},${y},0`, 'air'])));
    const { bot, order } = builder({ cobblestone: 64, oak_planks: 64 }, pit), book = bookIn(), floor = 'oak_planks 0 0 0 to 3 0 0; oak_planks 0 5 0 to 4 5 0; oak_planks 0 1 0 to 0 4 0';
    assert.match(planBuilding(bot, book, 'deck', 0, 64, 0, floor).text, /falls away under it: 2 of the blocks of its lowest layer hang over open air\. Add the part "cobblestone foundation".*about 3 blocks/);
    const { text } = planBuilding(bot, book, 'deck', 0, 64, 0, `${floor}; cobblestone foundation`);
    assert.match(text, /16 blocks, 5 x 1 and 6 high, from \(0, 64, 0\).*3 cobblestone/);
    assert.doesNotMatch(text, /falls away/);
    assert.equal((await buildPlan(bot, book, 'deck')).status, 'ok');
    assert.deepEqual(placedAt(order).slice(0, 3).sort(), ['2,63,0', '3,62,0', '3,63,0'], 'from the ground up, and none under what only sticks out higher up');
});

test('a hollow under a floor that stands is left as it is, and one that is open at the side is filled', async () => {
    const floor = 'oak_planks 0 0 0 to 4 0 2; cobblestone foundation 0 -1 0 to 4 -1 2';
    const { bot, order, world } = builder({ cobblestone: 64, oak_planks: 64 }, { '2,63,1': 'air' }), book = bookIn();
    for (let x = 0; x <= 4; x++) for (let z = 0; z <= 2; z++) world.set(`${x},64,${z}`, 'oak_planks');
    planBuilding(bot, book, 'deck', 0, 64, 0, floor);
    assert.match((await buildPlan(bot, book, 'deck')).text, /all 15 blocks/);
    world.set('2,63,2', 'air'); world.set('2,63,3', 'air');
    const { status, text } = await buildPlan(bot, book, 'deck');
    assert.equal(status, 'ok', text);
    assert.deepEqual(placedAt(order).sort(), ['2,63,1', '2,63,2', '2,64,1'], 'through the floor where nothing else will do');
});

test('of a floor over open air the side that rests on something goes first', async () => {
    const gap = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].flatMap(x => [60, 61, 62, 63].map(y => [`${x},${y},0`, 'air'])));
    const { bot, order } = builder({ cobblestone: 64 }, { ...gap, '0,64,0': 'stone' }), book = bookIn();
    planBuilding(bot, book, 'bridge', 1, 64, 0, 'cobblestone 0 0 0 to 6 0 0');
    const { status, text } = await buildPlan(bot, book, 'bridge');
    assert.equal(status, 'ok', text);
    assert.deepEqual(placedAt(order), [1, 2, 3, 4, 5, 6, 7].map(x => `${x},64,0`));
});

test('a saved building is listed, planned with its door where it is asked for, and built', async () => {
    const dir = tempDir('schematics-'), shelf = openShelf(dir), { bot } = builder({ spruce_planks: 64, spruce_door: 1 }), book = bookIn();
    assert.match(await schematics(bot, shelf), /There are no schematics.*folder/);
    const block = (x, y, z, name, states = {}) => ({ x, y, z, name, states }), wall = [];
    for (const x of [0, 1, 2]) for (const y of [0, 1]) for (const z of [0, 1]) if (x !== 1 || z !== 1) wall.push(block(x, y, z, 'oak_planks'));
    await writeFile(path.join(dir, 'Tiny_Hut.nbt'), asStructure([...wall, block(1, 0, 1, 'oak_door', { facing: 'north', half: 'lower', hinge: 'left', open: 'false', powered: 'false' }), block(1, 1, 1, 'oak_door', { facing: 'north', half: 'upper', hinge: 'left', open: 'false', powered: 'false' }), block(0, 2, 0, 'water', { level: '0' })]));
    assert.match(await schematics(bot, shelf), /- "Tiny_Hut": 3 x 2 and 2 high, 11 blocks, its door to the south\. It takes 10 oak_planks, 1 oak_door\. Left out.*1 water/);
    const { status, text } = await planSchematic(bot, book, shelf, 'my hut', 'tiny hut', 0, 64, 0, { door: 'east', materials: 'oak=spruce' });
    assert.equal(status, 'ok', text);
    assert.match(text, /11 blocks, 2 x 3 and 2 high.*10 spruce_planks, 1 spruce_door.*front door is on the east side\. Left out.*1 water/);
    assert.match(book.find('my hut').parts, /spruce_door\[half=lower,facing=west\] 1 0 1|spruce_door\[facing=west,half=lower\] 1 0 1/);
    const said = async (...how) => (await planSchematic(bot, book, shelf, 'x', ...how)).text;
    assert.match(await said('castle', 0, 64, 0), /no schematic "castle".*The schematics there are: Tiny_Hut/);
    assert.match(await said('tiny hut', 0, 64, 0, { door: 'left' }), /"left" is no side/);
    assert.match(await said('tiny hut', 0, 64, 0, { materials: 'spruce please' }), /Can't read the materials/);
    assert.match(await said('tiny hut', 0, 64, 0, { materials: 'oak_planks=spruce_plank' }), /none of the blocks|Left out.*spruce_plank/);
});

test('a spot the plan\'s own blocks shut in is got at through one of them, which goes back in after', async () => {
    const { bot, order, world } = builder({ cobblestone: 64 }), book = bookIn();
    planBuilding(bot, book, 'block', 0, 64, 0, 'cobblestone 0 0 0 to 2 2 2');
    assert.equal((await buildPlan(bot, book, 'block')).status, 'ok');
    world.set('1,65,1', 'air');
    const before = order.length, { status, text } = await buildPlan(bot, book, 'block');
    assert.equal(status, 'ok', text);
    assert.deepEqual(order.slice(before), [['dug', '1,66,1'], ['cobblestone', '1,65,1'], ['cobblestone', '1,66,1']]);
});

test('a floor block with a torch or a chest on it is changed for another, and the chest stays', async () => {
    const floor = {};
    for (let x = 0; x < 5; x++) for (let z = 0; z < 5; z++) floor[`${x},64,${z}`] = 'oak_planks';
    for (let x = -1; x <= 5; x++) for (let z = -1; z <= 5; z++) floor[`${x},64,${z}`] ??= 'stone';
    const { bot, order, world } = builder({ spruce_planks: 64, torch: 1 }, { ...floor, '1,65,1': 'torch', '3,65,3': 'chest' }), book = bookIn(), { blockAt } = bot, permits = new Set();
    bot.blockAt = pos => { const block = blockAt(pos); return block.name === 'torch' ? { ...block, boundingBox: 'empty' } : block; };
    // What it built to stay is dug out where the plan lets go of it, and not else.
    answer(bot, PROTECTOR, { permit: fn => { permits.add(fn); return () => permits.delete(fn); } });
    const dig = bot.dig;
    bot.dig = block => ([...permits].some(say => say({ ...block.position, name: block.name, own: 'kept', owner: null })?.ok) ? dig(block) : Promise.reject(new Error(`Breaking ${block.name} refused`)));
    planBuilding(bot, book, 'room', 0, 64, 0, 'spruce_planks 0 0 0 to 4 0 4; torch 1 1 1; chest 3 1 3');
    const { status, text } = await buildPlan(bot, book, 'room');
    assert.equal(status, 'ok', text);
    assert.equal(world.get('3,65,3'), 'chest');
    assert.deepEqual(dugAt(order).filter(spot => spot.includes(',65,')), []);
    assert.ok(dugAt(order).length <= 26, 'each once, and one more to get at that under the chest');
});

test('a torch that drops as its floor is changed is picked up and goes back', async () => {
    const around = {};
    for (let x = -1; x <= 3; x++) for (let z = -1; z <= 3; z++) around[`${x},64,${z}`] = x < 0 || x > 2 || z < 0 || z > 2 ? 'stone' : 'oak_planks';
    const { bot, bag, world } = builder({ spruce_planks: 9 }, { ...around, '1,65,1': 'torch' }), book = bookIn(), { dig, blockAt } = bot, { goto } = bot.pathfinder;
    Object.assign(bot, { username: 'Mason', entities: {}, nearestEntity: wanted => Object.values(bot.entities).find(wanted) ?? null, on: (event, fn) => { if (event === 'playerCollect') bot.onCollect = fn; }, removeListener() {}, off() {} });
    bot.blockAt = pos => { const block = blockAt(pos); return block.name === 'torch' ? { ...block, boundingBox: 'empty' } : block; };
    const drop = { id: 7, name: 'item', position: new Vec3(1.5, 65, 1.5), isValid: true };
    bot.dig = async block => { await dig(block); if (`${block.position.x},${block.position.z}` === '1,1' && world.get('1,65,1') === 'torch') { world.set('1,65,1', 'air'); bot.entities[7] = drop; } };
    const take = () => { if (!bot.entities[7]) return; delete bot.entities[7]; bag.torch = 1; bot.onCollect?.({ username: 'Mason' }, drop); };
    bot.pathfinder.goto = async goal => { await goto(goal); if (!goal.stands) take(); };
    planBuilding(bot, book, 'room', 0, 64, 0, 'spruce_planks 0 0 0 to 2 0 2; torch 1 1 1');
    const { status, text } = await buildPlan(bot, book, 'room');
    assert.equal(status, 'ok', text);
    assert.equal(world.get('1,65,1'), 'torch');
});

test('on the edge of a block with nothing under it and no way out, the bot puts a block under itself', async () => {
    const { bot, order, world } = builder({ cobblestone: 1, dirt: 4 }, { '20,70,20': 'stone' }), book = bookIn(), { pathfinder } = bot;
    Object.assign(bot.entity, { position: new Vec3(19.8, 71, 20.5), onGround: true });
    const isHeld = () => world.get('19,70,20') === 'dirt';
    pathfinder.movements = { getScaffoldingItem: () => ({ name: 'dirt' }), scafoldingBlocks: [] };
    pathfinder.getPathFromTo = function* () { yield { result: { status: isHeld() || bot.entity.position.y === 64 ? 'success' : 'noPath', path: [], cost: 1 } }; };
    planBuilding(bot, book, 'post', 0, 64, 0, 'cobblestone 0 0 0');
    const { status, text } = await buildPlan(bot, book, 'post');
    assert.equal(status, 'ok', text);
    assert.deepEqual(order, [['dirt', '19,70,20'], ['cobblestone', '0,64,0']]);
});

test('of a tree against the building the leaves that hide a spot are cut away, and no more', async () => {
    const leaves = {};
    for (let x = -6; x <= 6; x++) for (let y = 64; y <= 70; y++) for (let z = -6; z <= 6; z++) if (x || z || y > 64) leaves[`${x},${y},${z}`] = 'birch_leaves';
    const { bot, order, world } = builder({ cobblestone: 64 }, leaves), book = bookIn(), before = world.size;
    bot.pathfinder.goto = ({ stands }) => { // through the leaves, right to where it is to stand
        const [x, y, z] = [...stands][0].split(',').map(Number);
        for (const up of [0, 1]) world.delete(`${x},${y + up},${z}`);
        bot.entity.position = new Vec3(x + 0.5, y, z + 0.5);
        return Promise.resolve();
    };
    planBuilding(bot, book, 'post', 0, 64, 0, 'cobblestone 0 0 0');
    const { status, text } = await buildPlan(bot, book, 'post');
    assert.equal(status, 'ok', text);
    assert.deepEqual(placedAt(order), ['0,64,0']);
    assert.ok(before - world.size <= 2 && dugAt(order).length <= 5, dugAt(order).join(' '));
});

test('a trunk that stands in front of a spot is cut where it hides it, and the rest of the tree is left', async () => {
    const tree = {};
    for (let y = 64; y <= 70; y++) tree[`0,${y},1`] = 'birch_log';
    for (const spot of ['1,64,0', '-1,64,0', '0,64,-1', '0,65,0']) tree[spot] = 'stone'; // and rock on every other side
    const { bot, order } = builder({ cobblestone: 1 }, tree), book = bookIn();
    bot.pathfinder.goto = ({ stands }) => {
        const [x, y, z] = [...stands][0].split(',').map(Number);
        bot.entity.position = new Vec3(x + 0.5, y, z + 0.5);
        return Promise.resolve();
    };
    planBuilding(bot, book, 'step', 0, 64, 0, 'cobblestone 0 0 0');
    const { status, text } = await buildPlan(bot, book, 'step');
    assert.equal(status, 'ok', text);
    assert.ok(dugAt(order).length >= 1 && dugAt(order).length <= 2 && dugAt(order).every(spot => spot.startsWith('0,') && spot.endsWith(',1')), dugAt(order).join(' '));
});

test('a bot that is falling lands before it looks for a way', async () => {
    const { bot } = builder({ cobblestone: 1 }), book = bookIn(), { pathfinder } = bot, { goto } = pathfinder;
    Object.assign(bot.entity, { position: new Vec3(20.5, 70, 20.5), onGround: false, isInWater: false, velocity: new Vec3(0, -0.6, 0) });
    let ticks = 0;
    bot.waitForTicks = () => { if (++ticks === 5) Object.assign(bot.entity, { onGround: true, velocity: new Vec3(0, 0, 0) }); return Promise.resolve(); };
    pathfinder.goto = goal => { assert.ok(bot.entity.onGround, 'it walks off from the ground'); return goto(goal); };
    planBuilding(bot, book, 'post', 0, 64, 0, 'cobblestone 0 0 0');
    const { status, text } = await buildPlan(bot, book, 'post');
    assert.equal(status, 'ok', text);
    assert.ok(ticks >= 5);
});

test('with no way to where a block can be placed from, the bot walks nowhere else for it and says so', async () => {
    const { bot, order } = builder({ cobblestone: 64 }), book = bookIn(), walks = [];
    bot.entity.position = new Vec3(30.5, 64, 30.5);
    bot.pathfinder.goto = goal => { walks.push(goal); return Promise.reject(new Error('No path to the goal!')); };
    planBuilding(bot, book, 'post', 0, 64, 0, 'cobblestone 0 0 0');
    const { status, text } = await buildPlan(bot, book, 'post');
    assert.notEqual(status, 'ok');
    assert.match(text, /There is no way to where cobblestone at 0, 64, 0 could be placed from/);
    assert.deepEqual([order.length, walks.filter(({ stands }) => !stands).length], [0, 0]);
});

test('a bed goes in before the walls round it, where the bot can still stand behind it', () => {
    const cells = [['oak_planks', 64], ['oak_planks', 65], ['torch', 65], ['white_bed', 65], ['torch', 64]].map(([name, y]) => ({ name, x: 0, y, z: 0 }));
    assert.deepEqual(layers(cells).flat().map(({ name, y }) => `${name} ${y}`), ['oak_planks 64', 'torch 64', 'white_bed 65', 'oak_planks 65', 'torch 65']);
});

test('steps the bot has to climb for are taken down for as long as it gets some of them', async () => {
    const { bot, world } = builder({ cobblestone: 64, dirt: 64 }), book = bookIn(), { goto } = bot.pathfinder;
    planBuilding(bot, book, 'row', 0, 64, 0, 'cobblestone 0 0 0 to 2 0 0');
    const put = bot.placeBlock, steps = [[-6, -6], [8, 6], [-6, 6], [8, -6], [1, -6], [1, 6]];
    bot.placeBlock = async (against, face) => {
        await put(against, face);
        for (const [x, z] of steps.splice(0)) { world.set(`${x},64,${z}`, 'dirt'); noteStep(bot, { position: new Vec3(x, 64, z), name: 'dirt' }); }
    };
    bot.pathfinder.setMovements = movements => { bot.pathfinder.movements = movements; };
    let canClimb = true; // once, and then the next one is out of reach until it has been down again
    bot.pathfinder.goto = async goal => {
        const climbs = bot.pathfinder.movements.scafoldingBlocks.length > 0;
        if (Math.abs(goal.z ?? 0) === 6) {
            if (!climbs) canClimb = true;
            if (!climbs || !canClimb) throw new Error('No path to the goal!');
            canClimb = false;
        }
        return await goto(goal);
    };
    const { status, text } = await buildPlan(bot, book, 'row');
    assert.equal(status, 'ok', text);
    assert.deepEqual([...world].filter(([, name]) => name === 'dirt'), []);
    assert.doesNotMatch(text, /climbed on/);
});

test('a row of eaves that can\'t be put to its wall starts from a block that is taken away after', async () => {
    const { bot, order, world, bag } = builder({ cobblestone: 64, oak_stairs: 8, dirt: 8 }), book = bookIn();
    bot.pathfinder.movements = { scafoldingBlocks: [registry.itemsByName.dirt.id], getScaffoldingItem() { return this.scafoldingBlocks.length && bag.dirt ? { name: 'dirt' } : null; } };
    const put = bot.placeBlock;
    bot.placeBlock = async (against, face) => { await put(against, face); const [name, spot] = order.at(-1), [x, y, z] = spot.split(',').map(Number); noteStep(bot, { position: new Vec3(x, y, z), name }); };
    bot._placeBlockWithOptions = bot.placeBlock; // a turned block goes in with where on the side it is clicked
    const read = bot.blockAt, { goto } = bot.pathfinder;
    bot.blockAt = pos => { const block = read(pos); return block.name === 'oak_stairs' ? { ...block, getProperties: () => ({ facing: 'north', half: 'bottom' }) } : block; };
    bot.pathfinder.goto = goal => {
        if (!goal.stands) return goto(goal);
        const [x, y, z] = [...goal.stands][0].split(',').map(Number);
        bot.entity.position = new Vec3(x + 0.5, y, z + 0.5);
        return Promise.resolve();
    };
    planBuilding(bot, book, 'eaves', 0, 64, 0, 'cobblestone 0 0 0 to 2 2 0; oak_stairs[facing=north] 0 2 -1 to 2 2 -1');
    const { status, text } = await buildPlan(bot, book, 'eaves');
    assert.equal(status, 'ok', text);
    assert.deepEqual(order.slice(9).map(([what]) => what), ['dirt', 'oak_stairs', 'oak_stairs', 'oak_stairs', 'dug']);
    assert.deepEqual([...world].filter(([, name]) => name === 'dirt'), []);
    assert.match(text, /Placed 12 just now/);
});

test('for a spot far below, the bot gets down first with walks that build nothing', async () => {
    const { bot } = builder({ cobblestone: 64, dirt: 64 }), book = bookIn(), walks = [], { goto } = bot.pathfinder;
    planBuilding(bot, book, 'mast', 0, 64, 0, 'cobblestone 0 0 0 to 0 9 0');
    bot.entity.position = new Vec3(0.5, 74, 0.5);
    bot.pathfinder.setMovements = movements => { bot.pathfinder.movements = movements; };
    bot.pathfinder.goto = goal => {
        walks.push([goal.steps ? 'down' : 'to', bot.pathfinder.movements.scafoldingBlocks.length > 0]);
        if (!goal.steps) return goto(goal);
        bot.entity.position = new Vec3(-1.5, 64, -1.5);
        return Promise.resolve();
    };
    await buildPlan(bot, book, 'mast');
    assert.deepEqual(walks[0], ['down', false]);
});

test('up on what it climbed on, the bot takes away what lies about there before it goes down', async () => {
    const { bot, order, world } = builder({ cobblestone: 64 }), book = bookIn(), put = bot.placeBlock;
    planBuilding(bot, book, 'row', 0, 64, 0, 'cobblestone 0 0 0 to 2 0 0');
    bot.placeBlock = async (against, face) => {
        await put(against, face);
        if (order.length < 3) return;
        for (let x = 0; x <= 8; x++) { world.set(`${x},69,5`, 'dirt'); noteStep(bot, { position: new Vec3(x, 69, 5), name: 'dirt' }); }
        bot.entity.position = new Vec3(0.5, 70, 5.5);
    };
    const { goto } = bot.pathfinder;
    bot.pathfinder.goto = goal => {
        if (goal.steps) { bot.entity.position = new Vec3(0.5, 64, 6.5); return Promise.resolve(); } // down
        if (goal.y !== 69) return goto(goal);
        // It walks along the row as far as that goes, and gets up there from nowhere.
        const isUp = bot.entity.position.y > 68, row = [...goal.stands].find(stand => { const [x, y, z] = stand.split(',').map(Number); return isUp && y === 70 && world.get(`${x},${y - 1},${z}`) === 'dirt'; });
        if (!row) return Promise.reject(new Error('No path to the goal!'));
        const [x, y, z] = row.split(',').map(Number);
        bot.entity.position = new Vec3(x + 0.5, y, z + 0.5);
        return Promise.resolve();
    };
    const { text } = await buildPlan(bot, book, 'row');
    const dug = order.filter(([what]) => what === 'dug').map(([, spot]) => Number(spot.split(',')[0]));
    assert.deepEqual(dug, [8, 7, 6, 5, 4, 3, 2, 1], text);
});

test('a step the bot can\'t get at is not gone for again before every layer', async () => {
    const { bot, world } = builder({ cobblestone: 64 }), book = bookIn(), put = bot.placeBlock, { dig } = bot;
    planBuilding(bot, book, 'wall', 0, 64, 0, 'cobblestone 0 0 0 to 0 5 0; cobblestone 0 1 1 to 0 5 1');
    bot.placeBlock = async (against, face) => {
        await put(against, face);
        if (world.has('0,64,1')) return;
        world.set('0,64,1', 'dirt'); // under a column that has a block in every layer to come
        noteStep(bot, { position: new Vec3(0, 64, 1), name: 'dirt' });
    };
    let tries = 0;
    bot.dig = block => { if (block.name !== 'dirt') return dig(block); tries++; return Promise.reject(new Error('Digging aborted')); };
    const { text } = await buildPlan(bot, book, 'wall');
    assert.match(text, /all 11 blocks are in place.*What you climbed on still stands: dirt at \(0, 64, 1\)/);
    assert.ok(tries > 0 && tries <= 9, String(tries));
});

test('what the bot climbed on is taken down with walks that put nothing new down', async () => {
    const { bot, order, world } = builder({ cobblestone: 64, dirt: 64 }), book = bookIn(), walks = [];
    planBuilding(bot, book, 'row', 0, 64, 0, 'cobblestone 0 0 0 to 2 0 0');
    const put = bot.placeBlock, { goto } = bot.pathfinder;
    bot.placeBlock = async (against, face) => {
        await put(against, face);
        if (order.length > 1) return;
        const step = new Vec3(6, 64, 5); // as a walk of its own would have
        world.set('6,64,5', 'dirt');
        noteStep(bot, { position: step, name: 'dirt' });
    };
    bot.pathfinder.setMovements = movements => { bot.pathfinder.movements = movements; };
    bot.pathfinder.goto = goal => { if (goal.x === 6) walks.push(bot.pathfinder.movements.scafoldingBlocks.length); return goto(goal); };
    const { status, text } = await buildPlan(bot, book, 'row');
    assert.equal(status, 'ok', text);
    assert.deepEqual(order.at(-1), ['dug', '6,64,5']);
    assert.deepEqual([...new Set(walks)], [0]);
    assert.equal(tripWayOf(bot), 'any', 'and the next walk may build again');
});
