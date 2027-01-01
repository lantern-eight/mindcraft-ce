// SPDX-License-Identifier: CC0-1.0
// backOffFrom's first step: straight away from the threat when that is safe, never into lava or fire or
// off a drop of more than 2 blocks, and only over cells the bot knows. Blocks come from a map, as they
// would from world.js's provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import minecraftData from 'minecraft-data';
import { Vec3 } from 'vec3';
import { firstStep, safeCell, stride, guardStep, retreatFrom, backAwayFacing, wayOut, hitAndStepBack } from '../../src/agent/reflexes/moves.js';
import { createShield } from '../../src/agent/reflexes/shield.js';
import '../../src/agent/bedrock/edition.js';
import { GAME_VERSION } from '../helpers/game_version.js';
import { answer } from '../helpers/slots.js';
import { KEY_WALK } from '../../src/agent/body/points.js';
import { MOB_RULE } from '../../src/agent/library/points.js';

// A flat stone floor with its top at y 63, air above, and whatever `cells` changes. "x,y,z" -> name;
// null in `cells` means the bot doesn't know that cell.
function world(cells = {}) {
    return pos => {
        const key = `${pos.x},${pos.y},${pos.z}`;
        if (key in cells) return cells[key] === null ? null : { name: cells[key], boundingBox: /air|lava|fire|water/.test(cells[key]) ? 'empty' : 'block' };
        return pos.y <= 63 ? { name: 'stone', boundingBox: 'block' } : { name: 'air', boundingBox: 'empty' };
    };
}
const feet = { x: 0.5, y: 64, z: 0.5 };
const creeperWest = { x: -2.5, y: 64, z: 0.5 };

test('on open ground the first step is straight away from the threat', () => {
    const step = firstStep(world(), feet, creeperWest);
    assert.ok(step.x > 0.99 && Math.abs(step.z) < 0.01, JSON.stringify(step));
});

test('lava straight ahead turns the step aside', () => {
    const step = firstStep(world({ '2,63,0': 'lava' }), feet, creeperWest);
    assert.ok(step, 'a way aside is open');
    assert.ok(Math.abs(step.z) > 0.5, 'it goes aside');
    assert.equal(safeCell(world({ '2,63,0': 'lava' }), { x: 2, y: 64, z: 0 }), false, 'lava under the cell');
    assert.equal(safeCell(world({ '1,64,0': 'fire' }), { x: 1, y: 64, z: 0 }), false, 'fire in the cell');
    // Brittle ice gives way under whoever stands on it: a retreat doesn't end on it.
    assert.equal(safeCell(world({ '2,63,0': 'brittle_ice' }), { x: 2, y: 64, z: 0 }), false, 'brittle ice under the cell');
});

test('a drop of 2 is fine, a drop of 3 is not', () => {
    const pit = depth => {
        const cells = {};
        for (let y = 63; y > 63 - depth; y--) cells[`1,${y},0`] = 'air';
        return world(cells);
    };
    assert.equal(safeCell(pit(2), { x: 1, y: 64, z: 0 }), true);
    assert.equal(safeCell(pit(3), { x: 1, y: 64, z: 0 }), false);
});

test('a wall or an unknown cell is no step', () => {
    assert.equal(safeCell(world({ '1,64,0': 'stone' }), { x: 1, y: 64, z: 0 }), false);
    assert.equal(safeCell(world({ '1,65,0': 'stone' }), { x: 1, y: 64, z: 0 }), false, 'no head room');
    assert.equal(safeCell(world({ '1,63,0': null }), { x: 1, y: 64, z: 0 }), false, 'the floor is unknown');
    assert.equal(safeCell(world({ '1,64,0': null }), { x: 1, y: 64, z: 0 }), false);
});

test('in a dead end whose corners the bot believes open, no diagonal step slips between the walls', () => {
    // From inside a one-wide dead end the corner blocks show no face, so memory may still hold the open
    // ground from before they were built. A step at 45 degrees passes through a side wall first.
    const cells = {};
    for (const [x, z] of [[1, 0], [0, 1], [0, -1]]) for (const y of [64, 65]) cells[`${x},${y},${z}`] = 'stone';
    for (const [x, z] of [[1, 1], [1, -1]]) cells[`${x},64,${z}`] = 'air';
    for (const at of [{ x: 0.7, y: 64, z: 0.5 }, { x: 0.5, y: 64, z: 0.5 }]) // from the middle the line runs through the corner
        assert.equal(firstStep(world(cells), at, creeperWest), null, JSON.stringify(at));
});

test('a straight run along a wall the bot stands against is still a step', () => {
    const cells = {};
    for (let x = -3; x <= 4; x++) for (const y of [64, 65]) cells[`${x},${y},1`] = 'stone'; // a wall along z = 1, the bot's side touching it
    const step = firstStep(world(cells), { x: 0.5, y: 64, z: 0.7 }, { x: -2.5, y: 64, z: 0.7 });
    assert.ok(step && step.x > 0.99, JSON.stringify(step));
    // A way a little toward the wall slides along it, as a player's does.
    assert.deepEqual(firstStep(world(cells), { x: 0.5, y: 64, z: 0.7 }, { x: -2.5, y: 64, z: 0.3 }), { x: 1, z: 0, turn: 0, jump: false });
});

test('walled in on every side away from the threat: no first step, the pathfinder decides', () => {
    const cells = {};
    for (const [x, z] of [[1, 0], [1, 1], [1, -1], [0, 1], [0, -1]]) for (const y of [64, 65]) cells[`${x},${y},${z}`] = 'stone';
    assert.equal(firstStep(world(cells), feet, creeperWest), null);
});

const EAST = { x: 1, z: 0 };
test('a sprint goes up a block with a jump, up a slab and down two blocks without, and into nothing else', () => {
    const from = (cells, at = feet) => stride(world(cells), at, EAST);
    assert.deepEqual(from({}), { jump: false });
    assert.deepEqual(from({ '1,64,0': 'stone' }), { jump: true }, 'a block right ahead');
    assert.deepEqual(from({ '2,64,0': 'stone' }), { jump: false }, 'a block farther on: not yet');
    assert.deepEqual(from({ '1,64,0': 'stone', '2,64,0': 'stone', '2,65,0': 'stone' }), { jump: true }, 'a stair: the second step is a block over the first');
    assert.deepEqual(from({ '1,63,0': 'air', '2,63,0': 'air', '2,62,0': 'air' }), { jump: false }, 'down a block, and another');
    assert.equal(from({ '1,64,0': 'stone', '1,65,0': 'stone' }), null, 'a wall');
    assert.equal(from({ '1,64,0': 'stone', '1,66,0': 'stone' }), null, 'no room on top of it');
    assert.equal(from({ '1,64,0': 'stone', '0,66,0': 'stone' }), null, 'no room to jump under a low ceiling');
    assert.equal(from({ '1,63,0': 'water' }), null, 'water is no ground to sprint on');
    const shaped = (height, name = 'slab') => pos => (pos.x === 1 && pos.y === 64 && pos.z === 0 ? { name, boundingBox: 'block', shapes: [[0, 0, 0, 1, height, 1]] } : world()(pos));
    assert.deepEqual(stride(shaped(0.5), feet, EAST), { jump: false }, 'a slab is walked up onto');
    assert.equal(stride(shaped(1.5, 'oak_fence'), feet, EAST), null, 'a fence is too high');
    // On a path or farmland, a sixteenth lower than the ground about it.
    assert.deepEqual(stride(world({ '0,63,0': 'dirt_path' }), { ...feet, y: 63.9375 }, EAST), { jump: false });
});

test('ground the bot can\'t see yet past the edge of a step down stops no sprint until it is near', () => {
    const edge = world({ '2,63,0': 'air', '2,62,0': null, '3,63,0': 'air', '3,62,0': null });
    assert.deepEqual(stride(edge, { x: 0.2, y: 64, z: 0.5 }, EAST), { jump: false });
    assert.equal(stride(edge, { x: 0.9, y: 64, z: 0.5 }, EAST), null);
});

test('what is over a step above the bot\'s head, out of view as it looks at the ground ahead, stops no sprint', () => {
    const step = { '1,64,0': 'stone', '1,66,0': null, '2,64,0': 'stone', '2,66,0': null };
    assert.deepEqual(stride(world(step), feet, EAST), { jump: true });
    assert.deepEqual(stride(world({ ...step, '2,65,0': 'stone', '2,67,0': null }), feet, EAST), { jump: true });
    assert.equal(stride(world({ ...step, '1,65,0': null }), feet, EAST), null, 'level with its head it looks');
});

// A bot that runs on its keys as the game would have it, over the ground of `blockAt`: 5.6 blocks a second the way it
// faces, up a block only with a jump, never into a wall. Its pathfinder walks what is left of `route` at 4.
function runner(blockAt, { at = feet, route = [] } = {}) {
    const keys = {}, goals = [], heights = [];
    let facing = EAST, walking = false;
    const bot = {
        entity: { position: new Vec3(at.x, at.y, at.z), onGround: true },
        inventory: { slots: [], items: () => [] }, blockAt, registry: minecraftData(GAME_VERSION),
        lookAt: point => { const d = point.minus(bot.entity.position), l = Math.hypot(d.x, d.z); facing = { x: d.x / l, z: d.z / l }; return Promise.resolve(); },
        setControlState: (key, on) => { keys[key] = on; },
        clearControlStates: () => { for (const key in keys) keys[key] = false; },
        pathfinder: { setMovements: () => {}, setGoal: goal => { if (goal) goals.push(goal); walking = Boolean(goal); bot.clearControlStates(); }, isMoving: () => walking && route.length > 0 },
    };
    const solid = (x, y, z) => blockAt({ x: Math.floor(x), y, z: Math.floor(z) })?.boundingBox === 'block';
    const moving = setInterval(() => {
        const p = bot.entity.position;
        if (walking && route.length) {
            const d = { x: route[0][0] - p.x, z: route[0][1] - p.z }, l = Math.hypot(d.x, d.z);
            if (l <= 0.1) route.shift();
            else bot.entity.position = new Vec3(p.x + d.x / l * Math.min(l, 0.1), p.y, p.z + d.z / l * Math.min(l, 0.1));
            return;
        }
        if (!keys.forward) return;
        const x = p.x + facing.x * 0.14, z = p.z + facing.z * 0.14;
        let y = p.y;
        if (solid(x, y, z)) { if (!keys.jump || solid(x, y + 1, z)) return; y++; }
        while (!solid(x, y - 1, z)) y--;
        heights.push(y);
        bot.entity.position = new Vec3(x, y, z);
    }, 25);
    return { bot, goals, heights, stop: () => clearInterval(moving) };
}

test('running away over hills, the bot sprints up and down them, and asks for no path', async () => {
    const hills = pos => ({ name: 'x', boundingBox: pos.y < 64 + [0, 0, 0, 1, 1, 2, 2, 1, 1, 0][Math.min(Math.max(pos.x, 0), 9)] ? 'block' : 'empty' });
    const { bot, goals, heights, stop } = runner(hills);
    try {
        const outcome = await retreatFrom(bot, { from: () => [creeperWest], to: 14, maxMs: 5000 });
        assert.equal(outcome.ended, 'far enough', JSON.stringify(outcome));
        assert.equal(Math.max(...heights), 66);
        assert.deepEqual([goals.length, outcome.paths], [0, 0]);
        assert.ok(Math.abs(outcome.began - 3) < 0.01 && outcome.distance >= 14 && outcome.walked >= 11 && outcome.seconds > 1, JSON.stringify(outcome));
    } finally { stop(); }
});

test('running away past a tree, the bot goes by one side of it and straight on, with no path asked for', async () => {
    const { bot, goals, stop } = runner(world({ '5,64,0': 'oak_log', '5,65,0': 'oak_log', '5,66,0': 'oak_log' }));
    try {
        const outcome = await retreatFrom(bot, { from: () => [creeperWest], to: 14, maxMs: 5000 });
        assert.equal(outcome.ended, 'far enough', JSON.stringify(outcome));
        assert.equal(goals.length, 0);
    } finally { stop(); }
});

test('in a dead end on its way, the bot takes one path out of it, and doesn\'t dash back in', async () => {
    const cells = {};
    for (const y of [64, 65]) {
        for (let z = -2; z <= 2; z++) cells[`7,${y},${z}`] = 'stone';
        for (let x = 3; x <= 7; x++) for (const z of [-2, 2]) cells[`${x},${y},${z}`] = 'stone';
    }
    const route = [[2.5, 0.5], [2.5, 4.5], [9.5, 4.5], [20.5, 4.5]];
    const { bot, goals, stop } = runner(world(cells), { route });
    let chaser = -4.5; // it comes on at a zombie's speed, and is no reason for a new path while the bot gets farther off
    const coming = setInterval(() => { chaser += 0.023; }, 10);
    try {
        const outcome = await retreatFrom(bot, { from: () => [{ x: chaser, y: 64, z: 0.5 }], to: 14, maxMs: 9000 });
        assert.equal(outcome.ended, 'far enough', JSON.stringify(outcome));
        assert.ok(goals.length <= 3, `${goals.length} paths: ${JSON.stringify(outcome)}`);
    } finally { stop(); clearInterval(coming); }
});

test('a dash held up by something the bot has not seen hands over to the pathfinder', async () => {
    const wall = {};
    for (const y of [64, 65]) for (let z = -2; z <= 2; z++) wall[`5,${y},${z}`] = 'stone';
    const { bot, goals, stop } = runner(world(wall), { route: [[4.5, 3.5], [20.5, 3.5]] });
    bot.blockAt = world();
    try {
        const outcome = await retreatFrom(bot, { from: () => [creeperWest], to: 14, maxMs: 7000 });
        assert.equal(outcome.ended, 'far enough', JSON.stringify(outcome));
        assert.equal(goals.length, 1);
    } finally { stop(); }
});

test('with no way round found the bot asks again after a moment, and does not stand there until its time is up', async () => {
    const cells = {};
    for (const [x, z] of [[1, 0], [1, 1], [1, -1], [0, 1], [0, -1]]) for (const y of [64, 65]) cells[`${x},${y},${z}`] = 'stone';
    const route = [];
    const { bot, goals, stop } = runner(world(cells), { route });
    const { setGoal } = bot.pathfinder;
    // The creeper leaves the one way out free only after the first search.
    bot.pathfinder.setGoal = goal => { if (goals.length === 1 && goal) route.push([0.5, 4.5], [20.5, 4.5]); setGoal(goal); };
    try {
        const outcome = await retreatFrom(bot, { from: () => [creeperWest], to: 14, maxMs: 8000 });
        assert.equal(outcome.ended, 'far enough', JSON.stringify(outcome));
        assert.equal(goals.length, 2);
    } finally { stop(); }
});

test('a dash goes on the way it was going after something else has turned the head, where the keys go by the head', async () => {
    for (const answered of [false, true]) {
        const { bot, stop } = runner(world());
        if (answered) answer(bot, KEY_WALK, () => false); // fair play whose head turns at once
        const glance = setInterval(() => { void bot.lookAt(new Vec3(creeperWest.x, 65, creeperWest.z)); }, 300);
        try {
            const outcome = await retreatFrom(bot, { from: () => [creeperWest], to: 14, maxMs: 5000 });
            assert.equal(outcome.ended, 'far enough', JSON.stringify(outcome));
        } finally { stop(); clearInterval(glance); }
    }
});

// A bot standing on open ground with a shield in the off-hand, writing down what it does.
function guardedBot() {
    const did = [];
    const slots = [];
    slots[45] = { name: 'shield' };
    const bot = {
        entity: { position: new Vec3(0.5, 64, 0.5) },
        inventory: { slots, items: () => [] },
        blockAt: world(),
        lookAt: async point => did.push(`look ${Math.round(point.x)},${Math.round(point.z)}`),
        activateItem: () => did.push('shield up'),
        deactivateItem: () => did.push('shield down'),
        setControlState: () => {},
        clearControlStates: () => did.push('stand'),
        pathfinder: { setGoal: () => {}, setMovements: () => {} },
    };
    const shield = createShield(bot);
    return { bot, did, shield };
}

test('a guard step stops the bot, faces what it names and raises the shield; with nothing to block it lowers it', async () => {
    const { bot, did, shield } = guardedBot();
    let against = { x: 8.5, y: 65.5, z: 0.5 };
    let stopped = 0;
    assert.equal(await guardStep(bot, { against: () => against, shield }, () => stopped++), true);
    assert.equal(stopped, 1);
    assert.deepEqual(did, ['look 9,1', 'shield up']);
    against = null;
    assert.equal(await guardStep(bot, { against: () => against, shield }, () => stopped++), false);
    assert.deepEqual(did.slice(2), ['shield down']);
    assert.equal(stopped, 1, 'nothing to block: the move goes on as it was');
    assert.equal(await guardStep(bot, null, () => stopped++), false, 'no guard');
});

test('a retreat stands behind the shield while its guard names something, and lowers it when done', async () => {
    const { bot, did, shield } = guardedBot();
    let steps = 0;
    const outcome = await retreatFrom(bot, {
        from: () => [{ x: 8.5, y: 64, z: 0.5 }], to: 16,
        guard: { against: () => ({ x: 8.5, y: 65.5, z: 0.5 }), shield },
        done: () => ++steps > 3,
    });
    assert.equal(outcome.ended, 'done');
    assert.equal(outcome.blocks, 1, 'raised once, kept up');
    assert.equal(did.filter(d => d === 'shield up').length, 1);
    assert.equal(did.at(-2), 'shield down', 'lowered at the end');
    assert.equal(shield.up, false);
});

test('on Bedrock a retreat behind the shield keeps the sneak key held: letting go of every key would lower it', async () => {
    const { bot, shield } = guardedBot();
    bot.registry = { version: { type: 'bedrock' } };
    const keys = {};
    let sneakLetGo = false;
    bot.setControlState = (key, on) => { if (key === 'sneak' && keys.sneak && !on && shield.up) sneakLetGo = true; keys[key] = on; };
    bot.clearControlStates = () => { if (keys.sneak && shield.up) sneakLetGo = true; for (const key in keys) keys[key] = false; };
    bot.pathfinder.setGoal = () => bot.clearControlStates(); // as the pathfinder does when its goal is dropped
    let steps = 0;
    await retreatFrom(bot, {
        from: () => [{ x: 8.5, y: 64, z: 0.5 }], to: 16,
        guard: { against: () => ({ x: 8.5, y: 65.5, z: 0.5 }), shield },
        done: () => ++steps > 5,
    });
    assert.equal(sneakLetGo, false, 'the sneak was let go while the shield was up');
    assert.equal(keys.sneak, false, 'and let go at the end');
});

// A guarded bot whose 'back' key walks it 0.3 blocks a step away from where it last looked.
function backingBot(cells = {}) {
    const { bot, did, shield } = guardedBot();
    bot.blockAt = world(cells);
    const keys = {};
    let facing = { x: 1, z: 0 };
    bot.lookAt = async point => {
        const dx = point.x - bot.entity.position.x, dz = point.z - bot.entity.position.z, d = Math.hypot(dx, dz) || 1;
        facing = { x: dx / d, z: dz / d };
        did.push(`look ${Math.round(point.x)},${Math.round(point.z)}`);
    };
    bot.setControlState = (key, on) => { keys[key] = on; };
    bot.clearControlStates = () => { for (const key in keys) keys[key] = false; did.push('stand'); };
    const timer = setInterval(() => {
        if (keys.back) bot.entity.position = bot.entity.position.offset(-facing.x * 0.3, 0, -facing.z * 0.3);
    }, 50);
    return { bot, did, shield, keys, stop: () => clearInterval(timer) };
}

test('backing away facing an archer: it walks backwards looking at it, to the distance', async () => {
    const { bot, did, shield, stop } = backingBot();
    try {
        const archer = { x: 8.5, y: 64, z: 0.5 };
        const outcome = await backAwayFacing(bot, {
            from: () => [archer], face: () => ({ ...archer, y: 65.5 }), to: 12, maxMs: 5000,
            guard: { against: () => null, shield },
        });
        assert.equal(outcome.ended, 'far enough');
        assert.ok(bot.entity.position.x < -3, `it went back, west: ${bot.entity.position}`);
        assert.ok(did.filter(d => d.startsWith('look')).every(d => d === 'look 9,1'), 'looking at the archer all the way');
    } finally { stop(); }
});

test('backing away facing an archer into a wall: it stands there facing it, and the shield goes up for a shot', async () => {
    const wall = {};
    for (let z = -3; z <= 3; z++) for (const y of [64, 65]) wall[`-1,${y},${z}`] = 'stone';
    const { bot, did, shield, stop } = backingBot(wall);
    try {
        const archer = { x: 8.5, y: 64, z: 0.5 };
        let shot = false, steps = 0;
        const outcome = await backAwayFacing(bot, {
            from: () => [archer], face: () => ({ ...archer, y: 65.5 }), to: 12, maxMs: 5000,
            guard: { against: () => (shot ? { ...archer, y: 65.5 } : null), shield },
            done: () => { if (++steps === 20) shot = true; return steps > 30; },
        });
        assert.equal(outcome.ended, 'done');
        assert.ok(bot.entity.position.x >= -0.2, `stopped at the wall: ${bot.entity.position}`);
        assert.equal(outcome.blocks, 1, 'the shield went up for the shot');
        assert.ok(did.includes('shield up'));
    } finally { stop(); }
});

test('backing away facing an archer runs out of time only once the shield is down: a shot on its way is blocked first', async () => {
    const wall = {};
    for (let z = -3; z <= 3; z++) for (const y of [64, 65]) wall[`-1,${y},${z}`] = 'stone';
    const { bot, shield, stop } = backingBot(wall);
    try {
        const archer = { x: 8.5, y: 64, z: 0.5 };
        const started = Date.now();
        let loweredAt = null;
        const lower = shield.lower.bind(shield);
        shield.lower = () => { if (shield.up && loweredAt === null) loweredAt = Date.now() - started; return lower(); };
        // A shot due from 100 ms to 600 ms in, the time running out at 300 ms, in the middle of it.
        const outcome = await backAwayFacing(bot, {
            from: () => [archer], face: () => ({ ...archer, y: 65.5 }), to: 12, maxMs: 300,
            guard: { against: () => { const t = Date.now() - started; return t >= 100 && t < 600 ? { ...archer, y: 65.5 } : null; }, shield },
        });
        assert.equal(outcome.ended, 'out of time');
        assert.equal(outcome.blocks, 1);
        assert.ok(loweredAt >= 600, `the shield stayed up until the shot was over, not lowered at ${loweredAt} ms`);
    } finally { stop(); }
});

test('backing away facing an archer whose shots it has blocked: out of time, it ends just after a shot, not just before the next', async () => {
    const wall = {};
    for (let z = -3; z <= 3; z++) for (const y of [64, 65]) wall[`-1,${y},${z}`] = 'stone';
    const { bot, shield, stop } = backingBot(wall);
    try {
        const archer = { x: 8.5, y: 64, z: 0.5 };
        const started = Date.now();
        // Shots due at 100-400 ms and 2300-2600 ms in; the time runs out at 1800 ms, 500 ms before the second.
        const due = t => (t >= 100 && t < 400) || (t >= 2300 && t < 2600);
        const outcome = await backAwayFacing(bot, {
            from: () => [archer], face: () => ({ ...archer, y: 65.5 }), to: 12, maxMs: 1800,
            guard: { against: () => (due(Date.now() - started) ? { ...archer, y: 65.5 } : null), shield },
        });
        const took = Date.now() - started;
        assert.equal(outcome.ended, 'out of time');
        assert.equal(outcome.blocks, 2, 'the second shot was guarded too');
        assert.ok(took >= 2600 && took < 3500, `it ended just after the second shot: ${took} ms`);
    } finally { stop(); }
});

test('a way out: on open ground there is one; in a dead end, walled on every side away from the threat, none', () => {
    const away = { x: 1, z: 0 };
    assert.equal(wayOut(world(), feet, away), true);
    const cells = {};
    for (const [x, z] of [[1, 0], [1, 1], [1, -1], [0, 1], [0, -1]]) for (const y of [64, 65]) cells[`${x},${y},${z}`] = 'stone';
    assert.equal(wayOut(world(cells), feet, away), false);
    // A corner cell believed open (remembered from before the walls went up) is no way out between two walls.
    cells['1,64,1'] = 'air'; cells['1,65,1'] = 'air';
    assert.equal(wayOut(world(cells), feet, away), false, 'no slipping between the walls at a corner');
    delete cells['0,64,1']; delete cells['0,65,1'];
    assert.equal(wayOut(world(cells), feet, away), true, 'a side open is a way out');
});

test('turning to run at a player\'s speed, the bot backs away on the keys at once, before the turn is done', async () => {
    const { bot } = guardedBot();
    const keys = {}, headings = [], reports = [];
    bot.setControlState = (key, on) => { keys[key] = on; };
    bot.clearControlStates = () => { for (const key in keys) keys[key] = false; };
    let turned = null;
    // A turn that takes a while, as at controller speed (the first; later looks are small), and a pacer
    // that walks a heading on the keys.
    bot.lookAt = () => (turned ? Promise.resolve() : new Promise(resolve => { turned = resolve; }));
    answer(bot, KEY_WALK, yaw => headings.push(yaw));
    let checks = 0, keysDuringTurn = null;
    const run = retreatFrom(bot, {
        from: () => [creeperWest], to: 16, report: event => reports.push(event),
        done: () => { if (++checks === 4) { keysDuringTurn = { ...keys }; turned?.(); } return checks > 8; },
    });
    await run;
    assert.ok(keysDuringTurn?.forward && keysDuringTurn.sprint, `walking before the turn was over: ${JSON.stringify(keysDuringTurn)}`);
    assert.ok(Math.abs(headings[0] - (-Math.PI / 2)) < 1e-9, `toward the east, away from the creeper: ${headings}`);
    assert.equal(headings.at(-1), null, 'and the heading let go after');
    assert.equal(reports[0]?.how, 'back', 'its first step is the step back');
});

test('walled in on every side away from the threat, the retreat tells its guard at once, and never turns its back', async () => {
    const { bot, did, shield } = guardedBot();
    const cells = {};
    for (const [x, z] of [[1, 0], [1, 1], [1, -1], [0, 1], [0, -1]]) for (const y of [64, 65]) cells[`${x},${y},${z}`] = 'stone';
    bot.blockAt = world(cells);
    let cornered = false, steps = 0;
    const outcome = await retreatFrom(bot, {
        from: () => [creeperWest], to: 16, done: () => ++steps > 3,
        guard: { shield, cornered: () => { cornered = true; }, against: () => (cornered ? { x: -2.5, y: 65, z: 0.5 } : null) },
    });
    assert.equal(cornered, true, 'the guard was told');
    assert.equal(outcome.blocks, 1, 'the shield went up');
    assert.ok(!did.some(d => /^look 3,/.test(d) || /^look 4,/.test(d)), `it never looked away to the east: ${did}`);
});

// A turn the bot is in the middle of when its action is stopped fails, as bot.look and bot.lookAt do then
// (action_context.js). Turns a move starts and doesn't wait for must not leave that failure with nobody to take it:
// a rejection no one handles ends the whole process.
/** Runs `fn`, and returns the rejections nobody handled while it ran and for a moment after. */
async function unhandledDuring(fn) {
    const unhandled = [];
    const note = reason => unhandled.push(reason?.message ?? String(reason));
    process.on('unhandledRejection', note);
    try {
        try { await fn(); } catch { /* the move's own failure is the caller's to handle */ }
        await new Promise(resolve => setTimeout(resolve, 50));
    } finally {
        process.off('unhandledRejection', note);
    }
    return unhandled;
}
const stoppedTurn = () => new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error('Action cancelled'), { code: 'interrupted' })), 5));

test('a retreat stopped while the bot turns to run leaves no failure unhandled', async () => {
    const bot = {
        entity: { position: new Vec3(0.5, 64, 0.5), yaw: 0, pitch: 0 },
        inventory: { slots: [], items: () => [] },
        blockAt: world(),
        lookAt: stoppedTurn,
        setControlState: () => {},
        clearControlStates: () => {},
        pathfinder: { setGoal: () => {}, setMovements: () => {} },
    };
    answer(bot, KEY_WALK, () => {});
    let steps = 0;
    const unhandled = await unhandledDuring(() => retreatFrom(bot, { from: () => [creeperWest], to: 16, maxMs: 500, done: () => ++steps > 3 }));
    assert.deepEqual(unhandled, []);
});

test('hitting a creeper and stepping back, stopped while the bot turns to it, leaves no failure unhandled', async () => {
    const bot = {
        entity: { position: new Vec3(0.5, 64, 0.5), yaw: 0, pitch: 0 },
        inventory: { slots: [], items: () => [] },
        blockAt: world(),
        lookAt: stoppedTurn,
        setControlState: () => {},
        clearControlStates: () => {},
        attack: async () => {},
        interrupt_code: false,
    };
    answer(bot, KEY_WALK, () => {});
    // Behind the bot and well out of reach: it turns to it, round after round, and is stopped meanwhile.
    const creeper = { position: new Vec3(0.5, 64, 10.5), height: 1.7 };
    setTimeout(() => { bot.interrupt_code = true; }, 120);
    const unhandled = await unhandledDuring(() => hitAndStepBack(bot, { creeper: () => creeper, inReach: () => false }));
    assert.deepEqual(unhandled, []);
});

test('a creeper the bot leaves alone is not hit, and the bot backs off from it all the same', async t => {
  const swung = [];
  const bot = {
    entity: { position: new Vec3(0.5, 64, 0.5), yaw: 0, pitch: 0 },
    inventory: { slots: [], items: () => [] },
    blockAt: world(),
    lookAt: async () => {},
    lookPacer: { walkToward: () => {} },
    setControlState: () => {},
    clearControlStates: () => {},
    pathfinder: { setGoal: () => {}, setMovements: () => {} },
    attack: async target => { swung.push(target.id); },
    interrupt_code: false,
  };
  answer(bot, MOB_RULE, { refusal: mob => (mob.kept ? { who: 'the creeper', text: 'it has a name tag', hint: 'Leave it be.' } : null) });
  t.after(() => answer(bot, MOB_RULE, null));
  // In reach and straight ahead: without the rule this is a hit at once.
  const creeper = { id: 9, position: new Vec3(0.5, 64, -1.0), height: 1.7, kept: true };
  setTimeout(() => { bot.interrupt_code = true; }, 300);
  const outcome = await hitAndStepBack(bot, { creeper: () => creeper, inReach: () => true });
  assert.deepEqual(swung, []);
  assert.equal(outcome.hit, false);
});
