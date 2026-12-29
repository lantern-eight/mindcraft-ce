// SPDX-License-Identifier: CC0-1.0
// Which names of the game's item data an item in a bag can have, on both editions.
//
// Bedrock's data marks none of the names it only keeps for itself, so the fork lists them. Here the list is held against
// each version's data: a name that is not on it is known to be a real item, by Java's data, by the block it is put down
// as, or by the names below, which were looked at one by one. A version that brings another name fails until somebody
// has said which of the two it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import minecraftData from 'minecraft-data';
import { javaEdition } from '../../src/agent/edition/java.js';
import { bedrockEdition } from '../../src/agent/bedrock/edition.js';
import { isHeldName, NOBODY_HOLDS } from '../../src/agent/bedrock/item_names.js';

const JAVA = minecraftData('26.4');
const VERSIONS = minecraftData.versions.bedrock.map(({ minecraftVersion }) => minecraftVersion).filter(version => /^1\.26\./.test(version) && minecraftData(`bedrock_${version}`));

// Items only Bedrock has, or calls so. After the first two lines: what its creative list or its education features give.
const BEDROCKS_OWN = new Set(['bed', 'wooden_door', 'frame', 'glow_frame', 'empty_map', 'netherbrick', 'banner', 'lodestone_compass', 'zombie_pigman_spawn_egg',
    'npc_spawn_egg', 'agent_spawn_egg',
    'board', 'photo_item', 'portfolio', 'camera', 'compound', 'ice_bomb', 'bleach', 'rapid_fertilizer', 'balloon', 'medicine', 'sparkler', 'glow_stick',
    'lab_table', 'element_constructor', 'material_reducer', 'compound_creator', 'underwater_tnt', 'underwater_torch', 'chemical_heat', 'chalkboard', 'allow', 'deny', 'border_block',
    'colored_torch_red', 'colored_torch_blue', 'colored_torch_green', 'colored_torch_purple', 'hard_glass', 'hard_glass_pane',
    'disc_press']); // in the data of 1.26.60 alone
const EDUCATION = /^element_\d+$|^light_block_\d+$|^hard_\w+_stained_glass(?:_pane)?$/;

test('every item of Java is one, and air is not', () => {
    const names = javaEdition.itemNames(JAVA);
    assert.equal(names.length, Object.keys(JAVA.itemsByName).length - 1);
    assert.ok(names.includes('white_wool') && !names.includes('air'));
    assert.deepEqual([javaEdition.itemNames(undefined), bedrockEdition.itemNames({})], [[], []]);
});

test('every name of Bedrock\'s data is known for an item or for none', () => {
    assert.ok(VERSIONS.includes('1.26.70'));
    for (const version of VERSIONS) {
        const items = Object.values(minecraftData(`bedrock_${version}`).itemsByName);
        const known = ({ name, blockStateId }) => blockStateId !== undefined || JAVA.itemsByName[name] || BEDROCKS_OWN.has(name) || EDUCATION.test(name);
        assert.deepEqual(items.filter(item => isHeldName(item.name) && !known(item)).map(({ name }) => name), [], `${version}: neither listed in src/agent/bedrock/item_names.js nor known to be real`);
        // What is put down as a block, or looks like a listed name, stays an item.
        assert.deepEqual(items.filter(({ name, blockStateId }) => !isHeldName(name) && (blockStateId !== undefined || BEDROCKS_OWN.has(name))).map(({ name }) => name), [], version);
        assert.deepEqual(items.map(({ name }) => name).filter(name => JAVA.itemsByName[name] && !isHeldName(name)).sort(), ['air', 'shulker_box', 'stonecutter'], `${version}: of Java's names only these are another item's on Bedrock`);
        const names = new Set(bedrockEdition.itemNames(minecraftData(`bedrock_${version}`)));
        for (const today of ['undyed_shulker_box', 'stonecutter_block', 'carrot', 'potato', 'redstone', 'cocoa_beans', 'oak_sign', 'cut_copper_slab', 'water_bucket', 'oak_hanging_sign', 'oak_slab', 'coal', 'white_carpet', 'oak_fence', 'sweet_berries']) assert.ok(names.has(today), `${version} ${today}`);
    }
});

test('every listed name is in the data, so that none is misspelled', () => {
    const { itemsByName } = minecraftData('bedrock_1.26.70');
    assert.deepEqual([...NOBODY_HOLDS].filter(name => !itemsByName[name]), []);
    for (const name of ['spruce_wall_sign', 'oak_double_slab', 'red_candle_cake', 'item.bed']) assert.ok(itemsByName[name] && !isHeldName(name), name);
});
