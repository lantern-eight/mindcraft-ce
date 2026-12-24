// SPDX-License-Identifier: CC0-1.0
// The torch-placing rule lights dark places where the bot stands in air, and a cave's air is cave_air, not
// air. Asked only about air, the bot never put a torch down in a cave.
import test from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import rootSettings from '../settings.js';
import { GAME_VERSION } from './helpers/game_version.js';
import { setSettings } from '../src/agent/settings.js';
import * as world from '../src/agent/library/world.js';
import { iciclesBroughtDownBy, lightOf, litIcicleOver, litIciclesNote } from '../src/agent/library/icicles.js';

// The search for torches nearby reads block ids from mcdata.js, which loads its game data when a bot logs in.
// A bot pointed at a closed port never connects; telling it that it logged in loads the data all the same.
// settings.js leaves the version to the edition, so the test names Java Edition's test version.
async function loadGameData() {
    setSettings({ ...rootSettings, host: '127.0.0.1', port: 1, minecraft_version: GAME_VERSION, minecraft_edition: 'java', auth: 'offline' });
    const mc = await import('../src/utils/mcdata.js');
    const bot = mc.initBot('GameData');
    bot.on('error', () => {});
    bot.emit('login');
    bot.end();
}

// A bot carrying torches, with no torch in sight, standing in `feet` on stone.
function botStandingIn(feet) {
    return {
        interrupt_code: false, modes: { isOn: () => true },
        entity: { position: new Vec3(1.5, 20, 2.5) },
        inventory: { findInventoryItem: name => (name === 'torch' ? { name: 'torch' } : null) },
        blockAt: pos => ({ name: pos.y < 20 ? 'stone' : feet, position: pos }),
        findBlocks: () => [],
    };
}

test('a torch is wanted in a cave, where the bot stands in cave_air', async () => {
    await loadGameData();
    assert.equal(world.shouldPlaceTorch(botStandingIn('cave_air')), true);
    assert.equal(world.shouldPlaceTorch(botStandingIn('air')), true);
});

test('no torch is wanted where the bot stands in water or a plant', async () => {
    await loadGameData();
    assert.equal(world.shouldPlaceTorch(botStandingIn('water')), false);
    assert.equal(world.shouldPlaceTorch(botStandingIn('short_grass')), false);
});

// ---- Icicles: a torch's light brings the hanging ones down (src/agent/library/icicles.js, icicle_falls.js beside it) -

// The same bot in an ice cave: real blocks of the test's game version, a roof four over the floor, and icicles
// hanging from it at the given cells, each `length` long.
async function botInIceCave(icicles, torches = []) {
    const { default: registryFactory } = await import('prismarine-registry');
    const { default: blockFactory } = await import('prismarine-block');
    const registry = registryFactory(GAME_VERSION), Block = blockFactory(registry);
    const state = (name, properties = {}) => {
        const data = registry.blocksByName[name];
        for (let id = data.minStateId; id <= data.maxStateId; id++) {
            const block = Block.fromStateId(id, 0), has = block.getProperties();
            if (Object.entries(properties).every(([k, v]) => has[k] === v)) return id;
        }
        throw new Error(`no ${name} with ${JSON.stringify(properties)}`);
    };
    const hanging = state('icicle', { vertical_direction: 'down', waterlogged: false, thickness: 'tip' });
    const cells = new Map();
    for (const [x, z, length] of icicles) for (let i = 0; i < length; i++) cells.set(`${x},${23 - i},${z}`, hanging);
    for (const [x, y, z] of torches) cells.set(`${x},${y},${z}`, state('torch'));
    const bot = botStandingIn('cave_air');
    bot.registry = registry;
    bot.blockAt = pos => {
        const id = cells.get(`${pos.x},${pos.y},${pos.z}`) ?? state(pos.y < 20 || pos.y > 23 ? 'packed_ice' : 'cave_air');
        const block = Block.fromStateId(id, 0);
        block.position = pos;
        return block;
    };
    bot.findBlocks = ({ matching, point, maxDistance }) => [...cells.entries()]
        .filter(([, id]) => [].concat(matching).includes(registry.blocksByStateId[id].id))
        .map(([k]) => new Vec3(...k.split(',').map(Number)))
        .filter(pos => pos.distanceTo(point ?? bot.entity.position) <= maxDistance);
    return bot;
}

test('no torch where its light would bring a hanging icicle down on the cave floor', async () => {
    await loadGameData();
    // the bot stands at 1,20,2; an icicle two long hangs three blocks along, its tip two over the bot's head
    assert.equal(world.shouldPlaceTorch(await botInIceCave([[4, 2, 2]])), false, 'three along and two up: the tip would be lit to 9');
    assert.equal(world.shouldPlaceTorch(await botInIceCave([[8, 2, 2]])), false, 'seven along and two up: lit to 5, just enough');
    assert.equal(world.shouldPlaceTorch(await botInIceCave([[9, 2, 2]])), true, 'eight along and two up: lit to 4, and it holds');
});

test('an icicle the bot only remembers is taken to hang: memory keeps its name, not which way it points', async () => {
    await loadGameData();
    const bot = await botInIceCave([[4, 2, 2]]);
    const live = bot.blockAt;
    // as world memory hands a block back: in its default state (an icicle's is standing), marked as remembered
    bot.blockAt = pos => {
        const block = live(pos);
        if (block.name !== 'icicle') return block;
        const stand = block.constructor.fromStateId(bot.registry.blocksByName.icicle.defaultState, 0);
        return Object.assign(stand, { position: pos, rememberedAt: 1 });
    };
    assert.equal(bot.blockAt(new Vec3(4, 22, 2)).getProperties().vertical_direction, 'up', 'the scene: the stand-in reads as standing');
    assert.equal(world.shouldPlaceTorch(bot), false);
    const single = await botInIceCave([[4, 2, 1]]);
    const liveSingle = single.blockAt;
    single.blockAt = pos => { const block = liveSingle(pos); return block.name === 'icicle' ? Object.assign(block, { rememberedAt: 1 }) : block; };
    assert.equal(world.shouldPlaceTorch(single), true, 'one long still can\'t fall');
});

test('icicles one block long never fall, so a torch is still wanted under them', async () => {
    await loadGameData();
    assert.equal(world.shouldPlaceTorch(await botInIceCave([[1, 2, 1], [2, 2, 1], [1, 3, 1]])), true);
    assert.equal(world.shouldPlaceTorch(await botInIceCave([])), true, 'and in an ice cave with none');
});

test('a light the bot was told to place is placed, and the one who asked hears what it does to the icicles', async () => {
    await loadGameData();
    const spot = new Vec3(1, 20, 2);
    const one = await botInIceCave([[4, 2, 3]]);          // three long: two pieces can fall, one icicle
    assert.match(litIciclesNote(one, 'torch', spot), /^ Its light reaches a hanging icicle \(at 4, 21, 2\): a lit icicle breaks off and falls/);
    assert.match(litIciclesNote(one, 'torch', spot), /Keep out from under it, or break the light to keep it up\.$/);
    const three = await botInIceCave([[4, 2, 2], [1, 4, 2], [9, 2, 2], [2, 2, 1]]);   // the third is too far, the fourth one long
    assert.match(litIciclesNote(three, 'torch', spot), /^ Its light reaches 2 hanging icicles \(the nearest at 1, 22, 4\)/);
    assert.equal(litIciclesNote(await botInIceCave([[2, 2, 1]]), 'torch', spot), '', 'nothing to say of icicles that hold');
    assert.equal(litIciclesNote(one, 'packed_ice', spot), '', 'nor of a block that gives no light');
    // a light is counted by what it gives: a lantern 15, a soul torch 10, a redstone torch 7
    assert.deepEqual(['torch', 'lantern', 'soul_torch', 'redstone_torch', 'lava_bucket', 'stone'].map(name => lightOf(one.registry, name)), [14, 15, 10, 7, 15, 0]);
    assert.equal(iciclesBroughtDownBy(one, spot, 'soul_torch').length, 2, 'four steps to the tip and five to the piece over it: a soul torch reaches five');
    assert.equal(iciclesBroughtDownBy(one, spot, 'redstone_torch').length, 0, 'a redstone torch reaches two steps');
});

test('an icicle a torch has lit, straight over the bot: that is one to step out from under', async () => {
    await loadGameData();
    // the bot stands at 1.5, 20, 2.5; a torch on the floor two blocks along lights a tip two over its head to 10
    const torch = [[3, 20, 2]];
    assert.deepEqual(litIcicleOver(await botInIceCave([[1, 2, 2]], torch)), { x: 1, y: 22, z: 2, light: 10 });
    assert.equal(litIcicleOver(await botInIceCave([[1, 2, 2]])), null, 'no light: it holds');
    assert.equal(litIcicleOver(await botInIceCave([[1, 2, 1]], torch)), null, 'one long: it holds under any light');
    assert.equal(litIcicleOver(await botInIceCave([[2, 2, 2]], torch)), null, 'lit, and over the next cell: not over the bot');
    assert.equal(litIcicleOver(await botInIceCave([[1, 2, 2]], [[12, 20, 2]])), null, 'a torch too far off to light it');
    // a body on the line between two cells is under the icicles of both
    const astride = await botInIceCave([[2, 2, 2]], torch);
    astride.entity.position = new Vec3(1.9, 20, 2.5);
    assert.deepEqual(litIcicleOver(astride), { x: 2, y: 22, z: 2, light: 11 });
});
