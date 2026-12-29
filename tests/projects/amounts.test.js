// SPDX-License-Identifier: CC0-1.0
// What a part of a project lacks to be counted. Nothing is read out of its words, and nothing is changed but how a name is spelled.
import test from 'node:test';
import assert from 'node:assert/strict';
import minecraftData from 'minecraft-data';
import { javaEdition } from '../../src/agent/edition/java.js';
import { bedrockEdition } from '../../src/agent/bedrock/edition.js';
import { readAmount } from '../../src/agent/projects/amounts.js';

const JAVA = javaEdition.itemNames(minecraftData('1.21.11')), BEDROCK = bedrockEdition.itemNames(minecraftData('bedrock_1.26.70'));
const lacks = (part, items = JAVA) => readAmount(part, items).lacks;

test('a part that gets or makes something is asked about, and never filled in', () => {
    for (const what of ['make a floor of oak planks', 'make a bridge of 20 cobblestone', 'get a stack of cobblestone', 'gather 9 white wool', 'Craft 3 beds', 'go and mine cobblestone (about 200 blocks)', 'get dirt out of the doorway']) {
        const { part, lacks: why } = readAmount({ what }, JAVA);
        assert.match(why, /has no item and no count$/, what);
        assert.deepEqual(part, { what });
    }
});

test('one that does something else is not', () => {
    for (const what of ['build the roof', 'build the walls of 200 cobblestone', 'dig the cellar', 'light the yard', 'find a village', 'clear and level the ground', 'getaway tunnel']) assert.equal(lacks({ what }), null, what);
});

test('an item goes with a count, whatever the part says', () => {
    assert.equal(lacks({ what: 'gather wool', item: 'white_wool', count: 9 }), null);
    assert.match(lacks({ what: 'gather 24 cobblestone', item: 'cobblestone' }), /has no count$/);
    assert.match(lacks({ what: 'torches', count: 12 }), /has no item$/);
});

test('an item\'s name is the game\'s own, tidied and never swapped for another', () => {
    assert.deepEqual(readAmount({ what: 'chop wood', item: 'minecraft:Oak Log', count: 5, place: 'the hill' }, JAVA), { part: { what: 'chop wood', item: 'oak_log', count: 5, place: 'the hill' }, lacks: null });
    assert.match(lacks({ what: 'craft beds', item: 'white_bed', count: 3 }, BEDROCK), /names "white_bed", which is no item of this game \(there is .*\bbed\b/);
    assert.equal(lacks({ what: 'craft beds', item: 'white_bed', count: 3 }), null);
    assert.match(lacks({ what: 'get some', item: 'thingummy', count: 3 }), /no item of this game$/);
    assert.equal(readAmount({ what: 'x', item: 'anything', count: 2 }, undefined).lacks, null);
});

test('an old name Bedrock still lists is asked about, with the names of today', () => {
    for (const [old, today] of [['wool', /_wool\b/], ['log', /_log\b/], ['log2', /_log\b/], ['planks', /_planks\b/], ['stonebrick', /\bstone_bricks\b/], ['boat', /_boat\b/], ['carrots', /\bcarrot\b/], ['minecraft:Wool', /_wool\b/]]) {
        const why = lacks({ what: 'gather some', item: old, count: 9 }, BEDROCK);
        assert.match(why, /is no item of this game \(there is /, old);
        assert.match(why.split('there is')[1], today, old);
    }
    for (const item of ['white_wool', 'oak_log', 'bed', 'banner', 'wooden_door', 'frame', 'carrot']) assert.equal(lacks({ what: 'gather some', item, count: 9 }, BEDROCK), null, item);
});
