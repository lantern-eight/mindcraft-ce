// SPDX-License-Identifier: CC0-1.0
// Where the bot remembers what a search came up without: what lies together is one place, the few places worth naming
// come first, and the answer is one sentence. Through world memory's own answer to LAST_SEEN, as a skill asks it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { fixtureWorld, stubBot, NO_BUDGETS } from '../helpers/fixture_world.js';
import { answer } from '../helpers/slots.js';
import { tempDir } from '../helpers/temp_dir.js';
import { initModes } from '../../src/agent/modes.js';
import { CHEST_RULE } from '../../src/agent/library/points.js';
import { youRemember } from '../../src/agent/library/search_look.js';
import { BLOCK_OWNER, CHEST_OWNERS } from '../../src/agent/memory/points.js';
import { withSearchHint } from '../../src/agent/fairplay/commands.js';
import { lastSeenText, recallText } from '../../src/agent/memory/commands.js';
import { storeOf } from '../../src/agent/memory/handle.js';
import { installWorldMemory } from '../../src/agent/memory/install.js';
import { openMemory } from '../../src/agent/memory/store.js';

const HERE = { x: 0.5, y: 64, z: 0.5 };
const MINUTE = 60_000, HOUR = 60 * MINUTE;

/** An empty memory with a clock, and what it says from HERE. */
function remembering() {
    let t = 1_000_000;
    const now = () => t;
    const memory = openMemory({ baseDir: tempDir('leads-'), scope: 'world:leads/overworld', now });
    const see = (name, ...cells) => { for (const [x, y, z] of cells) memory.things.see({ x, y, z }, name); };
    const herd = (kind, count, x, y, z, wool) => memory.things.setHerds(x >> 4, y >> 4, z >> 4, [{ kind, count, x, y, z, wool }]);
    return { memory, see, herd, pass: ms => { t += ms; },
        write: (name, ...cells) => { for (const [x, y, z] of cells) { memory.cells.write(x, y, z, name); memory.cells.markLooked(x >> 4, y >> 4, z >> 4, null); } },
        ask: (what, options) => lastSeenText(memory, HERE, what, { now, ...options }), recall: what => recallText(memory, HERE, what, { now }) };
}

test('one thing remembered far off is told with its place, way and age', () => {
    const { see, ask, pass } = remembering();
    see('iron_ore', [31, 64, -116]);
    pass(2 * HOUR);
    assert.equal(ask({ block: 'iron_ore' }), 'You remember one at 31, 64, -116: 120 blocks north, seen 2 hours ago.');
    assert.equal(ask({ block: 'iron_ore' }, { range: 64 }), 'You remember one at 31, 64, -116: 120 blocks north, seen 2 hours ago.');
    assert.equal(ask({ block: 'iron_ore' }, { range: 128 }), null, 'the search looked there, and passed it over');
    assert.equal(ask({ block: 'gold_ore' }), null);
});

test('a vein is one place, however much of it is in view, and its deepslate form belongs to it', () => {
    const { see, ask, recall, pass } = remembering();
    see('iron_ore', [14, 44, -96], [14, 43, -95], [17, 43, -95]);
    see('deepslate_iron_ore', [14, 41, -95]);
    see('iron_ore', [-14, 102, 70], [-15, 102, 69]);
    see('iron_ore', [40, 64, 0]);
    pass(HOUR);
    see('iron_ore', [14, 43, -95]);      // a part of it seen again
    assert.equal(ask({ block: 'iron_ore' }, { limit: 2 }), 'You remember one at 40, 64, 0: 40 blocks east, seen an hour ago; '
        + '2 at -15, 102, 69: 80 blocks south, seen an hour ago.');
    assert.equal(recall('iron_ore'), 'REMEMBERED iron_ore (nearest first)\n- iron_ore x1 at 40, 64, 0: 40 blocks east, seen an hour ago\n'
        + '- iron_ore x2 at -15, 102, 69: 80 blocks south, seen an hour ago\n- iron_ore x4 at 14, 43, -95: 98 blocks north, seen just now');
});

test('five lines of ore are five places, and the rest is counted', () => {
    const { see, recall } = remembering();
    for (let i = 1; i <= 7; i++) see('coal_ore', [i * 20, 64, 0], [i * 20 + 1, 64, 0]);
    see('iron_ore', [21, 65, 0]);        // beside the first coal
    const lines = recall('coal_ore').split('\n');
    assert.equal(lines.length, 7);
    assert.match(lines[5], /^- coal_ore x2 at 100, 64, 0:/);
    assert.equal(lines[6], '- and 4 more farther away');
    assert.match(recall('ores'), /\n- coal_ore x2 at 20, 64, 0: .*\n- iron_ore x1 at 21, 65, 0: /, 'another ore is another place');
});

test('a large vein is one place, and so is a wood', () => {
    const { see, write, ask, recall } = remembering();
    for (let x = 100; x < 200; x += 2) for (let y = 20; y < 26; y += 2) see('copper_ore', [x, y, x % 3]);
    assert.match(ask({ block: 'copper_ore' }), /^You remember 150 at 100, 24, 1: \d+ blocks east, seen just now\.$/);
    for (let x = 30; x < 60; x += 3) for (let y = 64; y < 69; y++) write('oak_log', [x, y, -30]);
    write('oak_log', [-90, 64, 0]);
    assert.match(ask({ block: 'oak_log' }), /^You remember 50 at 30, 64, -30: 42 blocks north-east, seen just now; one at -90, 64, 0: 90 blocks west, seen just now\.$/);
    for (let x = 0; x < 40; x++) for (let z = 80; z < 120; z++) write('sand', [x, 63, z]);
    assert.match(recall('sand'), /^REMEMBERED sand \(nearest first\)\n- sand x\d+ at 0, 63, 80: 80 blocks south, seen just now\n- and more farther away$/);
});

test('of several names, or of a kind of thing, each place says which it is', () => {
    const { see, ask, pass } = remembering();
    see('red_bed', [70, 64, 0]);
    see('white_bed', [0, 64, 200], [2, 64, 200]);
    pass(3 * MINUTE);
    assert.equal(ask({ thing: 'bed' }), 'You remember red_bed at 70, 64, 0: 70 blocks east, seen 3 minutes ago; 2 white_bed at 0, 64, 200: 200 blocks south, seen 3 minutes ago.');
    assert.equal(ask({ thing: 'bed' }, { first: spot => spot.name === 'white_bed', note: spot => (spot.name === 'red_bed' ? "a villager's" : null), limit: 2 }),
        "You remember 2 white_bed at 0, 64, 200: 200 blocks south, seen 3 minutes ago; red_bed at 70, 64, 0: 70 blocks east, seen 3 minutes ago, a villager's.");
    see('barrel', [0, 64, 50]);
    assert.equal(ask({ block: ['chest', 'barrel'] }), 'You remember barrel at 0, 64, 50: 50 blocks south, seen just now.');
});

test('a flock that was seen just now goes before a nearer one seen an hour ago, and one right here is left out', () => {
    const { herd, ask, pass } = remembering();
    herd('cow', 2, 40, 64, 0);
    pass(58 * MINUTE);
    herd('cow', 3, 0, 64, 80);
    herd('cow', 1, 0, 64, 78);           // the same flock, over the edge of a cube
    herd('cow', 5, 5, 64, 3);
    assert.equal(ask({ mob: 'cow' }), 'You remember 4 at 0, 64, 78: 78 blocks south, seen just now; 2 at 40, 64, 0: 40 blocks east, seen 58 minutes ago.');
    pass(MINUTE * 58);
    assert.match(ask({ mob: 'cow' }), /^You remember 2 at 40, 64, 0: [^;]*; 4 at 0, 64, 78: [^;]*$/, 'of two seen long ago, the nearer one');
    assert.equal(ask({ mob: 'sheep' }), null);
});

test('sheep are told with their colors, and can be asked for by one', () => {
    const { herd, ask, recall } = remembering();
    herd('sheep', 3, 40, 64, 0, { white: 2, gray: 1 });
    herd('sheep', 2, 49, 64, 0, { white: 1, shorn: 1 });     // the same flock, over the edge of a cube
    herd('sheep', 1, 0, 64, 90, { light_gray: 1 });
    herd('sheep', 2, 0, 64, 200);                            // seen before their wool was kept
    assert.equal(ask({ mob: 'sheep' }), 'You remember 5 (3 white, 1 gray, 1 shorn) at 40, 64, 0: 40 blocks east, seen just now; '
        + 'one (light_gray) at 0, 64, 90: 90 blocks south, seen just now; 2 at 0, 64, 200: 200 blocks south, seen just now.');
    assert.equal(ask({ mob: 'white sheep' }), 'You remember 3 at 40, 64, 0: 40 blocks east, seen just now.');
    assert.equal(ask({ mob: 'Light grey sheep' }), 'You remember one at 0, 64, 90: 90 blocks south, seen just now.');
    assert.equal(ask({ mob: 'red sheep' }), null);
    assert.match(recall('sheep'), /^- sheep x3 \(2 white, 1 gray\) near 40, 64, 0: 40 blocks east, seen just now/m);
    assert.match(recall('sheep'), /^- sheep x2 near 0, 64, 200: /m);
    assert.match(recall('gray sheep'), /^ANIMALS YOU REMEMBER\n- sheep x1 \(gray\) near 40, 64, 0: [^\n]*$/);
});

test('ripe crops are told as one field each, without the young ones and without those the bot may not pick', () => {
    const { memory, ask, pass, write } = remembering();
    const field = (crop, count, ripe, [x1, z1], [x2, z2]) => {
        memory.things.setField(x1 >> 4, 4, z1 >> 4, crop, { count, ripe, min: { x: x1, y: 64, z: z1 }, max: { x: x2, y: 64, z: z2 } });
        write(crop, [x1, 64, z1], [x2, 64, z2]);
    };
    field('wheat', 20, 12, [100, 0], [111, 4]);
    field('wheat', 10, 8, [112, 0], [116, 4]);       // the same field, in the next part of the world
    field('carrots', 9, 9, [0, -60], [2, -58]);
    field('potatoes', 9, 0, [0, 30], [2, 32]);
    pass(HOUR);
    assert.equal(ask({ crop: 'wheat' }), 'You remember 20 ripe wheat at 100, 64, 0: 100 blocks east, seen an hour ago.');
    assert.equal(ask({ crop: ['wheat', 'carrots', 'potatoes'] }), 'You remember 9 ripe carrots at 0, 64, -58: 58 blocks north, seen an hour ago; '
        + '20 ripe wheat at 100, 64, 0: 100 blocks east, seen an hour ago.');
    assert.equal(ask({ crop: 'potatoes' }), null, 'nothing there is ripe');
    assert.equal(ask({ crop: 'wheat' }, { range: 128 }), null, 'the search looked there, and passed it over');
    const asked = [];
    const mayPick = plant => { asked.push(plant.name); return plant.name !== 'carrots'; };
    assert.match(ask({ crop: ['wheat', 'carrots'] }, { mayPick }), /^You remember 20 ripe wheat at [^;]*$/);
    assert.deepEqual([...new Set(asked)].sort(), ['carrots', 'wheat'], 'asked of a plant of each field');
    const fieldOwnerOf = ({ min }) => (min.x === 100 ? "Alice's field" : null);
    assert.equal(ask({ thing: 'field' }, { mayPick, fieldOwnerOf, range: 32 }), 'You remember 9 carrots at 0, 64, -58: 58 blocks north, seen an hour ago; '
        + "30 wheat at 100, 64, 0: 100 blocks east, seen an hour ago, Alice's field.", 'a field is told whole, ripe or not, with whose it is');
    assert.match(ask({ thing: 'field' }), /^You remember 9 potatoes at 0, 64, 30: /);
});

test('items are told with the chest they are in, by their whole name, and only for a chest the bot may take from', () => {
    const { memory, see, ask, pass } = remembering();
    see('chest', [20, 64, 0], [40, 64, 0]);
    see('furnace', [60, 64, 0]);
    memory.things.setContents({ x: 20, y: 64, z: 0 }, [{ name: 'sticky_piston', count: 1 }, { name: 'iron_ingot', count: 12 }]);
    memory.things.setContents({ x: 40, y: 64, z: 0 }, [{ name: 'iron_ingot', count: 30 }, { name: 'stick', count: 4 }]);
    memory.things.setContents({ x: 60, y: 64, z: 0 }, [{ name: 'iron_ingot', count: 2 }]);
    pass(10 * MINUTE);
    assert.equal(ask({ item: ['iron_ingot', 'stick'] }, { limit: 2 }), 'You remember 12 iron_ingot in the chest at 20, 64, 0: 20 blocks east, looked into 10 minutes ago; '
        + '30 iron_ingot, 4 stick in the chest at 40, 64, 0: 40 blocks east, looked into 10 minutes ago.');
    assert.match(ask({ item: 'stick' }), /^You remember 4 stick in the chest at 40, 64, 0: [^;]*\.$/);
    const asked = [];
    const mine = ask({ item: 'iron_ingot' }, { mayTake: chest => { asked.push(chest); return chest.position.x === 60; } });
    assert.match(mine, /^You remember 2 iron_ingot in the furnace at 60, 64, 0: [^;]*\.$/);
    assert.equal(asked[0].name, 'chest');
    assert.equal(ask({ item: 'diamond' }), null);
});

test('a skill asks through youRemember, with the rule over chests in force; with memory off or nothing known it adds nothing', () => {
    const w = fixtureWorld({ min: [-8, -4, -8], max: [8, 8, 8] });
    w.fill('stone', [-8, 0, -8], [8, 0, 8]);
    const agentWith = world_memory => {
        const bot = stubBot(w);
        bot._client = new EventEmitter();
        bot.game = { gameMode: 'survival', dimension: 'overworld', minY: -64, height: 384 };
        bot.worldIdentity = 'leads';
        bot.chat = () => {};
        const agent = { name: 'Leads', bot, task: null, openChat: () => {}, prompter: { profile: {}, getInitModes: () => ({}) },
            actions: { runAction: () => Promise.resolve({ success: true, text: 'done', message: 'done' }) } };
        initModes(agent);
        installWorldMemory(agent, { config: { fair_play: 'off', world_memory, host: 'localhost', port: 1 }, memoryDir: tempDir('leads-'), perceptionOptions: { ...NO_BUDGETS } });
        return agent;
    };
    const off = agentWith(false);
    assert.equal(youRemember(off.bot, { mob: 'cow' }), '');

    const agent = agentWith(true), { bot } = agent, { things } = storeOf(agent);
    try {
        assert.equal(youRemember(bot, { thing: 'bed' }), '');
        things.see({ x: 90, y: 1, z: 0 }, 'white_bed');
        const text = `There is no bed near.${youRemember(bot, { thing: 'bed' })}`;
        assert.match(text, /^There is no bed near\. You remember white_bed at 90, 1, 0: \d+ blocks east, seen just now\.$/);
        assert.equal(withSearchHint(`Could not find any bed.${youRemember(bot, { thing: 'bed' })}`, { remembers: true }).includes('Fair play'), false, 'an answer with a place needs no hint to go and look');
        for (const x of [90, 120]) {
            things.see({ x, y: 1, z: 5 }, 'chest');
            things.setContents({ x, y: 1, z: 5 }, [{ name: 'iron_ingot', count: x }]);
        }
        assert.match(youRemember(bot, { item: 'iron_ingot' }), /^ You remember 90 iron_ingot .*; 120 iron_ingot /);
        answer(agent, CHEST_RULE, { refusal: (block, way) => (way === 'take' && block.position.x === 90 ? "It is Alice's." : null) });
        assert.match(youRemember(bot, { item: 'iron_ingot' }), /^ You remember 120 iron_ingot in the chest at 120, 1, 5: [^;]*\.$/);
        answer(agent, CHEST_OWNERS, chest => (chest.name === 'chest' ? (chest.x === 90 ? "Alice's" : 'your own') : null));
        assert.match(youRemember(bot, { block: 'chest' }), /^ You remember one at 90, 1, 5: \d+ blocks east, seen just now, Alice's; one at 120, 1, 5: \d+ blocks east, seen just now, your own\.$/);
        assert.match(youRemember(bot, { thing: 'bed' }), /seen just now\.$/, 'of anything else nothing is said');
        things.setField(1, 0, 1, 'wheat', { count: 9, ripe: 9, min: { x: 20, y: 1, z: 20 }, max: { x: 22, y: 1, z: 22 } });
        assert.match(youRemember(bot, { crop: 'wheat' }), /^ You remember 9 ripe wheat at 20, 1, 20: [^;]*\.$/);
        answer(agent, BLOCK_OWNER, cell => (cell.name === 'wheat' && cell.x === 20 ? { why: 'made' } : null));
        assert.equal(youRemember(bot, { crop: 'wheat' }), '');
    } finally { bot.emit('end'); }
});
