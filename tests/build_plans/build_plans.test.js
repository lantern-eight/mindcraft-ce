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
import { buildPlan, buildPlans, planBuilding } from '../../src/agent/build_plans/commands.js';
import { WORLD_QUERIES } from '../../src/agent/library/world_queries.js';
import { PROTECTOR } from '../../src/agent/neighbor/points.js';
import { answer } from '../helpers/slots.js';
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
    assert.match(text, /^The plan "low wall" is written down: 9 blocks, 4 x 1 and 3 high, from \(10, 64, 10\) to \(13, 66, 10\)\. It takes 8 cobblestone, 1 torch\. You are short of 3 cobblestone, 1 torch\. 1 blocks stand in its way/);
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

test('what the bot put down itself gives way to a plan, and what is another\'s stops one block and not the build', async () => {
    const { bot, order } = builder({ cobblestone: 64 }, { '1,64,0': 'torch', '2,64,0': 'oak_planks', '3,64,0': 'chest', '4,64,0': 'oak_planks' }), book = bookIn(), permits = new Set();
    const built = { 1: { own: 'kept', owner: null }, 2: { own: 'kept', owner: 'Steve' }, 3: { own: 'kept', owner: null }, 4: { own: 'kept', owner: 'Alex' } };
    answer(bot, PROTECTOR, { permit: fn => { permits.add(fn); return () => permits.delete(fn); } });
    const dig = bot.dig;
    bot.dig = block => ([...permits].some(say => say({ ...block.position, name: block.name, ...built[block.position.x] })?.ok) ? dig(block) : Promise.reject(new Error(`Breaking ${block.name} refused`)));
    planBuilding(bot, book, 'row', 0, 64, 0, 'cobblestone 0 0 0 to 5 0 0', 'Steve');
    const { text } = await buildPlan(bot, book, 'row');
    assert.match(text, /4 of the 6 blocks/);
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
