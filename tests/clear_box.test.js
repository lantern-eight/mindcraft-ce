// SPDX-License-Identifier: CC0-1.0
// Clearing by hand: reach counts from the eye, one block that can't be broken doesn't end the box, and what turns out to
// be air is not walked up to (core hook 247).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import rootSettings from '../settings.js';
import { setSettings } from '../src/agent/settings.js';
import { initBot } from '../src/utils/mcdata.js';
import { GAME_VERSION } from './helpers/game_version.js';
import { breakBlockAt, fillBlocks } from '../src/agent/library/skills.js';
import { WORLD_QUERIES } from '../src/agent/library/world_queries.js';
import { answer } from './helpers/slots.js';

setSettings({ ...rootSettings, minecraft_version: GAME_VERSION, minecraft_edition: 'java', host: '127.0.0.1', port: 1, auth: 'offline' });
const { registry } = (() => { const bot = initBot('GameData'); bot.on('error', () => {}); bot.emit('login'); bot.end(); return bot; })();

/** A bot on a stone floor (top at y 64) that digs what is within 4.5 blocks of its eye, and may not dig `kept`. */
function digger(standAt, blocks, kept = null) {
    const world = new Map(Object.entries(blocks)), dug = [], walks = [];
    const bot = {
        registry, modes: { isOn: () => false }, output: '', game: { gameMode: 'survival' }, interrupt_code: false, heldItem: null,
        entity: { position: standAt, eyeHeight: 1.62 }, waitForTicks: () => Promise.resolve(), lookAt: () => Promise.resolve(),
        tool: { equipForBlock: () => Promise.resolve() }, digTime: () => 1,
        blockAt: pos => { const name = world.get(`${pos.x},${pos.y},${pos.z}`) ?? (pos.y < 64 ? 'stone' : 'air'); return { name, position: pos.clone(), diggable: true, hardness: 1, canHarvest: () => true }; },
        dig: ({ position: at }) => {
            const key = `${at.x},${at.y},${at.z}`, eye = bot.entity.position.offset(0, 1.62, 0), off = axis => Math.max(at[axis] - eye[axis], 0, eye[axis] - at[axis] - 1);
            if (key === kept) return Promise.reject(new Error('It is somebody\'s.'));
            if (Math.hypot(off('x'), off('y'), off('z')) > 4.5) return Promise.reject(new Error('Move closer first.'));
            world.set(key, 'air');
            dug.push(key);
            return Promise.resolve();
        },
        pathfinder: { movements: null, setMovements() {}, setGoal() {}, stop() {}, *getPathFromTo() { yield { result: { status: 'success', path: [], cost: 1 } }; },
            goto: goal => { walks.push(goal); bot.entity.position = new Vec3(goal.x - 1.5, 64, goal.z + 0.5); return Promise.resolve(); } },
    };
    return { bot, dug, walks };
}

test('a block just out of the eye\'s reach is walked up to, though the feet are near enough', async () => {
    const { bot, dug } = digger(new Vec3(0.53, 64, 0.5), { '5,64,0': 'dirt' });
    assert.ok(bot.entity.position.distanceTo(new Vec3(5, 64, 0)) < 4.5);
    assert.equal(await breakBlockAt(bot, 5, 64, 0), true, bot.output);
    assert.deepEqual(dug, ['5,64,0']);
});

test('one block that may not be broken is told of, and the rest of the box is cleared', async () => {
    const { bot, dug } = digger(new Vec3(0.5, 64, 2.5), { '0,64,0': 'dirt', '1,64,0': 'oak_planks', '2,64,0': 'dirt' }, '1,64,0');
    assert.equal(await fillBlocks(bot, 'air', 0, 64, 0, 2, 65, 0), false);
    assert.deepEqual(dug.sort(), ['0,64,0', '2,64,0']);
    assert.match(bot.output, /It is somebody's\..*Failed at 1 positions: \(1, 64, 0\)/s);
});

test('a spot out of view gets a look, and is not walked up to when it is air', async () => {
    const { bot, dug, walks } = digger(new Vec3(0.5, 64, 2.5), { '9,64,0': 'dirt' }), read = bot.blockAt;
    let aim = null;
    bot.lookAt = at => { aim = at.floored(); return Promise.resolve(); };
    answer(bot, WORLD_QUERIES, { blockAt: (_, pos) => (aim?.equals(pos) ? read(pos) : null) });
    assert.equal(await fillBlocks(bot, 'air', 5, 64, 0, 9, 66, 0), true, bot.output);
    assert.deepEqual(dug, ['9,64,0']);
    assert.ok(walks.every(({ x }) => x === 9), 'it walks to the one block there is');
});
