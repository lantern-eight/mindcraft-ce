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
