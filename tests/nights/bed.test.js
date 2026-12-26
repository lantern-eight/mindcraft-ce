// SPDX-License-Identifier: CC0-1.0
// The bed the bot slept in comes along: its own only, and only when it carries none.
import test from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import { loadGameData } from '../helpers/game_data.js';

await loadGameData();
const { default: minecraftData } = await import('minecraft-data');
const registry = minecraftData('1.21.4');
const { halvesOf, takeAlong } = await import('../../src/agent/nights/bed.js');

const bedAt = (x, y, z, state) => ({ name: 'red_bed', position: new Vec3(x, y, z), getProperties: () => state });

test('the other half of a bed is found from either, on both editions', () => {
    assert.deepEqual(halvesOf(bedAt(1, 0, 0, { part: 'head', facing: 'east' })), [{ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }]);
    assert.deepEqual(halvesOf(bedAt(0, 0, 0, { part: 'foot', facing: 'east' })), [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }]);
    assert.deepEqual(halvesOf(bedAt(0, 0, 1, { head_piece_bit: 1, direction: 0 })), [{ x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: 0 }]);
    assert.deepEqual(halvesOf(bedAt(0, 0, 0, { head_piece_bit: 0, direction: 1 })), [{ x: 0, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }]);
});

/** Takes along a bed whose foot, at 0, 0, 0, is as `whose` says. Answers what was dug, the permits asked for and what it said. */
async function wake({ whose = () => ({ own: 'kept', owner: null }), items = [], free = 5, refuse = null, rule = true } = {}) {
    const bed = bedAt(1, 0, 0, { part: 'head', facing: 'east' });
    const dug = [], said = [], permits = new Set();
    const bot = {
        entity: { position: new Vec3(0.5, 0, 1.5) }, inventory: { items: () => items, emptySlotCount: () => free },
        blockAt: p => (p.y === 0 && p.z === 0 && (p.x === 0 || p.x === 1) && !dug.length ? bedAt(p.x, 0, 0, { part: p.x ? 'head' : 'foot', facing: 'east' }) : { name: 'air', position: p, boundingBox: 'empty' }),
        lookAt: async () => {}, entities: {}, interrupt_code: false, output: '', canDigBlock: () => true, digTime: () => 10,
        registry, pathfinder: { movements: {}, setGoal() {}, setMovements() {}, isMoving: () => false },
        dig: block => {
            if (refuse) return Promise.reject(new Error(refuse));
            const { x, y, z } = block.position;
            assert.ok(!rule || [...permits].some(fn => fn({ x, y, z, owner: null })?.ok), 'the rule lets it');
            dug.push({ x, y, z });
            items.push({ name: 'red_bed', count: 1 });
            return Promise.resolve();
        },
        on() {}, once() {}, removeListener() {},
    };
    const protector = rule ? { whose, permit: fn => { permits.add(fn); return () => permits.delete(fn); } } : null;
    await takeAlong(bot, bed, { say: text => said.push(text), left: () => {}, protector });
    assert.equal(permits.size, 0, 'and only for this');
    return { dug, said: said.join(' ') };
}

test('its own bed is taken along by the half it put down', async () => {
    const { dug, said } = await wake({ whose: ({ x }) => (x === 0 ? { own: 'kept', owner: null } : { own: null, owner: null }) });
    assert.deepEqual(dug, [{ x: 0, y: 0, z: 0 }]);
    assert.match(said, /picked your bed up/);
});

test('somebody else\'s bed, and one it put there for a player, stay', async () => {
    assert.deepEqual((await wake({ whose: () => ({ own: null, owner: null }) })).dug, []);
    assert.deepEqual((await wake({ whose: () => ({ own: 'kept', owner: 'Steve' }) })).dug, []);
});

test('it stays with a bed in the bag, with no room for it, and where it may not be taken down', async () => {
    assert.deepEqual((await wake({ items: [{ name: 'white_bed', count: 1 }] })).dug, []);
    const full = await wake({ free: 0 });
    assert.deepEqual(full.dug, []);
    assert.match(full.said, /bag is full/);
    assert.match((await wake({ refuse: 'it is inside the protected area "camp"' })).said, /stays where it is.*camp/);
});

test('with the rule for builds off any bed it slept in comes along', async () => {
    assert.equal((await wake({ rule: false })).dug.length, 1);
});
