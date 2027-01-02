// SPDX-License-Identifier: CC0-1.0
// The edition seam (src/agent/edition/): how block states are numbered and how a chunk section lists its
// blocks, asked for by name. Fair play's sight, its block search and world memory's look-around all stand
// on these answers, so a wrong one shows up as a bot that sees through walls or finds nothing at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import minecraftData from 'minecraft-data';
import registryFactory from 'prismarine-registry';
import chunkFactory from 'prismarine-chunk';
import blockFactory from 'prismarine-block';
import { editionOf, registerEdition } from '../../src/agent/edition/index.js';
import { NO_FOOD } from '../../src/agent/edition/foods.js';
import { javaEdition, shelfClickAt } from '../../src/agent/edition/java.js';
import { lazyStateTable, scanSection } from '../../src/agent/perception/block_scan.js';
import { GAME_VERSION } from '../helpers/game_version.js';

// As a server sends it: the bolt on a loaded crossbow is one of the item's components.
const LOADED_CROSSBOW = { name: 'crossbow', components: [{ type: 'damage', data: 1 }, { type: 'charged_projectiles', data: { projectiles: [{ itemId: 1032, itemCount: 1 }] } }] };

test('Java game data gets the Java answers, and so does game data built by hand', () => {
    assert.equal(editionOf(minecraftData(GAME_VERSION)), javaEdition);
    assert.equal(editionOf(registryFactory(GAME_VERSION)), javaEdition);
    assert.equal(editionOf({ blocksArray: [] }), javaEdition);
});

test('game data of an edition nobody registered is refused, not read as Java', () => {
    assert.throws(() => editionOf({ version: { type: 'unheard_of' } }), /"unheard_of" edition/);
    const answers = { name: 'test' };
    registerEdition('test_only', answers);
    assert.equal(editionOf({ version: { type: 'test_only' } }), answers);
});

test('a state table starts empty, keeps an entry per block state, and reads unknown numbers as 0', () => {
    const registry = minecraftData(GAME_VERSION);
    const table = javaEdition.stateTable(registry);
    const slab = registry.blocksByName.oak_slab;
    assert.equal(table.get(slab.defaultState), 0);
    table.setBlock(slab, 1);
    for (const stateId of javaEdition.stateIdsOf(slab)) assert.equal(table.get(stateId), 1);
    assert.equal(table.get(slab.minStateId - 1), 0, 'the block before is untouched');
    assert.equal(table.get(slab.maxStateId + 1), 0, 'the block after is untouched');
    table.set(registry.blocksByName.stone.defaultState, 7);
    assert.equal(table.get(registry.blocksByName.stone.defaultState), 7);
    // Numbers no state has: past the end, negative, missing.
    table.set(-5, 1);
    for (const stateId of [-5, 1e9, undefined, null]) assert.equal(table.get(stateId), 0, String(stateId));
});

test('state ids of a block come in the order game data lists per-state facts', () => {
    const registry = minecraftData(GAME_VERSION);
    const stairs = registry.blocksByName.oak_stairs;
    const ids = javaEdition.stateIdsOf(stairs);
    assert.equal(ids.length, stairs.maxStateId - stairs.minStateId + 1);
    assert.equal(ids[0], stairs.minStateId);
    assert.equal(ids.at(-1), stairs.maxStateId);
    // Sight pairs each id with the collision shape at the same place in this list.
    assert.equal(registry.blockCollisionShapes.blocks.oak_stairs.length, ids.length);
});

test('a lazy table asks once per state, and never keeps an answer for a number no state has', () => {
    const registry = minecraftData(GAME_VERSION);
    const asked = [];
    const isStone = lazyStateTable(registry, stateId => { asked.push(stateId); return registry.blocksByStateId[stateId]?.name === 'stone'; });
    const stone = registry.blocksByName.stone.defaultState, dirt = registry.blocksByName.dirt.defaultState;
    assert.equal(isStone(stone), true);
    assert.equal(isStone(stone), true);
    assert.equal(isStone(dirt), false);
    assert.equal(isStone(dirt), false);
    assert.deepEqual(asked, [stone, dirt]);
    assert.equal(isStone(-1), false);
});

test('a real chunk section is summarised and skipped when it holds nothing wanted', () => {
    const registry = registryFactory(GAME_VERSION);
    const Chunk = chunkFactory(registry);
    const column = new Chunk({ minY: -64, worldHeight: 384 });
    const stone = registry.blocksByName.stone.defaultState, ore = registry.blocksByName.diamond_ore.defaultState;
    for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) column.setBlockStateId(new Vec3(x, 64, z), stone);
    column.setBlockStateId(new Vec3(3, 65, 4), ore);

    assert.equal(javaEdition.readStateId(column, { x: 3, y: 65, z: 4 }), ore);
    assert.equal(javaEdition.readStateId(column, { x: 3, y: 66, z: 4 }), registry.blocksByName.air.defaultState);

    const summary = javaEdition.sectionSummary(column, 4, -64); // the section from y 64 to 79
    assert.equal(summary.empty, false);
    assert.ok(summary.states.includes(stone) && summary.states.includes(ore));

    const visit = (wanted) => {
        const found = [];
        scanSection(javaEdition, column, 0, 4, 0, -64, wanted, (x, y, z) => found.push([x, y, z]));
        return found;
    };
    assert.deepEqual(visit(id => id === ore), [[3, 65, 4]]);
    // Gold isn't in the palette, so the section's 4096 cells are never read.
    const gold = registry.blocksByName.gold_ore.defaultState;
    let reads = 0;
    const counting = { sections: column.sections, getBlockStateId: pos => { reads++; return column.getBlockStateId(pos); } };
    scanSection(javaEdition, counting, 0, 4, 0, -64, id => id === gold, () => {});
    assert.equal(reads, 0);
});

test('sounds are heard by name and place, from all three Java sound packets, until told to stop', () => {
    const registry = minecraftData(GAME_VERSION);
    const bot = new EventEmitter();
    bot._client = new EventEmitter();
    bot.registry = registry;
    bot.entities = { 7: { position: { x: 1, y: 2, z: 3 } } };
    const heard = [];
    const stop = javaEdition.onSound(bot, (name, position) => heard.push([name, position]));
    const moo = registry.soundsByName['entity.cow.ambient'];
    const protocolId = moo.id - (registry.soundsArray[0].id); // the protocol counts the list from 0
    bot._client.emit('sound_effect', { sound: { soundId: protocolId }, x: 80, y: 16, z: -8 });
    bot._client.emit('named_sound_effect', { soundName: 'minecraft:entity.zombie.ambient', x: 8, y: 8, z: 8 });
    bot._client.emit('entity_sound_effect', { soundId: protocolId, entityId: 7 });
    assert.deepEqual(heard, [
        ['entity.cow.ambient', { x: 10, y: 2, z: -1 }],
        ['minecraft:entity.zombie.ambient', { x: 1, y: 1, z: 1 }],
        ['entity.cow.ambient', { x: 1, y: 2, z: 3 }],
    ]);
    stop();
    assert.deepEqual(['sound_effect', 'named_sound_effect', 'entity_sound_effect', 'explosion'].map(p => bot._client.listenerCount(p)), [0, 0, 0, 0]);
});

test('the shots of a ghast, a blaze, a wither and a dragon are heard, which a Java server sends as world events', () => {
    const registry = minecraftData(GAME_VERSION);
    // The packet's shape is read off the game data, so that a change to it there fails here.
    const fields = registry.protocol.play.toClient.types.packet_world_event[1].map(field => field.name);
    assert.ok(fields.includes('effectId') && fields.includes('location'));
    const bot = Object.assign(new EventEmitter(), { _client: new EventEmitter(), registry });
    const heard = [];
    const stop = javaEdition.onSound(bot, (name, position) => heard.push([name, position]));
    for (const effectId of [1015, 1016, 1017, 1018, 1024, 2001]) bot._client.emit('world_event', { effectId, location: { x: 3, y: 70, z: -4 }, data: 0, global: false });
    assert.deepEqual(heard.map(([name]) => name), ['entity.ghast.warn', 'entity.ghast.shoot', 'entity.ender_dragon.shoot', 'entity.blaze.shoot', 'entity.wither.shoot'], 'and no broken block');
    assert.deepEqual(heard[0][1], { x: 3.5, y: 70.5, z: -3.5 });
    stop();
    assert.equal(bot._client.listenerCount('world_event'), 0);
});

test('a mob with a voice of its own is heard as the mob it is', () => {
    const registry = minecraftData(GAME_VERSION);
    const bot = new EventEmitter();
    bot._client = new EventEmitter();
    bot.registry = registry;
    const heard = [];
    javaEdition.onSound(bot, name => heard.push(name));
    const named = soundName => bot._client.emit('named_sound_effect', { soundName, x: 0, y: 0, z: 0 });
    // The game data's own sound for a moody cow, by its number, as a server sends it.
    const moody = registry.soundsByName['entity.cow_moody.ambient'];
    assert.ok(moody, 'this game version gives a cow a voice of its own');
    bot._client.emit('sound_effect', { sound: { soundId: moody.id - registry.soundsArray[0].id }, x: 0, y: 0, z: 0 });
    for (const soundName of ['minecraft:entity.wolf_angry.growl', 'entity.baby_pig.hurt', 'entity.copper_golem_oxidized.step',
        'entity.puffer_fish.sting', 'entity.zombie_villager.ambient', 'entity.generic.explode', 'block.wooden_door.open']) named(soundName);
    assert.deepEqual(heard, ['entity.cow.ambient', 'minecraft:entity.wolf.growl', 'entity.pig.hurt', 'entity.copper_golem.step',
        'entity.pufferfish.sting', 'entity.zombie_villager.ambient', 'entity.generic.explode', 'block.wooden_door.open']);
});

test("an explosion is heard where it went off, from the sound inside the explosion packet (Java 1.21.2 and later)", () => {
    const registry = minecraftData(GAME_VERSION);
    const bot = new EventEmitter();
    bot._client = new EventEmitter();
    bot.registry = registry;
    const heard = [];
    javaEdition.onSound(bot, (name, position) => heard.push([name, position]));
    const boom = registry.soundsByName['entity.generic.explode'];
    bot._client.emit('explosion', { center: { x: 4.5, y: 70, z: -2.5 }, radius: 3, sound: { soundId: boom.id - registry.soundsArray[0].id } });
    // An older server's explosion packet carries no sound: it sends one in a sound packet of its own.
    bot._client.emit('explosion', { x: 4.5, y: 70, z: -2.5, radius: 3 });
    // And one that says not to play it makes none.
    bot._client.emit('explosion', { center: { x: 9, y: 70, z: 9 }, radius: 3, sound: { soundId: boom.id - registry.soundsArray[0].id }, playSound: false });
    assert.deepEqual(heard, [['entity.generic.explode', { x: 4.5, y: 70, z: -2.5 }]]);
});

test("an explosion is heard on the versions whose packet gives the blast's middle as x, y, z (Java 1.21.2 to 1.21.8)", () => {
    for (const version of ['1.21.3', '1.21.4', '1.21.6', '1.21.8']) {
        const registry = minecraftData(version);
        // The packet's shape is read off the game data, so that a change to it there fails here.
        const fields = registry.protocol.play.toClient.types.packet_explosion[1].map(field => field.name);
        assert.deepEqual(fields.filter(name => ['x', 'y', 'z', 'center', 'sound'].includes(name)), ['x', 'y', 'z', 'sound'], version);
        const bot = new EventEmitter();
        bot._client = new EventEmitter();
        bot.registry = registry;
        const heard = [];
        javaEdition.onSound(bot, (name, position) => heard.push([name, position]));
        const boom = registry.soundsByName['entity.generic.explode'];
        bot._client.emit('explosion', { x: 4.5, y: 70, z: -2.5, sound: { soundId: boom.id - registry.soundsArray[0].id } });
        assert.deepEqual(heard, [['entity.generic.explode', { x: 4.5, y: 70, z: -2.5 }]], version);
    }
});

test('the operator level comes from the status a Java server sets on the bot itself', () => {
    const bot = new EventEmitter();
    bot._client = new EventEmitter();
    bot.entity = { id: 5 };
    const levels = [];
    const stop = javaEdition.onOperatorLevel(bot, level => levels.push(level));
    bot._client.emit('entity_status', { entityId: 99, entityStatus: 28 }); // someone else
    bot._client.emit('entity_status', { entityId: 5, entityStatus: 3 });   // not about operators
    bot._client.emit('entity_status', { entityId: 5, entityStatus: 26 });
    bot._client.emit('entity_status', { entityId: 5, entityStatus: 24 });
    assert.deepEqual(levels, [2, 0]);
    stop();
    assert.equal(bot._client.listenerCount('entity_status'), 0);
});

test('Java says over the hotbar why a bed takes nobody, and how many lie in one', () => {
    const bot = Object.assign(new EventEmitter(), { registry: minecraftData(GAME_VERSION) });
    const line = (translate, text, parts = []) => bot.emit('message', { translate, with: parts, toString: () => text });
    const refusals = [], counts = [];
    const stops = [javaEdition.onBedRefusal(bot, text => refusals.push(text)), javaEdition.onSleepers(bot, count => counts.push(count))];
    line('chat.type.text', '<Tess> hello', ['Tess', 'hello']);
    line('block.minecraft.set_spawn', 'Respawn point set');
    line('block.minecraft.bed.not_safe', 'You may not rest now; there are monsters nearby');
    line('sleep.players_sleeping', '1/3 players sleeping', [{ toString: () => '1' }, { toString: () => '3' }]);
    line('sleep.skipping_night', 'Sleeping through this night');
    assert.deepEqual(refusals, ['You may not rest now; there are monsters nearby']);
    assert.deepEqual(counts, [{ asleep: 1, of: 3 }]);
    for (const stop of stops) stop();
    assert.equal(bot.listenerCount('message'), 0);
});

test('a spike hangs on Java when it points down: an icicle, pointed dripstone and a sulfur spike alike', () => {
    const registry = registryFactory(GAME_VERSION), Block = blockFactory(registry);
    for (const name of ['icicle', 'pointed_dripstone', 'sulfur_spike']) {
        const data = registry.blocksByName[name];
        let hanging = 0, standing = 0;
        for (let state = data.minStateId; state <= data.maxStateId; state++) {
            const block = Block.fromStateId(state, 0);
            assert.equal(javaEdition.hangs(block), block.getProperties().vertical_direction === 'down', `${name} ${state}`);
            if (javaEdition.hangs(block)) hanging++; else standing++;
        }
        assert.ok(hanging > 0 && hanging === standing, `${name}: half its states hang`);
    }
    assert.equal(javaEdition.hangs(Block.fromStateId(registry.blocksByName.stone.defaultState, 0)), false);
    assert.equal(javaEdition.hangs(null), false);
});

test('Java keeps a double chest\'s pairing in the state, so there is nothing more to say about the other half', () => {
    assert.equal(javaEdition.otherHalfOf({ position: { x: 0, y: 64, z: 0 }, entity: { pairx: 1 } }), null);
});

test('Java\'s signs read their own text, which the seam passes on side by side', () => {
    assert.deepEqual(javaEdition.signSidesOf({ getSignText: () => ['Wheat\nfarm', ''] }), ['Wheat\nfarm', '']);
    assert.deepEqual(javaEdition.signSidesOf({ name: 'stone' }), [], 'a block with no text');
    assert.deepEqual(javaEdition.signSidesOf(null), [], 'nothing there');
});

test('a Java shelf shows its three slots, read from the block entity the server sends every player', () => {
    // As mineflayer keeps it: the probe of a live 26.3 shelf gave exactly this shape.
    const shelf = (props, blockEntity) => ({ name: 'oak_shelf', getProperties: () => props, blockEntity });
    const seen = javaEdition.shelfOf(shelf({ facing: 'south', powered: false },
        { align_items_to_bottom: 0, Items: [{ count: 7, Slot: 0, id: 'minecraft:iron_ingot' }, { count: 4, Slot: 2, id: 'minecraft:string' }] }));
    assert.deepEqual(seen, { facing: 'south', powered: false, slots: [{ name: 'iron_ingot', count: 7 }, null, { name: 'string', count: 4 }] });
    assert.deepEqual(javaEdition.shelfOf(shelf({ facing: 'east', powered: true }, { align_items_to_bottom: 0 })),
        { facing: 'east', powered: true, slots: [null, null, null] }, 'an empty shelf, powered');
    assert.equal(javaEdition.shelfOf(shelf({ facing: 'north', powered: false }, undefined)).slots, null, 'items not known: a remembered block');
    assert.equal(javaEdition.shelfOf({ name: 'chest' }), null);
    assert.equal(javaEdition.shelfOf({ name: 'shelf_mushroom' }), null, 'a mushroom on a tree is no shelf');
    assert.equal(javaEdition.shelfOf(null), null);
});

test('a shelf slot is clicked in its third of the front face, left to right as a player in front sees it', () => {
    // Checked on a live 26.3 server: on a shelf facing south, 0.17, 0.5 and 0.83 across hit slots 0, 1, 2.
    assert.deepEqual(shelfClickAt('south', 0), { face: { x: 0, y: 0, z: 1 }, cursor: { x: 0.17, y: 0.5, z: 1 } });
    assert.deepEqual(shelfClickAt('south', 2).cursor, { x: 0.83, y: 0.5, z: 1 });
    // Turned round, the left end is at the other side.
    assert.deepEqual(shelfClickAt('north', 0), { face: { x: 0, y: 0, z: -1 }, cursor: { x: 0.83, y: 0.5, z: 0 } });
    assert.deepEqual(shelfClickAt('east', 0), { face: { x: 1, y: 0, z: 0 }, cursor: { x: 1, y: 0.5, z: 0.83 } });
    assert.deepEqual(shelfClickAt('west', 0), { face: { x: -1, y: 0, z: 0 }, cursor: { x: 0, y: 0.5, z: 0.17 } });
    assert.equal(shelfClickAt('west', 1).cursor.z, 0.5);
    assert.equal(shelfClickAt('up', 0), null);
    assert.equal(shelfClickAt('south', 3), null);
});

test('Java clicks a shelf slot with the point on the face, and splits a stack in the bag with right clicks', async () => {
    const clicks = [];
    const bot = {
        activateBlock: async (block, face, cursor) => clicks.push(['activate', face.x, face.y, face.z, cursor.x, cursor.y, cursor.z]),
        inventory: { slots: [], selectedItem: null },
        clickWindow: async (slot, button, mode) => clicks.push([slot, button, mode]),
    };
    const shelf = { name: 'oak_shelf', getProperties: () => ({ facing: 'west' }), blockEntity: {} };
    await javaEdition.clickShelfSlot(bot, shelf, 2);
    assert.deepEqual(clicks, [['activate', -1, 0, 0, 0, 0.5, 0.83]]);

    clicks.length = 0;
    bot.inventory.slots[36] = { name: 'torch', count: 20 };
    await javaEdition.moveInBag(bot, 36, 10, 3);
    assert.deepEqual(clicks, [[36, 0, 0], [10, 1, 0], [10, 1, 0], [10, 1, 0]], 'picked up, three put down one by one');
    clicks.length = 0;
    bot.inventory.selectedItem = { name: 'torch', count: 17 };   // what is left on the cursor goes back
    await javaEdition.moveInBag(bot, 36, 10, 3);
    assert.deepEqual(clicks.at(-1), [36, 0, 0]);
    clicks.length = 0;
    bot.inventory.selectedItem = null;
    await javaEdition.moveInBag(bot, 36, 10, 20);
    assert.deepEqual(clicks, [[36, 0, 0], [10, 0, 0]], 'the whole stack: picked up and put down');
    clicks.length = 0;
    await javaEdition.moveInBag(bot, 37, 10, 5);
    assert.deepEqual(clicks, [], 'nothing there, nothing clicked');
});

test('Java keeps a mob\'s age in its metadata, at index 16', () => {
    assert.equal(javaEdition.isBaby({ name: 'cow', metadata: { 16: true } }), true);
    assert.equal(javaEdition.isBaby({ name: 'cow', metadata: { 16: false } }), false);
    assert.equal(javaEdition.isBaby({ name: 'cow', metadata: [] }), false, 'nothing said: grown');
    assert.equal(javaEdition.isBaby({ name: 'cow' }), false, 'no metadata at all');
});

test('Java reads a tamed animal from its flags, found by the entry\'s name', () => {
    const registry = minecraftData(GAME_VERSION);
    const mob = (name, values = {}) => {
        const keys = registry.entitiesByName[name].metadataKeys, metadata = {};
        for (const [key, value] of Object.entries(values)) metadata[keys.indexOf(key)] = value;
        return { name, metadata };
    };
    assert.equal(javaEdition.isTamed(registry, mob('wolf', { flags: 0x04 })), true);
    assert.equal(javaEdition.isTamed(registry, mob('cat', { flags: 0x05 })), true, 'tamed and sitting');
    assert.equal(javaEdition.isTamed(registry, mob('parrot', { flags: 0x04 })), true);
    assert.equal(javaEdition.isTamed(registry, mob('wolf', { flags: 0x01 })), false, 'another bit of the same flags');
    assert.equal(javaEdition.isTamed(registry, mob('wolf')), false, 'nothing said: wild');
    // A horse keeps it in another bit of its own flags.
    assert.equal(javaEdition.isTamed(registry, mob('horse', { flags: 0x02 })), true);
    assert.equal(javaEdition.isTamed(registry, mob('donkey', { flags: 0x02 })), true);
    assert.equal(javaEdition.isTamed(registry, mob('llama', { flags: 0x02 })), true);
    assert.equal(javaEdition.isTamed(registry, mob('horse', { flags: 0x04 })), false, 'a wild horse\'s other bits');
    // A mob that can't be tamed has no such flags, whatever sits at that place in its metadata.
    const wolfFlags = registry.entitiesByName.wolf.metadataKeys.indexOf('flags');
    assert.equal(javaEdition.isTamed(registry, { name: 'cow', metadata: { [wolfFlags]: 0x04 } }), false);
    assert.equal(javaEdition.isTamed(registry, mob('iron_golem', { flags: 0x04 })), false);
    assert.equal(javaEdition.isTamed(registry, { name: 'wolf' }), false, 'no metadata at all');
    assert.equal(javaEdition.isTamed(registry, null), false);
});

test('Java learns of a lead from the packet that ties a mob to its holder', () => {
    const client = new EventEmitter(), bot = new EventEmitter();
    bot._client = client;
    const watch = javaEdition.leadWatch(bot);
    assert.equal(watch.held({ id: 7 }), false);
    client.emit('attach_entity', { entityId: 7, vehicleId: 3 });
    assert.equal(watch.held({ id: 7 }), true);
    assert.equal(watch.held({ id: 3 }), false, 'the holder is not the one held');
    client.emit('attach_entity', { entityId: 7, vehicleId: -1 });
    assert.equal(watch.held({ id: 7 }), false, 'let off the lead');
    // A mob the server stops telling the bot about is forgotten: its number may be given to another.
    client.emit('attach_entity', { entityId: 7, vehicleId: 3 });
    bot.emit('entityGone', { id: 7 });
    assert.equal(watch.held({ id: 7 }), false);
    watch.stop();
    client.emit('attach_entity', { entityId: 8, vehicleId: 3 });
    assert.equal(watch.held({ id: 8 }), false);
    assert.equal(client.listenerCount('attach_entity') + bot.listenerCount('entityGone'), 0);
    assert.equal(javaEdition.leadWatch({}).held({ id: 1 }), false, 'a bot with no connection knows of no lead');
});

test('Java reads a creeper\'s lit fuse from its metadata, found by the entry\'s name', () => {
    const registry = minecraftData(GAME_VERSION);
    const keys = registry.entitiesByName.creeper.metadataKeys;
    const swell = keys.indexOf('swell_dir'), ignited = keys.indexOf('is_ignited');
    assert.ok(swell > 0 && ignited > 0, 'the game data names both entries');
    const creeper = entries => ({ name: 'creeper', metadata: Object.fromEntries(entries) });
    assert.equal(javaEdition.isFusing(registry, creeper([[swell, 1]])), true, 'the fuse burns');
    assert.equal(javaEdition.isFusing(registry, creeper([[swell, -1]])), false, 'the fuse runs back down');
    assert.equal(javaEdition.isFusing(registry, creeper([[swell, -1], [ignited, true]])), true, 'lit with flint and steel');
    assert.equal(javaEdition.isFusing(registry, creeper([])), false, 'nothing said yet');
    assert.equal(javaEdition.isFusing(registry, { name: 'zombie', metadata: { [swell]: 1 } }), false, 'only a creeper has a fuse');
    // An older game whose list put the entry elsewhere is still read by name.
    const shifted = { entitiesByName: { creeper: { metadataKeys: ['a', 'swell_dir'] } } };
    assert.equal(javaEdition.isFusing(shifted, creeper([[1, 1]])), true);
    assert.equal(javaEdition.isFusing({}, creeper([[swell, 1]])), false, 'game data with no creeper: never lit');
});

test('Java reads a ranged mob\'s aim from its metadata, found by name', () => {
    const registry = minecraftData(GAME_VERSION);
    const at = (kind, name) => registry.entitiesByName[kind].metadataKeys.indexOf(name);
    const mob = (kind, entries, extra = {}) => ({ name: kind, metadata: Object.fromEntries(entries), ...extra });
    // A skeleton raises its bow at a target (aggressive), and draws it (hand active).
    assert.equal(javaEdition.isAiming(registry, mob('skeleton', [[at('skeleton', 'mob_flags'), 0x04]])), true, 'bow raised');
    assert.equal(javaEdition.isAiming(registry, mob('skeleton', [[at('skeleton', 'living_entity_flags'), 0x01]])), true, 'bow drawn');
    assert.equal(javaEdition.isAiming(registry, mob('skeleton', [[at('skeleton', 'mob_flags'), 0x02]])), false, 'only left-handed');
    assert.equal(javaEdition.isAiming(registry, mob('stray', [])), false, 'nothing said: not aiming');
    // A pillager loads its crossbow, then holds it up loaded.
    assert.equal(javaEdition.isAiming(registry, mob('pillager', [[at('pillager', 'is_charging_crossbow'), true]])), true, 'loading');
    assert.equal(javaEdition.isAiming(registry, mob('pillager', [], { heldItem: LOADED_CROSSBOW })), true, 'loaded');
    assert.equal(javaEdition.isAiming(registry, mob('pillager', [], { heldItem: { name: 'crossbow', components: [] } })), false, 'neither');
    // A piglin aims only with a crossbow in its hand; with a sword it fights up close.
    const piglinAngry = [[at('piglin', 'mob_flags'), 0x04]];
    assert.equal(javaEdition.isAiming(registry, mob('piglin', piglinAngry, { heldItem: { name: 'crossbow' } })), true);
    assert.equal(javaEdition.isAiming(registry, mob('piglin', piglinAngry, { heldItem: { name: 'golden_sword' } })), false);
    assert.equal(javaEdition.isAiming(registry, mob('ghast', [[at('ghast', 'is_charging'), true]])), true, 'a ghast opens its mouth');
    assert.equal(javaEdition.isAiming(registry, mob('blaze', [[at('blaze', 'flags'), 0x01]])), true, 'a blaze glows');
    // A zombie coming for the bot is aggressive, but has nothing to aim.
    assert.equal(javaEdition.isAiming(registry, mob('zombie', [[at('zombie', 'mob_flags'), 0x04]])), false);
    // A frostbite (26.4) throws the ice balls it holds at a target, and fights by hand once that is close.
    const frostbiteAngry = [[at('frostbite', 'mob_flags'), 0x04]];
    const thrower = (entries, extra = {}) => mob('frostbite', entries, { heldItem: { name: 'ice_ball' }, position: { x: 10, y: 64, z: 0 }, ...extra });
    const eye = x => ({ x, y: 65.62, z: 0 });
    assert.equal(javaEdition.isAiming(registry, thrower(frostbiteAngry), eye(0)), true, 'ice balls held up at a target ten blocks off');
    assert.equal(javaEdition.isAiming(registry, thrower([]), eye(0)), false, 'holding them with no target');
    assert.equal(javaEdition.isAiming(registry, thrower(frostbiteAngry, { heldItem: null }), eye(0)), false, 'empty hands: a zombie');
    assert.equal(javaEdition.isAiming(registry, thrower(frostbiteAngry, { heldItem: null, equipment: [{ name: 'ice_ball' }] }), eye(0)), true, 'held, by its equipment');
    assert.equal(javaEdition.isAiming(registry, thrower(frostbiteAngry), eye(7.5)), false, 'within three blocks it fights by hand');
    // The three blocks are the server's own, from feet to feet and in every direction.
    const over = (x, y) => javaEdition.isAiming(registry, thrower(frostbiteAngry, { position: { x, y, z: 0 } }), eye(0));
    assert.equal(over(2, 72), true, 'on a ledge eight blocks up and two across: it throws down');
    assert.equal(over(2, 60), true, 'and from as far under');
    assert.equal(over(2.5, 66), true, 'two up and two and a half across is more than three');
    assert.equal(over(2, 66), false, 'two up and two across is less');
    assert.equal(over(3.2, 64), true, 'on the level, from the feet and not the eye');
    assert.equal(over(2.9, 64), false);
    assert.equal(javaEdition.isAiming(registry, thrower(frostbiteAngry)), true, 'asked from nowhere: it throws');
    // It shows no draw, so it is about to throw whenever it is aiming.
    assert.deepEqual(javaEdition.throwBand(thrower(frostbiteAngry)), { within: 3, until: 5 }, 'by hand from 3 blocks until 5');
    assert.equal(javaEdition.throwBand(thrower(frostbiteAngry, { heldItem: null })), null, 'nothing to throw');
    assert.equal(javaEdition.throwBand(mob('skeleton', [])), null);
    assert.equal(javaEdition.isDrawing(registry, thrower(frostbiteAngry), eye(0)), true);
    assert.equal(javaEdition.isDrawing(registry, thrower(frostbiteAngry), eye(7.5)), false);
    assert.equal(javaEdition.isDrawing(registry, thrower(frostbiteAngry, { heldItem: null }), eye(0)), false);
    assert.equal(javaEdition.isAiming(registry, null), false);
});

test('Java reads a shot about to be loosed: a bow drawn, a crossbow loaded, a ghast or blaze winding up', () => {
    const registry = minecraftData(GAME_VERSION);
    const at = (kind, name) => registry.entitiesByName[kind].metadataKeys.indexOf(name);
    const mob = (kind, entries, extra = {}) => ({ name: kind, metadata: Object.fromEntries(entries), ...extra });
    // A skeleton holds its bow up all the while it has a target; it draws it for a second before each shot.
    assert.equal(javaEdition.isDrawing(registry, mob('skeleton', [[at('skeleton', 'living_entity_flags'), 0x01]])), true, 'bow drawn');
    assert.equal(javaEdition.isDrawing(registry, mob('skeleton', [[at('skeleton', 'mob_flags'), 0x04]])), false, 'only held up');
    assert.equal(javaEdition.isDrawing(registry, mob('bogged', [[at('bogged', 'living_entity_flags'), 0x01]])), true);
    assert.equal(javaEdition.isDrawing(registry, mob('parched', [[at('parched', 'living_entity_flags'), 0x01]])), true);
    // A crossbow being loaded is over a second from its shot, and loaded again only after it.
    assert.equal(javaEdition.isDrawing(registry, mob('pillager', [[at('pillager', 'is_charging_crossbow'), true]], { heldItem: { name: 'crossbow', components: [] } })), false, 'loading');
    assert.equal(javaEdition.isDrawing(registry, mob('pillager', [], { heldItem: LOADED_CROSSBOW })), true, 'loaded');
    assert.equal(javaEdition.isDrawing(registry, mob('pillager', [], { equipment: [{ name: 'crossbow', nbt: { value: { Charged: { type: 'byte', value: 1 } } } }] })), true, 'loaded, before 1.20.5');
    assert.equal(javaEdition.isDrawing(registry, mob('pillager', [], { heldItem: { name: 'crossbow', components: [{ type: 'damage', data: 1 }] } })), false, 'it has shot');
    assert.equal(javaEdition.isDrawing(registry, mob('ghast', [[at('ghast', 'is_charging'), true]])), true);
    assert.equal(javaEdition.isDrawing(registry, mob('blaze', [[at('blaze', 'flags'), 0x01]])), true);
    // A zombie's arms out are no shot, and a drawn hand on a mob with no bow is something else.
    assert.equal(javaEdition.isDrawing(registry, mob('zombie', [[at('zombie', 'living_entity_flags'), 0x01]])), false);
    assert.equal(javaEdition.isDrawing(registry, null), false);
});

test('Java knows how long a loaded crossbow waits, and that nothing else does', () => {
    assert.deepEqual(javaEdition.loadedWaitMs('pillager'), { from: 1000, to: 1950 });
    assert.equal(javaEdition.loadedWaitMs('skeleton'), null);
});

test('Java gives no beat to an archer\'s shots: its draw is there to see', () => {
    assert.equal(javaEdition.shotBeatMs('skeleton', 'normal'), null);
});

test('Java raises the shield by using the off-hand, and lowers it by letting go', () => {
    const calls = [];
    const bot = { activateItem: offHand => calls.push(['use', offHand]), deactivateItem: () => calls.push(['let go']) };
    javaEdition.raiseShield(bot, true);
    javaEdition.raiseShield(bot, false);
    assert.deepEqual(calls, [['use', true], ['let go']]);
});

test('Java reads whether a mob has a target from the aggressive bit of its mob flags', () => {
    const registry = minecraftData(GAME_VERSION);
    const flags = registry.entitiesByName.zombie.metadataKeys.indexOf('mob_flags');
    assert.ok(flags > 0, 'the game data names the entry');
    assert.equal(javaEdition.isAggressive(registry, { name: 'zombie', metadata: { [flags]: 0x04 } }), true, 'arms out');
    assert.equal(javaEdition.isAggressive(registry, { name: 'zombie', metadata: { [flags]: 0x06 } }), true, 'left-handed too');
    assert.equal(javaEdition.isAggressive(registry, { name: 'zombie', metadata: { [flags]: 0x02 } }), false);
    assert.equal(javaEdition.isAggressive(registry, { name: 'zombie', metadata: {} }), false, 'nothing said yet');
    assert.equal(javaEdition.isAggressive(registry, { name: 'no_such_mob', metadata: { [flags]: 0x04 } }), false, 'a kind the game data lacks');
});

test('Java tells the bot which way a hit came from, turned from the angle to where it faces', () => {
    const listeners = {};
    // mineflayer's yaw 0 faces north (-z); the game's is 180 there.
    const bot = { entity: { id: 5, yaw: 0 }, _client: { on: (name, fn) => { listeners[name] = fn; }, off() {} } };
    const felt = [];
    javaEdition.onHurt(bot, hit => felt.push(hit.direction));
    const round = v => ({ x: Math.round(v.x * 100) / 100 + 0, z: Math.round(v.z * 100) / 100 + 0 });
    // Facing north, a hit at the game's angle -90 from it came from the game's 90: south (+z), behind.
    listeners.hurt_animation({ entityId: 5, yaw: -90 });
    assert.deepEqual(round(felt[0]), { x: 0, z: 1 });
    // Facing east (mineflayer -90 degrees, the game's 270), the same angle comes from the game's 180: west.
    bot.entity.yaw = -Math.PI / 2;
    listeners.hurt_animation({ entityId: 5, yaw: -90 });
    assert.deepEqual(round(felt[1]), { x: -1, z: 0 });
    listeners.hurt_animation({ entityId: 6, yaw: 0 });
    assert.equal(felt.length, 2, 'another mob\'s hurt is not the bot\'s');
});

test('a hit is measured from the facing the bot last sent the server, not the one it shows', () => {
    const listeners = {}, written = [];
    const bot = {
        entity: { id: 5, yaw: Math.PI }, // shown turned south already
        _client: { on: (name, fn) => { listeners[name] = fn; }, off() {}, write: (name, params) => written.push(name) },
    };
    const felt = [];
    javaEdition.onHurt(bot, hit => felt.push(hit.direction));
    bot._client.write('look', { yaw: 180, pitch: 0, flags: {} }); // but the server last heard north
    assert.deepEqual(written, ['look'], 'the packet still goes out');
    listeners.hurt_animation({ entityId: 5, yaw: -90 });
    assert.ok(felt[0].z > 0.99, `from the south, measured from north: ${JSON.stringify(felt[0])}`);
    // A teleport sets the bot facing east (mineflayer -90 degrees, the game's 270) without the bot writing it.
    bot.entity.yaw = -Math.PI / 2;
    listeners.position({});
    listeners.hurt_animation({ entityId: 5, yaw: -90 });
    assert.ok(felt[1].x < -0.99, `from the west, measured from east: ${JSON.stringify(felt[1])}`);
});

test('Java keeps a villager\'s job and level together in one metadata entry, and its age at 16', () => {
    const librarian = { name: 'villager', metadata: { 16: false, 18: { villagerType: 2, villagerProfession: 9, level: 3 } } };
    assert.deepEqual(javaEdition.villagerOf(librarian), { baby: false, profession: 'librarian', level: 3 });
    const child = { name: 'villager', metadata: { 16: true, 18: { villagerType: 0, villagerProfession: 0, level: 1 } } };
    assert.deepEqual(javaEdition.villagerOf(child), { baby: true, profession: 'unemployed', level: 1 });
    // 26.1 added an entry before it, which moved it to 19.
    const mason26 = [];
    mason26[16] = false;
    mason26[19] = { villagerType: 0, villagerProfession: 10, level: 1 };
    mason26[20] = true;
    assert.deepEqual(javaEdition.villagerOf({ name: 'villager', metadata: mason26 }), { baby: false, profession: 'mason', level: 1 });
    // A server sends only the entries that differ from what a new mob starts with, and a villager starts with
    // no job, as a novice: one with nothing sent is that.
    assert.deepEqual(javaEdition.villagerOf({ name: 'villager', metadata: {} }), { baby: false, profession: 'unemployed', level: 1 });
    assert.deepEqual(javaEdition.villagerOf({ name: 'villager', metadata: { 16: true } }), { baby: true, profession: 'unemployed', level: 1 });
    // From 26.1 entry 18 counts down while a villager shakes its head. That is no job.
    const shakingHead = [];
    shakingHead[18] = 10;
    assert.deepEqual(javaEdition.villagerOf({ name: 'villager', metadata: shakingHead }), { baby: false, profession: 'unemployed', level: 1 });
    assert.deepEqual(javaEdition.villagerOf({ name: 'villager', metadata: { 18: { villagerProfession: 99, level: 1 } } }), { baby: false, profession: null, level: 1 }, 'a job this list lacks');
    assert.equal(javaEdition.villagerOf({ name: 'wandering_trader', metadata: {} }), null, 'trades, but is not a villager');
    assert.equal(javaEdition.villagerOf({ name: 'cow', metadata: { 16: true } }), null);
    assert.equal(javaEdition.villagerOf(null), null);
});

test('a stack is moved with three clicks, the last only when something is left on the cursor', async () => {
    const clicks = [];
    const window = { selectedItem: null };
    const bot = { clickWindow: async (slot, button, mode) => { clicks.push([slot, button, mode]); } };
    await javaEdition.moveStack(bot, window, 3, 40);
    assert.deepEqual(clicks, [[3, 0, 0], [40, 0, 0]], 'put down or poured in whole: two clicks');
    clicks.length = 0;
    bot.clickWindow = async (slot, button, mode) => {
        clicks.push([slot, button, mode]);
        window.selectedItem = clicks.length === 2 ? { name: 'dirt', count: 5 } : null; // a swap leaves the other stack in hand
    };
    await javaEdition.moveStack(bot, window, 3, 40);
    assert.deepEqual(clicks, [[3, 0, 0], [40, 0, 0], [3, 0, 0]], 'what came off goes back where the move began');
});

test('a survival player on Java reaches 4.5 blocks to a block and 3 to a mob', () => {
    assert.deepEqual(javaEdition.survivalReach(), { blocks: 4.5, entities: 3 });
});

test('a Java server takes the client\'s word for where the player is', () => {
    assert.equal(javaEdition.serverMovesPlayer(), false);
});

test('the light at a cell on Java is the block and sky light the server sent; none outside the loaded world', () => {
    const world = {
        getColumnAt: pos => (pos.x >= 0 ? {} : null),
        getBlockLight: pos => (pos.y < 60 ? 0 : 7),
        getSkyLight: pos => (pos.y < 60 ? 0 : 15),
    };
    assert.deepEqual(javaEdition.lightAt({ world }, new Vec3(3, 70, 3)), { block: 7, sky: 15 });
    assert.deepEqual(javaEdition.lightAt({ world }, new Vec3(3, 40, 3)), { block: 0, sky: 0 }, 'underground, unlit');
    assert.equal(javaEdition.lightAt({ world }, new Vec3(-3, 70, 3)), null, 'no chunk there');
});

test('the sky light of a section the Java server sent none for is the light over it, as the game client reads it', () => {
    // A real chunk column of the pinned library: sky light sent for the sections round the ground only, as a
    // flat world's are, and none for the open air over them.
    const Chunk = chunkFactory(registryFactory(GAME_VERSION));
    const column = new Chunk({ minY: -64, worldHeight: 384 });
    const at = (x, y, z) => new Vec3(x, y, z);
    const lit = (y, value) => { for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) column.setSkyLight(at(x, y, z), value); };
    for (let y = -64; y < -32; y++) lit(y, y < -60 ? 0 : 15);   // two sections sent: dark ground, daylight over it
    for (let y = 33; y < 48; y++) lit(y, 9);                      // and one high up, under something built there
    const world = { getColumnAt: () => column, getBlockLight: p => column.getBlockLight(p), getSkyLight: p => column.getSkyLight(p) };
    assert.equal(column.getSkyLight(at(3, 70, 3)), 0, 'the library reads a section it has no light for as dark');
    assert.equal(javaEdition.lightAt({ world }, at(3, 70, 3)).sky, 15, 'open air with nothing sent over it: the open sky');
    assert.equal(javaEdition.lightAt({ world }, at(3, 0, 3)).sky, 0, 'under a section that was sent: its lowest layer');
    assert.equal(javaEdition.lightAt({ world }, at(3, -40, 3)).sky, 15, 'a section sent is read as sent');
    assert.equal(javaEdition.lightAt({ world }, at(3, -62, 3)).sky, 0, 'dark ground stays dark');
});

test('still water on Java is water at level 0; running and falling water are not', () => {
    const water = level => ({ name: 'water', getProperties: () => ({ level }) });
    assert.equal(javaEdition.stillWater(water(0)), true);
    assert.equal(javaEdition.stillWater(water(3)), false, 'running off a source');
    assert.equal(javaEdition.stillWater(water(8)), false, 'falling down a wall');
    assert.equal(javaEdition.stillWater({ name: 'water' }), null, 'remembered without its state');
    assert.equal(javaEdition.stillWater({ name: 'stone' }), null);
    assert.equal(javaEdition.stillWater(null), null);
});

test('falling water on Java is water at level 8 or more', () => {
    const water = level => ({ name: 'water', getProperties: () => ({ level }) });
    assert.equal(javaEdition.fallingWater(water(8)), true);
    assert.equal(javaEdition.fallingWater(water(11)), true);
    assert.equal(javaEdition.fallingWater(water(0)), false);
    assert.equal(javaEdition.fallingWater(water(5)), false, 'running, not falling');
    assert.equal(javaEdition.fallingWater({ name: 'water' }), null);
    assert.equal(javaEdition.fallingWater({ name: 'stone' }), null);
});

test('on Java, sand, gravel, concrete powder, anvils and the dragon egg fall when nothing holds them up', () => {
    for (const name of ['sand', 'red_sand', 'gravel', 'suspicious_gravel', 'lime_concrete_powder', 'chipped_anvil', 'dragon_egg']) {
        assert.equal(javaEdition.fallsUnheld({ name }), true, name);
    }
    for (const name of ['sandstone', 'snow', 'snow_block', 'stone', 'lime_concrete']) assert.equal(javaEdition.fallsUnheld({ name }), false, name);
    assert.equal(javaEdition.fallsUnheld(null), null);
});

test('a block that hurts on Java: ripe berry bushes and wither roses to walk into, magma and lit campfires to stand on', () => {
    const block = (name, props = {}) => ({ name, getProperties: () => props });
    assert.equal(javaEdition.hurtsAt(block('sweet_berry_bush', { age: 0 })), false, 'a sprout doesn\'t prick');
    assert.equal(javaEdition.hurtsAt(block('sweet_berry_bush', { age: 3 })), 'touch');
    assert.equal(javaEdition.hurtsAt(block('wither_rose')), 'touch');
    assert.equal(javaEdition.hurtsAt(block('magma_block')), 'stand');
    assert.equal(javaEdition.hurtsAt(block('campfire', { lit: true })), 'stand');
    assert.equal(javaEdition.hurtsAt(block('soul_campfire', { lit: 'true' })), 'stand');
    assert.equal(javaEdition.hurtsAt(block('campfire', { lit: false })), false, 'a campfire put out');
    for (const name of ['grass_block', 'cactus', 'lava', 'fire', 'poppy']) assert.equal(javaEdition.hurtsAt(block(name)), false, name);
    assert.equal(javaEdition.hurtsAt(null), null);
});

test('a campfire or a lamp that is out is told from one that burns, by Java\'s states', () => {
    const block = (name, props = {}) => ({ name, getProperties: () => props });
    assert.equal(javaEdition.isOut(block('campfire', { lit: false })), true);
    assert.equal(javaEdition.isOut(block('redstone_lamp', { lit: 'false' })), true);
    assert.equal(javaEdition.isOut(block('soul_campfire', { lit: true })), false);
    assert.equal(javaEdition.isOut(block('torch')), false, 'a torch never goes out');
    assert.equal(javaEdition.isOut(null), null);
});

test('a melee hit on Java: each weapon\'s damage, and a recharge of a second over its attack speed', () => {
    assert.deepEqual(javaEdition.meleeOf('iron_sword'), { damage: 6, rechargeMs: 625 });
    assert.deepEqual(javaEdition.meleeOf('copper_sword'), { damage: 5, rechargeMs: 625 }, 'copper, which mineflayer-pvp\'s table lacks');
    assert.deepEqual(javaEdition.meleeOf('iron_axe'), { damage: 9, rechargeMs: 1111 });
    assert.deepEqual(javaEdition.meleeOf('wooden_axe'), { damage: 7, rechargeMs: 1250 });
    assert.deepEqual(javaEdition.meleeOf('netherite_axe'), { damage: 10, rechargeMs: 1000 });
    assert.deepEqual(javaEdition.meleeOf('diamond_pickaxe'), { damage: 5, rechargeMs: 833 });
    assert.deepEqual(javaEdition.meleeOf('mace'), { damage: 6, rechargeMs: 1667 });
    for (const bare of [undefined, null, 'dirt', 'wooden_hoe'])
        assert.deepEqual(javaEdition.meleeOf(bare), { damage: 1, rechargeMs: 250 }, `${bare} hits as a bare hand`);
});

test('a Java block\'s name in Java\'s terms is its own', () => {
    const registry = minecraftData(GAME_VERSION);
    for (const name of ['snow', 'water', 'powered_rail', 'not_a_block']) assert.equal(javaEdition.javaNameOf(registry, name), name);
});

test('a Java block state is drawn as itself: its name and every property', () => {
    const registry = minecraftData(GAME_VERSION);
    const stairs = javaEdition.stateOfProps(registry, 'oak_stairs', { facing: 'west', half: 'top', shape: 'inner_left' });
    assert.deepEqual(javaEdition.drawnState(registry, stairs),
        { name: 'oak_stairs', props: { facing: 'west', half: 'top', shape: 'inner_left', waterlogged: 'false' } });
    assert.deepEqual(javaEdition.drawnState(registry, registry.blocksByName.stone.defaultState), { name: 'stone', props: {} });
    assert.equal(javaEdition.drawnState(registry, 1e9), null, 'a number no state has');
});

test('a block state of a Java version that numbers states by block and data value is drawn with its properties too', () => {
    const registry = registryFactory('1.12.2');
    const drawn = (name, data) => javaEdition.drawnState(registry, (registry.blocksByName[name].id << 4) | data);
    assert.deepEqual(drawn('log', 4), { name: 'log', props: { axis: 'x' } });
    assert.equal(drawn('water', 5).props.level, '5');
    // Those versions don't send how a stair turns its corner: the client works it out.
    assert.deepEqual(drawn('oak_stairs', 7).props, { facing: 'north', half: 'top', shape: 'straight' });
    assert.deepEqual(drawn('stone', 0), { name: 'stone', props: {} });
});

test('leaves a player placed are told from grown ones by their state', () => {
    const registry = minecraftData(GAME_VERSION);
    const leaves = registry.blocksByName.oak_leaves;
    const persistent = [], grown = [];
    for (let id = leaves.minStateId; id <= leaves.maxStateId; id++)
        (javaEdition.propsOfState(registry, id).persistent === 'true' ? persistent : grown).push(id);
    assert.ok(persistent.length && grown.length);
    for (const id of persistent) assert.equal(javaEdition.leavesPersist(registry, id), true);
    for (const id of grown) assert.equal(javaEdition.leavesPersist(registry, id), false);
    assert.equal(javaEdition.leavesPersist(registry, leaves.defaultState), false, 'leaves start out grown');
});

test('a Java furnace says it is lit by its `lit` property, read from the real block', () => {
    const Block = blockFactory(registryFactory(GAME_VERSION));
    const block = (name, props) => Block.fromProperties(name, props, 0);
    assert.deepEqual(javaEdition.furnaceOf(block('furnace', { facing: 'north', lit: true })), { kind: 'furnace', lit: true });
    assert.deepEqual(javaEdition.furnaceOf(block('smoker', { facing: 'east', lit: false })), { kind: 'smoker', lit: false });
    assert.deepEqual(javaEdition.furnaceOf(block('blast_furnace', { facing: 'south', lit: false })), { kind: 'blast_furnace', lit: false });
    assert.equal(javaEdition.furnaceOf(block('chest', { facing: 'north', type: 'single', waterlogged: false })), null);
    assert.equal(javaEdition.furnaceOf(null), null);
    // A block remembered without its state reads as not lit.
    assert.deepEqual(javaEdition.furnaceOf({ name: 'furnace' }), { kind: 'furnace', lit: false });
});

test('a Java cauldron says what it holds by its name, and how full by its level', () => {
    const Block = blockFactory(registryFactory(GAME_VERSION));
    const block = (name, props = {}) => Block.fromProperties(name, props, 0);
    assert.deepEqual(javaEdition.cauldronOf(block('lava_cauldron')), { liquid: 'lava', full: true });
    assert.deepEqual(javaEdition.cauldronOf(block('cauldron')), { liquid: null, full: false });
    assert.deepEqual(javaEdition.cauldronOf(block('water_cauldron', { level: 3 })), { liquid: 'water', full: true });
    assert.deepEqual(javaEdition.cauldronOf(block('water_cauldron', { level: 2 })), { liquid: 'water', full: false });
    assert.deepEqual(javaEdition.cauldronOf(block('powder_snow_cauldron', { level: 1 })), { liquid: 'powder_snow', full: false });
    assert.equal(javaEdition.cauldronOf(block('furnace', { facing: 'north', lit: false })), null);
    assert.equal(javaEdition.cauldronOf(null), null);
});

test('a Java composter says how full it is by its level, and is ready at 8', () => {
    const Block = blockFactory(registryFactory(GAME_VERSION));
    const composter = level => Block.fromProperties('composter', { level }, 0);
    assert.deepEqual(javaEdition.composterOf(composter(0)), { level: 0, ready: false });
    assert.deepEqual(javaEdition.composterOf(composter(7)), { level: 7, ready: false });
    assert.deepEqual(javaEdition.composterOf(composter(8)), { level: 8, ready: true });
    assert.equal(javaEdition.composterOf({ name: 'composter' }), null, 'remembered without its state: the level is not known');
    assert.equal(javaEdition.composterOf(Block.fromProperties('water_cauldron', { level: 3 }, 0)), null);
    assert.equal(javaEdition.composterOf(null), null);
});

test('what can be eaten is the game data\'s own food table, without the buckets with a fish in them', () => {
    const registry = minecraftData('1.21.11'), foods = javaEdition.foodsOf(registry);
    assert.ok(registry.foodsByName.salmon_bucket, 'the game data has them there');
    assert.deepEqual(Object.keys(registry.foodsByName).filter(name => !foods[name]).sort(), [...NO_FOOD].sort());
    assert.equal(foods.salmon, registry.foodsByName.salmon);
    assert.equal(javaEdition.foodsOf(registry), foods, 'worked out once');
    assert.deepEqual(javaEdition.foodsOf({}), {});
});

test('Java smelts in all three furnace blocks: they open the same window', () => {
    assert.deepEqual(javaEdition.usableFurnaceKinds(), ['furnace', 'blast_furnace', 'smoker']);
});

test('Java reads what a mob shows by the name of its entry: shorn, angered, its health and a piglin\'s age', () => {
    const registry = minecraftData(GAME_VERSION);
    const entry = (kind, name) => registry.entitiesByName[kind].metadataKeys.indexOf(name);
    const wool = entry('sheep', 'wool');
    assert.ok(wool > 0, 'the game data names the wool entry');
    assert.equal(javaEdition.isShorn(registry, { name: 'sheep', metadata: { [wool]: 0x10 | 14 } }), true, 'a red sheep, shorn');
    assert.equal(javaEdition.isShorn(registry, { name: 'sheep', metadata: { [wool]: 14 } }), false, 'a red sheep with its wool');
    assert.equal(javaEdition.isShorn(registry, { name: 'cow', metadata: { [wool]: 0x10 } }), false, 'only a sheep is shorn');
    const look = entity => javaEdition.woolOf(registry, entity);
    assert.equal(look({ name: 'sheep', metadata: { [wool]: 14 } }), 'red');
    assert.equal(look({ name: 'sheep', metadata: { [wool]: 8 } }), 'light_gray');
    assert.equal(look({ name: 'sheep', metadata: [] }), 'white', 'the one color the server sends nothing for');
    assert.equal(look({ name: 'sheep', metadata: { [wool]: 0x10 | 14 } }), 'shorn');
    assert.equal(look({ name: 'cow', metadata: { [wool]: 14 } }), null);
    assert.equal(javaEdition.woolOf({}, { name: 'sheep', metadata: [] }), null, 'game data that doesn\'t name the entry');

    const flags = entry('enderman', 'mob_flags'), creepy = entry('enderman', 'creepy');
    assert.equal(javaEdition.isAngered(registry, { name: 'enderman', metadata: { [creepy]: true } }), true, 'an enderman screaming');
    assert.equal(javaEdition.isAngered(registry, { name: 'zombified_piglin', metadata: { [entry('zombified_piglin', 'mob_flags')]: 0x04 } }), true, 'running at its target');
    assert.equal(javaEdition.isAngered(registry, { name: 'enderman', metadata: { [flags]: 0 } }), false, 'calm');

    const health = entry('cow', 'health');
    assert.equal(javaEdition.healthOf(registry, { name: 'cow', metadata: { [health]: 7 } }), 7);
    assert.equal(javaEdition.healthOf(registry, { name: 'cow', metadata: {} }), null, 'none sent');

    // A piglin keeps its age an entry past where the animals do; by name it is found there.
    const baby = entry('piglin', 'baby');
    assert.notEqual(baby, 16);
    assert.equal(javaEdition.isBaby({ name: 'piglin', metadata: { [baby]: true } }, registry), true);
    assert.equal(javaEdition.isBaby({ name: 'piglin', metadata: { 16: true } }, registry), false, 'its entry 16 is something else');
});

test('Java reads a drowned drawing back its trident as about to loose a shot', () => {
    const registry = minecraftData(GAME_VERSION);
    const hand = registry.entitiesByName.drowned.metadataKeys.indexOf('living_entity_flags');
    assert.equal(javaEdition.isDrawing(registry, { name: 'drowned', metadata: { [hand]: 0x01 } }), true);
    assert.equal(javaEdition.isDrawing(registry, { name: 'drowned', metadata: { [hand]: 0 } }), false);
});

test('Java tells how far water and lava have run by their level', () => {
    const registry = registryFactory(GAME_VERSION);
    const Block = blockFactory(registry);
    const liquid = (name, level) => Block.fromStateId(registry.blocksByName[name].minStateId + level, 0);
    assert.equal(javaEdition.liquidLevel(liquid('water', 0)), 0, 'a spring');
    assert.equal(javaEdition.liquidLevel(liquid('water', 3)), 3, 'spreading');
    assert.equal(javaEdition.liquidLevel(liquid('lava', 0)), 0);
    assert.equal(javaEdition.liquidLevel(Block.fromStateId(registry.blocksByName.stone.minStateId, 0)), null, 'not a liquid');
});

test('Java reads how frozen the bot is from its own entity: none, part way, frozen through', () => {
    const registry = minecraftData(GAME_VERSION);
    const key = registry.entitiesByName.player.metadataKeys.indexOf('ticks_frozen');
    const bot = { registry, entity: { metadata: {} } };
    const frost = javaEdition.frostOf(bot);
    assert.equal(frost.read(), 0, 'nothing sent: not freezing');
    bot.entity.metadata[key] = 70;
    assert.equal(frost.read(), 0.5);
    bot.entity.metadata[key] = 140;
    assert.equal(frost.read(), 1);
    bot.entity.metadata[key] = 300;
    assert.equal(frost.read(), 1, 'never more than frozen through');
    // Game data from before powder snow names no such entry.
    assert.equal(javaEdition.frostOf({ registry: { entitiesByName: { player: { metadataKeys: ['shared_flags', 'air_supply'] } } }, entity: { metadata: { 7: 140 } } }).read(), 0);
});

test('Java reads the bot\'s own air from its own entity, and fills it again', () => {
    const registry = minecraftData(GAME_VERSION);
    const key = registry.entitiesByName.player.metadataKeys.indexOf('air_supply');
    const bot = { registry, entity: { metadata: { [key]: 150 } } };
    const air = javaEdition.airOf(bot);
    assert.equal(air.read(), 10);
    bot.entity.metadata[key] = 0;
    assert.equal(air.read(), 0);
    air.refill();
    assert.equal(air.read(), 20);
    assert.equal(javaEdition.airOf({ registry, entity: { metadata: {} } }).read(), 20, 'nothing sent: full');
});

test('Java\'s recipes that take an item come from its game data, with what else goes in', () => {
    const bot = { registry: registryFactory(GAME_VERSION) };
    const taking = javaEdition.recipesTaking(bot, 'coal');
    assert.deepEqual(taking.find(recipe => recipe.makes === 'torch'), { makes: 'torch', count: 4, needs: 1, others: [{ name: 'stick', count: 1 }] });
    assert.deepEqual(taking.find(recipe => recipe.makes === 'coal_block'), { makes: 'coal_block', count: 1, needs: 9, others: [] });
    assert.ok(javaEdition.recipesTaking(bot, 'birch_planks').some(recipe => recipe.makes === 'crafting_table' && recipe.needs === 4), 'every kind of plank');
    assert.deepEqual(javaEdition.recipesTaking(bot, 'no_such_item'), []);
    assert.deepEqual(javaEdition.recipesTaking({ registry: {} }, 'coal'), []);
});
