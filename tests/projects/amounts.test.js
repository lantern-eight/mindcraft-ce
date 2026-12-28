// SPDX-License-Identifier: CC0-1.0
// Which parts of a project are an amount of an item, told from the words models write.
import test from 'node:test';
import assert from 'node:assert/strict';
import minecraftData from 'minecraft-data';
import { withAmount } from '../../src/agent/projects/amounts.js';

const JAVA = minecraftData('1.21.11').itemsByName, BEDROCK = minecraftData('bedrock_1.26.51').itemsByName;
const read = (what, more = {}, items = JAVA) => { const { item, count, unclear } = withAmount({ what, ...more }, items); return unclear ? 'unclear' : item ? `${count} ${item}` : 'as it is'; };

test('an item and a count in the words are filled in', () => {
    for (const [what, as] of [
        ['gather 9 white wool', '9 white_wool'],
        ['mine cobblestone for the tower walls (about 200 blocks, hollow tower)', '200 cobblestone'],
        ['chop about 16 oak logs from the trees', '16 oak_log'],
        ['get twelve torches', '12 torch'],
        ['craft a stone pickaxe', '1 stone_pickaxe'],
        ['mine cobblestone, 64 in all', '64 cobblestone'],
        ['cook 20 beef', '20 cooked_beef'],
        ['smelt 12 raw iron', '12 iron_ingot'],
    ]) assert.equal(read(what), as, what);
});

test('one that gets or makes something and doesn\'t say how much is asked for what is missing', () => {
    for (const what of ['mine cobblestone for the tower floors and spare blocks', 'gather wood and craft a wooden pickaxe, then a stone pickaxe', 'make a wooden pickaxe and stone pickaxe (gather wood first)',
        'gather wool', 'get some oak planks', 'craft the beds', 'go and gather cobblestone for a 5 by 5 tower, 12 high', 'gather 9 wool', 'make 2 stacks of torches'])
        assert.equal(read(what), 'unclear', what);
    assert.match(withAmount({ what: 'mine cobblestone for the floors' }, JAVA).unclear, /"item": "cobblestone", "count": how many/);
    assert.match(withAmount({ what: 'gather 9 wool' }, JAVA).unclear, /"item": "white_wool"/);
    assert.match(withAmount({ what: 'gather wood and craft a stone pickaxe' }, JAVA).unclear, /_log".*each thing is a part of its own/);
});

test('what is no amount of anything stays as it is', () => {
    for (const what of ['build the roof', 'build the 5x5 walls, 12 high, next to the trees', 'build the tower: 5 by 5 walls, 12 high', 'clear and level the 5 by 5 spot next to the trees', 'dig the cellar', 'light the yard',
        'find a village', 'get the sheep into the pen', 'take the beds to the house', 'get the beds to the house', 'make room for the beds', 'make a cobblestone wall around the yard', 'make a path to the mine', 'cook a stock of food',
        'mine down to where the diamonds are', 'dye them red', 'dig the well and collect the stone', 'harvest the wheat field', 'make a farm', 'get ready for the night'])
        assert.equal(read(what), 'as it is', what);
});

test('a given item keeps its count, gets it from the words, or is asked for it', () => {
    assert.equal(read('gather wool', { item: 'white_wool', count: 9 }), '9 white_wool');
    assert.equal(read('gather 24 cobblestone', { item: 'cobblestone' }), '24 cobblestone');
    assert.equal(read('mine cobblestone, second half', { item: 'cobblestone' }), 'unclear');
    assert.equal(read('craft the pickaxe', { item: 'stone_pickaxe' }), '1 stone_pickaxe');
    assert.equal(read('chop wood', { item: 'minecraft:Oak Logs', count: 5 }), '5 oak_log');
    assert.match(withAmount({ what: 'chop wood', item: 'wood', count: 5 }, JAVA).unclear, /no item "wood".*such as \w+_log/);
    assert.match(withAmount({ what: 'get it', item: 'thingummy', count: 5 }, JAVA).unclear, /no item "thingummy".*leave it out/);
});

test('every item of the game is taken by its own name', () => {
    for (const items of [JAVA, BEDROCK]) for (const name of Object.keys(items).filter(each => /^[a-z_]+$/.test(each) && !['wool', 'log', 'planks', 'wood', 'leaves', 'sapling', 'carpet', 'fence'].includes(each)))
        assert.equal(read('x', { item: name, count: 2 }, items), `2 ${name}`);
    assert.equal(read('gather 20 bricks'), '20 bricks');
});

test('names are the edition\'s own, for the bags are counted by them', () => {
    assert.equal(read('craft the beds', { item: 'white_bed', count: 3 }), '3 white_bed');
    assert.equal(read('craft the beds', { item: 'white_bed', count: 3 }, BEDROCK), '3 bed');
    assert.equal(read('gather wool', { item: 'white_wool', count: 9 }, BEDROCK), '9 white_wool');
    assert.equal(read('gather 9 wool', {}, BEDROCK), 'unclear', 'an old name nobody holds one of');
    assert.equal(read('make 3 beds', {}, BEDROCK), '3 bed');
    assert.equal(read('gather wool', {}, null), 'as it is', 'with no items to go by');
});
