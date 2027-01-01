// SPDX-License-Identifier: CC0-1.0
// Fair play's eyes on Bedrock Edition: the edition seam's Bedrock answers (src/agent/bedrock/edition.js),
// and perception standing on them, with Bedrock game data and Bedrock chunk columns but no server.
//
// What went wrong without them: the bot, standing on a flat grass floor with fair play on, named the dirt
// and the bedrock under it. Bedrock numbers block states by hash, the sight table was built for Java's
// numbering and came out empty, and nothing blocked sight.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import registryFactory from 'prismarine-registry';
import chunkFactory from 'prismarine-chunk';
import blockFactory from 'prismarine-block';
import { editionOf } from '../../src/agent/edition/index.js';
import { bedrockEdition } from '../../src/agent/bedrock/edition.js';
import { javaEdition } from '../../src/agent/edition/java.js';
import { blockToPlace, nameInPlay } from '../../src/utils/mcdata.js';
import { buildStopsSightTable } from '../../src/agent/perception/sight.js';
import { scanSection } from '../../src/agent/perception/block_scan.js';
import { createPerception, soundSubject } from '../../src/agent/perception/perception.js';
import { resolvePolicy } from '../../src/agent/fairplay/policy.js';
import { needsBedrockLibraries } from '../helpers/bedrock_libraries.js';
import { BEDROCK_VERSION, GAME_VERSION } from '../helpers/game_version.js';

// Game data as a bot has it once the server has said hello: the server says whether state numbers are
// hashes, and current servers say yes.
function bedrockRegistry({ hashed = true } = {}) {
    const registry = registryFactory(`bedrock_${BEDROCK_VERSION}`);
    const itemstates = registry.itemsArray.map(item => ({ name: `minecraft:${item.name}`, runtime_id: item.id, component_based: false }));
    registry.handleStartGame({ block_network_ids_are_hashes: hashed, itemstates });
    return registry;
}

const STOPS = ['stone', 'dirt', 'grass_block', 'bedrock', 'diamond_ore', 'oak_log', 'furnace', 'oak_double_slab'];
const SEE_THROUGH = ['air', 'water', 'glass', 'tinted_glass', 'oak_leaves', 'chest', 'oak_slab', 'oak_stairs', 'oak_fence', 'torch'];

test('Bedrock game data gets the Bedrock answers', () => {
    assert.equal(editionOf(bedrockRegistry()), bedrockEdition);
    assert.equal(editionOf(bedrockRegistry({ hashed: false })), bedrockEdition);
});

for (const hashed of [true, false]) {
    test(`the sight table stops at full opaque blocks and nothing else (${hashed ? 'hashed' : 'counted'} state numbers)`, () => {
        const registry = bedrockRegistry({ hashed });
        const table = buildStopsSightTable(registry);
        for (const name of STOPS)
            for (const stateId of bedrockEdition.stateIdsOf(registry.blocksByName[name]))
                assert.equal(table.get(stateId), 1, `${name} ${stateId}`);
        for (const name of SEE_THROUGH)
            for (const stateId of bedrockEdition.stateIdsOf(registry.blocksByName[name]))
                assert.equal(table.get(stateId), 0, `${name} ${stateId}`);
    });
}

test('a state table over hashes keeps one entry per state and nothing for other numbers', { skip: needsBedrockLibraries }, () => {
    const registry = bedrockRegistry();
    const table = bedrockEdition.stateTable(registry);
    const states = registry.blocksArray.flatMap(block => bedrockEdition.stateIdsOf(block));
    assert.equal(new Set(states).size, states.length, 'every state has its own number');
    states.forEach((stateId, i) => table.set(stateId, (i % 250) + 1));
    states.forEach((stateId, i) => assert.equal(table.get(stateId), (i % 250) + 1));
    const unused = 12345; // not a hash any state has
    assert.ok(!states.includes(unused));
    table.set(unused, 9);
    for (const stateId of [unused, undefined, null, 1.5, 2 ** 40]) assert.equal(table.get(stateId), 0, String(stateId));
});

test('state numbers of a block come in the order of its collision shapes', { skip: needsBedrockLibraries }, () => {
    const registry = bedrockRegistry();
    const stairs = registry.blocksByName.oak_stairs;
    const ids = bedrockEdition.stateIdsOf(stairs);
    assert.equal(ids.length, registry.blockCollisionShapes.blocks.oak_stairs.length);
    assert.deepEqual(ids, stairs.states);
});

// A flat world like a Bedrock flat world: bedrock at -64, two of dirt, grass on top at -61.
function flatColumns(registry) {
    const Chunk = chunkFactory(registry);
    const columns = new Map();
    const layers = [['bedrock', -64], ['dirt', -63], ['dirt', -62], ['grass_block', -61]];
    for (let cx = -2; cx <= 1; cx++) {
        for (let cz = -2; cz <= 1; cz++) {
            const column = new Chunk({ x: cx, z: cz });
            for (const [name, y] of layers)
                for (let x = 0; x < 16; x++)
                    for (let z = 0; z < 16; z++) column.setBlockStateId(new Vec3(x, y, z), registry.blocksByName[name].defaultState);
            columns.set(`${cx},${cz}`, column);
        }
    }
    return columns;
}

test('a section never made reads as air, inside the world only', { skip: needsBedrockLibraries }, () => {
    const registry = bedrockRegistry();
    const column = flatColumns(registry).get('0,0');
    assert.equal(column.getBlockStateId(new Vec3(0, 40, 0)), undefined, 'the library itself gives nothing there');
    assert.equal(bedrockEdition.readStateId(column, { x: 0, y: 40, z: 0 }), registry.blocksByName.air.defaultState);
    assert.equal(bedrockEdition.readStateId(column, { x: 0, y: -61, z: 0 }), registry.blocksByName.grass_block.defaultState);
    assert.equal(bedrockEdition.readStateId(column, { x: 0, y: -65, z: 0 }), undefined);
    assert.equal(bedrockEdition.readStateId(column, { x: 0, y: 400, z: 0 }), undefined);
});

test('a section is summarised from its first layer, and skipped when it holds nothing wanted', { skip: needsBedrockLibraries }, () => {
    const registry = bedrockRegistry();
    const column = flatColumns(registry).get('0,0');
    const air = registry.blocksByName.air.defaultState, dirt = registry.blocksByName.dirt.defaultState;
    const ground = bedrockEdition.sectionSummary(column, -4, -64);
    assert.equal(ground.empty, false);
    assert.ok(ground.states.includes(dirt));
    assert.deepEqual(bedrockEdition.sectionSummary(column, 2, -64), { empty: true, states: [air] });

    let reads = 0;
    const counting = Object.create(column, { getBlockStateId: { value: pos => { reads++; return column.getBlockStateId(pos); } } });
    const diamond = registry.blocksByName.diamond_ore.defaultState;
    scanSection(bedrockEdition, counting, 0, -4, 0, -64, id => id === diamond, () => {});
    assert.equal(reads, 0, 'no diamond in the palette: no cell is read');
    const found = [];
    scanSection(bedrockEdition, counting, 0, -4, 0, -64, id => id === dirt, (x, y, z) => found.push(y));
    assert.equal(found.length, 2 * 256);
});

// A stand-in for a Bedrock bot standing on the flat world: what perception reads from a live bot.
function bedrockBot(registry, columns, position) {
    const bot = new EventEmitter();
    const columnOf = (x, z) => columns.get(`${x >> 4},${z >> 4}`) ?? null;
    Object.assign(bot, {
        registry,
        entity: { id: 1, type: 'player', position: new Vec3(...position), eyeHeight: 1.62, yaw: 0, pitch: 0, height: 1.8 },
        entities: {},
        game: { minY: -64, height: 384, dimension: 'overworld', gameMode: 'survival' },
        world: { getColumn: (cx, cz) => columns.get(`${cx},${cz}`) ?? null, getBiome: () => 0 },
        blockAt(pos) {
            const column = columnOf(Math.floor(pos.x), Math.floor(pos.z));
            if (!column) return null;
            const block = column.getBlock(new Vec3(Math.floor(pos.x) & 15, Math.floor(pos.y), Math.floor(pos.z) & 15));
            block.position = new Vec3(Math.floor(pos.x), Math.floor(pos.y), Math.floor(pos.z));
            return block;
        },
    });
    bot.entities[1] = bot.entity;
    return bot;
}

test('a Bedrock shooter aims when it faces the bot, or shows a flag for it; a mob that always attacks has a target', () => {
    // mineflayer's yaw: 0 faces north (-z). The bot is 10 blocks north of the skeleton.
    const at = { x: 0, y: 65.6, z: -10 };
    const skeleton = yaw => ({ name: 'skeleton', position: { x: 0, y: 64, z: 0 }, yaw, metadata: { flags: {} } });
    assert.equal(bedrockEdition.isAiming(null, skeleton(0), at), true, 'facing the bot');
    assert.equal(bedrockEdition.isAiming(null, skeleton(0.3), at), true, 'within 20 degrees');
    assert.equal(bedrockEdition.isAiming(null, skeleton(Math.PI / 2), at), false, 'facing away');
    assert.equal(bedrockEdition.isAiming(null, skeleton(0)), false, 'no one to aim at');
    assert.equal(bedrockEdition.isAiming(null, { ...skeleton(Math.PI), name: 'zombie' }, at), false, 'a zombie shoots nothing');
    assert.equal(bedrockEdition.isAiming(null, { name: 'pillager', position: { x: 0, y: 64, z: 0 }, metadata: { flags: { charged: true } } }, at), true, 'a crossbow charged');
    assert.equal(bedrockEdition.isAggressive(null, { name: 'zombie', metadata: { flags: {} } }), true, 'a zombie always attacks');
    assert.equal(bedrockEdition.isAggressive(null, { name: 'enderman', metadata: { flags: {} } }), false, 'neutral until angry');
    assert.equal(bedrockEdition.isAggressive(null, { name: 'enderman', metadata: { flags: { angry: true } } }), true);
    assert.equal(bedrockEdition.isAggressive(null, { name: 'evocation_illager', metadata: { flags: {} } }), true, "an evoker, by Bedrock's name for it");
});

test('a Bedrock shooter shows no bow drawn, only a crossbow charged or a blaze or ghast winding up', () => {
    // Facing the bot is aiming on Bedrock (isAiming), but nothing tells when the shot comes.
    const at = { x: 0, y: 65.6, z: -10 };
    const shooter = (name, flags = {}) => ({ name, position: { x: 0, y: 64, z: 0 }, yaw: 0, metadata: { flags } });
    assert.equal(bedrockEdition.isDrawing(null, shooter('skeleton'), at), false, 'facing the bot, but no draw to see');
    assert.equal(bedrockEdition.isDrawing(null, shooter('pillager', { charged: true }), at), true, 'a crossbow charged');
    assert.equal(bedrockEdition.isDrawing(null, shooter('blaze', { charge_attack: true }), at), true);
    assert.equal(bedrockEdition.isDrawing(null, null, at), false);
    // A frostbite throwing holds its ice balls up at its target all the while, and turns to its hands close by.
    const frostbite = (throwing, held = 'ice_ball') => ({ name: 'frostbite', position: { x: 0, y: 64, z: 0 }, yaw: 0, headYaw: 0,
        heldItem: held && { name: held }, metadata: { flags: {}, flags_extended: { facing_target_to_range_attack: throwing } } });
    assert.equal(bedrockEdition.isAiming(null, frostbite(true), at), true);
    assert.equal(bedrockEdition.isDrawing(null, frostbite(true), at), true);
    assert.equal(bedrockEdition.isAiming(null, frostbite(false), at), false, 'fighting by hand, facing the bot');
    assert.equal(bedrockEdition.isDrawing(null, frostbite(false), at), false);
    assert.equal(bedrockEdition.isAggressive(null, frostbite(false)), true, 'it attacks any player it sees');
    assert.deepEqual(bedrockEdition.throwBand(frostbite(true)), { within: 3, until: 5 });
    assert.equal(bedrockEdition.throwBand(frostbite(false, null)), null, 'nothing to throw');
    assert.equal(bedrockEdition.throwBand(shooter('skeleton')), null);
});

test('a loaded crossbow on Bedrock is blocked from the start: it shoots a second later', () => {
    assert.equal(bedrockEdition.loadedWaitMs('pillager'), null);
});

test('a Bedrock archer shoots on a fixed beat, quicker on hard, as the game\'s own behavior files give it', () => {
    assert.equal(bedrockEdition.shotBeatMs('skeleton', 'normal'), 3000);
    assert.equal(bedrockEdition.shotBeatMs('skeleton', 'easy'), 3000);
    assert.equal(bedrockEdition.shotBeatMs('skeleton', 'hard'), 2000);
    assert.equal(bedrockEdition.shotBeatMs('stray', 'normal'), 3000);
    assert.equal(bedrockEdition.shotBeatMs('parched', 'normal'), 3500);
    assert.equal(bedrockEdition.shotBeatMs('bogged', 'normal'), 3500);
    assert.equal(bedrockEdition.shotBeatMs('bogged', 'hard'), 2500);
    assert.equal(bedrockEdition.shotBeatMs('pillager', 'normal'), null, 'a crossbow is loaded, not on a beat');
    assert.equal(bedrockEdition.shotBeatMs('zombie', 'normal'), null);
});

test('a Bedrock player raises the shield in the off-hand by sneaking', () => {
    const controls = [];
    const bot = { setControlState: (control, state) => controls.push([control, state]) };
    bedrockEdition.raiseShield(bot, true);
    bedrockEdition.raiseShield(bot, false);
    assert.deepEqual(controls, [['sneak', true], ['sneak', false]]);
});

test('a Bedrock bot feels a hit from the side opposite the push it gets', () => {
    const listeners = {};
    const bot = { entity: { id: 3 }, _client: { on: (name, fn) => { listeners[name] = fn; }, off() {} } };
    const felt = [];
    bedrockEdition.onHurt(bot, hit => felt.push(hit.direction));
    // Pushed north (-z): the hit came from the south.
    listeners.set_entity_motion({ runtime_entity_id: 3n, velocity: { x: 0, y: 0.4, z: -0.4 } });
    listeners.entity_event({ event_id: 'hurt_animation', runtime_entity_id: 3n });
    listeners.entity_event({ event_id: 'hurt_animation', runtime_entity_id: 4n });
    listeners.entity_event({ event_id: 'death_animation', runtime_entity_id: 3n });
    assert.equal(felt.length, 1);
    assert.ok(felt[0].z > 0.99, JSON.stringify(felt[0]));
});

test('Bedrock\'s food table, which its game data lacks, is Java\'s for the items the server has', () => {
    const registry = bedrockRegistry();
    assert.deepEqual(registry.foodsByName ?? {}, {}, 'the game data has none');
    const foods = bedrockEdition.foodsOf(registry);
    assert.equal(foods.carrot?.foodPoints, 3);
    assert.equal(foods.bread?.foodPoints, 5);
    assert.ok(!foods.wheat && !foods.wheat_seeds, 'wheat is no food');
    assert.ok(foods.salmon && registry.itemsByName.salmon_bucket && !foods.salmon_bucket, 'and no bucket with a fish in it');
    assert.equal(bedrockEdition.foodsOf(registry), foods, 'read once');
    assert.deepEqual(bedrockEdition.hadWhenFull().filter(name => !foods[name]), ['potion', 'milk_bucket', 'ominous_bottle'], 'a full bot can have these, and some food');
});

test('Bedrock answers every question the edition seam asks', () => {
    // A question added to the seam for Java and not answered here stops whatever asks it on a Bedrock
    // bot, with an error, instead of failing a test.
    const missing = Object.keys(javaEdition).filter(key => typeof javaEdition[key] === 'function' && typeof bedrockEdition[key] !== 'function');
    assert.deepEqual(missing, []);
});

test('a Bedrock shelf shows its three slots, from its state and its block entity in tagged values', () => {
    const tag = (type, value) => ({ type, value });
    const item = (slot, name, count) => ({ Slot: tag('byte', slot), Name: tag('string', name), Count: tag('byte', count) });
    const entity = tag('compound', { Items: tag('list', tag('compound', [item(1, 'minecraft:iron_ingot', 7), item(2, 'minecraft:string', 4)])) });
    const shelf = (props, entity) => ({ name: 'spruce_shelf', getProperties: () => props, entity });
    assert.deepEqual(bedrockEdition.shelfOf(shelf({ 'minecraft:cardinal_direction': 'west', powered_bit: 0, powered_shelf_type: 0 }, entity)),
        { facing: 'west', powered: false, slots: [null, { name: 'iron_ingot', count: 7 }, { name: 'string', count: 4 }] });
    assert.equal(bedrockEdition.shelfOf(shelf({ 'minecraft:cardinal_direction': 'west', powered_bit: 1 }, tag('compound', {}))).powered, true);
    assert.deepEqual(bedrockEdition.shelfOf(shelf({ 'minecraft:cardinal_direction': 'west', powered_bit: 0 }, tag('compound', {}))).slots, [null, null, null]);
    assert.equal(bedrockEdition.shelfOf(shelf({}, undefined)).slots, null, 'no block entity: items not known');
    assert.equal(bedrockEdition.shelfOf({ name: 'barrel' }), null);
    // As a 1.26.60 server sends it: all three slots in order, no Slot field, an empty one blank.
    const entry = (name, count) => tag('compound', { Count: tag('byte', count), Damage: tag('short', 0), Name: tag('string', name), WasPickedUp: tag('byte', 0) });
    const sent = tag('compound', { Items: tag('list', tag('compound', [entry('minecraft:iron_ingot', 7), entry('', 0), entry('minecraft:string', 4)].map(e => e.value))), id: tag('string', 'Shelf') });
    assert.deepEqual(bedrockEdition.shelfOf(shelf({ 'minecraft:cardinal_direction': 'south', powered_bit: 0, powered_shelf_type: 0 }, sent)).slots,
        [{ name: 'iron_ingot', count: 7 }, null, { name: 'string', count: 4 }]);
});

test('Bedrock clicks a shelf slot through the adapter\'s click with a point, and moves part of a stack in one request', async () => {
    const sent = [];
    const bot = {
        _genericPlace: async (block, face, options) => sent.push(['click', face, options]),
        inventory: { slots: [] },
        currentWindow: null,
        openInventory() { sent.push(['open']); this.currentWindow = { id: 'inventory' }; },
        closeWindow() { sent.push(['close']); this.currentWindow = null; },
        moveInventoryItem: (from, to, count) => sent.push(['move', from, to, count]),
    };
    const shelf = { name: 'oak_shelf', getProperties: () => ({ 'minecraft:cardinal_direction': 'south', powered_bit: 0 }) };
    await bedrockEdition.clickShelfSlot(bot, shelf, 0);
    assert.deepEqual(sent, [['click', { x: 0, y: 0, z: 1 }, { delta: { x: 0.17, y: 0.5, z: 1 }, swingArm: 'right', itemUseLifecycle: false }]]);

    sent.length = 0;
    bot.inventory.slots[36] = { name: 'torch', count: 20 };
    await bedrockEdition.moveInBag(bot, 36, 40, 3);
    assert.deepEqual(sent, [['move', 0, 4, 3]], 'hotbar to hotbar: Bedrock slots 0 to 8, no screen');
    sent.length = 0;
    await bedrockEdition.moveInBag(bot, 36, 12, 3);
    assert.deepEqual(sent, [['open'], ['move', 0, 12, 3], ['close']], 'into the main inventory: the inventory screen is opened for it');
});

test('a Bedrock furnace is another block while it burns', () => {
    assert.deepEqual(bedrockEdition.furnaceOf({ name: 'furnace' }), { kind: 'furnace', lit: false });
    assert.deepEqual(bedrockEdition.furnaceOf({ name: 'lit_furnace' }), { kind: 'furnace', lit: true });
    assert.deepEqual(bedrockEdition.furnaceOf({ name: 'lit_blast_furnace' }), { kind: 'blast_furnace', lit: true });
    assert.deepEqual(bedrockEdition.furnaceOf({ name: 'smoker' }), { kind: 'smoker', lit: false });
    assert.equal(bedrockEdition.furnaceOf({ name: 'chest' }), null);
    assert.equal(bedrockEdition.furnaceOf(null), null);
});

test('a Bedrock cauldron is one block for every liquid: its states say which, and how full', () => {
    const cauldron = state => ({ name: 'cauldron', getProperties: () => state });
    assert.deepEqual(bedrockEdition.cauldronOf(cauldron({ cauldron_liquid: 'lava', fill_level: 6 })), { liquid: 'lava', full: true });
    assert.deepEqual(bedrockEdition.cauldronOf(cauldron({ cauldron_liquid: 'lava', fill_level: 3 })), { liquid: 'lava', full: false });
    assert.deepEqual(bedrockEdition.cauldronOf(cauldron({ cauldron_liquid: 'water', fill_level: 6 })), { liquid: 'water', full: true });
    // Empty, it still names a liquid (water, by default), but holds none.
    assert.deepEqual(bedrockEdition.cauldronOf(cauldron({ cauldron_liquid: 'water', fill_level: 0 })), { liquid: null, full: false });
    assert.deepEqual(bedrockEdition.cauldronOf({ name: 'cauldron' }), { liquid: null, full: false }, 'remembered without its state');
    assert.equal(bedrockEdition.cauldronOf({ name: 'lit_furnace' }), null);
    assert.equal(bedrockEdition.cauldronOf(null), null);
});

test('a Bedrock composter says how full it is by composter_fill_level, counted as on Java', () => {
    const composter = state => ({ name: 'composter', getProperties: () => state });
    assert.deepEqual(bedrockEdition.composterOf(composter({ composter_fill_level: 3 })), { level: 3, ready: false });
    assert.deepEqual(bedrockEdition.composterOf(composter({ composter_fill_level: 8 })), { level: 8, ready: true });
    assert.equal(bedrockEdition.composterOf(composter({ level: 8 })), null, 'Java\'s name for it is not Bedrock\'s');
    assert.equal(bedrockEdition.composterOf({ name: 'cauldron' }), null);
    assert.equal(bedrockEdition.composterOf(null), null);
});

test('Bedrock smelts in furnaces, blast furnaces and smokers, as Java does', () => {
    assert.deepEqual(bedrockEdition.usableFurnaceKinds(), ['furnace', 'blast_furnace', 'smoker']);
});

test('a survival player on Bedrock reaches half a block farther to a block than on Java, and as far to a mob', () => {
    // The keyboard, mouse and controller reach. A touch screen reaches a block 6 away; the bot is held to 5.
    assert.deepEqual(bedrockEdition.survivalReach(), { blocks: 5, entities: 3 });
});

test('a Bedrock server moves the player itself', () => {
    assert.equal(bedrockEdition.serverMovesPlayer(), true);
});

test('Bedrock daylight is worked out from the blocks over a cell, as the game does on the player\'s device', { skip: needsBedrockLibraries }, () => {
    // A Bedrock server sends no light. With none to read, a bot in a tall cavern, its roof out of sight, could
    // not tell it was underground: it took the land it hadn't seen for open ground, and tunnelled sideways
    // through rock instead of digging its way up.
    const registry = bedrockRegistry();
    const columns = flatColumns(registry);
    const put = (name, x, y, z) => columns.get(`${x >> 4},${z >> 4}`).setBlockStateId(new Vec3(x & 15, y, z & 15), registry.blocksByName[name].defaultState);
    // A shaft walled with stone, open at the top: the light comes down it and from nowhere else.
    const shaft = (x, z, top) => {
        for (let y = -60; y <= top; y++) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) put('stone', x + dx, y, z + dz);
    };
    shaft(5, 5, -50);
    put('glass', 5, -50, 5);
    shaft(9, 5, -50);
    put('oak_leaves', 9, -50, 5);
    put('oak_leaves', 9, -52, 5);
    shaft(13, 5, -50);
    for (const y of [-60, -59, -58]) put('water', 13, y, 5);
    put('ice', 13, -57, 5);
    shaft(5, 12, -50);
    put('stone', 5, -50, 12);
    put('stone', -20, -50, 20);
    // A wide roof, seventeen blocks from its middle to its rim, on a wall along its west side.
    for (let x = -31; x <= 3; x++) for (let z = -30; z <= 4; z++) put('stone', x, -40, z);
    for (let y = -60; y < -40; y++) for (let z = -30; z <= 4; z++) put('stone', -31, y, z);
    const bot = bedrockBot(registry, columns, [0.5, -60, 0.5]);
    const sky = (x, y, z) => bedrockEdition.lightAt(bot, new Vec3(x, y, z));

    assert.deepEqual(sky(10, -60, 10), { block: null, sky: 15 }, 'under the open sky; no lamp light to read');
    assert.equal(sky(5, -49, 12).sky, 15, 'over a roof');
    assert.equal(sky(5, -50, 12).sky, 0, 'in the stone');
    assert.equal(sky(5, -60, 12).sky, 0, 'in a shaft with a stone lid, however far under');
    assert.equal(sky(5, -60, 5).sky, 15, 'glass takes none');
    assert.equal(sky(9, -51, 5).sky, 14, 'leaves take 1');
    assert.equal(sky(9, -60, 5).sky, 13, 'and each block more takes its own; the open air between takes none');
    assert.equal(sky(13, -57, 5).sky, 14, 'ice takes 1');
    assert.equal(sky(13, -60, 5).sky, 11, 'and water 1 a block');
    assert.equal(sky(100, -60, 100), null, 'no chunk there');

    // The light spreads sideways, a block dimmer each step, as it does in the game: under one block, or a
    // few blocks in under a roof, it is nearly day; deep under a wide roof it is dark.
    assert.equal(sky(-20, -51, 20).sky, 14, 'under one block, lit from the side; in a chunk west of the first');
    assert.equal(sky(-20, -60, 20).sky, 14);
    assert.equal(sky(4, -50, 0).sky, 15, 'beside the roof');
    assert.equal(sky(3, -50, 0).sky, 14, 'one block in under it');
    assert.equal(sky(0, -50, 0).sky, 11, 'four in');
    assert.equal(sky(0, -60, 0).sky, 11, 'and at the floor the same: the open rim is lit all the way down');
    assert.equal(sky(-14, -50, -13).sky, 0, 'seventeen in from every open side');
    assert.equal(sky(-30, -50, -13).sky, 0, 'by the wall, which lets none in');
    assert.equal(sky(-14, -40, -13).sky, 0, 'in the roof');
    assert.equal(sky(-14, -39, -13).sky, 15, 'on it');

    // What is worked out is kept, and worked out again when a block that takes light changes near enough, or
    // a chunk comes again.
    put('stone', 20, -40, 20);
    assert.equal(sky(20, -41, 20).sky, 15, 'kept until the bot hears of the change');
    bot.emit('blockUpdate', null, { position: new Vec3(20, -40, 20) });
    assert.equal(sky(20, -41, 20).sky, 14, 'a block set over it');
    assert.equal(sky(20, -40, 20).sky, 0);
    put('stone', 15, -45, 20);
    bot.emit('blockUpdate', null, { position: new Vec3(15, -45, 20) });
    assert.equal(sky(15, -46, 20).sky, 14, 'a block set in the next chunk, whose light reaches into this one');
    put('stone', 22, -40, 22);
    assert.equal(sky(22, -40, 22).sky, 15);
    bot.emit('chunkColumnLoad', new Vec3(16, 0, 16));
    assert.equal(sky(22, -40, 22).sky, 0, 'the chunk sent again');
    // A change that takes the same light as what was there changes nothing.
    put('stone', 24, -40, 24);
    const air = registry.blocksByName.air.defaultState;
    bot.emit('blockUpdate', { position: new Vec3(24, -40, 24), stateId: air }, { position: new Vec3(24, -40, 24), stateId: air });
    assert.equal(sky(24, -40, 24).sky, 15, 'told of a change from air to air: kept');

    // A bot that says nothing of changes is answered from the blocks each time.
    const quiet = { registry, game: bot.game, world: bot.world };
    put('stone', 28, -40, 28);
    assert.equal(bedrockEdition.lightAt(quiet, new Vec3(28, -40, 28)).sky, 0);
    put('air', 28, -40, 28);
    assert.equal(bedrockEdition.lightAt(quiet, new Vec3(28, -40, 28)).sky, 15);

    // Only the overworld has a sky.
    bot.game.dimension = 'the_nether';
    assert.equal(sky(10, -30, 10).sky, 0);
});

test('still water on Bedrock is water at liquid_depth 0, by either of its names', () => {
    const water = (name, liquid_depth) => ({ name, getProperties: () => ({ liquid_depth }) });
    assert.equal(bedrockEdition.stillWater(water('water', 0)), true);
    assert.equal(bedrockEdition.stillWater(water('flowing_water', 0)), true, 'a source being updated');
    assert.equal(bedrockEdition.stillWater(water('flowing_water', 4)), false);
    assert.equal(bedrockEdition.stillWater(water('flowing_water', 8)), false, 'falling down a wall');
    assert.equal(bedrockEdition.stillWater({ name: 'water', getProperties: () => ({ level: 0 }) }), null, 'Java\'s name for it is not Bedrock\'s');
    assert.equal(bedrockEdition.stillWater({ name: 'stone' }), null);
});

test('falling water on Bedrock is water at liquid_depth 8 or more', () => {
    const water = (name, liquid_depth) => ({ name, getProperties: () => ({ liquid_depth }) });
    assert.equal(bedrockEdition.fallingWater(water('flowing_water', 8)), true);
    assert.equal(bedrockEdition.fallingWater(water('flowing_water', 3)), false);
    assert.equal(bedrockEdition.fallingWater(water('water', 0)), false);
    assert.equal(bedrockEdition.fallingWater({ name: 'water', getProperties: () => ({ level: 8 }) }), null, 'Java\'s name for it is not Bedrock\'s');
    assert.equal(bedrockEdition.fallingWater({ name: 'stone' }), null);
});

test('on Bedrock, a snow layer falls when nothing holds it up, as sand and gravel do', () => {
    // Checked live on 1.26.63: dig the block under a snow layer and the snow drops into the dug cell.
    for (const name of ['snow_layer', 'sand', 'red_sand', 'gravel', 'white_concrete_powder', 'damaged_anvil', 'dragon_egg']) {
        assert.equal(bedrockEdition.fallsUnheld({ name }), true, name);
    }
    for (const name of ['snow', 'sandstone', 'stone', 'powder_snow']) assert.equal(bedrockEdition.fallsUnheld({ name }), false, name);
    assert.equal(bedrockEdition.fallsUnheld(null), null);
});

test('a block that hurts on Bedrock, under its own names and states: growth, magma, extinguished', () => {
    const block = (name, props = {}) => ({ name, getProperties: () => props });
    assert.equal(bedrockEdition.hurtsAt(block('sweet_berry_bush', { growth: 0 })), false, 'a sprout doesn\'t prick');
    assert.equal(bedrockEdition.hurtsAt(block('sweet_berry_bush', { growth: 7 })), 'touch');
    assert.equal(bedrockEdition.hurtsAt(block('wither_rose')), 'touch');
    assert.equal(bedrockEdition.hurtsAt(block('magma')), 'stand');
    assert.equal(bedrockEdition.hurtsAt(block('campfire', { extinguished: 0 })), 'stand');
    assert.equal(bedrockEdition.hurtsAt(block('soul_campfire', { extinguished: 1 })), false, 'a campfire put out');
    for (const name of ['grass_block', 'cactus', 'lava', 'magma_block']) assert.equal(bedrockEdition.hurtsAt(block(name)), false, name);
    assert.equal(bedrockEdition.hurtsAt(null), null);
});

test('a campfire or a candle that is out is told from one that burns, by Bedrock\'s states', () => {
    const block = (name, props = {}) => ({ name, getProperties: () => props });
    assert.equal(bedrockEdition.isOut(block('campfire', { extinguished: 1 })), true);
    assert.equal(bedrockEdition.isOut(block('soul_campfire', { extinguished: 0 })), false);
    assert.equal(bedrockEdition.isOut(block('candle', { lit: 0 })), true);
    assert.equal(bedrockEdition.isOut(block('candle', { lit: 1 })), false);
    assert.equal(bedrockEdition.isOut(block('torch')), false, 'a torch never goes out');
    assert.equal(bedrockEdition.isOut(null), null);
});

test('a spike hangs on Bedrock when its `hanging` says so, read from the game data\'s own states', () => {
    const block = (name, props = {}) => ({ name, getProperties: () => props });
    assert.equal(bedrockEdition.hangs(block('icicle', { hanging: 1, dripstone_thickness: 'tip', attached_bit: 0 })), true);
    assert.equal(bedrockEdition.hangs(block('icicle', { hanging: 0, dripstone_thickness: 'tip', attached_bit: 0 })), false, 'a standing one');
    assert.equal(bedrockEdition.hangs(block('pointed_dripstone', { hanging: true })), true);
    assert.equal(bedrockEdition.hangs(block('stone')), false);
    assert.equal(bedrockEdition.hangs(null), false);
    assert.equal(bedrockEdition.holdsToRoof(block('icicle', { hanging: 1, attached_bit: 1 })), true);
    assert.equal(bedrockEdition.holdsToRoof(block('icicle', { hanging: 1, attached_bit: 0 })), false);
    assert.equal(bedrockEdition.holdsToRoof(block('stone')), null, 'a block that doesn\'t say');
    assert.equal(bedrockEdition.holdsToRoof(null), null);
    // the game data's own blocks: each of the three spikes has a hanging and a standing state under these names
    const registry = registryFactory('bedrock_1.26.70'), Block = blockFactory(registry);
    for (const name of ['icicle', 'pointed_dripstone', 'sulfur_spike']) {
        const data = registry.blocksByName[name], seen = new Set();
        for (let state = data.minStateId; state <= data.maxStateId; state++) seen.add(bedrockEdition.hangs(Block.fromStateId(state, 0)));
        assert.deepEqual([...seen].sort(), [false, true], name);
    }
});

test('a melee hit on Bedrock: swords hit harder than axes, and every swing counts after the mob\'s half second', () => {
    assert.deepEqual(bedrockEdition.meleeOf('iron_sword'), { damage: 7, rechargeMs: 500 });
    assert.deepEqual(bedrockEdition.meleeOf('iron_axe'), { damage: 6, rechargeMs: 500 });
    assert.deepEqual(bedrockEdition.meleeOf('netherite_sword'), { damage: 9, rechargeMs: 500 });
    assert.deepEqual(bedrockEdition.meleeOf(undefined), { damage: 1, rechargeMs: 500 }, 'a bare hand');
    assert.deepEqual(bedrockEdition.meleeOf('dirt'), { damage: 1, rechargeMs: 500 });
});

test('a Bedrock block is named in Java\'s terms for Mindcraft\'s lists, from the game data\'s own table', () => {
    // Mindcraft's skills and reflexes name blocks the way Java does: a thin layer of snow is "snow", water
    // is "water" whether still or flowing. Bedrock's names for the same things differ.
    const registry = { version: { type: 'bedrock', minecraftVersion: BEDROCK_VERSION } };
    const asJava = name => bedrockEdition.javaNameOf(registry, name);
    assert.equal(asJava('snow_layer'), 'snow', 'the thin layer');
    assert.equal(asJava('snow'), 'snow_block', 'a whole block of snow, on Bedrock');
    assert.equal(asJava('flowing_water'), 'water');
    assert.equal(asJava('water'), 'water');
    assert.equal(asJava('flowing_lava'), 'lava');
    assert.equal(asJava('deadbush'), 'dead_bush');
    assert.equal(asJava('golden_rail'), 'powered_rail');
    assert.equal(asJava('trip_wire'), 'tripwire');
    assert.equal(asJava('cobblestone'), 'cobblestone', 'a name both games share');
    assert.equal(asJava('water_bucket'), 'water_bucket', 'an item that is no block keeps its name');
    assert.equal(bedrockEdition.javaNameOf({ version: { type: 'bedrock', minecraftVersion: '0.0.1' } }, 'snow_layer'), 'snow_layer',
        'game data with no table: the name as it is');
});

test('a block is found by Bedrock\'s name or by Java\'s, with the item that places it', () => {
    const registry = bedrockRegistry(), named = name => blockToPlace(registry, name);
    const same = name => ({ block: name, item: name });
    for (const [asked, own] of [['wooden_door', 'wooden_door'], ['oak_door', 'wooden_door'], ['oak_trapdoor', 'trapdoor'], ['oak_fence_gate', 'fence_gate'], ['red_bed', 'bed'],
        ['magma_block', 'magma'], ['minecraft:oak_planks', 'oak_planks'], ['cobblestone_stairs', 'stone_stairs']]) assert.deepEqual(named(asked), same(own), asked);
    assert.deepEqual(named('stonecutter'), same('stonecutter_block'), 'an old name the data still has');
    assert.deepEqual(named('snow'), same('snow'), 'a name both games have is Bedrock\'s');
    assert.deepEqual(named('repeater'), { block: 'unpowered_repeater', item: 'repeater' });
    assert.deepEqual(named('sugar_cane'), { block: 'reeds', item: 'sugar_cane' });
    assert.equal(named('no_such_block'), null);
    const java = registryFactory(GAME_VERSION);
    assert.deepEqual(blockToPlace(java, 'oak_door'), same('oak_door'));
    assert.deepEqual(blockToPlace(java, 'redstone'), { block: 'redstone_wire', item: 'redstone' });
    assert.deepEqual(blockToPlace(java, 'wheat'), { block: 'wheat', item: 'wheat_seeds' });
    assert.equal(blockToPlace(java, 'wooden_door'), null);
});

test('a tool call may name a block or an item by Java\'s name', () => {
    const bedrock = bedrockRegistry(), java = registryFactory(GAME_VERSION);
    const inPlay = (name, type) => nameInPlay(name, type, bedrock);
    for (const type of ['ItemName', 'BlockName', 'BlockOrItemName']) {
        assert.equal(inPlay('white_bed', type), 'bed', type);
        assert.equal(inPlay('oak_door', type), 'wooden_door', type);
        assert.equal(inPlay('cobblestone', type), 'cobblestone', type);
        assert.equal(inPlay('no_such_thing', type), 'no_such_thing', 'a name no game has, for the refusal to quote');
    }
    assert.equal(inPlay('iron_ingot', 'ItemName'), 'iron_ingot');
    assert.equal(inPlay('sugar_cane', 'BlockName'), 'reeds', 'the block');
    assert.equal(inPlay('sugar_cane', 'BlockOrItemName'), 'sugar_cane', 'the item of that name, before the block');
    assert.equal(nameInPlay('white_bed', 'ItemName', java), 'white_bed');
    assert.equal(nameInPlay('bed', 'ItemName', java), 'bed', 'on Java a bed has a color, and which one is not guessed');
});

test('a Bedrock block state is drawn as the Java state it stands for', () => {
    const registry = bedrockRegistry();
    const drawn = (name, props) => bedrockEdition.drawnState(registry, bedrockEdition.stateOfProps(registry, name, props));
    // The game data's table from Bedrock's states to Java's says it for most blocks, properties and all.
    assert.deepEqual(drawn('stone'), { name: 'stone', props: {} });
    assert.deepEqual(drawn('flowing_water', { liquid_depth: 3 }), { name: 'water', props: { level: '3' } });
    assert.deepEqual(drawn('oak_leaves', { persistent_bit: 1 }).props.persistent, 'true');
    // What Bedrock's states say that the table is too old to know: a stair's corner, what a fence or a pane joins.
    const stairs = drawn('oak_stairs', { weirdo_direction: 3, upside_down_bit: 1, 'minecraft:corner': 'outer_left' });
    assert.equal(stairs.name, 'oak_stairs');
    assert.deepEqual([stairs.props.facing, stairs.props.half, stairs.props.shape], ['north', 'top', 'outer_left']);
    assert.equal(drawn('oak_stairs', { 'minecraft:corner': 'none' }).props.shape, 'straight');
    const fence = drawn('oak_fence', { 'minecraft:connection_east': 1 });
    assert.deepEqual([fence.props.east, fence.props.west], ['true', 'false']);
    assert.equal(drawn('redstone_wire', { redstone_north: 'side' }).props.north, 'side');
    // Bedrock keeps a chest's pairing outside its state, so the table's half of a double chest is not drawn.
    assert.deepEqual(drawn('chest', { 'minecraft:cardinal_direction': 'west' }), { name: 'chest', props: { facing: 'west', type: 'single', waterlogged: 'false' } });
    // A block newer than the table is read as the table has its kind.
    const { facing, half, shape } = drawn('poplar_stairs', { weirdo_direction: 0 }).props;
    assert.deepEqual([facing, half, shape], ['east', 'bottom', 'straight']);
    assert.deepEqual([drawn('poplar_double_slab').name, drawn('poplar_double_slab').props.type], ['poplar_slab', 'double']);
    const wall = drawn('calcite_wall', { wall_connection_type_east: 'short', wall_connection_type_north: 'tall', wall_post_bit: 1 });
    assert.deepEqual(wall, { name: 'calcite_wall', props: { east: 'low', north: 'tall', south: 'none', west: 'none', up: 'true', waterlogged: 'false' } });
    for (const kind of ['door', 'trapdoor', 'button', 'fence_gate']) {
        const states = registry.blockStates.filter(({ name }) => name === `spruce_${kind}`).map(({ states }) => Object.fromEntries(Object.entries(states).map(([key, { value }]) => [key, value])));
        for (const state of states) assert.deepEqual(drawn(`poplar_${kind}`, state), { ...drawn(`spruce_${kind}`, state), name: `poplar_${kind}` });
    }
    assert.equal(drawn('poplar_button', { facing_direction: 1 }).props.face, 'floor');
    assert.equal(drawn('poplar_standing_sign').name, 'poplar_sign');
    // One with no kind in the table is read from its own state.
    assert.deepEqual(drawn('ice_crystal', { 'minecraft:block_face': 'west' }).props, { facing: 'west' });
    assert.deepEqual(drawn('icicle', { hanging: 1, dripstone_thickness: 'merge', attached_bit: 1 }).props, { vertical_direction: 'down', thickness: 'tip_merge', attached: 'true' });
    // A state the table leaves out is the nearest one it has: a cover of snow doesn't change how deep it is.
    assert.equal(drawn('snow_layer', { height: 3, covered_bit: 1 }).props.layers, '4');
    assert.equal(drawn('cave_vines_body_with_berries', { growing_plant_age: 9 }).props.berries, 'true');
    assert.equal(drawn('scaffolding', { bottom: 1, stability_check: 1 }).props.bottom, 'true');
    assert.equal(bedrockEdition.drawnState(registry, 12), null, 'a number no state has');
});

test('every Bedrock state of a block Java has is drawn with every property Java has for it, at a value it can take', () => {
    const registry = bedrockRegistry(), java = registryFactory(GAME_VERSION);
    // What a face that no such block can have comes out as, and what changes nothing in how the block looks.
    const NO_SUCH_STATE = /^(facing=(up|down)|(stonecutter|jukebox|straw_bed) lacks \w+)$/;
    const wrong = new Set();
    for (const block of registry.blocksArray) {
        for (const stateId of bedrockEdition.stateIdsOf(block)) {
            const { name, props } = bedrockEdition.drawnState(registry, stateId);
            const drawn = java.blocksByName[name];
            if (!drawn) { if (java.blocksByName[block.name]) wrong.add(`${block.name} -> ${name}`); continue; }
            for (const { name: key } of drawn.states ?? []) {
                if (key === 'waterlogged') continue;
                if (!(key in props)) { if (!NO_SUCH_STATE.test(`${block.name} lacks ${key}`)) wrong.add(`${block.name} lacks ${key}`); continue; }
                if (!javaEdition.builderValues(java, name, key).includes(props[key]) && !NO_SUCH_STATE.test(`${key}=${props[key]}`)) wrong.add(`${block.name} ${key}=${props[key]}`);
            }
        }
    }
    assert.deepEqual([...wrong], []);
});

test('a Bedrock mob is a baby by its flags, not by Java\'s numbered entry', () => {
    assert.equal(bedrockEdition.isBaby({ name: 'cow', metadata: { flags: { baby: true, breathing: true } } }), true);
    assert.equal(bedrockEdition.isBaby({ name: 'cow', metadata: { flags: { baby: false } } }), false);
    assert.equal(bedrockEdition.isBaby({ name: 'cow', metadata: { 16: true } }), false, 'Java\'s entry means nothing on Bedrock');
    assert.equal(bedrockEdition.isBaby({ name: 'cow' }), false, 'no metadata yet');
});

test('a tamed mob and one on a lead are flags of the mob on Bedrock', () => {
    assert.equal(bedrockEdition.isTamed(null, { name: 'wolf', metadata: { flags: { tamed: true } } }), true);
    assert.equal(bedrockEdition.isTamed(null, { name: 'horse', metadata: { flags: { tamed: true, saddled: true } } }), true);
    assert.equal(bedrockEdition.isTamed(null, { name: 'wolf', metadata: { flags: { tamed: false, angry: true } } }), false);
    assert.equal(bedrockEdition.isTamed(null, { name: 'wolf' }), false, 'no metadata yet');
    const watch = bedrockEdition.leadWatch(new EventEmitter());
    assert.equal(watch.held({ id: 7, metadata: { flags: { leashed: true } } }), true);
    assert.equal(watch.held({ id: 7, metadata: { flags: { leashed: false } } }), false);
    assert.equal(watch.held({ id: 7 }), false);
    watch.stop();
});

test('a Bedrock creeper\'s lit fuse is its ignited flag', () => {
    assert.equal(bedrockEdition.isFusing(null, { name: 'creeper', metadata: { flags: { ignited: true } } }), true);
    assert.equal(bedrockEdition.isFusing(null, { name: 'creeper', metadata: { flags: { ignited: false } } }), false);
    assert.equal(bedrockEdition.isFusing(null, { name: 'creeper', metadata: { 16: 1 } }), false, 'Java\'s entry means nothing on Bedrock');
    assert.equal(bedrockEdition.isFusing(null, { name: 'tnt_minecart', metadata: { flags: { ignited: true } } }), false, 'only a creeper');
});

test('Bedrock reads a shorn sheep and an angered mob from the entity flags, and leaves Java\'s entries be', () => {
    assert.equal(bedrockEdition.isShorn(null, { name: 'sheep', metadata: { flags: { sheared: true } } }), true);
    assert.equal(bedrockEdition.isShorn(null, { name: 'sheep', metadata: { flags: { sheared: false } } }), false);
    assert.equal(bedrockEdition.isShorn(null, { name: 'sheep', metadata: { 18: 0x10 } }), false, 'Java\'s entry means nothing on Bedrock');
    const look = entity => bedrockEdition.woolOf(null, entity);
    assert.equal(look({ name: 'sheep', metadata: { color: 14, flags: {} } }), 'red');
    assert.equal(look({ name: 'sheep', metadata: { color: 0 } }), 'white');
    assert.equal(look({ name: 'sheep', metadata: { color: 14, flags: { sheared: true } } }), 'shorn');
    assert.equal(look({ name: 'sheep', metadata: {} }), null, 'not told yet');
    assert.equal(look({ name: 'llama', metadata: { color: 14 } }), null, 'a llama\'s carpet is no wool');
    assert.equal(bedrockEdition.isAngered(null, { name: 'wolf', metadata: { flags: { angry: true } } }), true);
    assert.equal(bedrockEdition.isAngered(null, { name: 'enderman', metadata: { 17: true } }), false);
    assert.equal(bedrockEdition.healthOf(null, { name: 'cow', metadata: { 9: 0 } }), null, 'health is not in the metadata on Bedrock');
});

test('Bedrock tells how far water and lava have run by their depth, under either name', () => {
    const block = (name, depth) => ({ name, getProperties: () => ({ liquid_depth: depth }) });
    assert.equal(bedrockEdition.liquidLevel(block('water', 0)), 0);
    assert.equal(bedrockEdition.liquidLevel(block('flowing_water', 3)), 3);
    assert.equal(bedrockEdition.liquidLevel(block('flowing_lava', 0)), 0);
    assert.equal(bedrockEdition.liquidLevel({ name: 'stone', getProperties: () => ({}) }), null);
});

test('Bedrock leaves the bot\'s air to the adapter, which reads the bot\'s own', () => {
    assert.equal(bedrockEdition.airOf({}), null);
    // How frozen it is: Bedrock's own entry for it, where a server sends one for the bot.
    assert.equal(bedrockEdition.frostOf({ entity: { metadata: {} } }).read(), 0, 'nothing sent: not freezing');
    assert.equal(bedrockEdition.frostOf({ entity: { metadata: { freezing_effect_strength: 0.5 } } }).read(), 0.5);
    assert.equal(bedrockEdition.frostOf({ entity: { metadata: { freezing_effect_strength: 0.0071428571827709675 } } }).read() > 0, true, 'the first tick of a freeze');
    assert.equal(bedrockEdition.frostOf({ entity: { metadata: { freezing_effect_strength: 1.30385160446167e-8 } } }).read(), 0, 'what a thaw leaves by rounding is no frost');
    assert.equal(bedrockEdition.frostOf({}).read(), 0);
});

test('a Bedrock villager is read from its own name and named metadata', () => {
    const villager = (metadata) => ({ name: 'villager_v2', metadata });
    assert.deepEqual(bedrockEdition.villagerOf(villager({ variant: 5, trade_tier: 0, flags: { baby: false } })),
        { baby: false, profession: 'librarian', level: 1 }, 'a novice librarian');
    assert.deepEqual(bedrockEdition.villagerOf(villager({ variant: 13, trade_tier: 4, flags: {} })),
        { baby: false, profession: 'mason', level: 5 }, 'a master mason');
    assert.deepEqual(bedrockEdition.villagerOf(villager({ variant: 0, trade_tier: 0, flags: { baby: true } })),
        { baby: true, profession: 'unemployed', level: 1 });
    assert.deepEqual(bedrockEdition.villagerOf(villager({})), { baby: false, profession: null, level: null }, 'nothing said yet');
    assert.deepEqual(bedrockEdition.villagerOf({ name: 'villager', metadata: { variant: 7, trade_tier: 1 } }),
        { baby: false, profession: 'cleric', level: 2 }, 'the villager from before 1.14 has the same fields');
    assert.equal(bedrockEdition.villagerOf({ name: 'villager_v2', metadata: { 18: { villagerProfession: 9 } } }).profession, null,
        'Java\'s entries mean nothing on Bedrock');
    assert.equal(bedrockEdition.villagerOf({ name: 'wandering_trader', metadata: { variant: 0 } }), null);
    assert.equal(bedrockEdition.villagerOf({ name: 'cow', metadata: { variant: 1 } }), null);
});

test('standing on a flat grass floor, the bot knows the grass and not the dirt or bedrock under it', { skip: needsBedrockLibraries }, () => {
    const registry = bedrockRegistry();
    const columns = flatColumns(registry);
    columns.get('0,0').setBlockStateId(new Vec3(5, -60, 0), registry.blocksByName.diamond_ore.defaultState); // in the open
    columns.get('0,0').setBlockStateId(new Vec3(6, -63, 3), registry.blocksByName.diamond_ore.defaultState); // buried
    const bot = bedrockBot(registry, columns, [0.5, -60, 0.5]);
    // Seeing all around: the blocks asked about lie on every side of the bot.
    const allAround = resolvePolicy({ fair_play: 'custom', fair_play_custom: { fov_degrees: 360 } });
    const perception = createPerception({ bot, rules: allAround, searchBudgetMs: Infinity });
    const nameAt = (x, y, z) => perception.blockAt(new Vec3(x, y, z))?.name ?? null;

    assert.equal(nameAt(4, -61, 2), 'grass_block', 'the floor a few blocks off');
    assert.equal(nameAt(4, -62, 2), null, 'the dirt under it');
    assert.equal(nameAt(4, -64, 2), null, 'the bedrock at the bottom');
    assert.equal(nameAt(0, -62, 0), null, 'not even right under its feet: touch reaches one block down');
    assert.equal(nameAt(5, -60, 0), 'diamond_ore');
    assert.equal(nameAt(6, -63, 3), null);

    const ids = name => registry.blocksByName[name].id;
    const find = name => perception.findBlocks({ matching: ids(name), maxDistance: 16, count: 5000 });
    assert.equal(find('dirt').length, 0);
    assert.equal(find('bedrock').length, 0);
    assert.ok(find('grass_block').length > 100, 'the floor around it is in view');
    assert.deepEqual(find('diamond_ore').map(p => [p.x, p.y, p.z]), [[5, -60, 0]]);
    perception.stop();
});

// ---- Hearing and operator rights ----

function listeningBot() {
    const bot = new EventEmitter();
    bot._client = new EventEmitter();
    bot.entity = { id: 1, name: 'player', position: new Vec3(0, -60, 0) };
    bot.entities = { 1: bot.entity, 40: { id: 40, name: 'cow', position: new Vec3(0.5, -60, -9.5) } };
    return bot;
}

test('a mob is heard from what a Bedrock server sends: its sounds, and its hurt and death cries', () => {
    const bot = listeningBot();
    const heard = [];
    const stop = bedrockEdition.onSound(bot, (name, position) => heard.push([name, position]));
    const at = { x: 3.5, y: -59, z: 1.5 };
    bot._client.emit('level_sound_event', { sound_id: 'spawn', position: at, entity_type: 'minecraft:cow' }); // makes no noise
    bot._client.emit('level_sound_event', { sound_id: 'fuse', position: at, entity_type: 'minecraft:creeper' });
    bot._client.emit('level_sound_event', { sound_id: 'bow', position: at, entity_type: 'minecraft:skeleton' }); // a shot
    bot._client.emit('level_sound_event', { sound_id: 'place', position: at, entity_type: '' });             // a block, not a mob
    bot._client.emit('entity_event', { runtime_entity_id: '40', event_id: 'hurt_animation', data: 4 });      // sent as a big number
    bot._client.emit('entity_event', { runtime_entity_id: '40', event_id: 'death_animation', data: 0 });
    bot._client.emit('entity_event', { runtime_entity_id: '40', event_id: 'eat_grass_animation', data: 0 }); // silent
    bot._client.emit('entity_event', { runtime_entity_id: '1', event_id: 'hurt_animation', data: 4 });       // the bot itself
    bot._client.emit('entity_event', { runtime_entity_id: '77', event_id: 'hurt_animation', data: 4 });      // nothing it knows of
    assert.deepEqual(heard.map(([name]) => name), ['entity.creeper.primed', 'entity.skeleton.shoot', 'entity.cow.hurt', 'entity.cow.death']);
    assert.deepEqual(heard[0][1], at);
    assert.deepEqual(heard[2][1], bot.entities[40].position);
    // Doors, chests and blasts are played at a spot, and named as Java names them. The names are a 1.26.60
    // server's, read off its packets as each thing was opened and shut.
    heard.length = 0;
    for (const sound_id of ['door.open', 'door.close', 'trapdoor.open', 'trapdoor.close', 'fence_gate.open', 'fence_gate.close',
        'chest.open', 'chest.closed', 'enderchest.open', 'enderchest.closed', 'block.barrel.open', 'block.barrel.close',
        'shulkerbox.open', 'shulkerbox.closed'])
        bot._client.emit('level_sound_event', { sound_id, position: at, entity_type: '' });
    bot._client.emit('level_sound_event', { sound_id: 'explode', position: at, entity_type: 'minecraft:creeper' });
    assert.deepEqual(heard.map(([name]) => name), ['block.wooden_door.open', 'block.wooden_door.close',
        'block.wooden_trapdoor.open', 'block.wooden_trapdoor.close', 'block.fence_gate.open', 'block.fence_gate.close',
        'block.chest.open', 'block.chest.close', 'block.ender_chest.open', 'block.ender_chest.close',
        'block.barrel.open', 'block.barrel.close', 'block.shulker_box.open', 'block.shulker_box.close', 'entity.generic.explode']);
    stop();
    assert.deepEqual(['level_sound_event', 'entity_event'].map(p => bot._client.listenerCount(p)), [0, 0]);
});

test('a ghast that takes aim and shoots is heard on Bedrock under Java\'s names', () => {
    const bot = listeningBot();
    const heard = [];
    bedrockEdition.onSound(bot, name => heard.push(name));
    const position = { x: 12.5, y: -50, z: 0.5 };
    for (const sound_id of ['warn', 'shoot']) bot._client.emit('level_sound_event', { sound_id, position, entity_type: 'minecraft:ghast' });
    assert.deepEqual(heard, ['entity.ghast.warn', 'entity.ghast.shoot']);
    assert.deepEqual(heard.map(soundSubject), ['ghast (shooting)', 'ghast (shooting)']);
});

test('a lightning strike on Bedrock is heard as lightning, not as an explosion', () => {
    const bot = listeningBot();
    const heard = [];
    const stop = bedrockEdition.onSound(bot, name => heard.push(name));
    const at = { x: 12.5, y: -60, z: 0.5 };
    // A bolt sends its thunder and the sound of a blast, both as the bolt's own.
    bot._client.emit('level_sound_event', { sound_id: 'thunder', position: at, entity_type: 'minecraft:lightning_bolt' });
    bot._client.emit('level_sound_event', { sound_id: 'explode', position: at, entity_type: 'minecraft:lightning_bolt' });
    bot._client.emit('level_sound_event', { sound_id: 'explode', position: at, entity_type: 'minecraft:creeper' });
    stop();
    assert.deepEqual(heard, ['entity.lightning_bolt.thunder', 'entity.lightning_bolt.impact', 'entity.generic.explode']);
    // What hearing makes of them: nothing of the storm, an explosion of the creeper's blast.
    assert.deepEqual(heard.map(soundSubject), [null, null, 'explosion']);
});

test('perception turns a Bedrock cry into what a player would make of it', { skip: needsBedrockLibraries }, () => {
    const registry = bedrockRegistry();
    const bot = Object.assign(bedrockBot(registry, flatColumns(registry), [0.5, -60, 0.5]), { _client: new EventEmitter() });
    bot.entities[40] = { id: 40, name: 'creeper', type: 'hostile', position: new Vec3(0.5, -60, -9.5), height: 1.7 };
    const perception = createPerception({ bot, rules: resolvePolicy({ fair_play: 'strict' }), searchBudgetMs: Infinity, tickBudgetMs: Infinity });
    perception.start();
    bot._client.emit('entity_event', { runtime_entity_id: '40', event_id: 'hurt_animation', data: 4 });
    bot._client.emit('level_sound_event', { sound_id: 'fuse', position: { x: 0.5, y: -60, z: -9.5 }, entity_type: 'minecraft:creeper' });
    const heard = perception.heard().map(h => `${h.subject} (${h.direction}, ${h.distance})`).sort();
    perception.stop();
    assert.deepEqual(heard, ['creeper (hissing) (north, close)', 'creeper (north, close)']);
});

test('the operator level comes from the permissions a Bedrock server gives', () => {
    const bot = listeningBot();
    const levels = [];
    const stop = bedrockEdition.onOperatorLevel(bot, level => levels.push(level));
    bot.emit('abilities', { permissionLevel: 'member', commandPermission: 'normal' });
    bot.emit('abilities', { permissionLevel: 'operator', commandPermission: 'normal' });
    bot.emit('abilities', { permissionLevel: 'operator', commandPermission: 'operator' });
    bot.emit('abilities', { permissionLevel: 'custom', commandPermission: 'owner' });
    bot.emit('abilities', { permissionLevel: 'visitor' });
    assert.deepEqual(levels, [0, 1, 1, 4, 0]);
    stop();
    assert.equal(bot.listenerCount('abilities'), 0);
});

test('Bedrock says in a chat line why a bed takes nobody, and sends how many lie in one', () => {
    const bot = Object.assign(listeningBot(), { registry: { language: { 'tile.bed.notSafe': 'You may not rest now, there are monsters nearby' } } });
    const line = (...pieces) => bot._client.emit('text', { type: 'json', message: `${JSON.stringify({ rawtext: [{ text: '§7' }, ...pieces] })}\n` });
    const refusals = [], counts = [];
    const stops = [bedrockEdition.onBedRefusal(bot, text => refusals.push(text)), bedrockEdition.onSleepers(bot, count => counts.push(count))];
    bot._client.emit('text', { type: 'chat', message: 'the "tile.bed.notSafe" line' });
    bot._client.emit('text', { type: 'translation' });
    line({ translate: 'tile.bed.respawnSet' });
    line({ translate: 'tile.bed.notSafe' });
    line({ translate: 'tile.bed.obstructed' }); // one the game data has no sentence for
    assert.deepEqual(refusals, ['You may not rest now, there are monsters nearby', 'tile.bed.obstructed']);
    const numbers = values => ({ nbt: Object.entries(values).map(([name, value]) => ({ type: 'int', name, value })) });
    bot._client.emit('level_event_generic', numbers({ ableToSleep: 1, overworldPlayerCount: 2, sleepingPlayerCount: 1 }));
    bot._client.emit('level_event_generic', numbers({ size: 3 }));
    bot._client.emit('level_event_generic', {});
    assert.deepEqual(counts, [{ asleep: 1, of: 2 }]);
    for (const stop of stops) stop();
    assert.equal(bot._client.listenerCount('text') + bot._client.listenerCount('level_event_generic'), 0);
});

test('Bedrock leaves a player placed are told from grown ones by their persistent bit', { skip: needsBedrockLibraries }, () => {
    const registry = bedrockRegistry();
    const placed = [], grown = [];
    for (const stateId of bedrockEdition.stateIdsOf(registry.blocksByName.oak_leaves))
        (bedrockEdition.propsOfState(registry, stateId).persistent_bit === '1' ? placed : grown).push(stateId);
    assert.ok(placed.length && grown.length);
    for (const stateId of placed) assert.equal(bedrockEdition.leavesPersist(registry, stateId), true);
    for (const stateId of grown) assert.equal(bedrockEdition.leavesPersist(registry, stateId), false);
});

test('Bedrock\'s recipes that take an item are the ones the server sent, by name or by a tag the item is in', () => {
    const items = { 1: { name: 'torch' }, 2: { name: 'crafting_table' } };
    const bot = { registry: { items, itemTags: { 'minecraft:planks': ['oak_planks'], 'minecraft:coals': ['coal', 'charcoal'] } }, craftingRecipes: [
        { result: { type: 1, count: 4 }, ingredients: [{ tag: 'minecraft:coals', count: 1 }, { name: 'stick', count: 1 }] },
        { result: { type: 2, count: 1 }, ingredients: Array.from({ length: 4 }, () => ({ tag: 'minecraft:planks', count: 1 })) },
    ] };
    assert.deepEqual(bedrockEdition.recipesTaking(bot, 'charcoal'), [{ makes: 'torch', count: 4, needs: 1, others: [{ name: 'stick', count: 1 }] }]);
    assert.deepEqual(bedrockEdition.recipesTaking(bot, 'stick'), [{ makes: 'torch', count: 4, needs: 1, others: [{ name: 'any coals', count: 1 }] }]);
    assert.deepEqual(bedrockEdition.recipesTaking(bot, 'oak_planks'), [{ makes: 'crafting_table', count: 1, needs: 4, others: [] }]);
    assert.deepEqual(bedrockEdition.recipesTaking({ registry: {} }, 'stick'), [], 'before the server has sent them');
});
