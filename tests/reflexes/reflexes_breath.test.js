// SPDX-License-Identifier: CC0-1.0
// The drowning reflex: where the bot can breathe, from the blocks it knows, and when it swims for it.
// Blocks come from a map, as they would from the bot's world queries.
import test from 'node:test';
import assert from 'node:assert/strict';
import { breathable, airCells, needsAir, roofOver, roofToBreak, swimLineClear, swimTo, createBreath } from '../../src/agent/reflexes/breath.js';
import { WORLD_QUERIES } from '../../src/agent/library/world_queries.js';
import { answer } from '../helpers/slots.js';

// Stone everywhere, and whatever `cells` changes. "x,y,z" -> name; null means the bot doesn't know that cell.
function world(cells = {}) {
    return pos => {
        const key = `${pos.x},${pos.y},${pos.z}`;
        if (key in cells) return cells[key] === null ? null : { name: cells[key], boundingBox: /air|water|lava/.test(cells[key]) ? 'empty' : 'block' };
        return { name: 'stone', boundingBox: 'block' };
    };
}
// Water three deep and three across (x and z 0 to 2, y 60 to 62) under a lid at y 63, and air over the lid.
function pond(more = {}) {
    const cells = {};
    for (let x = -4; x <= 6; x++) for (let z = -4; z <= 6; z++) for (let y = 64; y <= 70; y++) cells[`${x},${y},${z}`] = 'air';
    for (let x = 0; x <= 2; x++) for (let z = 0; z <= 2; z++) for (let y = 60; y <= 62; y++) cells[`${x},${y},${z}`] = 'water';
    return world({ ...cells, ...more });
}
const bottom = { x: 2.5, y: 60, z: 2.5 };

test('the surface of water under open air, and dry ground, are places to breathe', () => {
    const open = pond({ '0,63,0': 'air' });
    assert.equal(breathable(open, { x: 0, y: 62, z: 0 }), true, 'floating with the head in the hole');
    assert.equal(breathable(open, { x: 1, y: 62, z: 1 }), false, 'under the lid');
    assert.equal(breathable(open, { x: 5, y: 64, z: 5 }), true, 'on the ground beside the pool');
    assert.equal(breathable(world({ '0,1,0': 'air', '0,0,0': 'air', '0,-1,0': 'lava' }), { x: 0, y: 0, z: 0 }), false, 'not over lava');
    assert.equal(breathable(world({ '0,1,0': null, '0,0,0': 'water' }), { x: 0, y: 0, z: 0 }), false, 'air the bot doesn\'t know of is no promise');
});

test('under a lid with a hole in one corner, the nearest air is the hole', () => {
    const cells = airCells(pond({ '0,63,0': 'air' }), bottom);
    assert.deepEqual(cells[0], { x: 0, y: 62, z: 0 });
});

test('under a lid of ice, the nearest air is on top of it', () => {
    const lid = {};
    for (let x = 0; x <= 2; x++) for (let z = 0; z <= 2; z++) lid[`${x},63,${z}`] = 'ice';
    const cells = airCells(pond(lid), bottom);
    assert.ok(cells.length > 0, 'it sees air over the ice');
    assert.deepEqual(cells[0], { x: 2, y: 64, z: 2 }, 'straight up, standing on the ice');
});

test('dry ground all round the pool, nearer than the hole, doesn\'t crowd the hole out', () => {
    // The ground beside the pool at the bot's own level known for a few blocks out, as in a full view.
    const more = { '0,63,0': 'air' };
    for (let x = -4; x <= 6; x++) for (let z = -4; z <= 6; z++) {
        if (x >= -1 && x <= 3 && z >= -1 && z <= 3) continue;
        more[`${x},60,${z}`] = 'air'; more[`${x},61,${z}`] = 'air'; more[`${x},59,${z}`] = 'stone';
    }
    const blockAt = pond(more);
    const nearer = airCells(blockAt, bottom, { count: Infinity }).filter(cell => cell.y === 60 && Math.hypot(cell.x - 2, cell.z - 2) < Math.hypot(2, 2, 2));
    assert.ok(nearer.length > 12, 'plenty of dry ground nearer than the hole');
    const cells = airCells(blockAt, bottom);
    assert.ok(cells.some(cell => cell.x === 0 && cell.y === 62 && cell.z === 0), 'the hole is among them');
});

test('in each column, only the first air over the water counts', () => {
    const cells = airCells(pond({ '0,63,0': 'air' }), bottom, { reach: 3 });
    assert.equal(cells.filter(c => c.x === 0 && c.z === 0).length, 1);
});

test('under a lid of ice, with no air short of it, the ice over its head is the roof to break', () => {
    const lid = {};
    for (let x = 0; x <= 2; x++) for (let z = 0; z <= 2; z++) lid[`${x},63,${z}`] = 'ice';
    const blockAt = pond(lid);
    assert.deepEqual(roofToBreak(blockAt, bottom, airCells(blockAt, bottom)), { x: 2, y: 63, z: 2 });
    assert.equal(roofToBreak(blockAt, bottom, airCells(blockAt, bottom), { reach: 1.5 }), null, 'out of reach from the bottom');
    assert.equal(roofToBreak(blockAt, bottom, []), null, 'no air known beyond it');
});

test('with a hole in the lid, the bot swims to the hole rather than dig', () => {
    const blockAt = pond({ '0,63,0': 'air' });
    assert.equal(roofToBreak(blockAt, bottom, airCells(blockAt, bottom)), null);
});

test('idle, it swims for air once a few bubbles are gone; busy, only when the action has stalled with half gone', () => {
    assert.equal(needsAir({ air: 18, falling: true, idle: true }), false, 'a dip under, jumping brings it up');
    assert.equal(needsAir({ air: 16, falling: true, idle: true }), true);
    assert.equal(needsAir({ air: 16, falling: false, idle: true }), false, 'air coming back: it is at the surface');
    assert.equal(needsAir({ air: 12, falling: true, idle: false, stalled: true }), false, 'an action still has time');
    assert.equal(needsAir({ air: 9, falling: true, idle: false, stalled: false }), false, 'an action that is moving');
    assert.equal(needsAir({ air: 9, falling: true, idle: false, stalled: true, digging: true }), false, 'an action breaking out');
    assert.equal(needsAir({ air: 9, falling: true, idle: false, stalled: true, digging: false }), true);
    assert.equal(needsAir({ air: undefined, falling: true, idle: true }), false, 'no air reading yet');
    assert.equal(needsAir({ air: 19, falling: true, idle: true, roofed: true }), true, 'under a roof it goes at the first bubble');
    assert.equal(needsAir({ air: 19, falling: true, idle: true, roofed: false }), false, 'in open water jumping brings it up');
    assert.equal(needsAir({ air: 19, falling: true, idle: false, stalled: true, roofed: true }), false, 'an action under a roof still has time');
});

test('under a lid, the idle mode swims at the first bubble lost, and not on a full breath', async () => {
    const cells = pond({ '0,63,0': 'air' });
    let t = 0;
    const walks = [], swims = [];
    const breath = createBreath({
        now: () => t, walk: async (_bot, goal) => { walks.push(goal); return true; },
        swim: async (_bot, cell) => { swims.push(cell); return true; },
    });
    const bot = {
        oxygenLevel: 20, entity: { position: { ...bottom, offset() { return this; } }, yaw: 0 }, game: { gameMode: 'survival' },
        blockAt: () => ({ name: 'air', boundingBox: 'empty' }),
        modes: { behavior_log: '', flushBehaviorLog() { return ''; } },
    };
    answer(bot, WORLD_QUERIES, { believedAt: (_bot, pos) => cells(pos) });
    const ran = [];
    const agent = {
        bot, shut_up: true, isIdle: () => true, handleMessage() {},
        actions: { currentActionLabel: '', async runAction(label, fn, { why }) { ran.push([label, why]); await fn(); return {}; } },
    };
    breath.round(agent);
    t += 750; breath.round(agent);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(swims.length + walks.length, 0, 'not on a full breath');
    // Under the lid: it goes at the first bubble lost.
    t += 750; bot.oxygenLevel = 19; breath.round(agent);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.deepEqual(swims, [{ x: 0, y: 62, z: 0 }], 'straight to the hole, through open water');
    assert.equal(walks.length, 0);
    assert.deepEqual(ran, [['mode:drowning_safety', 'Running out of air! Swimming up.']]);
});

test('with its head out again the bot waits for the air to come back: one swim, and not one a round', async () => {
    const cells = pond({ '0,63,0': 'air' });
    let t = 0, swims = 0;
    const breath = createBreath({ now: () => t, walk: () => Promise.resolve(true), swim: () => { swims++; return Promise.resolve(true); } });
    const bot = {
        oxygenLevel: 20, entity: { position: { ...bottom, offset() { return this; } }, yaw: 0 }, game: { gameMode: 'survival' },
        blockAt: () => ({ name: 'air', boundingBox: 'empty' }),
        modes: { behavior_log: '', flushBehaviorLog() { return ''; } },
    };
    answer(bot, WORLD_QUERIES, { believedAt: (_bot, pos) => cells(pos) });
    const agent = {
        bot, shut_up: true, isIdle: () => true, handleMessage() {},
        actions: { currentActionLabel: '', async runAction(label, fn) { await fn(); return {}; } },
    };
    const rounds = async (air, ms) => { for (const end = t + ms; t < end;) { t += 300; bot.oxygenLevel = air(); breath.round(agent); await new Promise(resolve => setImmediate(resolve)); } };
    breath.round(agent);
    await rounds(() => 15, 300);
    assert.equal(swims, 1);
    await rounds(() => 15, 3000); // floating with its head out, the air not risen yet
    assert.equal(swims, 1, 'not again while the air stands still');
    let air = 15;
    await rounds(() => (air -= 0.5), 600); // under again, and going down
    assert.equal(swims, 2, 'again once the air goes down again');
});

test('in open water, the idle mode leaves the first bubbles to jumping and swims at 16', async () => {
    const lidless = {};
    for (let x = 0; x <= 2; x++) for (let z = 0; z <= 2; z++) lidless[`${x},63,${z}`] = 'air';
    const cells = pond(lidless);
    let t = 0;
    const swims = [];
    const breath = createBreath({ now: () => t, walk: async () => true, swim: async (_bot, cell) => { swims.push(cell); return true; } });
    const bot = {
        oxygenLevel: 20, entity: { position: { ...bottom, offset() { return this; } }, yaw: 0 }, game: { gameMode: 'survival' },
        blockAt: () => ({ name: 'air', boundingBox: 'empty' }),
        modes: { behavior_log: '', flushBehaviorLog() { return ''; } },
    };
    answer(bot, WORLD_QUERIES, { believedAt: (_bot, pos) => cells(pos) });
    const agent = {
        bot, shut_up: true, isIdle: () => true, handleMessage() {},
        actions: { currentActionLabel: '', async runAction(_label, fn) { await fn(); return {}; } },
    };
    breath.round(agent);
    for (const air of [19, 18, 17]) { t += 750; bot.oxygenLevel = air; breath.round(agent); }
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(swims.length, 0, 'not yet');
    t += 750; bot.oxygenLevel = 16; breath.round(agent);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(swims.length, 1);
});

test('with its air coming back, the mode starts no new swim, though the air is still low; under water again, it does', async () => {
    const lidless = {};
    for (let x = 0; x <= 2; x++) for (let z = 0; z <= 2; z++) lidless[`${x},63,${z}`] = 'air';
    const cells = pond(lidless);
    let t = 0;
    const swims = [];
    // The way up costs air, read by the mode as the bot swims: the lowest it gets is read during the swim.
    const breath = createBreath({ now: () => t, walk: async () => true, swim: async (_bot, cell) => {
        swims.push(cell);
        t += 750; bot.oxygenLevel -= 9; breath.round(agent);
        return true;
    } });
    const bot = {
        oxygenLevel: 20, entity: { position: { ...bottom, offset() { return this; } }, yaw: 0 }, game: { gameMode: 'survival' },
        blockAt: () => ({ name: 'air', boundingBox: 'empty' }),
        modes: { behavior_log: '', flushBehaviorLog() { return ''; } },
    };
    answer(bot, WORLD_QUERIES, { believedAt: (_bot, pos) => cells(pos) });
    const agent = {
        bot, shut_up: true, isIdle: () => true, handleMessage() {},
        actions: { currentActionLabel: '', async runAction(_label, fn) { await fn(); return {}; } },
    };
    const settle = () => new Promise(resolve => setTimeout(resolve, 10));
    breath.round(agent);
    for (const air of [19, 18, 17, 16]) { t += 750; bot.oxygenLevel = air; breath.round(agent); }
    await settle();
    assert.equal(swims.length, 1, 'it swam up once');
    // Its head is out: the air comes back a little at a time, still under 16 for a while.
    for (const air of [8, 10, 12, 14]) { t += 300; bot.oxygenLevel = air; breath.round(agent); await settle(); }
    assert.equal(swims.length, 1, 'and does not swim again while it breathes');
    // Back under water, the air falls again: the mode swims.
    t += 750; bot.oxygenLevel = 13; breath.round(agent);
    await settle();
    assert.equal(swims.length, 2);
});

test('dry ground past walls the bot hasn\'t seen is left to the walk: the straight swim goes to the surface', async () => {
    // Dry ground beside the pool at the bot's own level, nearer than the hole, with the pool's east and south walls
    // never seen.
    const more = { '0,63,0': 'air' };
    for (let y = 60; y <= 61; y++) for (let i = 0; i <= 3; i++) { more[`3,${y},${i}`] = null; more[`${i},${y},3`] = null; }
    for (let y = 60; y <= 61; y++) { more[`4,${y},2`] = 'air'; more[`2,${y},4`] = 'air'; }
    more['4,59,2'] = 'stone'; more['2,59,4'] = 'stone';
    const cells = pond(more);
    assert.ok(airCells(cells, bottom).some(cell => cell.y === 60), 'the dry ground is known');
    const swims = [], walks = [];
    const breath = createBreath({ now: () => 0, walk: async goal => { walks.push(goal); return true; },
        swim: async (_bot, cell) => { swims.push(cell); return true; } });
    const bot = {
        oxygenLevel: 15, entity: { position: { ...bottom, offset() { return this; } }, yaw: 0 }, game: { gameMode: 'survival' },
        blockAt: () => ({ name: 'air', boundingBox: 'empty' }),
        modes: { behavior_log: '', flushBehaviorLog() { return ''; } },
    };
    answer(bot, WORLD_QUERIES, { believedAt: (_bot, pos) => cells(pos) });
    const agent = {
        bot, shut_up: true, isIdle: () => true, handleMessage() {},
        actions: { currentActionLabel: '', async runAction(_label, fn) { await fn(); return {}; } },
    };
    breath.round(agent);
    bot.oxygenLevel = 14; breath.round(agent);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.deepEqual(swims, [{ x: 0, y: 62, z: 0 }], 'to the hole');
    assert.equal(walks.length, 0);
});

test('a swim goes straight only through water the bot knows is open; anything solid in the way and it walks round', () => {
    const open = pond({ '0,63,0': 'air' });
    assert.equal(swimLineClear(open, bottom, { x: 0, y: 62, z: 0 }), true);
    const pillar = pond({ '0,63,0': 'air', '1,60,1': 'stone', '1,61,1': 'stone' });
    assert.equal(swimLineClear(pillar, bottom, { x: 0, y: 62, z: 0 }), false, 'a pillar in the middle of the pool');
    const unknown = pond({ '0,63,0': 'air', '1,61,1': null });
    assert.equal(swimLineClear(unknown, bottom, { x: 0, y: 62, z: 0 }), false, 'water it hasn\'t seen is no sure way');
    assert.equal(swimLineClear(unknown, bottom, { x: 0, y: 62, z: 0 }, { unseen: true }), true, 'but it may swim through it');
});

test('roofOver: water over the head that ends in a solid block, and nothing else', () => {
    const column = top => pos => {
        if (pos.x !== 0 || pos.z !== 0) return null;
        if (pos.y <= 62) return { name: 'water', boundingBox: 'empty' };
        return top(pos.y);
    };
    const feet = { x: 0.5, y: 60, z: 0.5 };
    assert.equal(roofOver(column(() => ({ name: 'stone', boundingBox: 'block' })), feet), true, 'a stone lid');
    assert.equal(roofOver(column(() => ({ name: 'ice', boundingBox: 'block' })), feet), true, 'a lid of ice');
    assert.equal(roofOver(column(() => ({ name: 'air', boundingBox: 'empty' })), feet), false, 'open water');
    assert.equal(roofOver(column(() => null), feet), false, 'never seen: no roof');
    assert.equal(roofOver(column(() => ({ name: 'stone', boundingBox: 'block' })), { x: 0.5, y: 62, z: 0.5 }), false,
        'the head out of the water');
});

test('a straight swim keeps on while it rises, though a current holds it against the side of the column', async () => {
    // In the column of the hole, but off its middle, and held there: it comes no closer, only higher.
    const position = { x: 0.8, y: 60, z: 0.2, offset(dx, dy, dz) { return { x: this.x + dx, y: this.y + dy, z: this.z + dz }; } };
    const keys = {};
    const bot = {
        entity: { position, yaw: 0 },
        setControlState(key, on) { keys[key] = on; },
        // Water up to the surface at 63, air over it.
        blockAt: pos => (pos.y < 63 ? { name: 'water', boundingBox: 'empty' } : { name: 'air', boundingBox: 'empty' }),
    };
    const rising = setInterval(() => { position.y += 0.05; }, 50);
    try {
        assert.equal(await swimTo(bot, { x: 0, y: 62, z: 0 }), true, 'its head came out');
    } finally {
        clearInterval(rising);
    }
    assert.ok(position.y + 1.62 >= 63);
    assert.equal(keys.jump, true, 'jump held up the column');
});

test('up a hole, a straight swim pushes toward the middle until its body is clear of the sides', async () => {
    // A quarter block off the middle: a body 0.6 wide overhangs the hole's edge, under the roof beside it.
    const position = { x: 0.27, y: 60, z: 0.56, offset(dx, dy, dz) { return { x: this.x + dx, y: this.y + dy, z: this.z + dz }; } };
    const pressed = new Set();
    const bot = {
        entity: { position, yaw: 0 },
        setControlState(key, on) { if (on && key !== 'jump') pressed.add(key); },
        blockAt: pos => (pos.y < 63 ? { name: 'water', boundingBox: 'empty' } : { name: 'air', boundingBox: 'empty' }),
    };
    await swimTo(bot, { x: 0, y: 62, z: 0 }, { maxMs: 200 });
    assert.ok(pressed.size > 0, 'it pushes in');
    position.x = 0.4; position.z = 0.6;
    pressed.clear();
    await swimTo(bot, { x: 0, y: 62, z: 0 }, { maxMs: 200 });
    assert.equal(pressed.size, 0, 'clear of the sides, it only rises');
});

test('with its eyes pushed up into the roof, it sinks them out of it before looking round for the hole', async () => {
    // A stone lid with a hole in the far corner, and the bot floating with its eyes in the lid at 63: from there the
    // hole can't be seen. From under the lid it can.
    const position = { x: 2.5, y: 61.6, z: 2.5, offset(dx, dy, dz) { return { x: this.x + dx, y: this.y + dy, z: this.z + dz }; } };
    const eyesUnder = () => position.y + 1.62 < 63;
    const cells = pond({ '0,63,0': 'air' });
    const believed = pos => (pos.x === 0 && pos.y === 63 && pos.z === 0 && !eyesUnder() ? null : cells(pos));
    const swims = [], walks = [], keys = {};
    const breath = createBreath({ now: () => 0, walk: async goal => { walks.push(goal); return false; },
        swim: async (_bot, cell) => { swims.push(cell); return true; } });
    const bot = {
        oxygenLevel: 15, entity: { position, yaw: 0, onGround: false }, game: { gameMode: 'survival' },
        blockAt: pos => cells({ x: Math.floor(pos.x), y: Math.floor(pos.y), z: Math.floor(pos.z) }),
        // Sneaking sinks it.
        setControlState(key, on) { keys[key] = on; if (key === 'sneak' && on) position.y = 61; },
        look: async () => {},
        modes: { behavior_log: '', flushBehaviorLog() { return ''; } },
    };
    answer(bot, WORLD_QUERIES, { believedAt: (_bot, pos) => believed(pos) });
    const agent = {
        bot, shut_up: true, isIdle: () => true, handleMessage() {},
        actions: { currentActionLabel: '', async runAction(_label, fn) { await fn(); return {}; } },
    };
    breath.round(agent);
    bot.oxygenLevel = 14; breath.round(agent);
    await new Promise(resolve => setTimeout(resolve, 600));
    assert.deepEqual(swims, [{ x: 0, y: 62, z: 0 }], 'to the hole');
    assert.equal(walks.length, 0);
    assert.equal(keys.sneak, false, 'it lets go of sneak again');
});

test('under a lid of ice, a bot counted on the bottom late waits to land before it digs, not a dig five times as slow', async () => {
    // As on Bedrock: the bot rests on the bottom, but the game counts it on the ground only a moment after the
    // usual wait to sink is over. A dig's time is fixed as it starts, and a dig of the ice begun off the ground
    // took 19 s, with the bot out of air.
    const lid = {};
    for (let x = 0; x <= 2; x++) for (let z = 0; z <= 2; z++) lid[`${x},63,${z}`] = 'ice';
    const plain = pond(lid);
    // Ice takes 0.75 s by hand in the air, five times that under water, and five times again off the ground.
    const cells = pos => {
        const block = plain(pos);
        if (block?.name === 'ice') block.digTime = (_tool, _creative, inWater, offGround) => 750 * (inWater ? 5 : 1) * (offGround ? 5 : 1);
        return block;
    };
    const started = Date.now();
    const digs = [];
    const breath = createBreath({ now: () => 0, walk: async () => false, swim: async () => true });
    const position = { ...bottom, offset(dx, dy, dz) { return { x: this.x + dx, y: this.y + dy, z: this.z + dz }; } };
    const bot = {
        oxygenLevel: 15, entity: { position, yaw: 0, onGround: false }, game: { gameMode: 'survival' },
        blockAt: pos => ({ ...cells({ x: Math.floor(pos.x), y: Math.floor(pos.y), z: Math.floor(pos.z) }), position: pos }),
        setControlState() {}, look: async () => {},
        pathfinder: { movements: { safeToBreak: () => true } }, canDigBlock: () => true,
        dig: async block => { digs.push({ at: Date.now() - started, onGround: bot.entity.onGround, y: block.position.y }); },
        modes: { behavior_log: '', flushBehaviorLog() { return ''; } },
    };
    answer(bot, WORLD_QUERIES, { believedAt: (_bot, pos) => cells(pos) });
    // On the bottom from the start, counted there only after 2.9 s.
    setTimeout(() => { bot.entity.onGround = true; }, 2900);
    const agent = {
        bot, shut_up: true, isIdle: () => true, handleMessage() {},
        actions: { currentActionLabel: '', async runAction(_label, fn) { await fn(); return {}; } },
    };
    breath.round(agent);
    bot.oxygenLevel = 14; breath.round(agent);
    while (!digs.length && Date.now() - started < 6000) await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(digs.length, 1, 'it broke the ice');
    assert.equal(digs[0].y, 63);
    assert.equal(digs[0].onGround, true, `the dig began on the ground (at ${digs[0].at} ms)`);
});
