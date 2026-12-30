// SPDX-License-Identifier: CC0-1.0
// A building that stands in the world, saved as a schematic: where it ends, the file, and mending it afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Vec3 } from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { initBot } from '../../src/utils/mcdata.js';
import { buildPlan, buildPlans, planSchematic, saveBuilding } from '../../src/agent/build_plans/commands.js';
import { extentFrom, footing, likely, partsWithin, spotsIn } from '../../src/agent/build_plans/extent.js';
import { installBuildPlans } from '../../src/agent/build_plans/install.js';
import { run } from '../../src/agent/framework/index.js';
import { INSTRUCTIONS } from '../../src/models/points.js';
import { watchLooks } from '../../src/agent/perception/look_around.js';
import { cellsOf, readParts } from '../../src/agent/build_plans/plan.js';
import { createPlanBook } from '../../src/agent/build_plans/plan_book.js';
import { openShelf } from '../../src/agent/build_plans/schematic_shelf.js';
import { GAME_VERSION } from '../helpers/game_version.js';
import { asSchem } from '../helpers/schematic_files.js';
import { tempDir } from '../helpers/temp_dir.js';

setSettings({ ...rootSettings, minecraft_version: GAME_VERSION, minecraft_edition: 'java', host: '127.0.0.1', port: 1, auth: 'offline' });
const { registry } = (() => { const bot = initBot('GameData'); bot.on('error', () => {}); bot.emit('login'); bot.end(); return bot; })();

const KIND = { oak_planks: 'made', cobblestone: 'made', glass: 'made', torch: 'hung', oak_fence: 'way', dirt_path: 'way', sandstone: 'land', dirt: 'land', oak_log: 'tree' };
/** The kinds in a world of these parts, on level ground whose top layer is at y -1. */
function kinds(parts) {
    const { cells } = cellsOf(readParts(parts).parts, { x: 0, y: 0, z: 0 }), world = new Map(cells.map(({ x, y, z, name }) => [`${x},${y},${z}`, name]));
    return (x, y, z) => { const name = world.get(`${x},${y},${z}`); return name && name !== 'air' ? KIND[name] : y < 0 && name !== 'air' ? 'land' : 'open'; };
}
const box = (min, max) => { const spot = ([x, y, z]) => ({ x, y, z }); return { min: spot(min), max: spot(max) }; };
const HUT = 'oak_planks 0 0 0 to 4 2 4 walls; cobblestone 0 3 0 to 4 3 4';

test('a building ends where what somebody made ends, and a torch on its wall is part of it', () => {
    const at = { x: 0, y: 1, z: 2 };
    assert.deepEqual(extentFrom(at, kinds(HUT), 48).box, box([0, 0, 0], [4, 3, 4]));
    assert.deepEqual(extentFrom(at, kinds(`${HUT}; torch -1 1 2`), 48).box, box([-1, 0, 0], [4, 3, 4]));
    assert.deepEqual(extentFrom({ x: -1, y: 0, z: 2 }, kinds(HUT), 48).box, box([0, 0, 0], [4, 3, 4]), 'the ground at its foot was named');
    assert.ok(extentFrom({ x: 20, y: 0, z: 20 }, kinds(HUT), 48).none);
});

test('a fence, a path or a paved road doesn\'t lead on to the next house', () => {
    const next = 'oak_planks 12 0 0 to 16 2 4 walls';
    for (const way of ['oak_fence 5 0 2 to 11 0 2', 'dirt_path 5 -1 2 to 11 -1 2', 'cobblestone 5 -1 2 to 11 -1 2', 'oak_log 5 0 2 to 11 0 2'])
        assert.deepEqual(extentFrom({ x: 0, y: 1, z: 2 }, kinds(`${HUT}; ${next}; ${way}`), 48).box, box([0, 0, 0], [4, 3, 4]), way);
    assert.ok(extentFrom({ x: 0, y: 1, z: 2 }, kinds('oak_planks 0 0 0 to 40 2 0; oak_planks 40 0 0 to 40 2 20'), 30).tooLarge);
});

test('a square by itself is a building too', () => {
    assert.deepEqual(extentFrom({ x: 1, y: -1, z: 1 }, kinds('cobblestone 0 -1 0 to 5 -1 3'), 48).box, box([0, -1, 0], [5, -1, 3]));
});

test('a wall of sandstone is the building\'s, and a hillside against it isn\'t', () => {
    const own = (parts, low, high) => partsWithin(box(low, high), kinds(parts)).own.map(({ x, y, z }) => `${x},${y},${z}`);
    const walls = own('cobblestone 0 0 0 to 4 0 4; sandstone 0 1 0 to 4 2 4 walls; oak_planks 0 3 0 to 4 3 4', [0, 0, 0], [4, 3, 4]);
    assert.equal(walls.length, 25 + 32 + 25);
    const hill = own(`${HUT}; dirt 5 0 0 to 8 2 4; dirt 4 1 1 to 4 1 3`, [0, 0, 0], [4, 3, 4]);
    assert.ok(!hill.includes('4,1,2'), 'the hill comes in through the wall');
    assert.ok(hill.includes('0,1,2'));
});

test('what nobody saw is told of, not guessed', () => {
    const known = kinds(HUT), { own, unknown } = partsWithin(box([0, 0, 0], [4, 3, 4]), (x, y, z) => (x === 2 && z === 2 && y < 3 ? null : known(x, y, z)));
    assert.equal(unknown.length, 3);
    assert.equal(own.length, 48 + 25);
});

test('the floor goes on under a wall, and a room nobody saw stays unknown', () => {
    const known = kinds('cobblestone 0 0 0 to 4 0 4; oak_planks 2 1 0 to 2 2 4'), at = (x, y, z) => ({ x, y, z });
    const guess = spots => { const hidden = new Set(spots.map(({ x, y, z }) => `${x},${y},${z}`)); return likely(spots, ({ x, y, z }) => (hidden.has(`${x},${y},${z}`) ? null : known(x, y, z) === 'made' ? `${y ? 'planks' : 'cobblestone'}` : null)).map(({ spot }) => spot); };
    assert.deepEqual(guess([at(2, 0, 1), at(2, 0, 2)]), [at(2, 0, 1), at(2, 0, 2)]);
    assert.deepEqual(guess([at(2, 1, 2), at(2, 2, 2)]), [at(2, 1, 2), at(2, 2, 2)], 'one spot of a wall, with its wall on both sides');
    assert.deepEqual(guess([at(2, 0, 2), at(2, 1, 2)]).length, 2, 'and then the floor under it');
    assert.deepEqual(guess([at(2, 1, 1), at(2, 1, 2), at(2, 2, 1), at(2, 2, 2)]), [], 'large enough for somebody to be in');
});

test('the outer walls stand on what they are made of, where the ground hides it', () => {
    // A floor of planks set in the ground, a ring round it that nobody sees, and walls on the ring: a layer of cobblestone with logs in two corners.
    const isRing = ({ x, y, z }) => y === 0 && [x, z].some(n => n === 0 || n === 4) && [x, z].every(n => n >= 0 && n <= 4), isInside = ({ x, z }) => [x, z].every(n => n > 0 && n < 4);
    const bodyAt = spot => (spot.y === 0 ? (isInside(spot) ? 'planks' : null) : spot.y === 1 && isRing({ ...spot, y: 0 }) ? (spot.z === 0 && spot.x % 4 === 0 ? 'log' : 'cobblestone') : null);
    const known = { bodyAt, isWhole: () => true, isOpen: spot => spot.y > 0 && !bodyAt(spot), isGround: spot => spot.y <= 0 && !isRing(spot) && !isInside(spot) };
    const ring = [...spotsIn(box([0, 0, 0], [4, 0, 4]))].filter(isRing), found = footing(ring, known);
    assert.equal(ring.length, 16);
    assert.equal(found.length, 16, 'the corners too');
    assert.deepEqual([...new Set(found.map(({ like }) => bodyAt(like)))], ['cobblestone']);
    const door = { x: 2, y: 0, z: 4 }, isDoor = ({ x, z }) => x === door.x && z === door.z, seenThere = spot => (isDoor(spot) ? (spot.y === 0 ? 'cobblestone' : null) : bodyAt(spot));
    assert.deepEqual([...new Set(footing(ring.filter(spot => !isDoor(spot)), { ...known, bodyAt: seenThere, isOpen: spot => spot.y > 0 && !seenThere(spot) }).map(({ like }) => bodyAt(like)))], ['cobblestone'], 'beside a doorway too');
    const under = { x: 2, y: 0, z: 1 }, hides = ({ x, y, z }) => x === under.x && y === under.y && z === under.z; // a chest-high thing on it, by the wall
    const furnished = { ...known, bodyAt: spot => (hides(spot) ? null : hides({ ...spot, y: spot.y - 1 }) ? 'furnace' : bodyAt(spot)) }, both = footing([...ring, under], furnished);
    assert.equal(both.length, 17);
    assert.equal(bodyAt(both.find(({ spot }) => hides(spot)).like), 'planks');
    const post = [{ x: 0, y: 1, z: 0 }, { x: 0, y: 2, z: 0 }], isPost = spot => post.some(({ y }) => spot.x === 0 && spot.z === 0 && spot.y === y); // a corner of logs, three high, two of them in a hillside
    const inHill = { ...known, bodyAt: spot => (isPost(spot) ? null : spot.x === 0 && spot.z === 0 && spot.y === 3 ? 'log' : [1, 2].includes(spot.y) && isRing({ ...spot, y: 0 }) ? 'cobblestone' : bodyAt(spot)), isGround: spot => known.isGround(spot) || (spot.y < 3 && (spot.x < 0 || spot.z < 0)) };
    const corner = footing([...ring, ...post], inHill);
    assert.equal(corner.length, 18);
    assert.deepEqual(corner.filter(({ spot }) => isPost(spot)).map(({ like }) => inHill.bodyAt(like)), ['log', 'log']);
    assert.equal(inHill.bodyAt(corner.find(({ spot }) => spot.x === 0 && spot.z === 0 && spot.y === 0).like), 'cobblestone', 'and what the corner stands on');
    const things = [1, 2].map(x => ({ x, y: 1, z: 1 })), behind = things.map(spot => ({ ...spot, z: 0 })), below = things.map(spot => ({ ...spot, y: 0 })), isOneOf = (spots, spot) => spots.some(({ x, y, z }) => x === spot.x && y === spot.y && z === spot.z);
    const kitchen = { ...inHill, bodyAt: spot => (isOneOf([...behind, ...below], spot) ? null : isOneOf(things, spot) ? 'furnace' : spot.y === 3 && isRing({ ...spot, y: 0 }) ? 'log' : inHill.bodyAt(spot)) }; // two furnaces in a row, in front of a wall that has the hill behind it
    const all = footing([...ring, ...post, ...behind, ...below], kitchen);
    assert.equal(all.length, 22, 'the wall behind them, and what it stands on');
    assert.deepEqual(all.filter(({ spot }) => isOneOf(behind, spot)).map(({ like }) => kitchen.bodyAt(like)), ['cobblestone', 'cobblestone']);
    assert.deepEqual(footing(ring, { ...known, isWhole: () => false }), [], 'nothing under a door or a fence');
    assert.deepEqual(footing(ring, { ...known, isGround: () => false }), [], 'nothing up in the building, as under a roof');
    assert.deepEqual(footing(ring, { ...known, isOpen: () => false }), [], 'and only beside a floor');
});

test('land goes on where nobody sees it, and what is in the ground is not told of as unseen', () => {
    const known = kinds('oak_planks 0 1 0 to 4 1 4; cobblestone 0 0 0'), hidden = ({ x, y, z }) => y === 0 && x > 0 && x < 4 && z > 0 && z < 4 && !(x === 2 && z === 2);
    const at = (x, y, z) => (y === 0 && !(x === 0 && z === 0) ? (hidden({ x, y, z }) ? null : 'land') : known(x, y, z));
    const { own, unknown, buried } = partsWithin(box([0, 0, 0], [4, 1, 4]), at);
    assert.equal(own.filter(({ y }) => y === 0).length, 1, 'the block of land in the middle is not the building\'s');
    assert.equal(unknown.length, 8);
    assert.equal(buried.size, 8);
});

// ---- The file ----

const cube = [{ x: 0, y: 0, z: 0, name: 'oak_stairs', states: { facing: 'north', half: 'top' } }, { x: 1, y: 0, z: 0, name: 'glass', states: {} }];

test('a building is saved under a name that can\'t lead out of the folder', async () => {
    const shelf = openShelf(tempDir('shelf-'));
    assert.deepEqual(await shelf.save('../../Lake House!', cube, { by: 'Andy' }), { name: 'lake_house' });
    assert.deepEqual(await readdir(shelf.folder), ['lake_house.schem']);
    const { blocks, software } = await shelf.read('lake house');
    assert.deepEqual(blocks, cube);
    assert.equal(software, 'mindcraft');
    assert.match((await shelf.save('../..', cube)).error, /letters and digits/);
    assert.equal((await shelf.save('con', cube)).name, 'con_');
});

test('an earlier save is written over only when asked, and a person\'s file never', async () => {
    const shelf = openShelf(tempDir('shelf-'));
    await shelf.save('hut', cube);
    assert.match((await shelf.save('Hut', [cube[1]])).error, /already/);
    assert.equal((await shelf.read('hut')).blocks.length, 2);
    assert.equal((await shelf.save('Hut', [cube[1]], { replace: true })).name, 'hut');
    assert.equal((await shelf.read('hut')).blocks.length, 1);
    await writeFile(path.join(shelf.folder, 'Castle.schem'), asSchem(cube));
    assert.match((await shelf.save('castle', cube, { replace: true })).error, /by a person/);
    assert.equal((await readdir(shelf.folder)).length, 2);
});

// ---- Saving one, and mending it ----

/** A bot that sees everything but what is `hidden`, on level ground whose top layer is at y 63, and walks anywhere in one step. */
function onlooker(parts, bag = {}, hidden = new Set()) {
    const key = ({ x, y, z }) => `${x},${y},${z}`, world = new Map(cellsOf(readParts(parts).parts, { x: 10, y: 64, z: 10 }).cells.map(cell => [key(cell), cell]));
    let held = null;
    const bot = {
        username: 'Andy', registry, output: '', game: { gameMode: 'survival' }, interrupt_code: false, modes: { isOn: () => false }, heldItem: null,
        entity: { position: new Vec3(8.5, 64, 8.5), eyeHeight: 1.62 }, waitForTicks: () => Promise.resolve(),
        inventory: { items: () => Object.entries(bag).map(([name, count]) => ({ name, count })), findInventoryItem: name => (bag[name] ? { name } : null) },
        blockAt: pos => {
            if (hidden.has(key(pos))) return null;
            const { name, states } = world.get(key(pos)) ?? { name: pos.y < 64 ? 'dirt' : 'air', states: {} };
            return { name, position: new Vec3(pos.x, pos.y, pos.z), boundingBox: name === 'air' || name === 'torch' ? 'empty' : 'block', getProperties: () => states, diggable: true, hardness: 1, canHarvest: () => true };
        },
        equip: item => { held = item; return Promise.resolve(); }, lookAt: () => Promise.resolve(), tool: { equipForBlock: () => Promise.resolve() },
        dig: block => { world.set(key(block.position), { name: 'air', states: {} }); return Promise.resolve(); },
        placeBlock: (against, face) => { world.set(key(against.position.plus(face)), { name: held.name, states: {} }); if (--bag[held.name] === 0) delete bag[held.name]; return Promise.resolve(); },
        getControlState: () => false, setControlState() {}, clearControlStates() {}, canDigBlock: () => true, digTime: () => 1,
        pathfinder: { movements: null, setMovements() {}, setGoal() {}, stop() {}, *getPathFromTo() { yield { result: { status: 'success', path: [], cost: 1 } }; },
            goto: goal => { bot.entity.position = new Vec3((goal.x ?? 0) - 1.5, 64, (goal.z ?? 0) - 1.5); return Promise.resolve(); } },
    };
    return { bot, world, bag };
}
const STANDS = 'cobblestone 0 0 0 to 4 0 4; oak_planks 0 1 0 to 4 2 4 walls; oak_door[facing=north] 2 1 4; glass 0 2 2; torch 1 1 1';
const placeOf = () => ({ book: createPlanBook(tempDir('plans-'), () => 'world:overworld'), shelf: openShelf(tempDir('shelf-')) });

test('a house is saved as it stands, and can be built again somewhere else', async () => {
    const { bot } = onlooker(STANDS), { book, shelf } = placeOf();
    const { status, text } = await saveBuilding(bot, book, shelf, 'Lake House', { x: 10, y: 65, z: 12 });
    assert.equal(status, 'ok', text);
    assert.match(text, /^Saved as the schematic "lake_house": 5 x 5 and 3 high, 57 blocks, from \(10, 64, 10\) to \(14, 66, 14\), its front door to the south\./);
    const { blocks } = await shelf.read('lake_house');
    assert.deepEqual(blocks.find(({ name }) => name === 'oak_door').states, { facing: 'north' });
    assert.equal(blocks.filter(({ name }) => name === 'cobblestone').length, 25);
    assert.equal((await saveBuilding(bot, book, shelf, 'lake house', { x: 10, y: 65, z: 12 })).code, 'name_taken');
});

test('what a creeper took goes back in, and what was changed since is left', async () => {
    const { bot, world } = onlooker(STANDS, { oak_planks: 8, dirt: 64 }), { book, shelf } = placeOf();
    await saveBuilding(bot, book, shelf, 'home', { x: 10, y: 65, z: 12 });
    const gone = [[11, 65, 10], [12, 65, 10], [11, 66, 10]];
    for (const [x, y, z] of gone) world.set(`${x},${y},${z}`, { name: 'air', states: {} });
    world.set('14,65,12', { name: 'stone_bricks', states: {} }); // they put this there themselves
    world.set('12,65,12', { name: 'chest', states: {} });        // and this in the room
    const { status, text } = await buildPlan(bot, book, 'home');
    assert.equal(status, 'ok', text);
    assert.match(text, /1 of its spots hold another block than when it was saved, and are left/);
    for (const [x, y, z] of gone) assert.equal(world.get(`${x},${y},${z}`).name, 'oak_planks');
    assert.equal(world.get('14,65,12').name, 'stone_bricks');
    assert.equal(world.get('12,65,12').name, 'chest');
});

test('what nobody can see for the blocks round it is taken to be there still', async () => {
    const hidden = new Set(['12,64,11', '12,64,12', '12,64,13']), { bot, world } = onlooker(`${STANDS}; oak_planks 2 1 1 to 2 2 3`, { oak_planks: 8, dirt: 64 }, hidden), { book, shelf } = placeOf();
    const saved = await saveBuilding(bot, book, shelf, 'home', { x: 10, y: 65, z: 12 });
    assert.match(saved.text, /blocks nobody can see/);
    world.set('13,65,14', { name: 'air', states: {} });
    const { status, text } = await buildPlan(bot, book, 'home');
    assert.equal(status, 'ok', text);
    assert.match(text, /Placed 1 just now/);
});

test('a building is looked at before it is mended, so a hole in the ground under a wall is filled before the wall is', async () => {
    // Nobody sees the ground under the corner of the floor while the corner stands.
    const { bot, world } = onlooker(STANDS, { oak_planks: 8, cobblestone: 8, dirt: 8 }), { book, shelf } = placeOf();
    const { blockAt } = bot, stood = new Map(world), order = [];
    let looked = true, savedAt = 0;
    // Until it goes there, the bot knows the building as it stood. A spot shows itself once one beside it is open.
    bot.blockAt = pos => {
        const spot = `${pos.x},${pos.y},${pos.z}`, isOpen = at => (looked ? world : stood).get(at)?.name === 'air';
        if (pos.y < 64 && !isOpen(`${pos.x},${pos.y + 1},${pos.z}`)) return null;
        const block = blockAt(pos);
        return looked || !stood.has(spot) ? block : { ...block, name: stood.get(spot).name, rememberedAt: savedAt, stateRemembered: false };
    };
    const { goto } = bot.pathfinder, { placeBlock } = bot;
    bot.pathfinder.goto = goal => { looked = true; return goto(goal); };
    bot.placeBlock = (against, face) => { const { x, y, z } = against.position.plus(face); order.push(`${x},${y},${z}`); return placeBlock(against, face); };
    await saveBuilding(bot, book, shelf, 'home', { x: 10, y: 65, z: 12 });
    for (const y of [63, 64, 65]) world.set(`10,${y},10`, { name: 'air', states: {} });
    looked = false;
    savedAt = Date.now() - 1000; // the creeper came right after
    assert.match(buildPlans(bot, book), /- "home" at \(10, 64, 10\): whole when you last saw it, 57 blocks; !buildPlan looks at it again and mends it/);
    const { status, text } = await buildPlan(bot, book, 'home');
    assert.equal(status, 'ok', text);
    assert.deepEqual(order, ['10,63,10', '10,64,10', '10,65,10']);
});

test('a plan of the same name that was written before is kept', async () => {
    const { bot } = onlooker(STANDS), { book, shelf } = placeOf();
    book.keep({ name: 'home', corner: { x: 0, y: 0, z: 0 }, parts: 'glass 0 0 0' });
    const { text } = await saveBuilding(bot, book, shelf, 'home', { x: 10, y: 65, z: 12 });
    assert.match(text, /!buildPlan\("home as it stood"\)/);
    assert.equal(book.find('home').parts, 'glass 0 0 0');
});

test('a copy built under the building\'s own name leaves the plan that mends the building', async () => {
    const { bot } = onlooker(STANDS), { book, shelf } = placeOf();
    await saveBuilding(bot, book, shelf, 'home', { x: 10, y: 65, z: 12 });
    const copy = await planSchematic(bot, book, shelf, 'home', 'home', 30, 64, 10);
    assert.equal(copy.status, 'ok', copy.text);
    assert.match(copy.text, /!buildPlan\("home copy"\)/);
    assert.deepEqual(book.find('home').corner, { x: 10, y: 64, z: 10 });
    assert.deepEqual(book.find('home copy').corner, { x: 30, y: 64, z: 10 });
    const same = await planSchematic(bot, book, shelf, 'repair', 'home', 10, 64, 10);
    assert.match(same.text, /^Nothing to write down.*!buildPlan\("home"\) puts back what is gone/);
    assert.equal(book.find('repair'), null);
    assert.equal((await planSchematic(bot, book, shelf, 'other', 'home', 10, 64, 10, { materials: 'oak=spruce' })).status, 'ok');
    assert.ok(book.find('other'), 'in other wood it is another building');
});

test('a bot that has not looked at its own feet yet looks there before it says that there is no way', async () => {
    const hidden = new Set(['14,65,13']), { bot } = onlooker(STANDS, {}, hidden), { book, shelf } = placeOf(), looks = [], { goto } = bot.pathfinder;
    watchLooks(bot, { getScreen: () => ({ widthDegrees: 90 }) });
    bot.entity.yaw = 0;
    bot.look = (yaw, pitch) => { bot.entity.yaw = yaw; looks.push(pitch); return Promise.resolve(); };
    bot.pathfinder.movements = {};
    bot.pathfinder.getPathFromTo = function* () { yield { result: { status: looks.length ? 'success' : 'noPath', path: [], cost: 1 } }; };
    bot.pathfinder.goto = goal => { hidden.clear(); return goto(goal); };
    const { status, text } = await saveBuilding(bot, book, shelf, 'home', { x: 10, y: 65, z: 12 });
    assert.equal(status, 'ok', text);
    assert.match(text, /57 blocks/);
    assert.ok(looks.length && looks.every(pitch => pitch < -0.5), 'down at the ground');
});

test('a building it finds no way round is not saved from one side, unless somebody says where it ends', async () => {
    const { bot } = onlooker(STANDS, {}, new Set(['14,65,13'])), { book, shelf } = placeOf();
    bot.pathfinder.movements = {};
    bot.pathfinder.getPathFromTo = function* () { yield { result: { status: 'noPath', path: [], cost: 0 } }; };
    const { status, code, text } = await saveBuilding(bot, book, shelf, 'home', { x: 10, y: 65, z: 12 });
    assert.equal(status, 'failed', text);
    assert.equal(code, 'no_path');
    assert.deepEqual(await shelf.names(), []);
    assert.equal((await saveBuilding(bot, book, shelf, 'home', { x: 10, y: 64, z: 10 }, { to: { x: 14, y: 66, z: 14 } })).status, 'ok');
});

/** An onlooker that gets where it walks to, and sees what `isSeen` says from there. */
function walker(parts, isSeen) {
    const { bot } = onlooker(parts), { blockAt } = bot, went = [];
    bot.blockAt = pos => (isSeen(pos, bot.entity.position) ? blockAt(pos) : null);
    bot.pathfinder.movements = {};
    bot.pathfinder.goto = goal => { went.push(`${goal.x},${goal.y},${goal.z}`); bot.entity.position = new Vec3(goal.x + 0.5, goal.y, goal.z + 0.5); return Promise.resolve(); };
    return { bot, went };
}
const LOFT = `${STANDS}; oak_planks 0 3 0 to 4 3 4; ladder 3 1 1 to 3 3 1; glass 0 4 0 to 4 5 4 walls; oak_planks 0 6 0 to 4 6 4; bookshelf 1 4 1`;

test('a floor that can\'t be seen from below is looked at from the head of the ladder', async () => {
    const isUp = ({ x, y, z }) => y > 67 && y < 70 && x > 10 && x < 14 && z > 10 && z < 14, { bot, went } = walker(LOFT, (pos, eye) => !isUp(pos) || eye.y > 66), { book, shelf } = placeOf();
    const { status, text } = await saveBuilding(bot, book, shelf, 'loft', { x: 10, y: 65, z: 12 });
    assert.equal(status, 'ok', text);
    assert.ok(went.includes('13,67,11'), went.join(' '));
    assert.ok((await shelf.read('loft')).blocks.some(({ name }) => name === 'bookshelf'));
});

test('a place it didn\'t get to is tried again, with more time to find a way, when nothing else is left', async () => {
    const { bot, went } = walker(STANDS, ({ x, y, z }, eye) => !(x === 14 && y === 65 && z === 13) || eye.x > 15), { book, shelf } = placeOf(), times = [];
    bot.pathfinder.getPathFromTo = function* (_movements, _from, _goal, { timeout }) { times.push(timeout); yield { result: { status: timeout > 5000 ? 'success' : 'timeout', path: [], cost: 1 } }; };
    const { status, text } = await saveBuilding(bot, book, shelf, 'home', { x: 10, y: 65, z: 12 });
    assert.equal(status, 'ok', text);
    assert.match(text, /57 blocks/);
    assert.ok(went.length && times[0] < 5000);
});

test('nothing there, or too much, is said, and nothing is saved', async () => {
    const { bot } = onlooker(STANDS), { book, shelf } = placeOf();
    assert.equal((await saveBuilding(bot, book, shelf, 'home', { x: 60, y: 64, z: 60 })).code, 'no_building');
    assert.equal((await saveBuilding(bot, book, shelf, 'home', { x: 0, y: 64, z: 0 }, { to: { x: 60, y: 70, z: 10 } })).code, 'too_large');
    assert.deepEqual(await shelf.names(), []);
    const half = await saveBuilding(bot, book, shelf, 'half', { x: 14, y: 66, z: 12 }, { to: { x: 10, y: 64, z: 10 } });
    assert.match(half.text, /5 x 3 and 3 high/);
});

test('the Brain, which gives the work out, is told what saving a building means, and nobody else is', () => {
    const { bot } = onlooker(STANDS), agent = { name: 'Andy', bot: Object.assign(bot, { on() {}, off() {}, removeListener() {} }), prompter: { profile: {} } };
    installBuildPlans(agent, { config: { build_plans: true }, planDir: tempDir('plans-'), schematicDir: tempDir('schematics-') });
    const told = role => run(agent, INSTRUCTIONS, text => text, 'You are Andy.', role);
    assert.match(told('brain'), /^You are Andy\.\n.*saveBuilding.*not naming a place/);
    assert.equal(told('task'), 'You are Andy.');
});
