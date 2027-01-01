// SPDX-License-Identifier: CC0-1.0
// The bed the bot slept in comes along: its own only, and only when it carries none.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import Vec3 from 'vec3';
import { loadGameData } from '../helpers/game_data.js';

await loadGameData();
const { default: minecraftData } = await import('minecraft-data');
const registry = minecraftData('1.21.4');
const { halvesOf, pickUp, sleepInCarried, takeAlong } = await import('../../src/agent/nights/bed.js');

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

/** A bot beside a bed whose foot is at 0, 0, 0 and its head at 1, 0, 0, with beds lying about as items, each `{ id, at }`. `walked`: which of those it went for, `bag`: what it picked up. */
function bySetBed(lying) {
    const entities = Object.fromEntries(lying.map(({ id, at }) => [id, { id, name: 'item', position: new Vec3(...at) }]));
    const walked = [], bag = [];
    let dug = false, target = null;
    const bot = Object.assign(new EventEmitter(), {
        username: 'Bob', version: '1.21.4', registry, game: { minY: -64 }, entity: { position: new Vec3(0.5, 0, 1.5), effects: {} },
        inventory: { items: () => bag, slots: [] }, entities, interrupt_code: false, output: '',
        blockAt: p => (p.y === 0 && p.z === 0 && (p.x === 0 || p.x === 1) && !dug ? bedAt(p.x, 0, 0, { part: p.x ? 'head' : 'foot', facing: 'east' }) : { name: 'air', position: p, boundingBox: 'empty' }),
        lookAt: async () => {}, canDigBlock: () => true, digTime: () => 10, dig: () => { dug = true; return Promise.resolve(); },
        nearestEntity: wanted => (target = Object.values(entities).filter(wanted).sort((a, b) => a.position.distanceTo(bot.entity.position) - b.position.distanceTo(bot.entity.position))[0] ?? null),
        pathfinder: {
            movements: null, bestHarvestTool: () => null, setGoal() {}, isMoving: () => false, setMovements(movements) { this.movements = movements; },
            goto() {
                const item = target;
                walked.push(item.id);
                bag.push({ name: 'red_bed', count: 1 });
                bot.emit('playerCollect', { username: 'Bob' }, item);
                delete entities[item.id];
                return Promise.resolve();
            },
        },
    });
    return { bot, walked, bag };
}
/** Takes that bed down. Answers which bed it went for, and what it said. */
async function takeDown(lying) {
    const { bot, walked, bag } = bySetBed(lying), said = [];
    await pickUp(bot, { x: 0, y: 0, z: 0 }, { say: text => said.push(text), left: () => {} });
    return { walked, said: said.join(' '), beds: bag.length };
}

test('of the beds that lie about it picks up its own only, and says so when it doesn\'t get it', async () => {
    const both = await takeDown([{ id: 1, at: [1.5, 0, 0.5] }, { id: 2, at: [-3.5, 0, 0.5] }]);
    assert.deepEqual([both.walked, both.beds], [[1], 1]);
    assert.match(both.said, /picked your bed up/);
    const beside = await takeDown([{ id: 1, at: [1.5, 0, 0.5] }, { id: 2, at: [1.5, 0, 1.9] }]);
    assert.equal(beside.beds, 1, 'one that lies right beside it stays too, once it has a bed');
    const gone = await takeDown([{ id: 2, at: [-3.5, 0, 0.5] }]);
    assert.deepEqual(gone.walked, []);
    assert.match(gone.said, /not get it into your bag/);
});

test('its own bed is still its own when it has drifted off on water', async () => {
    const { bot, walked, bag } = bySetBed([{ id: 1, at: [1.5, 0, 0.5] }]), { goto } = bot.pathfinder;
    bot.pathfinder.goto = () => { Object.assign(bot.pathfinder, { goto }); bot.entities[1].position = new Vec3(1.5, 0, 4.5); return Promise.reject(new Error('it is not there')); };
    await pickUp(bot, { x: 0, y: 0, z: 0 }, { say() {}, left() {} });
    assert.deepEqual([walked, bag.length], [[1], 1]);
});

/** Goes to sleep in the bed it carries, which stands where it goes, or can't be put there. `lies`: what comes of lying down. */
async function sleepInIt({ stands = true, lies = () => Promise.resolve() } = {}) {
    const { bot } = bySetBed([{ id: 1, at: [1.5, 0, 0.5] }]), said = [], blockAt = bot.blockAt;
    Object.assign(bot, {
        isSleeping: false, sleep: lies, chat() {}, findBlocks: ({ matching }) => [new Vec3(0, 0, 0), new Vec3(1, 0, 0)].filter(cell => matching(bot.blockAt(cell))),
        modes: { isOn: name => name === 'cheat', exists: () => true, pause() {} },
        ...(stands ? {} : { blockAt: p => (p.y === 0 ? { name: 'air', position: p, boundingBox: 'empty' } : blockAt(p)) }),
    });
    const pickedUp = bot.inventory.items;
    let inBag = [{ name: 'red_bed', count: 1 }];
    bot.inventory = { items: () => [...inBag, ...pickedUp()], slots: [], findInventoryItem: () => null };
    const night = await sleepInCarried(bot, { foot: new Vec3(0, 0, 0), head: new Vec3(1, 0, 0), facing: 'east' }, { mark() {}, left() { inBag = []; }, say: text => { said.push(text); return text; } });
    return { night, said: said.join(' ') };
}

test('what kept it awake in the bed it carries is told, and not that it picked that up again', async () => {
    const monsters = await sleepInIt({ lies: () => Promise.reject(new Error('You may not rest now; there are monsters nearby')) });
    assert.match(monsters.said, /picked your bed up again/);
    assert.deepEqual([monsters.night.slept, monsters.night.why], [false, 'You could not sleep: You may not rest now; there are monsters nearby.']);
    const none = await sleepInIt({ stands: false });
    assert.deepEqual([none.night.slept, none.night.why], [false, "Don't have any red_bed to place."], 'and where it could not be put down, what its hands said');
});
