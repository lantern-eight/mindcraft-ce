// SPDX-License-Identifier: CC0-1.0
// A Bedrock block's state under the names a builder uses (src/agent/bedrock/builder_props.js), and the two
// questions the building tools ask the edition seam with it: a block's properties, and the values one may take.
import test from 'node:test';
import assert from 'node:assert/strict';
import registryFactory from 'prismarine-registry';
import mcData from 'minecraft-data';
import { javaProp, javaProps } from '../../src/agent/bedrock/builder_props.js';
import { blocksInJava, parseState } from '../../src/agent/bedrock/names.js';
import { bedrockEdition } from '../../src/agent/bedrock/edition.js';
import { javaEdition } from '../../src/agent/edition/java.js';
import { Vec3 } from 'vec3';
import { needsBedrockLibraries } from '../helpers/bedrock_libraries.js';
import { GAME_VERSION, BEDROCK_VERSION } from '../helpers/game_version.js';

test('a stair, a door, a slab and a log read as Java names them', () => {
    assert.deepEqual(javaProps('oak_stairs', { weirdo_direction: 3, upside_down_bit: 0, 'minecraft:corner': 'none' }),
        { facing: 'north', half: 'bottom', 'minecraft:corner': 'none' });
    assert.deepEqual(javaProps('oak_stairs', { weirdo_direction: 0, upside_down_bit: true }), { facing: 'east', half: 'top' });
    assert.deepEqual(javaProps('oak_slab', { 'minecraft:vertical_half': 'top' }), { type: 'top' });
    assert.deepEqual(javaProps('oak_log', { pillar_axis: 'x' }), { axis: 'x' });
    assert.deepEqual(javaProps('furnace', { 'minecraft:cardinal_direction': 'west' }), { facing: 'west' });
    assert.deepEqual(javaProps('barrel', { facing_direction: 1, open_bit: 0 }), { facing: 'up', open: 'false' });
    assert.deepEqual(javaProps('wooden_door', { upper_block_bit: 1, open_bit: 1, door_hinge_bit: 0, 'minecraft:cardinal_direction': 'east' }),
        { half: 'upper', open: 'true', hinge: 'left', facing: 'north' }, 'a door is turned otherwise than a furnace');
});

test('what has no Java name here, or a value the table does not know, stays as Bedrock has it', () => {
    assert.deepEqual(javaProp('wheat', 'growth', 5), ['growth', '5']);
    assert.deepEqual(javaProp('oak_stairs', 'weirdo_direction', 9), ['weirdo_direction', '9']);
    assert.deepEqual(javaProps('stone', undefined), {});
});

test('on Java the seam hands the block\'s own properties on, and lists a property\'s values from the game data', () => {
    const registry = mcData(GAME_VERSION);
    assert.deepEqual(javaEdition.builderProps({ getProperties: () => ({ facing: 'north', half: 'top' }) }), { facing: 'north', half: 'top' });
    assert.deepEqual(javaEdition.builderProps({ name: 'stone' }), {});
    assert.deepEqual(javaEdition.builderValues(registry, 'oak_stairs', 'facing'), ['north', 'south', 'west', 'east']);
    assert.deepEqual(javaEdition.builderValues(registry, 'oak_stairs', 'waterlogged'), ['true', 'false']);
    assert.equal(javaEdition.builderValues(registry, 'oak_stairs', 'colour'), null);
    assert.equal(javaEdition.builderValues(registry, 'stone', 'facing'), null);
});

test('on Bedrock a stair may be asked to face any of the four ways, top or bottom, in Java\'s words', { skip: needsBedrockLibraries }, () => {
    // Game data as a bot has it once the server has said hello, with state numbers as hashes.
    const registry = registryFactory(`bedrock_${BEDROCK_VERSION}`);
    registry.handleStartGame({ block_network_ids_are_hashes: true, itemstates: registry.itemsArray.map(item => ({ name: `minecraft:${item.name}`, runtime_id: item.id, component_based: false })) });
    assert.deepEqual(bedrockEdition.builderValues(registry, 'oak_stairs', 'facing').sort(), ['east', 'north', 'south', 'west']);
    assert.deepEqual(bedrockEdition.builderValues(registry, 'oak_stairs', 'half').sort(), ['bottom', 'top']);
    assert.equal(bedrockEdition.builderValues(registry, 'oak_stairs', 'weirdo_direction'), null, 'not under Bedrock\'s name');
    assert.equal(bedrockEdition.builderValues(registry, 'stone', 'facing'), null);
    const north = { name: 'oak_stairs', getProperties: () => ({ weirdo_direction: 3, upside_down_bit: 0, 'minecraft:corner': 'none' }) };
    assert.deepEqual(bedrockEdition.builderProps(north), { facing: 'north', half: 'bottom', 'minecraft:corner': 'none' });
});

test('on Bedrock placeBlock takes a stair already facing the way asked, in Java\'s words, as in place', async () => {
    const { placeBlock } = await import('../../src/agent/library/skills.js');
    const dest = new Vec3(1, 64, 2);
    const stair = { name: 'oak_stairs', position: dest, getProperties: () => ({ weirdo_direction: 0, upside_down_bit: 0, 'minecraft:corner': 'none' }) };
    const bot = {
        output: '', registry: { version: { type: 'bedrock' } }, modes: { isOn: () => false }, game: { gameMode: 'survival' },
        entity: { position: dest.offset(2.5, 0, 0.5) },
        blockAt: position => position.equals(dest) ? stair : { name: 'stone', position, getProperties: () => ({}) },
        inventory: { findInventoryItem: () => null },
    };
    assert.equal(await placeBlock(bot, 'oak_stairs', dest.x, dest.y, dest.z, 'bottom', false, { facing: 'east', half: 'bottom' }), true);
    assert.match(bot.output, /already in place/);
});

test('every block\'s facing is the one the game data\'s table has for it', () => {
    // Left out: what Java has no facing for, and a button on a floor or a ceiling, whose side Java keeps apart.
    const wrong = new Set();
    let checked = 0;
    for (const [bedrockText, javaText] of Object.entries(blocksInJava(BEDROCK_VERSION))) {
        const bedrock = parseState(bedrockText), { facing } = parseState(javaText).props, read = javaProps(bedrock.name, bedrock.props).facing;
        if (!facing || !read || (bedrock.name.endsWith('_button') && /up|down/.test(read))) continue;
        checked++;
        if (read !== facing) wrong.add(`${bedrockText} is ${facing}, read as ${read}`);
    }
    assert.deepEqual([...wrong].slice(0, 10), []);
    assert.ok(checked > 1000, `${checked} states`);
});

test('a Bedrock bed has a facing and a part in Java\'s words, and its other half is found from them', async () => {
    const { otherHalf } = await import('../../src/agent/commands/tools/stateful_place_block.js');
    assert.deepEqual(javaProps('bed', { direction: 3, head_piece_bit: 0, occupied_bit: 0 }), { facing: 'east', part: 'foot', occupied_bit: '0' });
    assert.deepEqual(['south', 'west', 'north'].map((_, i) => javaProp('bed', 'direction', i)[1]), ['south', 'west', 'north']);
    const foot = otherHalf('bed', { facing: 'east', part: 'foot' }, 0, 64, 0);
    assert.deepEqual([foot.pos.x, foot.pos.y, foot.pos.z, foot.states.part], [1, 64, 0, 'head']);
});

test('on Bedrock a bed may be asked to face any of the four ways', { skip: needsBedrockLibraries }, () => {
    const registry = registryFactory(`bedrock_${BEDROCK_VERSION}`);
    registry.handleStartGame({ block_network_ids_are_hashes: true, itemstates: registry.itemsArray.map(item => ({ name: `minecraft:${item.name}`, runtime_id: item.id, component_based: false })) });
    assert.deepEqual(bedrockEdition.builderValues(registry, 'bed', 'facing').sort(), ['east', 'north', 'south', 'west']);
});

test('a command names a block\'s states as each game writes them', { skip: needsBedrockLibraries }, () => {
    const registry = registryFactory(`bedrock_${BEDROCK_VERSION}`);
    registry.handleStartGame({ block_network_ids_are_hashes: true, itemstates: registry.itemsArray.map(item => ({ name: `minecraft:${item.name}`, runtime_id: item.id, component_based: false })) });
    const written = (name, states) => bedrockEdition.blockInCommand(registry, name, states);
    assert.equal(written('oak_stairs', { facing: 'north', half: 'top' }), 'oak_stairs ["upside_down_bit"=true,"weirdo_direction"=3]');
    assert.equal(written('oak_log', { axis: 'x' }), 'oak_log ["pillar_axis"="x"]');
    assert.match(written('wooden_door', { facing: 'north', half: 'upper' }), /^wooden_door \[(?=.*"minecraft:cardinal_direction"="east")(?=.*"upper_block_bit"=true)/);
    assert.match(written('bed', { facing: 'south', part: 'head' }), /^bed \[(?=.*"direction"=0)(?=.*"head_piece_bit"=true)/);
    assert.equal(written('stone', {}), 'stone');
    assert.equal(javaEdition.blockInCommand(null, 'oak_stairs', { facing: 'north', half: 'top' }), 'oak_stairs[facing=north,half=top]');
    assert.equal(javaEdition.blockInCommand(null, 'stone', {}), 'stone');
});
