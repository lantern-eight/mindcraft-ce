// SPDX-License-Identifier: CC0-1.0
// A box filled by hand keeps the block state asked for, as cheat mode's /fill does (core hook 244).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import rootSettings from '../settings.js';
import { setSettings } from '../src/agent/settings.js';
import { initBot } from '../src/utils/mcdata.js';
import { GAME_VERSION } from './helpers/game_version.js';
import { fillBlocks, placeBlock } from '../src/agent/library/skills.js';
import { comesOut, eyeOf, statesIn } from '../src/agent/library/turned_blocks.js';

// The game data as a bot that logged in has it.
setSettings({ ...rootSettings, minecraft_version: GAME_VERSION, minecraft_edition: 'java', host: '127.0.0.1', port: 1, auth: 'offline' });
const { registry } = (() => { const bot = initBot('GameData'); bot.on('error', () => {}); bot.emit('login'); bot.end(); return bot; })();

/** A bot on a stone floor (top at y 64), in a world that turns each block by the look and the side it is clicked with. */
function builder(standAt, blocks = {}) {
    const world = new Map(Object.entries(blocks)), clicks = [];
    const key = ({ x, y, z }) => `${x},${y},${z}`;
    const blockOf = (name, props, position) => ({ name, position, boundingBox: name === 'air' ? 'empty' : 'block', getProperties: () => props });
    let look = null;
    const bot = {
        registry, modes: { isOn: () => false }, output: '', game: { gameMode: 'creative' }, interrupt_code: false,
        entity: { position: standAt, eyeHeight: 1.62 }, waitForTicks: () => Promise.resolve(),
        inventory: { findInventoryItem: name => ({ name }) },
        blockAt: pos => blockOf(...world.get(key(pos)) ?? (pos.y < 64 ? ['stone', {}] : ['air', {}]), pos),
        equip: () => Promise.resolve(),
        lookAt: point => { const eye = eyeOf(bot); look = { x: point.x - eye.x, y: point.y - eye.y, z: point.z - eye.z }; return Promise.resolve(); },
        getControlState: () => false, setControlState() {},
        pathfinder: { setMovements() {}, setGoal() {}, goto: () => Promise.reject(new Error('stays where it is')) },
        _placeBlockWithOptions: (block, face, { half }) => {
            const at = block.position.plus(face), name = bot.placing;
            world.set(key(at), [name, comesOut(name, { look, face, upper: half === 'top' })]);
            clicks.push(key(at));
            return Promise.resolve();
        },
    };
    return { bot, clicks, at: cell => world.get(cell) };
}

test('the states after a block\'s name are read', () => {
    assert.deepEqual(statesIn('oak_stairs[facing=north, half=top]'), { facing: 'north', half: 'top' });
    assert.deepEqual(statesIn('stone'), {});
    assert.deepEqual(statesIn('stone[]'), {});
    for (const broken of ['oak_stairs[facing]', 'oak_stairs[facing=north', 'oak_stairs[facing=north] run op', '[half=top]']) assert.equal(statesIn(broken), null, broken);
});

test('every block of the box comes out as asked, and one that is set so already is left alone', async () => {
    const { bot, clicks, at } = builder(new Vec3(-1.5, 64, 0.5), { '1,64,1': ['oak_stairs', { facing: 'east', half: 'bottom' }] });
    bot.placing = 'oak_stairs';
    assert.equal(await fillBlocks(bot, 'oak_stairs[facing=east,half=bottom]', 1, 64, 0, 1, 64, 1), true);
    assert.deepEqual(clicks, ['1,64,0']);
    assert.deepEqual(at('1,64,0'), ['oak_stairs', { facing: 'east', half: 'bottom' }]);
    assert.match(bot.output, /Filled 1 of 2 blocks with oak_stairs\[facing=east,half=bottom\]\. 1 were already/);
});

test('a row of logs along x grows from the block it can be built off', async () => {
    const { bot, at } = builder(new Vec3(-0.5, 64, 0.5), { '3,64,0': ['stone', {}] });
    bot.placing = 'oak_log';
    assert.equal(await fillBlocks(bot, 'oak_log[axis=x]', 1, 64, 0, 2, 64, 0), true, bot.output);
    assert.deepEqual([at('1,64,0'), at('2,64,0')], [['oak_log', { axis: 'x' }], ['oak_log', { axis: 'x' }]]);
});

test('a spot the bot can\'t read is not one that has the block already', async () => {
    const { bot } = builder(new Vec3(-1.5, 64, 0.5));
    bot.blockAt = () => null;
    assert.equal(await fillBlocks(bot, 'stick', 1, 64, 0, 1, 64, 1), false);
    assert.match(bot.output, /Filled 0 of 2/);
    bot.output = '';
    assert.equal(await placeBlock(bot, 'item_frame', 1, 64, 0), false, bot.output);
});

test('a state the block has not got, or that placing can\'t give, is refused before a block is touched', async () => {
    const { bot, clicks } = builder(new Vec3(-1.5, 64, 0.5));
    for (const [type, said] of [['oak_stairs[facing=up]', /no state facing=up/], ['stone[axis=x]', /no state axis=x/], ['oak_stairs[facing', /not a block type with its states/], ['stone_slab[type=double]', /can't give type=double/]]) {
        bot.output = '';
        assert.equal(await fillBlocks(bot, type, 1, 64, 0, 1, 64, 0), false);
        assert.match(bot.output, said);
    }
    assert.deepEqual(clicks, []);
});
