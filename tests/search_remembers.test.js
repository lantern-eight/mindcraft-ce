// SPDX-License-Identifier: CC0-1.0
// A skill that looked for a block, a workplace, a chest, a field or a villager near and found none says where the bot remembers one
// farther off. With one near it uses that, and asks nothing; with none remembered it only says it found none. One that lacks an
// item says which chests hold some, in the same way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import registryFactory from 'prismarine-registry';
import { LAST_SEEN, SEARCH_LOOK } from '../src/agent/library/points.js';
import { loadGameData } from './helpers/game_data.js';
import { GAME_VERSION } from './helpers/game_version.js';
import { answer } from './helpers/slots.js';

const mc = await loadGameData();
const skills = await import('../src/agent/library/skills.js');
const { composting } = await import('../src/agent/farming/compost.js');
const { tendField } = await import('../src/agent/farming/tend.js');
const { boneMealField } = await import('../src/agent/farming/bone_meal.js');
const { sowField } = await import('../src/agent/farming/sow.js');

const noPath = () => Object.assign(new Error('No path to the goal!'), { name: 'NoPath' });
const KNOWN = 'You remember one at 800, 64, 0: 800 blocks east, seen an hour ago.';

/** The composter's search, which goes through library/world.js like the skills'. */
const compost = async bot => { bot.output = (await composting().compost(bot, 'wheat_seeds', 1)).text; };
/** A search for a field, which answers with a text of its own. */
const field = (work, options) => async bot => { bot.output = (await work(bot, options)).text; };
const CHESTS = ['chest', 'trapped_chest', 'barrel'];

/** A bot with these items in its bag and, 10 blocks off, these blocks and mobs. It can walk nowhere, and is stopped when it tries. */
function botWith({ items = {}, blocks = [], mobs = [] } = {}) {
    const me = { id: 1, type: 'player', username: 'Andy', position: new Vec3(0.5, 64, 0.5), height: 1.8, width: 0.6 };
    const slots = Object.entries(items).map(([name, count]) => ({ name, count, type: mc.getItemId(name) }));
    const registry = registryFactory(GAME_VERSION);
    const placed = blocks.map(name => ({ name, type: mc.getBlockId(name), position: new Vec3(10, 64, 0), metadata: 0, boundingBox: 'block', getProperties: () => ({ age: 7, level: 0 }) }));
    const bot = {
        username: 'Andy', players: {}, output: '', interrupt_code: false, version: GAME_VERSION, registry, entity: me,
        entities: Object.fromEntries([me, ...mobs.map((name, i) => ({ id: 2 + i, name, type: 'animal', position: new Vec3(10.5, 64, 0.5), entityType: registry.entitiesByName[name].id, metadata: {} }))].map(entity => [entity.id, entity])),
        modes: { exists: () => false, isOn: () => false, pause() {}, unpause() {} }, game: { gameMode: 'survival', dimension: 'overworld' },
        inventory: { slots, items: () => slots, findInventoryItem: name => slots.find(item => item.name === name) ?? null, emptySlotCount: () => 20 },
        recipesFor: (_id, _meta, _count, table) => (table ? [{ id: mc.getItemId('chest'), inShape: [], result: { id: mc.getItemId('chest'), count: 1 } }] : []),
        findBlocks: ({ matching, maxDistance }) => (maxDistance < 10 ? [] : placed.filter(block => (typeof matching === 'function' ? matching(block) : [matching].flat().includes(block.type))).map(block => block.position)),
        blockAt: pos => placed.find(block => block.position.equals(pos.floored())) ?? null,
        nearestEntity: fits => Object.values(bot.entities).find(entity => entity !== me && fits(entity)) ?? null,
        on() {}, off() {}, emit() {}, lookAt: () => Promise.resolve(), equip: () => Promise.resolve(), activateItem() {},
        pathfinder: { getPathFromTo: function* () { yield { result: { status: 'noPath', path: [] } }; }, setMovements() {}, setGoal() {}, stop() {},
            goto: () => { bot.interrupt_code = true; return Promise.reject(noPath()); } },
    };
    return bot;
}

const SHEARS = { shears: 1 };
/** Each search: its name, what it takes, what stands near when it finds one, what it says when it doesn't, and what it then asks of memory. */
const SEARCHES = [
    ['goToNearestBlock', bot => skills.goToNearestBlock(bot, 'iron_ore', 2, 64), { blocks: ['iron_ore'] }, {}, /Could not find any iron_ore in 64 blocks\./, { block: 'iron_ore' }, 64],
    ['goToNearestBlock for water', bot => skills.goToNearestBlock(bot, 'water', 2, 32), { blocks: ['water'] }, {}, /Could not find any water in 32 blocks\./, { block: 'water' }, 32],
    ['collectBlock', bot => skills.collectBlock(bot, 'iron', 2), { blocks: ['iron_ore'] }, {}, /Blocker: No reachable iron found nearby\./, { block: ['iron', 'iron_ore', 'deepslate_iron_ore'] }, 64],
    ['collectBlock for a crop', bot => skills.collectBlock(bot, 'wheat', 2), { blocks: ['wheat'] }, {}, /Blocker: No reachable wheat found nearby\./, { crop: 'wheat' }, 64],
    ['useToolOn a block', bot => skills.useToolOn(bot, 'shears', 'pumpkin'), { blocks: ['pumpkin'] }, SHEARS, /Could not find any pumpkin\./, { block: 'pumpkin' }, 64],
    ['useToolOn a liquid', bot => skills.useToolOn(bot, 'bucket', 'lava'), { blocks: ['lava'] }, { bucket: 1 }, /Could not find any source lava\./, { block: 'lava' }, 64],
    ['craftRecipe at a table', bot => skills.craftRecipe(bot, 'chest', 1), { blocks: ['crafting_table'] }, { oak_planks: 8 }, /Crafting chest requires a crafting table\./, { block: 'crafting_table' }, 16],
    ['smeltItem', bot => skills.smeltItem(bot, 'raw_iron', 1), { blocks: ['furnace'] }, { raw_iron: 1, coal: 1 }, /There is no furnace nearby and you have no furnace\./, { block: 'furnace' }, 16],
    ['clearNearestFurnace', bot => skills.clearNearestFurnace(bot), { blocks: ['furnace'] }, {}, /No furnace nearby to clear\./, { block: 'furnace' }, 32],
    ['the composter', compost, { blocks: ['composter'] }, { wheat_seeds: 9 }, /You see no composter within 16 blocks\. Go to one, or craft one \(from 7 wooden slabs\) and place it\./, { block: 'composter' }, 16],
    ['tendField', field(tendField, { book: { whose: () => ({ owner: 'Alice' }) }, behind: { asked: false } }), { blocks: ['farmland'] }, {}, /You see no farmland within 32 blocks\./, { thing: 'field' }, 32],
    ['boneMealField', field(boneMealField, { book: { whose: () => ({ owner: 'Alice' }) } }), { blocks: ['farmland'] }, { bone_meal: 3 }, /You see no farmland within 32 blocks\./, { thing: 'field' }, 32],
    ['useDoor', bot => skills.useDoor(bot), { blocks: ['oak_door'] }, {}, /Could not find a door to use\./, { block: mc.getHandOpenedDoors() }, 16],
    ['viewChest', bot => skills.viewChest(bot), { blocks: ['barrel'] }, {}, /Could not find a chest or barrel nearby\./, { block: CHESTS }, 32],
    ['putInChest', bot => skills.putInChest(bot, 'dirt', 4), { blocks: ['chest'] }, { dirt: 4 }, /Could not find a chest or barrel nearby\./, { block: CHESTS }, 32],
    ['takeFromChest', bot => skills.takeFromChest(bot, 'dirt', 4), { blocks: ['chest'] }, {}, /Could not find a chest or barrel nearby\./, { item: 'dirt' }],
    ['activateNearestBlock', bot => skills.activateNearestBlock(bot, 'lever'), { blocks: ['lever'] }, {}, /Could not find any lever to activate\./, { block: 'lever' }, 16],
    ['showVillagerTrades', bot => skills.showVillagerTrades(bot, 99), { mobs: ['villager'] }, {}, /No villagers found nearby\./, { mob: 'villager' }],
    ['useToolOn an animal', bot => skills.useToolOn(bot, 'shears', 'sheep'), { mobs: ['sheep'] }, SHEARS, /Could not find any sheep\./, { mob: 'sheep' }],
];

for (const [name, search, near, items, none, what, range] of SEARCHES) {
    test(`${name}: with one near, with one only remembered, and with none`, async () => {
        const asked = [];
        const ask = async (given, known) => {
            const bot = botWith({ ...given, items });
            if (known !== undefined) answer(bot, LAST_SEEN, (...question) => { asked.push(question); return known; });
            try { await search(bot); } catch { /* the stub is no whole bot: what it does with the one it found is not looked at */ }
            return bot.output;
        };
        assert.doesNotMatch(await ask(near, KNOWN), none);
        assert.deepEqual(asked, [], 'with one near, memory is not asked');
        const said = await ask({}, KNOWN);
        assert.match(said, new RegExp(`${none.source} ${KNOWN}`));
        assert.deepEqual(asked, [[what, range === undefined ? {} : { range }]]);
        for (const nothing of [null, undefined]) assert.match(await ask({}, nothing), new RegExp(`${none.source}\\s*$`));
    });
}

test('collecting that can\'t get to the one near says why, and where there are others', async () => {
    const bot = botWith({ blocks: ['iron_ore'] });
    bot.pathfinder.goto = () => Promise.reject(noPath());
    answer(bot, LAST_SEEN, () => KNOWN);
    const result = await skills.collectBlockResult(bot, 'iron_ore', 2);
    assert.match(result.text, new RegExp(`Blocker: iron_ore at \\(10, 64, 0\\): No path to the goal! ${KNOWN}$`));
    assert.doesNotMatch(result.blocker, /You remember/, 'the blocker is the reason alone');
});

test('a search for a block looks round before it says there is none, as a search for a mob does', async () => {
    const bot = botWith(), looked = [];
    answer(bot, SEARCH_LOOK, (_bot, nearest) => { looked.push(nearest); return Promise.resolve(false); });
    await skills.goToNearestBlock(bot, 'iron_ore', 2, 64);
    assert.deepEqual(looked, [null]);
    const beside = botWith({ blocks: ['iron_ore'] });
    answer(beside, SEARCH_LOOK, (_bot, nearest) => { looked.push(nearest); return Promise.resolve(false); });
    await skills.goToNearestBlock(beside, 'iron_ore', 2, 64);
    assert.deepEqual(looked[1], new Vec3(10, 64, 0), 'with one in view the look is asked with where it is, and may be left out');
});

test('a recipe that lacks something says which chests hold some, and of nothing else', async () => {
    const asked = [];
    const lacking = async known => {
        const bot = botWith({ items: { stick: 1, cobblestone: 9 } });
        bot.recipesFor = () => [];
        answer(bot, LAST_SEEN, (what, options) => { asked.push([what, options]); return known; });
        assert.equal(await skills.craftRecipe(bot, 'iron_pickaxe', 1), false);
        return bot.output;
    };
    const chest = 'You remember 12 iron_ingot in the chest at 40, 64, 0: 40 blocks east, looked into an hour ago.';
    assert.match(await lacking(chest), new RegExp(`You are missing: 3 iron_ingot, 1 stick\\. ${chest}`));
    assert.deepEqual(asked, [[{ item: ['iron_ingot', 'stick'] }, {}]]);
    assert.match(await lacking(null), /You are missing: 3 iron_ingot, 1 stick\.\s*$/);
});

const PICKAXES = ['wooden_pickaxe', 'stone_pickaxe', 'iron_pickaxe'];
/** Rock in front of the bot, which its hand gets nothing from. */
function facingRock(bot) {
    const at = new Vec3(1, 64, 0), rock = { name: 'stone', type: mc.getBlockId('stone'), position: at, diggable: true, hardness: 1.5, boundingBox: 'block',
        harvestTools: Object.fromEntries(PICKAXES.map(name => [mc.getItemId(name), true])), canHarvest: () => false, getProperties: () => ({}) };
    bot.blockAt = pos => (pos.floored().equals(at) ? rock : null);
    bot.findBlocks = () => [at];
    bot.tool = { equipForBlock: () => Promise.resolve() };
    bot.pathfinder.goto = () => Promise.resolve();
}
/** A furnace beside the bot, with nothing in it. */
function besideFurnace(bot) {
    const at = new Vec3(1, 64, 0), furnace = { name: 'furnace', type: mc.getBlockId('furnace'), position: at, getProperties: () => ({}) };
    bot.blockAt = pos => (pos.floored().equals(at) ? furnace : null);
    bot.findBlocks = () => [at];
    bot.openFurnace = () => Promise.resolve({ inputItem: () => null, outputItem: () => null, fuelItem: () => null, close() {} });
}
const besideSam = bot => {
    const sam = { id: 9, type: 'player', username: 'Sam', position: new Vec3(3, 64, 0), height: 1.8, width: 0.6 };
    bot.players.Sam = { username: 'Sam', entity: sam };
    bot.entities[9] = sam;
};
const onGrass = bot => { bot.blockAt = pos => ({ name: 'air', type: 0, position: pos.floored(), boundingBox: 'empty', getProperties: () => ({}) }); };
const noField = { book: { whose: () => null } };
const SOWN = { seeds: ['wheat_seeds', 'carrot', 'potato', 'beetroot_seeds'], crops: ['wheat', 'carrots', 'potatoes', 'beetroots'] };
/** Each thing a bot can lack: what it does, what it carries, what is about it, what it says, and what it then asks of memory. */
const LACKS = [
    ['equip', bot => skills.equip(bot, 'shield'), {}, null, /You do not have any shield to equip\./, [{ item: 'shield' }]],
    ['placeBlock', bot => skills.placeBlock(bot, 'torch', 2, 64, 0), {}, onGrass, /Don't have any torch to place\./, [{ item: 'torch' }]],
    ['consume', bot => skills.consume(bot, 'bread'), {}, null, /You do not have any bread to eat\./, [{ item: 'bread' }]],
    ['giveToPlayer', bot => skills.giveToPlayer(bot, 'bread', 'Sam', 2), {}, besideSam, /You do not have any bread to give Sam\./, [{ item: 'bread' }]],
    ['useToolOn', bot => skills.useToolOn(bot, 'shears', 'sheep'), {}, null, /You do not have any shears to use\./, [{ item: 'shears' }]],
    ['useToolOnBlock', bot => skills.useToolOnBlock(bot, 'bucket', { name: 'water', position: new Vec3(1, 64, 0) }), {}, null, /You do not have an empty bucket\./, [{ item: 'bucket' }]],
    ['breakBlockAt', bot => skills.breakBlockAt(bot, 1, 64, 0), {}, facingRock, /Don't have right tools to break stone\./, [{ item: PICKAXES }]],
    ['collectBlock', bot => skills.collectBlock(bot, 'stone', 2), {}, facingRock, /Blocker: Missing the required tool to harvest stone\./, [{ item: PICKAXES }]],
    ['smeltItem with too little to smelt', bot => skills.smeltItem(bot, 'raw_iron', 4), { raw_iron: 1, coal: 1 }, besideFurnace, /You do not have enough raw_iron to smelt\./, [{ item: 'raw_iron' }]],
    ['smeltItem with no fuel', bot => skills.smeltItem(bot, 'raw_iron', 1), { raw_iron: 1 }, besideFurnace, /You have no fuel to smelt raw_iron, you need coal, charcoal, or wood\./, ['coal', 'oak_log', 'oak_planks']],
    ['smeltItem with too little fuel', bot => skills.smeltItem(bot, 'raw_iron', 20), { raw_iron: 20, coal: 1 }, besideFurnace, /You don't have enough coal to smelt 20 raw_iron; you need 3\./, ['coal', 'oak_log', 'oak_planks']],
    ['the composter', compost, {}, null, /You have no wheat_seeds\./, [{ item: 'wheat_seeds' }]],
    ['boneMealField', field(boneMealField, noField), {}, null, /You have no bone_meal\. !compost makes it from spare seeds at a composter\./, [{ item: 'bone_meal' }]],
    ['sowField with no hoe', field(sowField, noField), { wheat_seeds: 4 }, null, /You have no hoe to till the ground with\. .*, then try again\./, ['stone_hoe', 'iron_hoe']],
    ['sowField with nothing to sow', field(sowField, noField), { stone_hoe: 1 }, null, /You have no seeds to sow .* Get some seeds first\./, [{ item: SOWN.seeds }, { crop: SOWN.crops }]],
    ['sowField with none of the seed', field(sowField, { ...noField, seed: 'carrot' }), { stone_hoe: 1, wheat_seeds: 4 }, null, /You have no carrot to sow\. .* Get some seeds first\./, [{ item: ['carrot'] }, { crop: ['carrots'] }]],
    ['sowField with no water', field(sowField, noField), { stone_hoe: 1, wheat_seeds: 4 }, null, /You see no water within 12 blocks\. .*, then try again\./, [{ block: 'water' }]],
];
const IN_CHEST = 'You remember 3 in the chest at 40, 64, 0: 40 blocks east, looked into an hour ago.';

for (const [name, work, items, about, lacks, asks] of LACKS) {
    test(`${name}: which chests hold what it lacks, and nothing more when none does`, async () => {
        const asked = [];
        const saidWith = async known => {
            const bot = botWith({ items });
            about?.(bot);
            answer(bot, LAST_SEEN, what => { asked.push(what); return asked.length === 1 ? known : null; });
            await work(bot);
            return bot.output;
        };
        assert.match(await saidWith(IN_CHEST), new RegExp(`${lacks.source} ${IN_CHEST}`));
        if (typeof asks[0] === 'string') for (const item of asks) assert.ok(asked[0].item.includes(item), item); // a whole kind of item, whatever the game version has of it
        else assert.deepEqual(asked, asks);
        assert.match(await saidWith(null), new RegExp(`${lacks.source}\\s*$`));
    });
}

test('with nothing known of the item to take, a chest the bot remembers is told', async () => {
    const bot = botWith(), asked = [];
    answer(bot, LAST_SEEN, what => { asked.push(what); return what.block ? KNOWN : null; });
    await skills.takeFromChest(bot, 'dirt', 4);
    assert.match(bot.output, new RegExp(`Could not find a chest or barrel nearby\\. ${KNOWN}`));
    assert.deepEqual(asked, [{ item: 'dirt' }, { block: CHESTS }]);
});
