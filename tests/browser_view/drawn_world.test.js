// SPDX-License-Identifier: CC0-1.0
// The bot's world as it is sent to the page (drawn_world.js) and read back there (page/world.js): both ends are
// tested together, on Java and on Bedrock chunks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import registryFactory from 'prismarine-registry';
import chunkFactory from 'prismarine-chunk';
import { editionOf } from '../../src/agent/edition/index.js';
import '../../src/agent/bedrock/edition.js';
import { drawnWorldOf } from '../../src/agent/browser_view/drawn_world.js';
import { World } from '../../src/agent/browser_view/page/world.js';
import { BEDROCK_VERSION, GAME_VERSION } from '../helpers/game_version.js';

const BEDROCK_HEIGHT = { minCY: -4, maxCY: 20 };
const REGISTRIES = {
    java: () => registryFactory(GAME_VERSION),
    bedrock: () => {
        const registry = registryFactory(`bedrock_${BEDROCK_VERSION}`);
        registry.handleStartGame({ block_network_ids_are_hashes: true, itemstates: registry.itemsArray.map(item => ({ name: `minecraft:${item.name}`, runtime_id: item.id, component_based: false })) });
        return registry;
    },
};

/** A bot in a world of one column, at chunk (-1, 2), with the blocks named at the cells given: [x, y, z, name, props]. */
function botWith(edition, blocks, biome = 'desert') {
    const registry = REGISTRIES[edition]();
    const column = new (chunkFactory(registry))(edition === 'java' ? { minY: -64, worldHeight: 384 } : { x: -1, z: 2, ...BEDROCK_HEIGHT });
    for (const [x, y, z, name, props] of blocks) column.setBlockStateId(new Vec3(x & 15, y, z & 15), editionOf(registry).stateOfProps(registry, name, props));
    const biomeId = registry.biomesArray.find(({ name }) => name === biome).id;
    return { registry, column, world: { getColumnAt: pos => Promise.resolve(pos.x === -16 && pos.z === 32 ? column : null), getBiome: () => biomeId } };
}

/** What the page has of a column the bot's side sent it. Socket.io hands typed arrays over as their bytes. */
async function sent(bot) {
    const column = await drawnWorldOf(bot).getColumnAt(new Vec3(-16, 0, 32));
    const world = new World();
    world.addColumn(-16, 32, overTheWire(column.toJson()));
    return world;
}
const overTheWire = value => (ArrayBuffer.isView(value) ? value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength)
    : Array.isArray(value) ? value.map(overTheWire)
        : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, each]) => [key, overTheWire(each)])) : value);
const at = (world, x, y, z) => world.getBlock(new Vec3(x, y, z));

test('a Java column arrives with each block\'s name, state and shape where it stands', async () => {
    const world = await sent(botWith('java', [
        [-16, -60, 32, 'stone'], [-1, 70, 47, 'oak_stairs', { facing: 'west', half: 'top' }], [-9, 70, 40, 'glass'], [-8, 70, 40, 'water', { level: '3' }],
    ]));
    const stone = at(world, -16, -60, 32);
    assert.deepEqual([stone.name, stone.isCube, stone.transparent], ['stone', true, false]);
    assert.deepEqual(stone.position, new Vec3(-16, -60, 32));
    const stairs = at(world, -1, 70, 47);
    assert.deepEqual([stairs.name, stairs.isCube, stairs.getProperties().facing, stairs.getProperties().half], ['oak_stairs', false, 'west', 'top']);
    assert.equal(stairs.getProperties().waterlogged, false, 'a flag is a yes or a no: the mesher asks if it is set');
    assert.equal(at(world, -9, 70, 40).transparent, true);
    assert.equal(at(world, -8, 70, 40).metadata, 3, 'how far water has run');
    assert.equal(at(world, -8, 70, 40).biome.name, 'desert');
    assert.equal(at(world, -8, 71, 40).name, 'air');
});

test('a Bedrock column arrives as the Java blocks that look like it', async () => {
    const world = await sent(botWith('bedrock', [
        [-16, -60, 32, 'stone'], [-1, 70, 47, 'oak_stairs', { weirdo_direction: 1, upside_down_bit: 1 }], [-8, 70, 40, 'flowing_water', { liquid_depth: 3 }],
    ]));
    assert.deepEqual([at(world, -16, -60, 32).name, at(world, -16, -60, 32).isCube], ['stone', true]);
    assert.deepEqual([at(world, -1, 70, 47).getProperties().facing, at(world, -1, 70, 47).getProperties().half], ['west', 'top']);
    assert.deepEqual([at(world, -8, 70, 40).name, at(world, -8, 70, 40).metadata], ['water', 3]);
    assert.equal(at(world, -8, 200, 40).name, 'air', 'a section the server never sent is air');
});

test('outside the column there is nothing, and over and under it air', async () => {
    const world = await sent(botWith('java', [[-16, 0, 32, 'stone']]));
    assert.equal(at(world, 0, 0, 32), null, 'a column the page was not sent');
    assert.equal(at(world, -16, 400, 32).name, 'air');
    assert.equal(at(world, -16, -65, 32).name, 'air');
    assert.equal(world.minY, -64);
});

test('sections of nothing but air are not sent, and the mesher sees that they are not there', async () => {
    const bot = botWith('java', [[-16, 0, 32, 'stone']]);
    const column = (await drawnWorldOf(bot).getColumnAt(new Vec3(-16, 0, 32))).toJson();
    assert.deepEqual(column.sections.map((section, i) => (section ? i : null)).filter(i => i !== null), [4]);
    assert.equal((await sent(bot)).getColumn(-16, 32).sections[5], null);
});

test('a block that changes is told as a block, and lands in a section that was air', async () => {
    const bot = botWith('java', [[-16, 0, 32, 'stone']]);
    const world = await sent(bot), drawn = drawnWorldOf(bot);
    const torch = drawn.blockOf(editionOf(bot.registry).stateOfProps(bot.registry, 'torch'));
    assert.equal(world.setBlockStateId(new Vec3(-10, 100, 40), torch), true);
    assert.equal(at(world, -10, 100, 40).name, 'torch');
    assert.ok(world.getColumn(-16, 32).sections[(100 + 64) >> 4], 'the section is there to be drawn');
    assert.equal(at(world, -16, 0, 32).name, 'stone');
    assert.equal(world.setBlockStateId(new Vec3(500, 100, 40), torch), false, 'nowhere the page has');
});

test('a column taken away is gone', async () => {
    const world = await sent(botWith('java', [[-16, 0, 32, 'stone']]));
    world.removeColumn(-16, 32);
    assert.equal(at(world, -16, 0, 32), null);
    assert.equal(world.getColumn(-16, 32), undefined);
});

test('a column the bot does not have is no column', async () => {
    assert.equal(await drawnWorldOf(botWith('java', [])).getColumnAt(new Vec3(0, 0, 0)), null);
});
