// SPDX-License-Identifier: CC0-1.0
// A bed takes two cells: its foot goes where it is placed, and its head in the next cell, the way the bot looks as it
// places it. So placeBlock looks for a way with room for the head, stands at the foot's end of it, and says where both
// halves are. With no such way it places nothing and says what is in the way.
import test from 'node:test';
import assert from 'node:assert/strict';
import minecraftData from 'minecraft-data';
import { Vec3 } from 'vec3';
import { placeBlock } from '../src/agent/library/skills.js';
import { bestWays, givesWay, waysToLie } from '../src/agent/library/bed_room.js';
import { WORLD_QUERIES } from '../src/agent/library/world_queries.js';
import { answer } from './helpers/slots.js';
import { pathfinderBot } from './helpers/pathfinder_bot.js';

const WAYS = { south: [0, 1], west: [-1, 0], north: [0, -1], east: [1, 0] };
const FOOT = new Vec3(0, 70, 0);

// A bot on a stone plain at y 70 with a bed in its bag and `walls` standing on it, as [x, z], and a server that puts the
// bed down as the game does: with its head the way the bot looks, and not at all where the head has no room.
function botWithBed(t, { walls = [], at = new Vec3(2.5, 70, 0.5) }) {
    const bot = pathfinderBot({
        blocks: (x, y, z) => (y <= 69 || (y <= 71 && walls.some(([wx, wz]) => wx === x && wz === z)) ? 'stone' : 'air'),
        position: at, items: [{ name: 'white_bed', count: 1 }],
    });
    const placed = [];
    const place = (block, face) => {
        const quarter = ((Math.round(-bot.entity.yaw / (Math.PI / 2)) % 4) + 4) % 4, facing = ['north', 'east', 'south', 'west'][quarter];
        const foot = block.position.plus(face), head = foot.offset(WAYS[facing][0], 0, WAYS[facing][1]);
        if (bot.blockAt(head).name !== 'air') return Promise.reject(new Error('the server said no'));
        placed.push({ foot, head });
        for (const [half, part] of [[foot, 'foot'], [head, 'head']]) {
            const bed = bot.registry.blocksByName.white_bed;
            const id = Array.from({ length: bed.maxStateId - bed.minStateId + 1 }, (_, i) => bed.minStateId + i).find(state => {
                const props = bot.stateProps(state);
                return props.facing === facing && props.part === part && props.occupied === false;
            });
            bot.world.setBlockStateId(half, id);
        }
        return Promise.resolve();
    };
    const Block = bot.blockAt(FOOT).constructor;
    Object.assign(bot, {
        output: '', modes: { isOn: () => false }, waitForTicks: async () => {}, placeBlock: place, _placeBlockWithOptions: place,
        stateProps: state => Block.fromStateId(state, 0).getProperties(),
    });
    bot.inventory.findInventoryItem = name => bot.inventory.items().find(item => item.name === name) ?? null;
    let running = true;
    t.after(() => { running = false; bot.end(); });
    void (async () => { while (running) { await bot.tick(); await new Promise(resolve => setTimeout(resolve, 1)); } })();
    return { bot, placed };
}
const cells = spots => spots.map(({ foot, head }) => [foot, head].map(({ x, y, z }) => [x, y, z]));

test('a bed goes the way there is room for its head, and the answer says where both halves are', async t => {
    // The bot stands east of the spot, so as it stands the head would go west, into the wall.
    const { bot, placed } = botWithBed(t, { walls: [[-1, 0], [0, 1]] });
    assert.equal(await placeBlock(bot, 'white_bed', 0, 70, 0), true, bot.output);
    assert.equal(placed.length, 1);
    const { foot, head } = placed[0];
    assert.ok(foot.equals(FOOT));
    assert.ok(head.equals(new Vec3(0, 70, -1)) || head.equals(new Vec3(1, 70, 0)), `head at ${head}`);
    assert.ok(bot.output.includes(`Placed white_bed at ${foot}. That is its foot, and its head is at ${head}.`), bot.output);
});

test('with room every way, the head goes away from the bot, without a walk round', async t => {
    const { bot, placed } = botWithBed(t, {});
    assert.equal(await placeBlock(bot, 'white_bed', 0, 70, 0), true, bot.output);
    assert.deepEqual(cells(placed), [[[0, 70, 0], [-1, 70, 0]]]);
    assert.ok(bot.entity.position.distanceTo(new Vec3(2.5, 70, 0.5)) < 0.5, `it stayed where it was: ${bot.entity.position}`);
});

test('asked for facing a way with no room for the head, it places nothing and says what is there', async t => {
    const { bot, placed } = botWithBed(t, { walls: [[-1, 0]] });
    assert.equal(await placeBlock(bot, 'white_bed', 0, 70, 0, 'bottom', false, { facing: 'west' }), false);
    assert.match(bot.output, /Cannot place white_bed at \(0, 70, 0\): a bed takes two cells, and there is no room for its head\. In the way: stone at \(-1, 70, 0\)\./);
    assert.deepEqual(placed, []);
});

test('with no room any way it places nothing', async t => {
    const { bot, placed } = botWithBed(t, { walls: [[-1, 0], [0, 1], [0, -1], [1, 0]], at: new Vec3(3.5, 70, 0.5) });
    // From the top of a wall it sees the spot.
    bot.entity.position.y = 72; bot.entity.position.x = 1.5;
    assert.equal(await placeBlock(bot, 'white_bed', 0, 70, 0), false);
    assert.match(bot.output, /no room for its head/);
    assert.equal(bot.output.match(/stone at/g).length, 4);
    assert.deepEqual(placed, []);
});

test('with the spot in view and the ground under it not, it looks down before it says there is nothing to build off', async t => {
    const { bot, placed } = botWithBed(t, {});
    const { lookAt } = bot;
    let looked = false;
    bot.lookAt = (...args) => { looked = true; return lookAt(...args); };
    answer(bot, WORLD_QUERIES, { blockAt: (_bot, cell) => (looked || cell.y > 69 ? bot.blockAt(new Vec3(cell.x, cell.y, cell.z)) : null) });
    assert.equal(await placeBlock(bot, 'white_bed', 0, 70, 0), true, bot.output);
    assert.equal(placed.length, 1);
});

test('the way chosen can be slept in, has ground under the head, and is the one the bot stands right for', () => {
    const named = { '1,70,0': 'leaf_litter', '0,70,1': 'oak_planks', '0,70,-1': 'poppy', '-1,70,0': 'air' };
    const blockAt = ({ x, y, z }) => {
        const name = named[`${x},${y},${z}`] ?? (y < 70 && x < 1 ? 'stone' : 'air');
        return { name, boundingBox: ['stone', 'oak_planks'].includes(name) ? 'block' : 'empty' };
    };
    const ways = waysToLie(FOOT, blockAt);
    assert.deepEqual(Object.fromEntries(ways.map(({ facing, inTheWay }) => [facing, inTheWay])), { south: 'oak_planks', north: 'poppy', east: null, west: null });
    assert.deepEqual(bestWays(ways, FOOT, new Vec3(-2.5, 70, 0.5)).map(({ facing }) => facing), ['west', 'east'], 'nothing stands under the head to the east');
    named['0,69,0'] = 'stone'; named['1,69,0'] = 'stone';
    assert.deepEqual(bestWays(waysToLie(FOOT, blockAt), FOOT, new Vec3(-2.5, 70, 0.5)).map(({ facing }) => facing), ['east', 'west']);
    named['1,71,0'] = 'stone';
    const low = waysToLie(FOOT, blockAt);
    assert.equal(low.find(({ facing }) => facing === 'east').sleeps, false, 'a block right over the head');
    assert.deepEqual(bestWays(low, FOOT, new Vec3(-2.5, 70, 0.5)).map(({ facing }) => facing), ['west', 'east']);
    named['1,71,0'] = 'air';
    const dark = waysToLie(FOOT, cell => (cell.x === 1 && cell.y === 70 ? null : blockAt(cell)));
    assert.deepEqual(bestWays(dark, FOOT, new Vec3(-2.5, 70, 0.5)).map(({ facing }) => facing), ['west', 'east'], 'a cell it has not seen comes last, and is tried');
});

test('a bed takes the place of what the game lets one take, and of nothing else', () => {
    const { blocksByName } = minecraftData('1.21.11');
    const gives = Object.keys(blocksByName).filter(givesWay);
    // The game's tag `replaceable`, less lava, fire and what no world has lying about.
    assert.deepEqual(gives.sort(), ['air', 'bubble_column', 'bush', 'cave_air', 'crimson_roots', 'dead_bush', 'fern', 'glow_lichen', 'hanging_roots', 'large_fern', 'leaf_litter',
        'nether_sprouts', 'resin_clump', 'seagrass', 'short_dry_grass', 'short_grass', 'snow', 'tall_dry_grass', 'tall_grass', 'tall_seagrass', 'vine', 'void_air', 'warped_roots', 'water']);
});
