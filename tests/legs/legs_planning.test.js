// SPDX-License-Identifier: CC0-1.0
// Fair legs: the pathfinder plans a route over what the bot has seen, not over every loaded block.
//
// These run the real pathfinder's route search for a stand-in bot in small hand-built worlds, with the
// real perception and (where a test is about remembering) the real world memory. Nothing walks, so no
// server is needed. The test that matters most is the first one: two worlds that look the same from
// where the bot stands, and differ in what it cannot see, must give the same route.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import Vec3 from 'vec3';
import pf from 'mineflayer-pathfinder';
import { fixtureWorld, NO_BUDGETS } from '../helpers/fixture_world.js';
import { planRoute, walkerBot } from '../helpers/walker_bot.js';
import { createPerception } from '../../src/agent/perception/perception.js';
import { resolvePolicy } from '../../src/agent/fairplay/policy.js';
import { wayPriceAt } from '../../src/agent/legs/fair_legs.js';
import { fairLegsOf } from '../../src/agent/legs/points.js';
import { pathfinderLegs } from '../../src/agent/memory/navigator.js';
import { putOnLegs } from '../helpers/legs.js';
import { isClearPath, isEasyPath } from '../../src/agent/library/world.js';
import { attach } from '../helpers/attach.js';
import { javaEdition } from '../../src/agent/edition/java.js';
import { openMemory } from '../../src/agent/memory/store.js';
import { createRecorder } from '../../src/agent/memory/recorder.js';
import { fairPlayAsAtStart } from '../helpers/fair_play_at_start.js';
import { initModes } from '../../src/agent/modes.js';
import { tempDir } from '../helpers/temp_dir.js';

const SCOPE = 'world:legs/overworld';
const near = (x, y, z, range = 1) => new pf.goals.GoalNear(x, y, z, range);

function clock(start = 1_000_000) {
    let t = start;
    const now = () => t;
    now.advance = ms => { t += ms; };
    return now;
}

/**
 * A stone floor at y 0 with the bot standing on it, and whatever `build` adds.
 * @param {(world: object) => void} build
 * @param {object} [options]
 * @param {boolean} [options.memory] - give the bot world memory (true) or only its eyes (false)
 * @param {boolean} [options.legs] - put the bot under fair legs. Without them it plans as stock Mindcraft does
 * @param {number[]} [options.position] - where the bot stands
 * @param {number} [options.yaw] - which way it faces
 * @param {object} [options.edition] - the edition seam's answers for fair legs, in place of the test world's own
 * @param {(ms: number) => Promise<void>} [options.wait] - how fair legs wait, in place of a timer
 */
function setup(build = () => {}, { memory = true, legs = true, position = [0.5, 1, 0.5], yaw, rules = {}, edition, wait } = {}) {
    const world = fixtureWorld({ min: [-64, -12, -64], max: [64, 24, 64] });
    world.fill('stone', [-64, 0, -64], [64, 0, 64]);
    build(world);
    const bot = walkerBot(world, { position, yaw });
    // Seeing all around: these scenes are about planning over what was seen, from every side.
    const policy = resolvePolicy({ fair_play: 'custom', fair_play_custom: { fov_degrees: 360, ...rules } });
    const now = clock();
    let perception, recorder = null, store = null;
    if (memory) {
        store = openMemory({ baseDir: tempDir('legs-'), scope: SCOPE, now, canWalkStraight: (a, b) => recorder.canWalkStraight(a, b) });
        recorder = createRecorder({ bot, memory: store, now, tickBudgetMs: Infinity });
        perception = createPerception({ bot, rules: policy, memory: recorder.view, now, ...NO_BUDGETS });
        recorder.attach(perception);
        recorder.listen();
    } else {
        perception = createPerception({ bot, rules: policy, now, ...NO_BUDGETS });
    }
    // The tests call check() themselves, and time stands still unless a test moves it.
    const handle = legs ? putOnLegs(bot, { getPerception: () => perception, clock: now, checkEveryMs: 0, ...(edition ? { edition } : {}), ...(wait ? { wait } : {}) }) : null;
    /** The bot looks over everything around it, as the recorder does a few times a second in the game. */
    const lookAround = () => { bot.emit('blockUpdate', null, { position: bot.entity.position }); recorder?.tick(); };
    /** Puts the bot somewhere else and lets a moment pass, so nothing it believed a moment ago is reused. */
    const standAt = (x, y, z) => { bot.moveTo(x, y, z); now.advance(1000); };
    return { world, bot, perception, recorder, store, legs: handle, now, lookAround, standAt };
}

/** The moves the pathfinder would consider from a cell, as { "x,y,z": { cost, dig, place } }, cheapest kept. */
function movesFrom(movements, x, y, z, remainingBlocks = 0) {
    const moves = {};
    for (const move of movements.getNeighbors({ x, y, z, remainingBlocks })) {
        if (moves[move.hash] && moves[move.hash].cost <= move.cost) continue;
        moves[move.hash] = { cost: Number(move.cost.toFixed(3)), dig: move.toBreak.length, place: move.toPlace.length };
    }
    return moves;
}

// A long bank of dirt across the bot's way, nine blocks thick, with the goal on the far side. In one world
// the bank is solid. In the other it is a shell one block thick round a hollow, which nothing outside can
// see into. From where the bot stands the two look exactly alike.
const bank = hollow => world => {
    world.fill('dirt', [6, 1, -14], [14, 4, 14]);
    if (hollow) world.fill('air', [7, 1, -13], [13, 3, 13]);
};
const BEYOND_BANK = near(20, 1, 0);

test('the route is the same whatever the cells the bot has not seen hold', () => {
    // First, why this matters: the stock pathfinder reads every loaded block, so it knows which bank is
    // hollow. It cuts through the hollow one and walks round the solid one.
    const stock = [true, false].map(hollow => {
        const { bot } = setup(bank(hollow), { legs: false });
        return planRoute(bot, new pf.Movements(bot), BEYOND_BANK);
    });
    assert.equal(stock[0].status, 'success');
    assert.equal(stock[1].status, 'success');
    assert.notDeepEqual(stock[0].cells, stock[1].cells, 'stock planning tells the two banks apart');
    assert.ok(stock[0].cells.includes('10,1,0') && !stock[1].cells.includes('10,1,0'), 'it goes through the hollow one only');

    // Under fair legs the bot cannot tell them apart, so it must plan the same way through both.
    for (const memory of [true, false]) {
        const fair = [true, false].map(hollow => {
            const { bot, lookAround } = setup(bank(hollow), { memory });
            lookAround();
            return planRoute(bot, new pf.Movements(bot), BEYOND_BANK);
        });
        assert.equal(fair[0].status, 'success');
        assert.deepEqual(fair[0].cells, fair[1].cells, `the same route through both banks (world memory ${memory ? 'on' : 'off'})`);
        assert.equal(fair[0].cost, fair[1].cost);
        // And it takes the bank for solid behind the face it can see, as a person does, so it doesn't plan a
        // tunnel into it that would stop a block or two in: it goes over the bank, four blocks high.
        const dug = fair[1].path.flatMap(step => step.toBreak.map(p => `${p.x},${p.y},${p.z}`));
        assert.deepEqual(dug, [], 'no tunnel into the bank');
    }
});

test('a cell never seen counts as open ground: fit to walk through and fit to stand on', () => {
    // Deep inside a block of stone the bot has only seen the outside of. Every move from there, in every
    // direction and up and down, is an ordinary step that digs and places nothing.
    const { bot, lookAround } = setup(w => w.fill('stone', [20, 1, 20], [40, 12, 40]));
    lookAround();
    const moves = movesFrom(new pf.Movements(bot), 30, 6, 30);
    const flat = Number(Math.SQRT2.toFixed(3));
    for (const [cell, cost] of [['31,6,30', 1], ['29,6,30', 1], ['30,6,31', 1], ['30,6,29', 1],          // straight on
        ['31,6,31', flat], ['29,6,29', flat], ['31,6,29', flat], ['29,6,31', flat],                     // slantwise
        ['31,7,30', 4], ['30,7,29', 4],                                                                 // a step up (onto ground never seen: 2 more)
        ['30,5,30', 1]]) {                                                                              // straight down
        assert.deepEqual(moves[cell], { cost, dig: 0, place: 0 }, `to ${cell}`);
    }
    // A drop to the side lands where the bot can't see, and it looks before it drops (the next test).
    assert.equal(moves['31,5,30'], undefined, 'no drop onto ground never seen');
    // The pinned pathfinder squares corners: no slantwise step past a cell that isn't open. That must not
    // take the slantwise steps over unseen ground away (the ones checked above), or a long trip through the
    // unknown would be searched as a staircase of right angles.

    // The same spot for a bot without fair legs is solid stone: every way out is dug.
    const stock = setup(w => w.fill('stone', [20, 1, 20], [40, 12, 40]), { legs: false });
    const stockMoves = movesFrom(new pf.Movements(stock.bot), 30, 6, 30);
    assert.ok(Object.values(stockMoves).every(move => move.dig > 0), 'stock planning knows it is stone');
});

test('a drop is planned only onto ground the bot has seen: off a ledge whose foot is hidden, it is not', () => {
    // The floor ends at x 3, and the ground below is 20 blocks down. Standing back from the edge the bot sees
    // the air past it, but not the cells just under the lip, which the floor hides. Taken for open ground,
    // those had the route drop two blocks onto ground that isn't there: off a ledge, as a player never would.
    const { bot, lookAround, standAt } = setup(w => {
        w.fill('air', [4, -12, -64], [64, 0, 64]);
        w.fill('stone', [4, -12, -64], [64, -12, 64]);
    });
    standAt(1.5, 1, 0.5);
    lookAround();
    const movements = new pf.Movements(bot);
    movements.maxDropDown = 2;
    const moves = movesFrom(movements, 3, 1, 0);
    assert.equal(moves['4,1,0'], undefined, 'no walking onto the air it sees past the edge');
    for (const cell of Object.keys(moves)) assert.ok(Number(cell.split(',')[0]) <= 3, `no step off the edge, to ${cell}`);

    // A ledge a block high whose foot it has seen, looking down from the edge, is dropped off as before.
    const low = setup(w => { w.fill('air', [4, 0, -64], [64, 0, 64]); w.fill('stone', [4, -1, -64], [64, -1, 64]); });
    low.standAt(3.5, 1, 0.5);
    low.lookAround();
    const lowMoves = new pf.Movements(low.bot);
    lowMoves.maxDropDown = 2;
    assert.deepEqual(movesFrom(lowMoves, 3, 1, 0)['4,0,0'], { cost: 1, dig: 0, place: 0 }, 'down onto the ground it sees');
});

test('next to the bot, a step lands only on ground it has seen; further on, ground never seen is still open ground', () => {
    // The floor ends at x 2, over a shaft 12 deep. The bot stands a step back from its rim looking along it,
    // through a player's screen, so the shaft beside it is out of view (the cells it touches it knows). Taken for open ground, the air there had a
    // route step sideways off the rim at the bot's own level.
    const shaft = w => { w.fill('air', [2, -11, -64], [64, 0, 64]); };
    for (const yaw of [0, Math.PI]) {
        const { bot, legs, lookAround } = setup(shaft, { position: [0.5, 1, 0.5], yaw, rules: { fov_degrees: 70 } });
        lookAround();
        assert.equal(legs.believed(2, 0, 0).unseen, true, 'the shaft beside the bot is out of view');
        const movements = new pf.Movements(bot);
        const moves = movesFrom(movements, 1, 1, 0);
        for (const cell of Object.keys(moves)) assert.ok(Number(cell.split(',')[0]) <= 1, `no step out over the shaft, to ${cell}`);
        // The same unseen ground further away (behind the bot, out of view) is planned over as before: the bot
        // will see it before it gets there.
        const far = [10, -10].find(z => legs.believed(2, 0, z).unseen);
        assert.ok(far, 'ground out of view ten blocks away');
        assert.ok(movesFrom(movements, 1, 1, far)[`2,1,${far}`], 'a step onto ground never seen, further on');
    }
});

test('a step on from a cell next to the bot that it drops down to needs ground it has seen, as a step next to it does', () => {
    // A slope down east, a block a step: the bot stands on its top (y 3), then y 2, then the floor at y 1, and the
    // floor goes on east past where the bot can make out (it sees five blocks, and remembers nothing): it takes
    // that floor to be there, behind the face of the slope it sees, as it took the rim of a canyon. A route down
    // the slope drops twice and runs on east from the floor: that step is nearly four blocks off, further on by
    // distance, but the bot is in the air from the first drop until it lands on the floor, and can't stop or look
    // again on the way.
    const slope = w => { w.fill('stone', [-64, 1, -64], [0, 2, 64]); w.fill('stone', [1, 1, -64], [1, 1, 64]); };
    const { bot, legs, lookAround } = setup(slope, { memory: false, position: [-0.3, 3, 0.5], rules: { sight_distance: 5.3 } });
    lookAround();
    assert.ok(!legs.believed(1, 1, 0).unseen && !legs.believed(2, 0, 0).unseen, 'the slope is in sight');
    assert.equal(legs.believed(3, 0, 0).inferred, true, 'the floor past it is only taken to be there, behind the face of the slope');
    const movements = new pf.Movements(bot);
    assert.ok(movesFrom(movements, 0, 3, 0)['1,2,0'] && movesFrom(movements, 1, 2, 0)['2,1,0'], 'the slope down is planned');
    assert.equal(movesFrom(movements, 2, 1, 0)['3,1,0'], undefined, 'no step on off the foot of the drops onto ground it hasn\'t looked at');
    // From further back up the slope, the drops are ahead of the bot, not under way: the step on is further on.
    bot.moveTo(-3.5, 3, 0.5);
    assert.ok(movesFrom(new pf.Movements(bot), 2, 1, 0)['3,1,0'], 'from back up the slope, the step is planned and weighed again on the way');
    legs.stop();
});

test('a step onto ground whose top is still over the bot\'s eyes is kept: up a ladder, the top of the tower is seen from the top', () => {
    // A tower five blocks high. The bot hangs on its side, under the lip, facing it through a player's screen:
    // the top of the tower is over its eyes, hidden by the tower's own edge.
    const tower = w => { w.fill('stone', [4, 1, -1], [6, 5, 1]); };
    const { bot, legs, lookAround, standAt } = setup(tower, { position: [3.5, 4.3, 0.5], yaw: -Math.PI / 2, rules: { fov_degrees: 70 } });
    lookAround();
    const top = legs.believed(5, 5, 0);
    assert.ok(top.unseen || top.inferred, 'the top of the tower has not been looked at');
    const movements = new pf.Movements(bot);
    assert.deepEqual(movesFrom(movements, 4, 6, 0)['5,6,0'], { cost: 1, dig: 0, place: 0 }, 'the step along the top is still ahead, and kept');
    // Up at the top with its back to the tower, its eyes are over that ground and it has not looked: no step.
    bot.entity.yaw = Math.PI / 2;
    standAt(3.5, 5.2, 0.5);
    const still = legs.believed(5, 5, 0);
    assert.ok(still.unseen || still.inferred, 'nor has it been looked at from up there');
    assert.equal(movesFrom(new pf.Movements(bot), 4, 6, 0)['5,6,0'], undefined, 'next to the bot, with its eyes over the ground, the step needs ground it has seen');
});

test('a cell the pathfinder has moved to the spot to stand on is weighed as the cell the search chose', () => {
    // A search that takes more than one tick hands over the best part of a route so far, and the pathfinder
    // rewrites each step of it into the exact spot to stand on: the middle of the block, x and z half a block
    // on. The last of those steps is the cell the search goes on from at the next tick.
    const { bot, legs, lookAround } = setup(() => {}, { position: [0.5, 1, 0.5], yaw: 0, rules: { fov_degrees: 70 } });
    lookAround();
    const z = [10, -10].find(side => [[0, side], [-1, side], [0, side - 1]].every(([x, at]) => legs.believed(x, 0, at).unseen));
    assert.ok(z, 'ground out of view ten blocks away');
    const movements = new pf.Movements(bot);
    const asChosen = movesFrom(movements, 0, 1, z);
    assert.ok(asChosen[`-1,1,${z}`] && asChosen[`0,1,${z - 1}`], 'steps onto ground never seen, further on');
    const moved = {};
    for (const move of movements.getNeighbors({ x: 0.5, y: 1, z: z + 0.5, remainingBlocks: 0, hash: `0,1,${z}` })) {
        if (!moved[move.hash] || moved[move.hash].cost > move.cost) moved[move.hash] = { cost: Number(move.cost.toFixed(3)), dig: move.toBreak.length, place: move.toPlace.length };
    }
    assert.deepEqual(moved, asChosen, 'the same steps at the same prices: none taken for a jump of a block and a half');
});

test('a jump across a gap lands only on ground the bot has seen, however far ahead, never up a block, and costs more', () => {
    // The library's parkour jumps a gap of up to four blocks, and needs the gap open to plan it: a gap the bot
    // saw, with ground never seen on its far side. Routes jumped a shaft that way and fell in. The filter is
    // asked straight about such jumps, far from the bot, with the ground at the landing seen or not.
    const { legs } = setup();
    const node = { x: 20, y: 1, z: 0 };
    const move = (x, y, z) => ({ x, y, z, toBreak: [], toPlace: [] });
    const unseen = { name: 'air', unseen: true }, stone = { name: 'stone', physical: true };
    // Seen stone everywhere (so the gap has a floor), but for the ground at the landings, which is as given.
    const movements = ground => ({ maxDropDown: 4, getBlock: (pos, dx, dy) => (dy === -1 && pos.x >= 23 ? ground : stone) });
    const kept = (ground, moves) => legs.withoutBlindDrops(movements(ground), node, moves).map(m => `${m.x},${m.y},${m.z}`);
    assert.deepEqual(kept(unseen, [move(23, 1, 0), move(24, 2, 0), move(23, 1, 1)]), [], 'no jump for ground never seen');
    assert.deepEqual(kept(stone, [move(23, 1, 0), move(24, 1, 0)]), ['23,1,0', '24,1,0'], 'jumps for ground it has seen');
    // But not up a block across a gap, which the bot misses often; a player climbs there by the slope instead.
    assert.deepEqual(kept(stone, [move(22, 2, 0), move(23, 2, 0)]), [], 'no jump up across a gap');
    // And a jump costs more than the pathfinder's one block's walk, so it is taken only where it saves a way round.
    const jump = { ...move(23, 1, 0), cost: 1 }, walk = { ...move(21, 1, 0), cost: 1 };
    legs.priceSteps({ ...movements(stone), canDig: true }, node, [jump, walk]);
    assert.ok(jump.cost >= walk.cost + 2, `a jump costs more (${jump.cost} against ${walk.cost})`);
    assert.deepEqual(kept(unseen, [move(21, 1, 0)]), ['21,1,0'], 'a plain step far ahead onto open ground stays');
    // Nor across a gap with no floor seen close under it: a jump can fall short. Here the gap at x 21 and 22
    // is open air for fifty blocks, and the far side is ground the bot has seen.
    const air = { name: 'air', safe: true };
    const overShaft = { maxDropDown: 4, getBlock: (pos, dx, dy) => (pos.x + dx >= 21 && pos.x + dx <= 22 && dy < 0 ? air : stone) };
    assert.deepEqual(legs.withoutBlindDrops(overShaft, node, [move(23, 1, 0)]), [], 'no jump over a deep shaft');
});

test('no jump across a gap from a low block up to higher ground: an ice crystal in shallow water', () => {
    // The bot stands on a block in a pool one deep, with firm ground four blocks off across the water. Its cell is over
    // the block it stands on, however low that is, so the search calls the jump level.
    const jumpsFrom = (name, props = null) => {
        const { bot, lookAround } = setup(w => {
            w.fill('stone', [-8, 1, -8], [12, 1, 8]);
            w.fill('water', [-3, 1, -3], [3, 1, 3]);
            w.set(name, 0, 1, 0, props);
        }, { position: [0.5, 2, 0.5] });
        lookAround();
        return Boolean(movesFrom(new pf.Movements(bot), 0, 2, 0)['4,2,0']);
    };
    assert.equal(jumpsFrom('packed_ice'), true, 'off a full block the jump is there to plan');
    assert.equal(jumpsFrom('farmland'), true, 'and off farmland, a sixteenth lower');
    assert.equal(jumpsFrom('ice_crystal', { facing: 'up' }), false, 'off a crystal the bot falls short');
    assert.equal(jumpsFrom('smooth_stone_slab', { type: 'bottom' }), false, 'and off a slab');
});

test('a block set down costs the time it takes: a bot with blocks walks round a wall it could build over', () => {
    // A wall two blocks high and eleven long across the way, on open stone, and a bot carrying cobblestone. Over
    // the wall is one block set down and three jumps; round its end is six blocks more of walking. The
    // pathfinder prices the block at one block's walk, and takes the way over.
    const { bot, legs, lookAround, standAt } = setup(w => w.fill('stone', [4, 1, -5], [4, 2, 5]));
    bot.inventory.items = () => [{ type: bot.registry.itemsByName.cobblestone.id, name: 'cobblestone', count: 32 }];
    // The ground past the wall, seen from beside its end, and the bot back before the middle of it.
    standAt(4.5, 1, 9.5);
    lookAround();
    standAt(0.5, 1, 0.5);
    lookAround();
    const route = planRoute(bot, new pf.Movements(bot), near(8, 1, 0, 0));
    assert.equal(route.status, 'success');
    const placed = route.path.reduce((sum, step) => sum + (step.toPlace?.length ?? 0), 0);
    assert.equal(placed, 0, `it walks round, setting down nothing: ${route.cells.join(' ')}`);
    // The price itself: each block a step sets down adds the same.
    const move = toPlace => ({ x: 1, y: 1, z: 0, cost: 1, toBreak: [], toPlace });
    const plain = move([]), one = move([{ x: 1, y: 0, z: 0 }]), two = move([{ x: 1, y: 0, z: 0 }, { x: 1, y: 1, z: 0 }]);
    legs.priceSteps(new pf.Movements(bot), { x: 0, y: 1, z: 0 }, [plain, one, two]);
    assert.ok(one.cost - plain.cost >= 4, `a block set down costs several blocks' walk (${one.cost} against ${plain.cost})`);
    assert.equal(two.cost - one.cost, one.cost - plain.cost, 'and each block the same');
});

test('the bot steps off a bank into water it sees, though the bank hides the bed of it', () => {
    // A strip of water one block wide in level ground, as sugar cane grows by. From beside it the bot sees the water and
    // not the floor under it. A cut piece of cane that sank there could not be fetched: no way led into the water.
    const strip = w => {
        w.fill('stone', [-20, 1, -20], [20, 1, 20]);
        w.fill('water', [-4, 1, 0], [-4, 1, 4]);
    };
    const { bot, lookAround } = setup(strip, { position: [-1.5, 2, 3.5] });
    lookAround();
    const movements = new pf.Movements(bot);
    movements.canDig = false;
    const bed = movements.getBlock({ x: -4, y: 0, z: 2 }, 0, 0, 0);
    assert.ok(bed.unseen || bed.inferred, `the bed is out of sight (${bed.name})`);
    const route = planRoute(bot, movements, new pf.goals.GoalNear(-4, 1, 2, 0));
    assert.equal(route.status, 'success', route.cells.join(' '));

    // Two blocks down it is a well: a drop to somewhere the bot can't step out of again, and it wants its bed seen.
    const well = setup(w => { w.fill('stone', [-20, 1, -20], [20, 2, 20]); w.fill('air', [-4, 2, 0], [-4, 2, 4]); w.fill('water', [-4, 1, 0], [-4, 1, 4]); }, { position: [-1.5, 3, 3.5] });
    well.lookAround();
    const down = new pf.Movements(well.bot);
    down.canDig = false;
    assert.notEqual(planRoute(well.bot, down, new pf.goals.GoalNear(-4, 1, 2, 0)).status, 'success');
});

test('a waterfall is swum into only with ground seen close under it', () => {
    // Falling water carries a swimmer down with it, off whatever ledge it falls from. Routes swam down the falls
    // in a shaft and went over. The filter is asked straight about a step into falling water far from the bot,
    // with the water falling ten blocks or onto a ledge just below.
    const { legs } = setup();
    const node = { x: 20, y: 1, z: 0 };
    const falling = { name: 'water', liquid: true, safe: true, getProperties: () => ({ level: 8 }) };
    const stone = { name: 'stone', physical: true };
    const movements = depth => ({ maxDropDown: 4, getBlock: (pos, dx, dy) => {
        const y = pos.y + dy;
        return pos.x !== 21 ? stone : y > 1 - depth ? falling : stone;
    } });
    const step = { x: 21, y: 1, z: 0, toBreak: [], toPlace: [] };
    assert.deepEqual(legs.withoutBlindDrops(movements(10), node, [step]), [], 'not into falls ten blocks high');
    assert.equal(legs.withoutBlindDrops(movements(3), node, [step]).length, 1, 'into falls onto a ledge just below');
});

test('a waterfall is never swum up, even where it runs across a ledge every few blocks', () => {
    // Down a mountain's stepped face the water runs across each ledge and falls again, so ground was always close
    // under the next step up, and routes swam up the falls: bots came out on a ledge twenty blocks up with no way
    // on, or lost the stream forty blocks up and fell. A cascade at x 21: falling water, with a ledge of running
    // water two blocks down.
    const { legs } = setup();
    const falling = { name: 'water', liquid: true, safe: true, getProperties: () => ({ level: 8 }) };
    const running = { name: 'water', liquid: true, safe: true, getProperties: () => ({ level: 3 }) };
    const stone = { name: 'stone', physical: true };
    const movements = { maxDropDown: 4, getBlock: (pos, dx, dy) => {
        const y = pos.y + dy;
        return pos.x !== 21 ? stone : y === -1 ? running : y < -1 ? stone : falling;
    } };
    const node = { x: 21, y: 1, z: 0 };
    const up = { x: 21, y: 2, z: 0, toBreak: [], toPlace: [] };
    assert.deepEqual(legs.withoutBlindDrops(movements, node, [up]), [], 'not up the falls');
    // Into it from the side, level, with the ledge close under: as before.
    const side = { x: 21, y: 1, z: 0, toBreak: [], toPlace: [] };
    assert.equal(legs.withoutBlindDrops(movements, { x: 20, y: 1, z: 0 }, [side]).length, 1, 'into the falls over the ledge');
});

test('a walk out of a hollow swims up a waterfall, and no other walk does', () => {
    // Falls ten blocks high into the bottom of a hollow, and falls of twenty beside them.
    const { bot, legs } = setup();
    const falling = { name: 'water', liquid: true, safe: true, getProperties: () => ({ level: 8 }) };
    const running = { name: 'water', liquid: true, safe: true, getProperties: () => ({ level: 1 }) };
    const stone = { name: 'stone', physical: true }, open = { name: 'air' };
    const falls = (height, over = running) => ({ maxDropDown: 4, scafoldingBlocks: [], getBlock: (pos, dx, dy) => {
        const y = pos.y + dy;
        return pos.x + dx !== 21 ? open : y < 1 ? stone : y <= height ? falling : over;
    } });
    const up = () => ({ x: 21, y: 4, z: 0, cost: 2, toBreak: [], toPlace: [] }), node = { x: 21, y: 3, z: 0 };
    const kept = movements => legs.withoutBlindDrops(movements, node, [up()]).length;
    bot.pathfinder.setGoal(new pf.goals.GoalNear(40, 20, 0, 1));
    assert.equal(kept(falls(10)), 0, 'a walk to somewhere goes up beside them');
    bot.pathfinder.setGoal(Object.assign(new pf.goals.GoalNear(40, 20, 0, 1), { climbsOut: true }));
    assert.equal(kept(falls(10)), 1, 'a walk out of a hollow goes up them');
    assert.equal(kept(falls(20)), 0, 'not up falls it would not live through falling from');
    assert.equal(kept(falls(10, stone)), 0, 'nor up against a roof');
    const over = { x: 21, y: 9, z: 0, cost: 2, toBreak: [], toPlace: [] };
    assert.equal(legs.withoutBlindDrops({ ...falls(10), getBlock: (pos, dx, dy) => (pos.y + dy < 1 ? stone : pos.y + dy <= 10 ? falling : running) },
        { x: 20, y: 9, z: 0 }, [over]).length, 1, 'and across from one stream of them into the next, high up');
});

test('on a walk out of a hollow, a cell never seen right over falling water is taken for water', () => {
    // Falls down a shaft, whose top is hidden from the bot by the lip of the opening it sees them through.
    const { bot, legs, lookAround, standAt } = setup(w => {
        w.fill('stone', [5, 1, -6], [12, 14, 6]).fill('air', [5, 1, 0], [6, 4, 0]);
        for (let y = 1; y <= 9; y++) w.set('water', 6, y, 0, { level: 8 });
        w.set('water', 6, 10, 0);
    });
    lookAround();
    let top = 1;
    while (legs.cellNote(6, top + 1, 0) === 'water') top++;
    assert.ok(top < 9, `the top of the falls is out of sight (seen to y ${top})`);
    assert.notEqual(legs.cellNote(6, top + 1, 0), 'water~ overFalls', 'not on any other walk');
    bot.pathfinder.setGoal(Object.assign(new pf.goals.GoalNear(40, 20, 0, 1), { climbsOut: true }));
    standAt(0.5, 1, 0.5);
    assert.equal(legs.cellNote(6, top + 1, 0), 'water~ overFalls');
});

test('a waterfall the bot has seen is still one when it is out of sight, though memory keeps water by its name alone', () => {
    // Falls down the face of a wall at x 5, seen from near by, then remembered from forty blocks off. World memory
    // gives the cells back as plain water, which reads as still, and a route swam up them: at the falls it found
    // them falling, was planned again from where they were out of sight, and went up them again.
    const { world, bot, legs, lookAround, standAt } = setup(w => {
        w.fill('stone', [6, 1, -2], [8, 8, 2]);
        for (let y = 1; y <= 8; y++) w.set('water', 5, y, 0, { level: 8 });
    });
    const ups = () => Object.keys(movesFrom(new pf.Movements(bot), 5, 3, 0)).filter(hash => hash === '5,4,0');
    lookAround();
    assert.deepEqual(ups(), [], 'no step up the falls in view');
    standAt(-40.5, 1, 0.5);
    assert.notEqual(legs.believed(5, 4, 0).rememberedAt, undefined, 'out of sight, the falls are remembered');
    assert.deepEqual(ups(), [], 'nor up the falls it remembers');
    // Seen again as still water, a column of springs where the falls were, it is water to swim up through, and
    // stays so out of sight.
    for (let y = 1; y <= 8; y++) world.set('water', 5, y, 0);
    standAt(0.5, 1, 0.5);
    lookAround();
    assert.notDeepEqual(ups(), [], 'still water there now is swum up');
    standAt(-40.5, 1, 0.5);
    assert.notDeepEqual(ups(), [], 'and remembered as it is now');
});

test('next to the bot, a step straight down through cells never seen is a fall: it lands only on ground seen', () => {
    // A pit from x 4, twelve deep, and the bot on its rim. It sees the air at the top of the pit, but not far down
    // the wall under its feet, which the rim hides. Cells never seen are open ground, both air and floor, and the
    // library made a stair of them straight down that column, a free step at each cell: a bot went down one and
    // fell 28 blocks.
    const { bot, legs, lookAround, standAt } = setup(w => w.fill('air', [4, -11, -3], [6, 0, 3]));
    standAt(3.5, 1, 0.5);
    lookAround();
    assert.ok(legs.believed(4, -3, 0).unseen, 'the wall under the rim is out of sight');
    const movements = new pf.Movements(bot);
    for (let y = 0; y >= -6; y--)
        assert.equal(movesFrom(movements, 4, y, 0)[`4,${y - 1},0`], undefined, `no step down from 4,${y},0`);
    // Far from the bot, the same step is how a route gets downhill across land it hasn't seen, and stays.
    const far = setup(w => w.fill('stone', [20, 1, 20], [40, 12, 40]));
    far.lookAround();
    assert.deepEqual(movesFrom(new pf.Movements(far.bot), 30, 6, 30)['30,5,30'], { cost: 1, dig: 0, place: 0 });
});

test('a long drop is planned only into still water seen to be deep, not into a trickle or a falling stream', () => {
    // A shaft from x 2, its stone floor at y -10, with water on the floor ten blocks below the rim: a pool one
    // block deep or two, or a stream falling down it (water at level 8). The library lets a route drop any
    // height into any of them.
    const shaft = (depth, level = 0) => w => {
        w.fill('air', [2, -9, -64], [64, 0, 64]);
        w.fill('stone', [2, -10, -64], [64, -10, 64]);
        for (let x = 4; x <= 9; x++) for (let z = -2; z <= 2; z++) for (let y = -9; y <= -10 + depth; y++) w.set('water', x, y, z, { level });
    };
    const drops = (depth, level) => {
        // The bot stands back on the rim and looks across and down the shaft. The drop asked about is one out
        // in the shaft, over the water (the rim hides the foot of its own wall).
        const { bot, lookAround } = setup(shaft(depth, level), { position: [1.5, 1, 0.5] });
        lookAround();
        return Object.keys(movesFrom(new pf.Movements(bot), 5, 1, 0)).filter(cell => Number(cell.split(',')[1]) < -3);
    };
    assert.deepEqual(drops(1), [], 'no jump into a puddle ten blocks down');
    assert.deepEqual(drops(2, 8), [], 'nor into a stream falling down the shaft');
    assert.ok(drops(2).length > 0, 'a jump into a still pool two deep, as the library plans it');
});

test('a long way down is planned down a column of vines the bot has seen, and not down vines it never saw', () => {
    // A stone wall at x 4, eight blocks high, hung with vines on its west face all the way down.
    const wall = w => { w.fill('stone', [4, 1, -2], [6, 8, 2]); w.fill('vine', [3, 1, 0], [3, 8, 0]); };
    const down = (seenFromBelow) => {
        const { bot, lookAround, standAt } = setup(wall);
        if (seenFromBelow) lookAround(); // from the ground in front of the wall: the vines and their foot
        standAt(4.5, 9, 0.5);
        lookAround();
        return Object.keys(movesFrom(new pf.Movements(bot), 4, 9, 0)).filter(cell => Number(cell.split(',')[1]) < 5);
    };
    assert.deepEqual(down(true), ['3,1,0'], 'down the vines to their foot, eight blocks below');
    assert.deepEqual(down(false), [], 'from the top alone the vines below the lip are never seen: no way down');
});

test('a cell never seen under water the bot has seen is taken for water, not for ground to walk on', () => {
    // A lake 12 deep, its surface at y 0, from x 4 out past what the bot can see. Taken for open ground,
    // the cells under the surface had a route across walk on a floor just under it: the bot sank and drowned.
    const { bot, legs, lookAround, perception } = setup(w => {
        w.fill('water', [4, -11, -64], [64, 0, 64]);
        w.fill('stone', [4, -12, -64], [64, -12, 64]);
    });
    lookAround();
    // Somewhere the bot sees the surface but not what is under it.
    let cell = null;
    for (let x = 10; x < 30 && !cell; x++) {
        if (perception.believedAt(x, 0, 0, 24)?.name !== 'water') continue;
        for (let y = -1; y > -11; y--) if (!perception.believedAt(x, y, 0, 24)) { cell = [x, y, 0]; break; }
    }
    assert.ok(cell, 'a cell under the surface the bot has not seen');
    const below = legs.believed(...cell);
    assert.equal(below.name, 'water', 'taken for water');
    assert.ok(below.inferred, 'and marked as a guess');
    const moves = new pf.Movements(bot);
    assert.equal(moves.getBlock(new Vec3(...cell), 0, 0, 0).physical, false, 'nothing to stand on');

    // Under ground the bot has seen the top of, a cell never seen is ground (the next test), not water.
    const dry = setup();
    dry.lookAround();
    assert.equal(dry.legs.believed(10, -6, 0).name, 'stone');
});

test('underground, a cell never seen is taken for rock; on the surface, for open ground', () => {
    // A closed cave room, seven across and three high, in a mass of stone. The test world sends no light, as
    // Bedrock doesn't, so it is the stone roof the bot sees over its head that tells it it is underground.
    const cave = setup(w => {
        w.fill('stone', [-12, 1, -12], [12, 8, 12]);
        w.fill('air', [-3, 1, -3], [3, 3, 3]);
    });
    cave.lookAround();
    const behind = cave.legs.believed(7, 2, 0); // well behind the wall at x 4, past the walled-in cell
    assert.equal(behind.name, 'stone', 'rock goes on past what the bot can see');
    assert.ok(behind.inferred && !behind.unseen, 'taken for rock, marked as a guess');
    assert.equal(cave.legs.believed(2, 2, 0).name, 'air', 'and the cave it sees is open');
    // A way out of the room through the rock digs every cell of it, not just the face and the cell behind.
    const out = planRoute(cave.bot, new pf.Movements(cave.bot), near(9, 1, 0));
    assert.equal(out.status, 'success');
    const dug = out.path.reduce((n, step) => n + step.toBreak.length, 0);
    assert.ok(dug >= 10, `it plans to dig its way all through the rock (${dug} blocks)`);

    // On open ground, the land the bot hasn't seen is still taken for walkable.
    const land = setup();
    land.lookAround();
    assert.ok(land.legs.believed(40, 1, 40).unseen, 'far land, never seen: open ground');
});

test('rock taken for rock only because the bot is underground is open ground again once it is not', () => {
    // The closed cave room again. Behind the wall the bot sees, the rock is taken to go on a few blocks, and that
    // stays. Farther in, a cell is rock only because the bot is underground, and no face it saw says so: with the
    // roof gone and the bot under the open sky, that cell is the open ground any unseen land is.
    const { world, legs, lookAround, now } = setup(w => {
        w.fill('stone', [-12, 1, -12], [30, 8, 12]);
        w.fill('air', [-3, 1, -3], [3, 3, 3]);
    });
    lookAround();
    assert.equal(legs.underground(), 'stone', 'the bot is underground');
    for (const x of [7, 16, 20]) assert.equal(legs.believed(x, 2, 0).boundingBox, 'block', `underground, rock at ${x}`);
    world.fill('air', [-3, 4, -3], [3, 8, 3]);
    now.advance(1000);
    lookAround();
    assert.equal(legs.underground(), null, 'with the roof gone it is not underground');
    assert.equal(legs.believed(7, 2, 0).boundingBox, 'block', 'behind the wall it sees: still rock');
    for (const x of [16, 20]) assert.ok(legs.believed(x, 2, 0).unseen, `far in, never seen: open ground again (${x})`);
});

test('coming up out of the deep rock to where daylight falls in, what lies well under it is still rock', () => {
    // A bot digs its way up from a cave and breaks through to the daylight, or under a pond the light falls through. The
    // land beyond at its own height may be open. What it came up through isn't: taken for open ground too, the way on
    // led back down the whole stair and out through the hill's foot.
    const { world, legs, lookAround, standAt } = setup(w => {
        w.fill('stone', [-30, -12, -30], [40, 14, 30]);
        w.fill('air', [-1, -9, -1], [1, -7, 1]);
        w.fill('air', [0, -9, 0], [0, 3, 0]);
        w.fill('air', [-1, 3, -1], [1, 5, 1]);
    }, { position: [0.5, -9, 0.5] });
    lookAround();
    standAt(1.5, 3, 0.5);
    lookAround();
    assert.equal(legs.underground(), 'stone');
    world.fill('air', [2, 4, 0], [4, 14, 0]);
    standAt(1.5, 3, 0.5);
    lookAround();
    assert.equal(legs.underground(), null, 'daylight falls in beside it');
    assert.ok(legs.believed(25, 3, 0).unseen, 'at its height the land beyond is open');
    assert.ok(legs.believed(25, 0, 0).unseen, 'and a little under it');
    for (const y of [-2, -8]) assert.equal(legs.believed(25, y, 0).boundingBox, 'block', `rock down at ${y}`);
    world.fill('air', [-3, 6, -3], [4, 14, 3]);
    standAt(1.5, 3, 0.5);
    lookAround();
    assert.ok(legs.believed(25, -8, 0).unseen, 'under the open sky a valley may lie there');
});

test('a bot that dug up into a lake is underground still, whatever daylight it saw through the water, until it is out under the sky', () => {
    // A lake four deep in a mass of stone, and the bot in its stair right under the bed. It digs the last block, the
    // water comes in, and it puts a block back. Through the hole it saw the daylight in the water. Taken for daylight
    // near by, as at the mouth of a cave, every cell it had not seen was open ground: each route came up a few blocks
    // off, through rock and lake bed it took for open land, and let the lake in again.
    const inLake = p => Math.abs(p.x) <= 10 && Math.abs(p.z) <= 10 && p.y >= 8 && p.y <= 11;
    const edition = { ...javaEdition, lightAt: (bot, p) => ({ block: 0, sky: p.y > 11 ? 15 : inLake(p) ? p.y + 3 : 0 }) };
    const { world, bot, legs, now, lookAround, standAt } = setup(w => {
        w.fill('stone', [-30, 1, -30], [30, 11, 30]);
        w.fill('water', [-10, 8, -10], [10, 11, 10]);
        w.fill('air', [-1, 4, 0], [0, 6, 0]);
    }, { position: [0.5, 4, 0.5], edition });
    lookAround();
    assert.equal(legs.underground(), 'stone', 'in its stair');
    bot.pathfinder.setGoal(near(25, 12, 0));
    const { stone, air, water } = world.registry.blocksByName, hole = new Vec3(0, 7, 0);
    const becomes = (was, is) => {
        world.set(is.name, hole.x, hole.y, hole.z);
        bot.emit('blockUpdate', { type: was.id, name: was.name, position: hole }, { type: is.id, name: is.name, position: hole });
        now.advance(500);
        lookAround();
    };
    becomes(stone, air);
    becomes(air, water);
    assert.equal(legs.breaches.length, 1, 'the lake came in');
    assert.equal(legs.believed(0, 9, 0).name, 'water', 'and the bot saw up into it');
    becomes(water, stone);
    assert.equal(legs.underground(), 'stone', 'with the hole shut it is as deep in the ground as before');
    for (const [x, y] of [[14, 5], [20, 9]]) assert.equal(legs.believed(x, y, 0).boundingBox, 'block', `rock at ${x}, ${y}`);
    // Out on the land beside the lake, and then in a dark hollow by its water: there the daylight is what it sees.
    world.fill('air', [11, 11, 0], [13, 11, 0]);
    standAt(12.5, 12, 0.5);
    lookAround();
    assert.equal(legs.underground(), null, 'out under the sky');
    standAt(0.5, 4, 0.5);
    lookAround();
    assert.equal(legs.underground(), null, 'and a hollow with daylight near it is no longer deep in the ground');
    legs.stop();
});

test('underground, a tunnel the bot sees run on to the edge of its sight goes on past it, in rock', () => {
    // A straight tunnel in a mass of stone, longer than the bot can see. Taken for rock where the bot's sight gave
    // out, the far half of a tunnel was solid, and a route to its end went back the way the bot came and dug
    // through the wall beside it.
    const { bot, legs, lookAround } = setup(w => {
        w.fill('stone', [-12, 1, -6], [60, 8, 6]);
        w.fill('air', [0, 1, 0], [38, 2, 0]);
    });
    lookAround();
    assert.equal(legs.underground(), 'stone', 'the bot is underground');
    for (const x of [30, 36]) {
        for (const y of [1, 2]) {
            const cell = legs.believed(x, y, 0);
            assert.ok(cell.boundingBox === 'empty' && cell.unseen, `past the edge of sight, the tunnel goes on (${x}, ${y})`);
        }
        // The rock round it and the ground under it stay rock.
        for (const [y, z] of [[0, 0], [3, 0], [1, 1], [1, -1]]) {
            assert.equal(legs.believed(x, y, z).boundingBox, 'block', `round the tunnel: rock (${x}, ${y}, ${z})`);
        }
    }
    // Not without end: far past the last open cell seen, the rock of being underground again.
    assert.equal(legs.believed(50, 1, 0).boundingBox, 'block', 'far past the edge: rock');
    // So a way to the end of the tunnel walks down it, digging nothing.
    const route = planRoute(bot, new pf.Movements(bot), near(36, 1, 0));
    assert.equal(route.status, 'success');
    const dug = route.path.reduce((n, step) => n + step.toBreak.length, 0);
    assert.equal(dug, 0, 'nothing dug');
});

test('a tunnel taken to go on past the edge of sight still does a few steps later, before the bot has looked again', () => {
    // What the bot believes is kept for a moment while a route search runs, and the bot walks on meanwhile. A
    // cell that was past the edge of its sight when the list was begun is nearer a few steps later, though the
    // list still has it as not seen: measured from where the bot is now, it was no longer past the edge, so it
    // was hidden rock, and a search that got to it then found the tunnel closed and dug another way.
    const { bot, legs, lookAround } = setup(w => {
        w.fill('stone', [-12, 1, -6], [60, 8, 6]);
        w.fill('air', [0, 1, 0], [38, 2, 0]);
    });
    lookAround();
    // The ground under the tunnel, past the edge: working that out looks up through the tunnel's cells there.
    assert.equal(legs.believed(27, 0, 0).boundingBox, 'block');
    bot.moveTo(5.5, 1, 0.5); // five steps on, with no time passed and no new look
    for (const y of [1, 2]) {
        const cell = legs.believed(27, y, 0);
        assert.ok(cell.boundingBox === 'empty' && cell.unseen, `the tunnel still goes on there (27, ${y})`);
    }
});

test('a tunnel seen to the edge of sight goes on past it, though the bot has stepped on since its list was begun', () => {
    // The bot sees from where it stands now, and its list of believed cells keeps the spot it stood at when the
    // list was begun. Half a block on, with the list still standing, the last open cell in view is one that was
    // just out of view from that spot: the tunnel is seen to run on to the edge of sight all the same.
    const { bot, legs, lookAround } = setup(w => {
        w.fill('stone', [-12, 1, -6], [70, 8, 6]);
        w.fill('air', [0, 1, 0], [60, 2, 0]);
    }, { position: [8.05, 1, 0.5] });
    lookAround();
    assert.equal(legs.underground(), 'stone', 'the bot is underground'); // begins the list, from 8.05
    bot.moveTo(8.6, 1, 0.5); // on within the same cell, with no time passed and no new look
    const last = legs.believed(32, 1, 0);
    assert.ok(last.boundingBox === 'empty' && !last.unseen, 'the last open cell in view from where the bot is now');
    for (const x of [33, 34, 40]) {
        const cell = legs.believed(x, 1, 0);
        assert.ok(cell.boundingBox === 'empty' && cell.unseen, `past it, the tunnel goes on (${x}: ${cell.name}${cell.inferred ? '~' : ''})`);
    }
    // So a way down the tunnel walks it, digging nothing.
    const route = planRoute(bot, new pf.Movements(bot), near(40, 1, 0));
    assert.equal(route.status, 'success');
    assert.equal(route.path.reduce((n, step) => n + step.toBreak.length, 0), 0, 'nothing dug');
});

test('open space the bot only remembers, farther off than it sees, does not open the rock taken to be behind it', () => {
    // A long wall of stone, and three places to stand. From the first, the open cell at the wall's foot is just in
    // view and the wall behind it just out of it. From the second, along the wall, the wall's near end is in view
    // and the rest of it is taken for more of the same rock. From the third, far back, neither is in view.
    const { legs, lookAround, standAt } = setup(w => w.fill('stone', [30, 1, -40], [40, 6, 40]), { position: [5.8, 1, 0.5] });
    lookAround();
    const foot = legs.believed(29, 1, 0);
    assert.ok(foot.boundingBox === 'empty' && !foot.unseen, 'the open cell at the foot of the wall is seen');
    assert.ok(legs.believed(30, 1, 0).unseen, 'the wall behind it is past the edge of sight');
    standAt(25.5, 1, -28.5);
    lookAround();
    assert.ok(legs.believed(30, 1, 0).inferred, 'from along the wall: more of its rock');
    // From far back the open cell is remembered, not seen run on to the edge of sight: the wall stays rock.
    standAt(-10.5, 1, 0.5);
    lookAround();
    const wall = legs.believed(30, 1, 0);
    assert.ok(wall.inferred && wall.boundingBox === 'block', 'from far back: still rock');
});

test('a dark hollow open to daylight a few blocks away is not underground: what it has not seen stays open ground', () => {
    // The same room in the same stone, but its east side opens onto open air, as a hollow under an overhang at
    // the foot of a mountain opens onto the lake beside it. The bot in it sees the daylight outside. Judged by
    // the roof over its own head alone, it took every cell it hadn't seen for rock while in the hollow, and for
    // open ground a block outside it, and went in and out of the hollow for whole trips.
    const hollow = setup(w => {
        w.fill('stone', [-12, 1, -12], [12, 8, 12]);
        w.fill('air', [-3, 1, -3], [3, 3, 3]);
        w.fill('air', [4, 1, -3], [12, 8, 3]); // the way out, open to the sky
    });
    hollow.lookAround();
    assert.equal(hollow.legs.underground(), null, 'not underground: what it has not seen is not all rock');
    // Beyond the reach of the faces it sees, land it hasn't seen is open ground again.
    assert.ok(hollow.legs.believed(-30, 2, 0).unseen, 'far off, open ground');
});

test('daylight the bot has seen stays near for a few steps on, and far in it takes coming back to see it again', () => {
    // A tunnel into stone, and one shaft of daylight down onto its floor. From one spot in the tunnel the shaft is
    // among the cells the bot samples for daylight; from the next, a step on, the sample falls either side of it.
    // The light is there all the same, and the bot has seen it.
    const tunnel = w => {
        w.fill('stone', [-40, 1, -12], [12, 14, 12]);
        w.fill('air', [-30, 1, 0], [4, 2, 0]);
        w.fill('air', [4, 3, 0], [4, 14, 0]);  // the shaft
        w.fill('air', [0, 3, 0], [0, 10, 0]);  // a chimney up from the tunnel, shut at the top
    };
    const shaftLight = { ...javaEdition, lightAt: (bot, p) => ({ block: 0, sky: p.x === 4 && p.z === 0 ? 15 : 0 }) };
    const { legs, lookAround, standAt } = setup(tunnel, { position: [1.5, 1, 0.5], edition: shaftLight });
    lookAround();
    assert.equal(legs.underground(), null, 'the shaft is in the sample: not underground');
    standAt(0.5, 1, 0.5);
    lookAround();
    assert.equal(legs.underground(), null, 'a step on, the daylight it saw is still near');
    assert.ok(legs.believed(-30, 5, 5).unseen, 'and rock it has not seen is open ground to it still');
    // Up the chimney the light is below the heights the sample looks at, and no farther off.
    standAt(0.5, 8, 0.5);
    lookAround();
    assert.equal(legs.underground(), null, 'seven blocks up a climb from the light');
    // Daylight the bot stood in counts the same.
    const stood = setup(tunnel, { position: [4.5, 1, 0.5], edition: shaftLight });
    stood.lookAround();
    assert.equal(stood.legs.underground(), null, 'in the shaft: daylight on its head');
    stood.standAt(2.5, 1, 0.5);
    assert.equal(stood.legs.underground(), null, 'two steps into the tunnel, the shaft it stood in is near');
    // Well down the tunnel it is underground, and stays so on the way back until the light is in the sample again.
    standAt(0.5, 1, 0.5);
    lookAround();
    standAt(-11.5, 1, 0.5);
    lookAround();
    assert.equal(legs.underground(), null, 'sixteen blocks from the light: near still');
    standAt(-13.5, 1, 0.5);
    lookAround();
    assert.equal(legs.underground(), 'stone', 'eighteen blocks down the tunnel: underground');
    standAt(-10.5, 1, 0.5);
    lookAround();
    assert.equal(legs.underground(), 'stone', 'three steps back, fifteen from the light: underground still');
    standAt(-7.5, 1, 0.5);
    lookAround();
    assert.equal(legs.underground(), null, 'back where the sample reaches the light');
});

test('where there is no sky, whether the bot is deep in rock is for the roof over it to say', () => {
    // The Nether and the End have no sky light. One edition answers none in every cell, the other full light where its
    // server sent nothing, and a high hall and a hollow deep in the rock get the same answer.
    const rooms = w => {
        w.fill('netherrack', [-12, 1, -12], [12, 14, 12]);
        w.fill('air', [-2, 1, -2], [2, 3, 2]);
    };
    for (const sky of [0, 15]) {
        const edition = { ...javaEdition, lightAt: () => ({ block: 0, sky }) };
        for (const dimension of ['the_nether', 'minecraft:the_nether', 'the_end', 'overworld']) {
            const told = [[[30.5, 1, 30.5], 'in the open'], [[0.5, 1, 0.5], 'in the hollow']].map(([position]) => {
                const { bot, legs, lookAround } = setup(rooms, { position, edition });
                bot.game.dimension = dimension;
                lookAround();
                return legs.underground() !== null;
            });
            assert.deepEqual(told, dimension === 'overworld' ? [sky === 0, sky === 0] : [false, true], `${dimension}, sky ${sky}`);
        }
    }
});

test('past the part of a cave the bot sees from outside is rock, as it is to a bot inside; past a built room, open ground', () => {
    // A hill with a wide chamber in it, and the bot on open ground outside, looking in at the mouth with a
    // narrow view: it sees a wedge of the chamber, and the rest of it lies to either side, out of view.
    const hill = roof => w => {
        w.fill(roof, [4, 1, -12], [30, 10, 12]);
        w.fill('air', [4, 1, -1], [6, 2, 1]);       // the mouth
        w.fill('air', [7, 1, -10], [20, 2, 10]);    // the chamber
    };
    const inHill = p => p.x >= 4 && p.x <= 30 && Math.abs(p.z) <= 12 && p.y <= 10;
    const edition = { ...javaEdition, lightAt: (bot, p) => ({ block: 0, sky: inHill(p) ? 0 : 15 }) };
    // The chamber's cells in view, and the cells beside them that were never seen and are taken for open ground.
    const look = roof => {
        const { legs, lookAround } = setup(hill(roof), { yaw: -Math.PI / 2, rules: { fov_degrees: 70 }, edition });
        lookAround();
        assert.equal(legs.underground(), null, 'the bot stands in daylight');
        let inView = 0, openBeside = 0;
        for (let x = 7; x <= 20; x++) for (let z = -10; z <= 10; z++) for (let y = 1; y <= 2; y++) {
            const cell = legs.believed(x, y, z);
            if (cell.unseen || cell.inferred || cell.boundingBox === 'block') continue;
            inView++;
            for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (legs.believed(x + dx, y, z + dz).unseen) openBeside++;
        }
        return { inView, openBeside, legs };
    };
    const cave = look('stone');
    assert.ok(cave.inView > 20 && cave.inView < 14 * 21 * 2, `it sees part of the chamber: ${cave.inView} cells`);
    assert.equal(cave.openBeside, 0, 'nothing beside the part it sees is open ground: the cave ends there, for all it knows');
    assert.ok(cave.legs.believed(-30, 1, 0).unseen, 'land it has not seen, out in the daylight, is open ground still');
    // Under a roof someone built, the room goes on past what is in view.
    assert.ok(look('oak_planks').openBeside > 0, 'the rest of a built room is not taken for rock');
});

test('a bot in a frozen pond is not underground: the daylight comes through the ice', () => {
    // A pond in a stone basin, frozen over, the bot on its floor. The test world sends no light, as Bedrock
    // doesn't, so it is judged by the roofs the bot has seen. Ice let the daylight through, as glass does: taken
    // for a roof, it put the bot underground, and the open bank above the ice was taken for rock.
    const pond = setup(w => {
        w.fill('stone', [-4, 1, -4], [4, 6, 4]);
        w.fill('water', [-3, 2, -3], [3, 5, 3]);
        w.fill('ice', [-3, 6, -3], [3, 6, 3]);
    }, { position: [0.5, 2, 0.5] });
    pond.lookAround();
    assert.equal(pond.legs.believed(0, 6, 0).name, 'ice', 'it sees the ice over its head');
    assert.equal(pond.legs.underground(), null, 'not underground');
    assert.notEqual(pond.legs.believed(9, 8, 0).name, 'stone', 'what it has not seen past the pond is not taken for rock');
    // The brittle ice over a crevasse's water is as clear.
    const crevasse = setup(w => {
        w.fill('stone', [-4, 1, -4], [4, 6, 4]);
        w.fill('water', [-3, 2, -3], [3, 5, 3]);
        w.fill('brittle_ice', [-3, 6, -3], [3, 6, 3]);
    }, { position: [0.5, 2, 0.5] });
    crevasse.lookAround();
    assert.equal(crevasse.legs.believed(0, 6, 0).name, 'brittle_ice');
    assert.equal(crevasse.legs.underground(), null, 'not underground under brittle ice');

    // Under a stone roof over the same water, it is.
    const cave = setup(w => {
        w.fill('stone', [-12, 1, -12], [12, 10, 12]);
        w.fill('water', [-3, 2, -3], [3, 5, 3]);
    }, { position: [0.5, 2, 0.5] });
    cave.lookAround();
    assert.ok(cave.legs.underground(), 'a pool in a closed cave is underground');
});

test('a cell never seen inside a mass of sulfur-cave rock is taken for more rock', () => {
    // Cinnabar and sulfur, the rock of the sulfur caves, came with the game version this fork plays. Left off the
    // list of natural ground, the rock round them was taken for open space, and a bot deep in a sulfur cave
    // planned its way through rock it had never seen as if through air.
    for (const rock of ['cinnabar', 'sulfur']) {
        const mass = setup(w => w.fill(rock, [8, 1, 6], [14, 6, 12]));
        mass.lookAround();
        const inside = mass.legs.believed(9, 3, 9); // just behind the face the bot sees
        assert.equal(inside.name, rock, `inside the ${rock}: more ${rock}`);
        assert.ok(inside.inferred, 'marked as a guess');
    }
});

test('a cell never seen inside an iceberg is taken for more ice, and swimming under ice costs more', () => {
    // An iceberg of packed ice standing on the floor. Taken for open space, the inside of one was a way through,
    // and bots wandered for minutes in the pockets of water between its blocks.
    const berg = setup(w => w.fill('packed_ice', [8, 1, 6], [14, 6, 12]));
    berg.lookAround();
    const inside = berg.legs.believed(9, 3, 9); // just behind the face the bot sees
    assert.equal(inside.name, 'packed_ice', 'inside the iceberg: more ice');
    assert.ok(inside.inferred, 'marked as a guess');

    // A pond three deep, frozen over in one world and open in the other. Under the ice there is no air to come up
    // for: a bot swam in under a frozen lake, rose against the ice, and drowned there. A step under it costs more.
    const pond = roof => {
        const scene = setup(w => {
            w.fill('stone', [-10, -3, -10], [10, -3, 10]);
            w.fill('water', [-8, -2, -8], [8, 1, 8]);
            w.fill(roof, [-8, 2, -8], [8, 2, 8]);
        }, { position: [0.5, -2, 0.5] });
        scene.lookAround();
        return movesFrom(new pf.Movements(scene.bot), 0, 0, 0);
    };
    const frozen = pond('ice'), open = pond('air');
    assert.ok(frozen['1,0,0'].cost >= open['1,0,0'].cost + 8, `under the ice ${frozen['1,0,0'].cost}, in open water ${open['1,0,0'].cost}`);
    // Along the pond's floor too, three blocks under the ice: the whole pond is under its roof. Priced only just
    // under the ice, routes went along the floor, and a bot under a frozen pond swam about the bottom until it ran
    // out of air.
    const floor = roof => {
        const scene = setup(w => {
            w.fill('stone', [-10, -3, -10], [10, -3, 10]);
            w.fill('water', [-8, -2, -8], [8, 1, 8]);
            w.fill(roof, [-8, 2, -8], [8, 2, 8]);
        }, { position: [0.5, -2, 0.5] });
        scene.lookAround();
        return movesFrom(new pf.Movements(scene.bot), 0, -2, 0);
    };
    const frozenFloor = floor('ice'), openFloor = floor('air');
    assert.ok(frozenFloor['1,-2,0'].cost >= openFloor['1,-2,0'].cost + 8,
        `on the floor under the ice ${frozenFloor['1,-2,0'].cost}, under open water ${openFloor['1,-2,0'].cost}`);
});

test('a cell never seen under lake ice is taken for water, not for a floor or for the bank\'s rock', () => {
    // A frozen lake beside a stone bank, the bot standing on the ice: it sees the ice and the bank, not the water
    // under the ice. Taken for open ground, or beside the bank for the bank's rock, the cells under the ice were a
    // floor to the route, and bots walked in under the ice and drowned.
    const { legs, lookAround } = setup(w => {
        w.fill('stone', [-12, -6, -12], [12, -6, 12]);
        w.fill('water', [-8, -5, -8], [8, -1, 8]);
        w.fill('ice', [-8, 0, -8], [8, 0, 8]);
        w.fill('stone', [9, -5, -8], [12, 0, 8]);
    }, { position: [0.5, 1, 0.5], yaw: -Math.PI / 2, rules: { fov_degrees: 70 } });
    lookAround();
    // Under the ice just ahead of it, which it sees from too close above to see through to the water.
    for (const [x, y, z] of [[2, -1, 0], [2, -3, 0], [2, -5, 0]]) {
        const under = legs.believed(x, y, z);
        assert.equal(under.name, 'water', `under the ice at ${x},${y},${z}: water, seen or taken for it, not ${under.unseen ? 'open ground' : under.name}`);
    }
});

test('a cell never seen under natural ground the bot has seen is taken for that ground, not for open ground', () => {
    // The stone floor at y 0, seen from above, and nothing below it seen. Taken for open ground, the cells under
    // it made a tunnel as cheap as a walk, and routes went down into the ground and on through it.
    const { bot, legs, lookAround } = setup(w => {
        w.fill('dirt', [8, 0, -3], [12, 0, 3]);                 // a patch of dirt in the floor
        w.fill('oak_planks', [-13, 1, -4], [-7, 3, 4]);          // and a closed shed of planks,
        w.fill('air', [-12, 1, -3], [-8, 3, 3]);
        w.fill('oak_leaves', [-13, 4, -4], [-7, 4, 4]);         // roofed with leaves: nothing inside is seen
    });
    lookAround();
    const under = legs.believed(10, -4, 0);
    assert.equal(under.name, 'dirt', 'more of the ground seen above it');
    assert.ok(under.inferred, 'marked as a guess');
    const moves = new pf.Movements(bot);
    assert.equal(moves.getBlock(new Vec3(10, -4, 0), 0, 0, 0).physical, true, 'solid, to be dug through');
    assert.equal(legs.believed(0, -6, 0).name, 'stone');
    // A tunnel through it isn't free: along it, every step digs. (Straight down into it is not planned at all:
    // what is under the block dug is out of sight.)
    const fromHole = movesFrom(moves, 10, 0, 0);
    assert.equal(fromHole['10,-1,0'], undefined, 'not dug straight down onto ground never seen');
    const alongMoves = movesFrom(moves, 10, -2, 0);
    for (const [cell, move] of Object.entries(alongMoves)) assert.ok(move.dig > 0, `along to ${cell} digs`);
    // Under leaves (or anything built), which stand over open air, a cell never seen is still open ground.
    assert.equal(legs.believed(-10, 2, 0).unseen, true, 'under a roof of leaves');
});

test('a cell never seen, walled in by natural ground the bot has seen and by no air, is taken for that ground', () => {
    // A bank of stone ahead, its face at x 6 seen from the bot. The cells just behind the face touch no air the
    // bot looked through, only the face: rock a person takes to go on. Taken for open ground, a staircase dug up
    // out of a cave was planned through rock no ray could reach, and the bot pushed against it until it gave up.
    const { legs, lookAround } = setup(w => w.fill('stone', [6, 1, -3], [12, 3, 3]));
    lookAround();
    assert.equal(legs.believed(6, 1, 0).inferred, undefined, 'the face is seen');
    const behind = legs.believed(7, 1, 0);
    assert.equal(behind.name, 'stone', 'behind the face: more of the same');
    assert.ok(behind.inferred, 'marked as a guess');
    // Further in, nothing seen touches the cell, but the face stands between it and the bot's eye: a person
    // looking at a bank of stone takes it to be solid behind its face.
    const deeper = legs.believed(9, 1, 0);
    assert.ok(deeper.name === 'stone' && deeper.inferred, 'two cells in, behind the face: more of it');
});

test('behind a face of natural ground the bot sees is more of it, for a few blocks; above the line of sight, open ground', () => {
    // A mountain of stone ahead, its face at x 6, far deeper than the bot can see into. Taken for open ground a layer
    // behind its face, the inside of a mountain was a cave to the route: routes dug one or two blocks into the face
    // and went on through, and a bot at a mountain's foot dug in, met rock, and planned the same tunnel again, for
    // whole trips.
    const { bot, legs, lookAround } = setup(w => w.fill('stone', [6, 1, -20], [40, 6, 20]));
    lookAround();
    for (const x of [8, 10, 13]) assert.ok(legs.believed(x, 1, 0).inferred, `${x - 6} blocks behind the face: rock`);
    // Not without end: well past the face, land the bot hasn't seen is the open ground a walker expects.
    assert.ok(legs.believed(20, 1, 0).unseen, 'far behind the face: open ground');
    // Over the top of the face, where nothing stands between the cell and the eye, it is open too.
    for (const y of [7, 9]) {
        const over = legs.believed(8, y, 0);
        assert.ok(!over.inferred && over.boundingBox === 'empty', `above the line of sight: open (y ${y})`);
    }
    // So a way past the mountain doesn't tunnel through its face: it goes over or round.
    const route = planRoute(bot, new pf.Movements(bot), near(30, 7, 0));
    assert.equal(route.status, 'success');
    const dug = route.path.reduce((n, step) => n + step.toBreak.length, 0);
    assert.ok(dug === 0 || route.path.every(step => step.x < 7 || step.y >= 6), `no tunnel into the face (${dug} dug)`);
});

test('rock taken to be behind a face stays rock from wherever the bot stands, until it is seen', () => {
    // Which cells the chain from a face reaches depends on where the eye is. Worked out afresh from each spot, a cell
    // inside a mountain was rock from one step and open ground from the next, a route through it was gone a step
    // later and planned again, and the search never finished: bots stood in a hollow under the face for minutes.
    const { legs, lookAround, standAt } = setup(w => w.fill('stone', [6, 1, -20], [40, 6, 20]));
    lookAround();
    assert.ok(legs.believed(13, 1, 0).inferred, 'behind the face: rock');
    // Back off out of the chain's reach, where nothing new is seen of the mountain: still rock.
    standAt(-30.5, 1, 0.5);
    const there = legs.believed(13, 1, 0);
    assert.ok(there.inferred && !there.unseen, 'still rock from farther off');
    // A cell never taken for rock is the open ground it always was from there.
    assert.ok(legs.believed(30, 1, 0).unseen);
});

test('a long trip through the unknown is searched straight at the goal, not all around', () => {
    const { bot, lookAround } = setup();
    lookAround();
    const route = planRoute(bot, new pf.Movements(bot), near(55, 1, 40));
    assert.equal(route.status, 'success');
    // 40 slantwise steps and 15 straight ones. Without level slantwise steps over unseen ground it would be 95.
    assert.ok(route.cost < 75, `the route costs ${route.cost.toFixed(1)}`);
    assert.ok(route.visited < 400, `the search looked at ${route.visited} cells for a ${route.cells.length}-step route`);
});

test('what is in view is planned as it really is: seen air is not ground, and a seen wall is dug or walked round', () => {
    // A hole in the floor two blocks ahead, deeper than the bot can see the bottom of.
    const { bot, lookAround } = setup(w => { w.fill('air', [2, -6, 0], [2, 0, 0]); w.fill('stone', [5, 1, -3], [5, 3, 3]); });
    lookAround();
    const movements = new pf.Movements(bot);
    assert.equal(movesFrom(movements, 1, 1, 0)['2,1,0'], undefined, 'no walking onto the hole it can see');
    assert.deepEqual(movesFrom(movements, 1, 1, 1)['2,1,1'], { cost: 1, dig: 0, place: 0 }, 'the floor beside the hole is fine');
    assert.equal(movesFrom(movements, 4, 1, 0)['5,1,0'].dig, 2, 'the wall it sees has to be dug through');

    // The same hole forty blocks away, never looked at, is believed to be ground like everything else.
    const far = setup(w => w.fill('air', [42, -6, 0], [42, 0, 0]));
    far.lookAround();
    assert.deepEqual(movesFrom(new pf.Movements(far.bot), 41, 1, 0)['42,1,0'], { cost: 1, dig: 0, place: 0 });
});

test('a wall the bot saw and can no longer see still stands, and stands as it was last seen', () => {
    const scene = w => {
        w.fill('stone', [10, 1, 0], [10, 2, 0]);           // a pillar in the open
        w.fill('stone', [-5, 1, -6], [-5, 4, 6]);          // a screen to stand behind
    };
    const { world, bot, lookAround, standAt } = setup(scene);
    lookAround();                                          // the bot sees the pillar
    standAt(-8.5, 1, 0.5);                                 // then goes behind the screen, where it can't
    lookAround();
    world.fill('air', [10, 1, 0], [10, 2, 0]);             // and someone takes the pillar away meanwhile
    assert.equal(movesFrom(new pf.Movements(bot), 9, 1, 0)['10,1,0'].dig, 2, 'it still plans for the pillar it remembers');

    // Without world memory the bot keeps nothing it is not looking at: the pillar is unknown again.
    const forgetful = setup(scene, { memory: false });
    forgetful.lookAround();
    assert.equal(movesFrom(new pf.Movements(forgetful.bot), 9, 1, 0)['10,1,0'].dig, 2, 'in view, it is known');
    forgetful.standAt(-8.5, 1, 0.5);
    assert.deepEqual(movesFrom(new pf.Movements(forgetful.bot), 9, 1, 0)['10,1,0'], { cost: 1, dig: 0, place: 0 });
});

test('air the bot looked down through is remembered as open, from wherever it plans later', () => {
    // A drop to lower ground. Standing at the edge the bot sees the ground below; it does not see, as
    // cells, the air between. But it knows the space over ground it looked down on is empty.
    const { bot, perception, lookAround, standAt } = setup(w => { w.fill('air', [5, -5, -8], [20, 0, 8]); w.fill('stone', [5, -6, -8], [20, -6, 8]); },
        { position: [4.9, 1, 0.5] });
    lookAround();
    standAt(-40.5, 1, 0.5);                                // far out of sight of the drop
    lookAround();
    const movements = new pf.Movements(bot);
    // Asked as the legs ask it: only what is within 24 blocks is checked for being in view right now.
    assert.equal(perception.believedAt(8, 0, 0, 24)?.name, 'air', 'the air over the lower ground is believed open');
    assert.equal(movesFrom(movements, 4, 1, 0)['5,1,0'], undefined, 'so there is no walking straight off the edge');
    assert.equal(perception.believedAt(8, -9, 0, 24), null, 'and what is under that ground is still unknown');
});

test('air seen while planning is not forgotten when the bot steps back from it', () => {
    // Without this the bot would dither at a pit: see it, turn away, lose sight of it, and head back.
    // World memory does not record the air the bot looks through, so the legs keep what they saw of it
    // themselves, and that has to hold with world memory off as well.
    for (const memory of [true, false]) {
        const { bot, lookAround, standAt } = setup(w => w.fill('air', [2, -9, 0], [2, 0, 0]), { memory });
        lookAround();
        const movements = new pf.Movements(bot);
        assert.equal(movesFrom(movements, 1, 1, 0)['2,1,0'], undefined, 'seen from beside it');
        standAt(-30.5, 1, 0.5);
        lookAround();
        assert.equal(movesFrom(movements, 1, 1, 0)['2,1,0'], undefined, `still known from far away (world memory ${memory ? 'on' : 'off'})`);
    }
});

test('the step under way is looked at again: a drop whose landing turns out to be air has the route planned again', () => {
    // A pit two deep beside the bot, its floor at y -2. The route drops into it at x 6 and walks on along its floor.
    const { world, bot, legs, now, standAt, lookAround } = setup(w => { w.fill('air', [6, -1, -3], [12, 0, 3]); w.fill('stone', [6, -2, -3], [12, -2, 3]); }, { position: [5.5, 1, 0.5] });
    // With a pickaxe to cut its way back out, a pit is a drop like any other.
    bot.inventory.items = () => [{ type: bot.registry.itemsByName.stone_pickaxe.id, name: 'stone_pickaxe', count: 1 }];
    lookAround();
    let replans = 0;
    const setMovements = bot.pathfinder.setMovements;
    bot.pathfinder.setMovements = movements => { replans++; return setMovements(movements); };
    const route = planRoute(bot, bot.pathfinder.movements, near(10, -1, 0, 0));
    assert.equal(route.cells[0], '6,-1,0', `the first step drops into the pit: ${route.cells.join(' ')}`);
    bot.pathfinder.setGoal(near(10, -1, 0, 0));
    bot.emit('path_update', route);
    legs.check();
    assert.equal(replans, 0, 'the route stands');

    // Before the bot steps off, it sees that the floor where it would land is not there: a shaft goes on down.
    world.set('air', 6, -2, 0);
    now.advance(1000);
    standAt(5.5, 1, 0.5);
    lookAround();
    assert.equal(legs.check(), true, 'the drop is no longer to the floor it was planned to: plan again');
    assert.equal(replans, 1);
});

test('the step under way is looked at again: a step into a cell that turns out to be rock has the route planned again', () => {
    // Flat ground; the route walks on along it, east.
    const { world, bot, legs, now, standAt, lookAround } = setup(undefined, { position: [5.5, 1, 0.5] });
    lookAround();
    let replans = 0;
    const setMovements = bot.pathfinder.setMovements;
    bot.pathfinder.setMovements = movements => { replans++; return setMovements(movements); };
    const route = planRoute(bot, bot.pathfinder.movements, near(10, 1, 0, 0));
    assert.equal(route.cells[0], '6,1,0', `the first step is the next cell east: ${route.cells.join(' ')}`);
    assert.equal(route.path[0].toBreak.length, 0, 'nothing to dig on it');
    bot.pathfinder.setGoal(near(10, 1, 0, 0));
    bot.emit('path_update', route);
    legs.check();
    assert.equal(replans, 0, 'the route stands');

    // Before the bot gets there, it sees rock where its head would go: the step can't be walked as planned.
    world.set('stone', 6, 2, 0);
    now.advance(1000);
    standAt(5.5, 1, 0.5);
    lookAround();
    assert.equal(legs.check(), true, 'the step runs into rock it has no dig for: plan again');
    assert.equal(replans, 1);
});

test('the step under way is looked at again: onto snow that turns out to lie too deep to step onto, the route is planned again', () => {
    // Flat ground with thin snow on the next cell east; the route walks on over it.
    const { world, bot, legs, now, standAt, lookAround } = setup(w => { w.set('snow', 6, 1, 0, { layers: 2 }); }, { position: [5.5, 1, 0.5] });
    lookAround();
    let replans = 0;
    const setMovements = bot.pathfinder.setMovements;
    bot.pathfinder.setMovements = movements => { replans++; return setMovements(movements); };
    const route = planRoute(bot, bot.pathfinder.movements, near(10, 1, 0, 0));
    assert.equal(route.cells[0], '6,1,0', `the first step is the next cell east: ${route.cells.join(' ')}`);
    assert.equal(route.path[0].toBreak.length, 0, 'thin snow is walked onto, not dug');
    bot.pathfinder.setGoal(near(10, 1, 0, 0));
    bot.emit('path_update', route);
    legs.check();
    assert.equal(replans, 0, 'the route stands');

    // At the step, the bot sees the snow there lies deep: it can't be walked onto as planned.
    world.set('snow', 6, 1, 0, { layers: 8 });
    now.advance(1000);
    standAt(5.5, 1, 0.5);
    lookAround();
    assert.equal(legs.check(), true, 'the step ends on snow it has no dig for: plan again');
    assert.equal(replans, 1);
    assert.equal(legs.replanWhy.deepSnow, 1);

    // The new route goes round the deep snow, or digs it off the step; either way it stands.
    const again = planRoute(bot, bot.pathfinder.movements, near(10, 1, 0, 0));
    const onto = again.path.find(step => step.hash === '6,1,0');
    assert.ok(!onto || onto.toBreak.length === 1, `no step onto the deep snow as it lies: ${again.cells.join(' ')}`);
    bot.emit('path_update', again);
    now.advance(3000);
    assert.equal(legs.check(), false, 'the new route is walked as planned');
});

test('the step under way onto deep snow the route digs is left alone', () => {
    // Deep snow on the next cell east, seen from the start: the route digs it off the step, walled in to it.
    const { bot, legs, lookAround } = setup(w => {
        w.set('snow', 6, 1, 0, { layers: 8 });
        w.fill('stone', [6, 1, -8], [6, 4, -1]); w.fill('stone', [6, 1, 1], [6, 4, 8]);
    }, { position: [5.5, 1, 0.5] });
    lookAround();
    let replans = 0;
    const setMovements = bot.pathfinder.setMovements;
    bot.pathfinder.setMovements = movements => { replans++; return setMovements(movements); };
    const route = planRoute(bot, bot.pathfinder.movements, near(10, 1, 0, 0));
    assert.equal(route.cells[0], '6,1,0', `the first step is the snowy gap: ${route.cells.join(' ')}`);
    assert.equal(route.path[0].toBreak.length, 1, 'which digs the snow');
    bot.pathfinder.setGoal(near(10, 1, 0, 0));
    bot.emit('path_update', route);
    assert.equal(legs.check(), false, 'the route stands');
    assert.equal(replans, 0);
});

test('a route search may run longer under fair legs, and is given back its time when they come off', () => {
    const { bot, legs } = setup();
    assert.equal(bot.pathfinder.thinkTimeout, 30_000, 'a search over the believed world has longer than 5 seconds');
    legs.stop();
    assert.equal(bot.pathfinder.thinkTimeout, 5000, 'stock again');
});

test('a route that runs out short of the goal is planned again, once; one that ends at the goal is not', () => {
    const { bot, legs, now } = setup();
    let replans = 0;
    const setMovements = bot.pathfinder.setMovements;
    bot.pathfinder.setMovements = movements => { replans++; return setMovements(movements); };
    const route = planRoute(bot, bot.pathfinder.movements, near(6, 1, 0));
    bot.pathfinder.setGoal(near(30, 1, 0));                // farther than the route goes
    bot.emit('path_update', route);
    route.path.length = 0;                                 // walked to its end
    assert.equal(legs.check(), true);
    assert.equal(replans, 1);
    now.advance(1000);
    assert.equal(legs.check(), false, 'once: the next route is the pathfinder\'s to take up');
    assert.equal(replans, 1);

    bot.pathfinder.setGoal(near(0, 1, 0));                 // where the bot stands
    const done = planRoute(bot, bot.pathfinder.movements, near(6, 1, 0));
    bot.emit('path_update', done);
    done.path.length = 0;
    now.advance(1000);
    assert.equal(legs.check(), false, 'at the goal: nothing to do');
    assert.equal(replans, 1);

    // A search still going hands over the best part of a route so far, and carries on by itself: its part-route
    // walked to its end is no reason to start it over.
    bot.pathfinder.setGoal(near(30, 1, 0));
    const part = { ...planRoute(bot, bot.pathfinder.movements, near(6, 1, 0)), status: 'partial' };
    assert.ok(part.path.length > 0);
    bot.emit('path_update', part);
    part.path.length = 0;
    now.advance(1000);
    assert.equal(legs.check(), false, 'the search goes on');
    assert.equal(replans, 1);
    // Once it has finished, a route that runs out short of the goal is planned again, as before.
    const whole = planRoute(bot, bot.pathfinder.movements, near(6, 1, 0));
    bot.emit('path_update', whole);
    whole.path.length = 0;
    now.advance(1000);
    assert.equal(legs.check(), true);
    assert.equal(replans, 2);
});

test('the bot stands while a route search is still going, and walks what a finished one hands over', () => {
    const { bot } = setup();
    bot.pathfinder.setGoal(near(30, 1, 0));
    // The pathfinder walks whatever list the update holds once its listeners have run.
    const part = { ...planRoute(bot, bot.pathfinder.movements, near(6, 1, 0)), status: 'partial' };
    assert.ok(part.path.length > 0);
    bot.emit('path_update', part);
    assert.equal(part.path.length, 0, 'nothing to walk while the search goes on');
    for (const status of ['success', 'timeout']) {
        const done = { ...planRoute(bot, bot.pathfinder.movements, near(6, 1, 0)), status };
        const steps = done.path.length;
        bot.emit('path_update', done);
        assert.equal(done.path.length, steps, `a search that ended (${status}) is walked`);
    }
    // A search started over before it could end carries on the count: once the searches since the last one that
    // ended have thought for two and a half seconds between them, the bot walks the best part so far. The
    // pathfinder announces no reset to a standing bot: a result that names another search is all that tells.
    const partOf = (search, ms) => {
        const update = { ...planRoute(bot, bot.pathfinder.movements, near(6, 1, 0)), status: 'partial', time: ms, context: search };
        bot.emit('path_update', update);
        return update.path.length;
    };
    const first = {}, second = {}, third = {};
    assert.equal(partOf(first, 500), 0, 'half a second into a search, it stands');
    assert.equal(partOf(first, 1000), 0, 'and a second into it: the same search is counted once');
    assert.equal(partOf(second, 1000), 0, 'and a second into the search that replaced it');
    assert.ok(partOf(third, 600) > 0, 'two and a half seconds of searching in all, and it walks');
    bot.emit('path_update', { ...planRoute(bot, bot.pathfinder.movements, near(6, 1, 0)), status: 'success' });
    assert.equal(partOf({}, 600), 0, 'after a search that ended, the count starts again');
    assert.ok(partOf({}, 2000) > 0);
    bot.pathfinder.setGoal(near(40, 1, 0));
    bot.emit('goal_updated', bot.pathfinder.goal, false);
    assert.equal(partOf({}, 600), 0, 'and with a new goal');
    // It stands only where it can. On a ladder or a vine, or in water, a bot that presses nothing slides or sinks.
    bot.emit('goal_updated', bot.pathfinder.goal, false);
    bot.entity.onGround = false;
    assert.ok(partOf({}, 600) > 0, 'off the ground, it walks the part-route');
    bot.entity.onGround = true;
    bot.entity.isInWater = true;
    assert.ok(partOf({}, 700) > 0, 'and in water');
    bot.entity.isInWater = false;
    assert.equal(partOf({}, 800), 0, 'back on its feet, it stands again');
    // Nor does it stand when the goal is to get away from something: any way away will do, and the skill that
    // backs off from a mob starts its search over twice a second.
    bot.pathfinder.setGoal(new pf.goals.GoalInvert(near(0, 1, 0, 16)));
    bot.emit('goal_updated', bot.pathfinder.goal, false);
    assert.ok(partOf({}, 100) > 0, 'backing away, it walks the part-route at once');
    bot.pathfinder.setGoal(near(40, 1, 0));
    bot.emit('goal_updated', bot.pathfinder.goal, false);
    assert.equal(partOf({}, 100), 0, 'sent somewhere again, it stands');
});

test('a search that has only begun does not take the bot off the route it walks: that waits until it leads as near the goal', () => {
    const { bot } = setup();
    bot.pathfinder.setGoal(near(30, 1, 0));
    const partTo = (x, search, ms = 3000, status = 'partial') => {
        const update = { ...planRoute(bot, bot.pathfinder.movements, near(x, 1, 0, 0)), status, time: ms, context: search };
        bot.emit('path_update', update);
        return update.path;
    };
    const ends = path => Math.floor(path.at(-1).x);
    const first = {}, second = {}, third = {};
    const walked = partTo(8, first);
    assert.equal(ends(walked), 8);
    // The bot digs a block its route dug through, and the search starts over from the world without it.
    assert.equal(partTo(2, second, 40), walked, 'a moment into the new search, its best is two steps: the bot walks on');
    walked.shift();
    assert.equal(partTo(5, second, 100), walked, 'the same list, less what the bot has walked of it');
    assert.equal(ends(partTo(8, second, 200)), 8, 'as near the goal');
    assert.notEqual(partTo(9, second, 300), walked, 'and nearer: the new route it is');
    // A route given up is not gone back to, and one walked to its end holds nothing.
    bot.emit('path_reset', 'stuck');
    const next = partTo(3, third);
    assert.equal(ends(next), 3);
    next.length = 0;
    assert.equal(ends(partTo(2, {})), 2);
    // A search that ended has the last word, however far it leads.
    partTo(8, {});
    assert.equal(ends(partTo(4, {}, 100, 'timeout')), 4);
});

test('a pocket the bot goes round in for a minute, no nearer the goal, is a dead end for a while: steps in it cost more', () => {
    // The search ends each time in the cell it got nearest a far goal, and that can be a pocket that leads nowhere:
    // bots spent whole trips in a hollow under a mountain's face, a few blocks nearer the goal than the slope over it.
    const { bot, legs, now, lookAround } = setup();
    lookAround();
    let replans = 0;
    const setMovements = bot.pathfinder.setMovements;
    bot.pathfinder.setMovements = movements => { replans++; return setMovements(movements); };
    bot.pathfinder.setGoal(near(200, 1, 0));
    const cost = () => movesFrom(bot.pathfinder.movements, 0, 1, 0)['1,1,0'].cost;
    const before = cost();
    // Round and round in the same few blocks, the goal no nearer, for a minute.
    for (let s = 0; s <= 60; s += 5) { bot.moveTo(0.5 + (s % 2), 1, 0.5); now.advance(5000); legs.check(); }
    assert.equal(replans, 1, 'it is planned again, once, when the pocket is found to be a dead end');
    assert.deepEqual(legs.deadEnds(), [[1, 1, 0]], 'where it got nearest the goal, where the searches end');
    assert.ok(cost() > before + 10, `a step in it costs more (${before} -> ${cost()})`);
    assert.equal(movesFrom(bot.pathfinder.movements, 20, 1, 0)['21,1,0'].cost, before, 'a step well away from it does not');
    // Getting nearer the goal is not going round in circles, and a dead end is one only for a while.
    now.advance(181_000);
    assert.equal(cost(), before, 'three minutes on, it is ground like any other');
    for (let s = 0; s <= 60; s += 5) { bot.moveTo(0.5 + s / 5, 1, 0.5); now.advance(5000); legs.check(); }
    assert.deepEqual(legs.deadEnds(), [], 'walking toward the goal finds no dead end');
});

test('a hop along a way the bot has walked is not charged for a dead end on it: it is planned as quickly as before', async () => {
    // Bots worked their way up out of a cave for minutes, at one height, and that was taken for a dead end. On the
    // way home the same tunnel cost twenty a step, and a hop's search looked over all the land round it until its time was up.
    const { bot, legs, now, lookAround } = setup(w => { w.fill('stone', [1, 1, -2], [14, 3, 2]); w.fill('air', [1, 1, 0], [14, 2, 0]); });
    for (const x of [0.5, 4.5, 8.5, 12.5]) { bot.moveTo(x, 1, 0.5); now.advance(1000); lookAround(); }
    const planned = [], search = bot.pathfinder.getPathFromTo;
    bot.pathfinder.getPathFromTo = function* (...asked) {
        for (const found of search.apply(bot.pathfinder, asked)) {
            if (found.result.status !== 'partial') planned.push([found.result.status, found.result.visitedNodes, Math.round(found.result.cost)]);
            yield found;
        }
    };
    const walking = pathfinderLegs(bot), hop = { x: 9, y: 1, z: 0 };
    bot.moveTo(4.5, 1, 0.5);
    await walking.canWalkTo(hop, 60_000);
    const before = planned.pop();
    bot.pathfinder.setGoal(near(200, 1, 0));
    for (let s = 0; s <= 60; s += 5) { now.advance(5000); legs.check(); }
    assert.deepEqual(legs.deadEnds(), [[4, 1, 0]]);
    await walking.canWalkTo(hop, 60_000);
    assert.deepEqual(planned.pop(), before, 'a hop that only walks');
    await walking.pushThrough(hop, 60_000, 0);
    const pushed = planned.pop();
    assert.ok(pushed[2] <= before[2] + 1, `and one that may dig its way past a blockage (${pushed})`);
});

test('a way past a blockage is looked for only as far round as its path may go', async () => {
    // A way home is closed by a few blocks that are dear to dig, and a path past them may be a dozen blocks long. The
    // search used to look over all the open land round about before it paid for the digging, and ran out of time there.
    const { bot, lookAround } = setup(w => { w.fill('dirt', [6, 1, -3], [12, 4, 3]); w.fill('air', [9, 1, 0], [9, 2, 0]); w.fill('bedrock', [-9, 1, -1], [-7, 4, 1]); });
    lookAround();
    const planned = [], search = bot.pathfinder.getPathFromTo;
    bot.pathfinder.getPathFromTo = function* (...asked) {
        for (const found of search.apply(bot.pathfinder, asked)) {
            if (found.result.status !== 'partial') planned.push(found.result);
            yield found;
        }
    };
    const walked = [];
    bot.pathfinder.goto = async goal => { walked.push(goal); };
    const walking = pathfinderLegs(bot);
    assert.equal(await walking.pushThrough({ x: 9, y: 1, z: 0 }, 4000, 20), true, 'the way through the dirt is found');
    assert.ok(planned[0].visitedNodes < 1500, `after ${planned[0].visitedNodes} cells`);
    assert.equal(walked.length, 1);
    // Where there is no way, that is known as soon.
    assert.equal(await walking.pushThrough({ x: -8, y: 2, z: 0 }, 4000, 12), false);
    assert.equal(planned[1].status, 'noPath');
    assert.ok(planned[1].visitedNodes < 1500, `after ${planned[1].visitedNodes} cells`);
});

test('a shaft dug down to a goal below, or a climb up toward one far off and high, gets nearer it, and is no dead end', () => {
    // On the flat the bot goes nowhere: only counting up and down shows it getting nearer.
    const { bot, legs, now, lookAround } = setup();
    lookAround();
    bot.pathfinder.setGoal(near(6, -40, 0));
    for (let s = 0; s <= 90; s += 5) { bot.moveTo(0.5, 1 - s / 5, 0.5); now.advance(5000); legs.check(); }
    assert.deepEqual(legs.deadEnds(), [], 'no dead end on the way down');
    // Nor is a climb toward a goal far off and high up, which comes hardly any nearer in 3D.
    // 18 blocks up, 200 off: about 2 nearer in 3D.
    bot.pathfinder.setGoal(near(200, 12, 0));
    for (let s = 0; s <= 90; s += 5) { bot.moveTo(0.5, -18 + s / 5, 0.5); now.advance(5000); legs.check(); }
    assert.deepEqual(legs.deadEnds(), [], 'no dead end on the way up');
    // A goal with no height is still measured on the flat: going down under one is going nowhere.
    bot.pathfinder.setGoal(new pf.goals.GoalXZ(6, 0));
    for (let s = 0; s <= 60; s += 5) { bot.moveTo(0.5, -18 - s / 5, 0.5); now.advance(5000); legs.check(); }
    assert.equal(legs.deadEnds().length, 1, 'no nearer a goal on the flat');
});

test('digging on by hand, seconds a block, is getting on and no dead end; standing there is one', () => {
    const { bot, legs, now, lookAround } = setup();
    lookAround();
    bot.pathfinder.setGoal(near(200, 40, 0));
    const wait = ms => { for (let t = 0; t < ms; t += 500) { now.advance(500); legs.check(); } };
    // Three blocks to each step of a stair, and eight seconds to each block: under four blocks nearer in a minute and a half.
    for (let step = 0; step < 4; step++) {
        bot.moveTo(0.5 + step, 1 + step, 0.5);
        for (let block = 0; block < 3; block++) {
            bot.targetDigBlock = { name: 'stone' };
            legs.check();
            wait(8000);
            bot.targetDigBlock = null;
            bot.emit('diggingCompleted', {});
            wait(500);
        }
    }
    assert.deepEqual(legs.deadEnds(), [], 'no dead end on the way up');
    // Begun over and over and never done, it leads nowhere.
    for (let dig = 0; dig < 10; dig++) { bot.targetDigBlock = { name: 'stone' }; wait(7000); bot.targetDigBlock = null; wait(500); }
    assert.equal(legs.deadEnds().length, 1);
});

test('a minute of short walks that each reach their goal is work in one place, not a dead end', () => {
    // As tending a field goes: a walk of a few blocks, its goal reached, then the next a few blocks off.
    const { bot, legs, now, lookAround } = setup();
    lookAround();
    const cost = () => movesFrom(bot.pathfinder.movements, 0, 1, 0)['1,1,0'].cost;
    const before = cost();
    for (let s = 0; s <= 90; s += 5) {
        const x = 2 + (s / 5) % 4, goal = near(x, 1, 0);
        bot.pathfinder.setGoal(goal);
        legs.check();
        bot.moveTo(x + 0.5, 1, 0.5); now.advance(5000); legs.check();
        bot.emit('goal_reached', goal);
        bot.pathfinder.setGoal(null);
    }
    assert.deepEqual(legs.deadEnds(), [], 'no dead end where every walk got where it was going');
    assert.equal(cost(), before, 'and a step there costs what it did');
});

test('when the route is planned again, steps on the way given up cost less, so the new one keeps on round what changed', () => {
    // Over ground not yet seen, bots at a mountain's foot turned from one guessed way to another and back for minutes.
    const { bot, legs, standAt, lookAround } = setup(w => w.fill('air', [34, -9, -1], [36, 0, 1]));
    lookAround();
    bot.pathfinder.setGoal(near(50, 1, 0));
    const route = planRoute(bot, bot.pathfinder.movements, near(50, 1, 0));
    bot.emit('path_update', route);
    const cost = () => movesFrom(bot.pathfinder.movements, 39, 1, 0)['40,1,0'].cost;
    const offTheWay = () => movesFrom(bot.pathfinder.movements, 39, 1, 5)['40,1,5'].cost;
    const before = cost();
    assert.equal(offTheWay(), before);
    // At the pit's edge it sees the pit: the route is planned again.
    route.path.splice(0, 32);
    standAt(32.5, 1, 0.5);
    lookAround();
    legs.check();
    assert.equal(legs.replans, 1);
    assert.ok(cost() < before, `a step on the far side of the pit, on the way it was going, costs less (${before} -> ${cost()})`);
    assert.equal(offTheWay(), before, 'a step off it does not');
    // A new goal is a new way.
    bot.pathfinder.setGoal(near(60, 1, 0));
    assert.equal(cost(), before, 'with a new goal, nothing is kept');
});

test('the route is planned again when the way ahead turns out not to be as believed', () => {
    const { bot, legs, now, standAt, lookAround } = setup(w => w.fill('air', [34, -9, -1], [36, 0, 1]));
    lookAround();
    let replans = 0;
    const setMovements = bot.pathfinder.setMovements;
    bot.pathfinder.setMovements = movements => { replans++; return setMovements(movements); };

    // The bot sets off across ground it has not seen. The route runs straight over a pit it knows nothing of.
    const route = planRoute(bot, bot.pathfinder.movements, near(50, 1, 0));
    assert.ok(route.cells.includes('35,1,0'));
    bot.emit('path_update', route);
    legs.check();
    assert.equal(replans, 0, 'with no goal set, the pathfinder is not walking any route: nothing to look at');
    bot.pathfinder.setGoal(near(50, 1, 0));
    bot.emit('path_update', route);                        // as the pathfinder does when it takes a route up
    legs.check();
    assert.equal(replans, 0, 'nothing ahead has changed: the route stands');

    // It walks on. Eight blocks along, the pit is still too far off to see: nothing to do.
    route.path.splice(0, 8);
    standAt(8.5, 1, 0.5);
    lookAround();
    legs.check();
    assert.equal(replans, 0);

    // At the edge it sees the pit. The step onto it is no longer one the pathfinder would take. But a new
    // plan halts the bot for a moment, so it waits while the bot is in the air or digging.
    route.path.splice(0, 24);
    standAt(32.5, 1, 0.5);
    lookAround();
    bot.entity.onGround = false;
    legs.check();
    assert.equal(replans, 0, 'not in mid-air');
    bot.entity.onGround = true;
    legs.check();
    assert.equal(replans, 1, 'the route is planned again');
    assert.equal(legs.replans, 1);

    // A second look straight after does not ask again: the pathfinder has not had time to answer the first.
    bot.emit('path_update', route);
    legs.check();
    assert.equal(replans, 1);
    now.advance(1000);
    legs.check();
    assert.equal(replans, 2, 'but a route that is still wrong a second later is asked for again');

    // A fresh route from here knows about the pit, and stands.
    const again = planRoute(bot, bot.pathfinder.movements, near(50, 1, 0));
    assert.equal(again.status, 'success');
    assert.ok(!again.cells.includes('35,1,0'));
    bot.emit('path_update', again);
    now.advance(1000);
    legs.check();
    assert.equal(replans, 2);

    // A route the pathfinder has dropped is not looked at any more.
    bot.emit('path_update', route);
    bot.emit('path_reset', 'stuck');
    now.advance(1000);
    legs.check();
    assert.equal(replans, 2);
});

test('what the bot believes is kept through changes out of its sight, and started afresh by one in it', () => {
    const { bot, legs } = setup(undefined, { position: [0.5, 1, 0.5] });
    const before = legs.believed(3, 0, 0);
    assert.equal(legs.believed(3, 0, 0), before, 'kept while nothing changes');
    // Grass spreading, water running, a chunk loading at the edge of the loaded land: far out of sight.
    bot.emit('blockUpdate', null, { position: new Vec3(90, 1, 0) });
    bot.emit('chunkColumnLoad', new Vec3(160, 0, 160));
    assert.equal(legs.believed(3, 0, 0), before, 'nothing out of sight changes what it believes');
    // A block changing a few blocks off, in view.
    bot.emit('blockUpdate', null, { position: new Vec3(4, 1, 0) });
    assert.notEqual(legs.believed(3, 0, 0), before, 'a change in view starts the list afresh');
    const again = legs.believed(3, 0, 0);
    bot.emit('chunkColumnLoad', new Vec3(16, 0, 0));
    assert.notEqual(legs.believed(3, 0, 0), again, 'and so does a chunk loading within sight');
});

test('a search keeps what it worked out through a look at the way ahead and a moment passing; a new plan starts afresh', () => {
    const { world, bot, legs, now, lookAround } = setup(undefined, { position: [0.5, 1, 0.5] });
    lookAround();
    const route = planRoute(bot, bot.pathfinder.movements, near(30, 1, 0));
    bot.pathfinder.setGoal(near(30, 1, 0));
    bot.emit('path_update', route);
    const before = legs.believed(20, 0, 0);
    // The way ahead is looked at with fresh eyes, several times: the search's own list stands.
    for (let i = 0; i < 4; i++) { now.advance(300); legs.check(); }
    assert.equal(legs.believed(20, 0, 0), before, 'a look at the way ahead keeps its own list');
    now.advance(600);
    assert.notEqual(legs.believed(20, 0, 0), before, 'a second and a half on, it is started afresh');
    // A step goes wrong near the bot: the look asks for a new plan, and the search starts from what the bot sees.
    const kept = legs.believed(20, 0, 0);
    world.fill('stone', [2, 1, -1], [2, 2, 1]);
    bot.emit('path_update', route);
    now.advance(500);
    assert.equal(legs.check(), true);
    assert.notEqual(legs.believed(20, 0, 0), kept, 'a new plan starts from a fresh list');
    const again = legs.believed(20, 0, 0);
    bot.pathfinder.setGoal(near(-30, 1, 0));
    assert.notEqual(legs.believed(20, 0, 0), again, 'and so does a new goal');
});

test('a step gone wrong far ahead is planned round only when the last new plan is a few seconds old; one near, at once', () => {
    const { world, bot, legs, now, standAt, lookAround } = setup(undefined, { position: [0.5, 1, 0.5] });
    lookAround();
    let replans = 0;
    const setMovements = bot.pathfinder.setMovements;
    bot.pathfinder.setMovements = movements => { replans++; return setMovements(movements); };
    const route = planRoute(bot, bot.pathfinder.movements, near(30, 1, 0));
    assert.ok(route.cells.includes('10,1,0') && route.cells.includes('3,1,0'), `straight east: ${route.cells.join(' ')}`);
    bot.pathfinder.setGoal(near(30, 1, 0));
    bot.emit('path_update', route);
    legs.check();
    assert.equal(replans, 0, 'the route stands');

    // Ten blocks on, the bot sees a wall across the route. With no new plan for a while, it is planned round.
    world.fill('stone', [10, 1, -1], [10, 2, 1]);
    standAt(0.5, 1, 0.5);
    lookAround();
    assert.equal(legs.check(), true);
    assert.equal(replans, 1);

    // Another step that far ahead goes wrong a second later. A new plan stops the bot, so this one waits: the bot
    // walks on toward it meanwhile, and it is planned round once the last plan is a few seconds old.
    bot.emit('path_update', route);
    world.fill('stone', [12, 1, -1], [12, 2, 1]);
    standAt(0.5, 1, 0.5);
    lookAround();
    assert.equal(legs.check(), false, 'far ahead, just after a new plan: it waits');
    assert.equal(replans, 1);
    now.advance(2500);
    lookAround();
    assert.equal(legs.check(), true, 'three seconds on, it is planned round');
    assert.equal(replans, 2);

    // A step that goes wrong near the bot is planned round at once, however recent the last plan.
    bot.emit('path_update', route);
    world.fill('stone', [3, 1, -1], [3, 2, 1]);
    standAt(0.5, 1, 0.5);
    lookAround();
    assert.equal(legs.check(), true, 'near: at once');
    assert.equal(replans, 3);
});

test('a mob the bot cannot see adds nothing to the cost of a route; one in view does', () => {
    const mob = (id, x, z) => ({ id, type: 'hostile', name: 'zombie', position: new Vec3(x + 0.5, 1, z + 0.5), height: 1.95, width: 0.6 });
    const scene = w => w.fill('stone', [5, 1, -3], [5, 4, 3]);
    const entities = [mob(7, 8, 0), mob(8, -4, 0)];        // one behind the wall, one in the open
    const counted = bot => {
        const movements = new pf.Movements(bot);
        movements.updateCollisionIndex();
        return [movements.getNumEntitiesAt({ x: 8, y: 1, z: 0 }, 0, 0, 0), movements.getNumEntitiesAt({ x: -4, y: 1, z: 0 }, 0, 0, 0)];
    };
    const fair = setup(scene);
    for (const entity of entities) fair.bot.entities[entity.id] = entity;
    assert.deepEqual(counted(fair.bot), [0, 1]);
    const stock = setup(scene, { legs: false });
    for (const entity of entities) stock.bot.entities[entity.id] = entity;
    assert.deepEqual(counted(stock.bot), [1, 1], 'stock planning is told about both');
});

test('a bot without fair legs plans as before, even after another bot got them', () => {
    const scene = w => w.fill('stone', [20, 1, 20], [40, 12, 40]);
    const fair = setup(scene);
    assert.ok(fairLegsOf(fair.bot));
    const plain = setup(scene, { legs: false });
    assert.equal(fairLegsOf(plain.bot), null);
    assert.ok(Object.values(movesFrom(new pf.Movements(plain.bot), 30, 6, 30)).every(move => move.dig > 0));

    // And taking them off again gives the bot its stock planning back.
    fair.legs.stop();
    assert.equal(fairLegsOf(fair.bot), null);
    assert.ok(Object.values(movesFrom(new pf.Movements(fair.bot), 30, 6, 30)).every(move => move.dig > 0));
});

test('with sight set to "all", fair legs plan over every loaded block, as the rest of fair play then sees it', () => {
    // A lamp in the hollow: dark, it would be walked round (the next tests), and this is about knowing it is hollow.
    const { bot } = setup(w => { bank(true)(w); w.fill('glowstone', [10, 3, 0], [10, 3, 0]); }, { rules: { sight: 'all' } });
    const route = planRoute(bot, new pf.Movements(bot), BEYOND_BANK);
    assert.ok(route.cells.includes('10,1,0'), 'it knows the bank is hollow');
});

test('route_planning is a switch: "seen" under strict, "all" when fair play is off or a custom policy says so', () => {
    assert.equal(resolvePolicy({ fair_play: 'strict' }).route_planning, 'seen');
    assert.equal(resolvePolicy({ fair_play: 'off' }).route_planning, 'all');
    assert.equal(resolvePolicy({ fair_play: 'custom', fair_play_custom: { route_planning: 'all' } }).route_planning, 'all');
    assert.throws(() => resolvePolicy({ fair_play: 'custom', fair_play_custom: { route_planning: 'some' } }), /route_planning must be one of/);
});

test('a block the bot is told to break is judged by what it has seen around it', () => {
    // Skills ask a Movements object whether a block is safe to break. Lava the bot has not seen behind
    // the block is no reason to refuse; lava it can see is.
    const { bot, lookAround } = setup(w => {
        w.fill('stone', [4, 1, -2], [8, 4, 2]);
        w.set('lava', 5, 2, 0);                            // buried behind the face
        w.set('lava', 4, 2, 3);                            // in the open, beside the block at 4, 2, 2
    });
    lookAround();
    const movements = new pf.Movements(bot);
    const blockAt = (x, y, z) => bot.blockAt(new Vec3(x, y, z));
    assert.ok(movements.safeToBreak(blockAt(4, 2, 0)), 'unseen lava behind it does not count');
    assert.ok(!movements.safeToBreak(blockAt(4, 2, 2)), 'lava in view beside it does');
});

test('installing fair play gives the bot fair legs, unless the policy says route_planning "all"', () => {
    const install = config => {
        const world = fixtureWorld({ min: [-64, -12, -64], max: [64, 24, 64] });
        world.fill('stone', [-64, 0, -64], [64, 0, 64]);
        world.fill('stone', [20, 1, 20], [40, 12, 40]);
        const bot = walkerBot(world);
        bot._client = new EventEmitter();
        bot.worldIdentity = 'legs';
        bot.chat = () => {};
        const agent = { name: 'Fairy', bot, task: null, openChat: () => {}, prompter: { profile: {}, getInitModes: () => ({}) } };
        initModes(agent);
        const dir = tempDir('legs-install-');
        const handle = fairPlayAsAtStart(agent, { config: { host: 'localhost', port: 1, ...config }, memoryDir: dir, perceptionOptions: NO_BUDGETS });
        return { bot, handle };
    };
    for (const world_memory of [true, false]) {
        const strict = install({ fair_play: 'strict', world_memory });
        assert.ok(strict.handle.legs, `strict fair play, world memory ${world_memory ? 'on' : 'off'}`);
        assert.equal(fairLegsOf(strict.bot), strict.handle.legs);
        // Inside stone it has only seen the outside of, the bot plans as over open ground.
        assert.deepEqual(movesFrom(new pf.Movements(strict.bot), 30, 6, 30)['31,6,30'], { cost: 1, dig: 0, place: 0 });
        strict.bot.emit('end');
        assert.equal(fairLegsOf(strict.bot), null, 'they come off when the bot leaves');
    }
    const loose = install({ fair_play: 'custom', fair_play_custom: { route_planning: 'all' } });
    assert.equal(loose.handle.legs, null);
    assert.equal(fairLegsOf(loose.bot), null);
    assert.equal(movesFrom(new pf.Movements(loose.bot), 30, 6, 30)['31,6,30'].dig, 2, 'stock planning: it knows the stone is there');
    loose.bot.emit('end');
});

test('a drop of two blocks is a way that can\'t be climbed back: a one-block step near by is taken instead', () => {
    // A corridor between two walls, z -2 to 2, shut at the back. The bot is on a shelf two blocks up that ends at x 3; the goal is
    // on the floor below. Along the far wall the ground steps down a block at a time.
    const corridor = step => w => {
        w.fill('stone', [-20, 1, -3], [20, 6, -3]);
        w.fill('stone', [-20, 1, 3], [20, 6, 3]);
        w.fill('stone', [-20, 1, -2], [-20, 6, 2]);                  // and shut at the back
        w.fill('stone', [-20, 1, -2], [3, 2, 2]);
        if (step) w.fill('stone', [4, 1, 2], [5, 1, 2]);
    };
    const twoBlockDrops = route => route.path.filter((step, i) => (i ? route.path[i - 1].y : 3) - step.y >= 2).length;
    // The bot is on the shelf two blocks up that ends at x 3; the goal is on the floor below.
    // It stands at the edge, as a player does before stepping down: from further back the lip hides the ground below.
    const { bot, lookAround } = setup(corridor(true), { position: [3.5, 3, 0.5] });
    lookAround();
    const movements = new pf.Movements(bot);
    movements.canDig = false;
    const route = planRoute(bot, movements, near(9, 1, 0, 0));
    assert.equal(route.status, 'success');
    assert.equal(twoBlockDrops(route), 0, `no two-block drop: ${route.cells.join(' ')}`);
    assert.ok(route.cells.some(cell => /^[45],2,2$/.test(cell)), 'down the step');

    // With no step, the drop is the only way down, and it is taken.
    const plain = setup(corridor(false), { position: [3.5, 3, 0.5] });
    plain.lookAround();
    const m2 = new pf.Movements(plain.bot);
    m2.canDig = false;
    const dropped = planRoute(plain.bot, m2, near(9, 1, 0, 0));
    assert.equal(dropped.status, 'success');
    assert.equal(twoBlockDrops(dropped), 1);
});

test('no step goes down a drop that would kill at the health the bot has', () => {
    const drop = (height, health) => {
        const { bot, lookAround } = setup(w => w.fill('stone', [-20, 1, -3], [3, height, 3]), { position: [3.8, height + 1, 0.5] });
        bot.health = health;
        lookAround();
        return Boolean(movesFrom(new pf.Movements(bot), 3, height + 1, 0)['4,1,0']);
    };
    assert.equal(drop(3, 20), true);
    assert.equal(drop(3, 2), true);
    assert.equal(drop(3, 1), false, 'three blocks and a little cost one health');
    assert.equal(drop(2, 0.4), true, 'two cost nothing');
});

test('a drop down under a roof costs a bot with empty hands much more: it holds nothing to get back out with', () => {
    // A shelf three blocks up that ends at x 3, and the floor below it. In one world a roof of stone hangs over
    // the floor beyond the shelf's edge; in the other the floor lies under the open sky.
    const ledge = roofed => w => {
        w.fill('stone', [-20, 1, -3], [3, 3, 3]);
        if (roofed) w.fill('stone', [4, 8, -3], [12, 8, 3]);
    };
    const dropCost = (roofed, items, count = 16) => {
        // At the very edge, as a player stands to look down a drop: from further back the lip hides its foot.
        const { bot, lookAround } = setup(ledge(roofed), { position: [3.8, 4, 0.5] });
        if (items) bot.inventory.items = () => items.map(name => ({ type: bot.registry.itemsByName[name].id, name, count }));
        lookAround();
        const move = movesFrom(new pf.Movements(bot), 3, 4, 0)['4,1,0'];
        assert.ok(move, 'the drop off the edge is a step it can take');
        return move.cost;
    };
    const open = dropCost(false, null), hole = dropCost(true, null);
    assert.ok(hole >= open + 30, `with empty hands, the drop under the roof costs far more than one in the open: ${hole} and ${open}`);
    // What is left with a kit is the price of the dark under the roof, as on any step.
    const withPickaxe = dropCost(true, ['stone_pickaxe']);
    assert.ok(withPickaxe <= open + 2, `with a pickaxe it can cut steps back up: ${withPickaxe}`);
    assert.equal(dropCost(true, ['dirt']), withPickaxe, 'with blocks it can build back up');
    assert.equal(dropCost(true, ['dirt'], 1), hole, 'a single block picked up on the way is not a way out');
    assert.equal(dropCost(false, ['dirt']), open, 'and in the open a kit changes nothing');
});

test('a drop into a pit open to the sky costs a bot with empty hands much more, and a drop off a ledge does not', () => {
    // A shelf three blocks up that ends at x 3. Beyond its edge, in one world, a pit: walls as high as the shelf
    // to the north and south of the landing and across from it. In the other the floor runs on open; in a third
    // there is a wall along one side only, as on any hillside.
    const land = walls => w => {
        w.fill('stone', [-20, 1, -3], [3, 3, 3]);
        if (walls >= 3) w.fill('stone', [6, 1, -3], [8, 3, 3]);
        if (walls >= 1) w.fill('stone', [4, 1, 2], [8, 3, 3]);
        if (walls >= 2) w.fill('stone', [4, 1, -3], [8, 3, -2]);
    };
    const dropCost = (walls, items) => {
        const { bot, lookAround } = setup(land(walls), { position: [3.8, 4, 0.5] });
        if (items) bot.inventory.items = () => items.map(name => ({ type: bot.registry.itemsByName[name].id, name, count: 16 }));
        lookAround();
        const move = movesFrom(new pf.Movements(bot), 3, 4, 0)['4,1,0'];
        assert.ok(move, 'the drop off the edge is a step it can take');
        return move.cost;
    };
    const open = dropCost(0, null);
    assert.ok(dropCost(3, null) >= open + 30, `with empty hands, the drop into the pit costs far more than one in the open: ${dropCost(3, null)} and ${open}`);
    assert.equal(dropCost(1, null), open, 'a wall along one side of the landing is a hillside, not a pit');
    assert.equal(dropCost(3, ['dirt']), open, 'with blocks it can build back up');
});

test('digging out the block under its feet is planned only onto ground the bot has seen', () => {
    // On a block of dirt ten high: what is under the block it stands on is out of sight, and it is not dug down into.
    const { bot, lookAround } = setup(w => w.fill('dirt', [-8, 1, -8], [8, 10, 8]), { position: [0.5, 11, 0.5] });
    lookAround();
    const moves = movesFrom(new pf.Movements(bot), 0, 11, 0);
    assert.ok(!moves['0,10,0'], `no dig down: ${Object.keys(moves)}`);
    const route = planRoute(bot, new pf.Movements(bot), near(0, 7, 0, 0), { timeoutMs: 500 });
    assert.notEqual(route.status, 'success', 'no way down through dirt it has not seen');

    // On a pillar of dirt one block wide that it has looked at from beside it, it has seen every block of the
    // pillar: it digs back down it, as down a pillar it built.
    const pillar = setup(w => w.fill('dirt', [0, 1, 0], [0, 10, 0]), { position: [4.5, 1, 0.5] });
    pillar.lookAround();
    pillar.standAt(0.5, 11, 0.5);
    pillar.lookAround();
    const down = movesFrom(new pf.Movements(pillar.bot), 0, 11, 0);
    assert.ok(down['0,10,0']?.dig > 0, `it digs down the pillar: ${Object.keys(down)}`);
});

test('a spike is never ground a step lands on: digging out what one hangs from drops it, and the bot with it', () => {
    // A roof of dirt one block thick over a room, with something hanging from the roof's underside. The bot sees
    // it from the room below, then stands on the roof over it, from where it is out of sight and only
    // remembered. Digging the roof block under its feet stands the bot on top of what hangs there. A block of
    // dirt bears it. A spike hangs from the very block dug: it falls, and the bot with it. Bots dug that way
    // through a cave's roof, fell fifteen blocks, and the spike that fell with them killed them.
    const under = (name, props) => {
        const scene = setup(w => {
            w.fill('dirt', [-8, 6, -8], [8, 6, 8]);
            w.set(name, 0, 5, 0, props);
        });
        scene.lookAround();
        scene.standAt(0.5, 7, 0.5);
        scene.lookAround();
        return movesFrom(new pf.Movements(scene.bot), 0, 7, 0);
    };
    assert.ok(under('dirt')['0,6,0']?.dig > 0, 'over a block of dirt it has seen, it digs down');
    for (const spike of ['pointed_dripstone', 'sulfur_spike', 'icicle']) {
        const moves = under(spike, { vertical_direction: 'down', thickness: 'tip' });
        assert.ok(!moves['0,6,0'], `${spike}: no dig down onto the spike: ${Object.keys(moves)}`);
    }
});

test('underground, a route digs its way down by steps to the side onto ground not yet seen, never straight down', () => {
    // A block of dirt, the bot in a closed pocket in it with ten blocks of dirt under its feet, and the goal down
    // there, under it: underground, where unseen cells are taken for more of the rock.
    const goal = near(0, 7, 0, 0);
    const straightDigs = route => route.path.filter((step, i) => {
        const from = i ? route.path[i - 1] : { x: 0, y: 11, z: 0 };
        return Math.floor(step.x) === Math.floor(from.x) && Math.floor(step.z) === Math.floor(from.z) && step.y < from.y;
    }).length;
    const { bot, lookAround } = setup(w => { w.fill('dirt', [-8, 1, -8], [8, 14, 8]); w.fill('air', [-1, 11, -1], [1, 12, 1]); }, { position: [0.5, 11, 0.5] });
    lookAround();
    const movements = new pf.Movements(bot);
    const moves = movesFrom(movements, 0, 11, 0);
    assert.ok(!moves['0,10,0'], 'not straight down onto dirt it has not seen');
    const aside = ['1,10,0', '-1,10,0', '0,10,1', '0,10,-1'].filter(hash => moves[hash]?.dig > 0);
    assert.equal(aside.length, 4, `a dug step down to the side, every way: ${Object.keys(moves)}`);
    const route = planRoute(bot, movements, goal);
    assert.equal(route.status, 'success');
    assert.equal(straightDigs(route), 0, `down by steps to the side: ${route.cells.join(' ')}`);
    // Toward a goal higher up than the bot, it doesn't dig down into rock it hasn't seen.
    bot.pathfinder.setGoal(near(6, 13, 0, 0));
    const upward = movesFrom(new pf.Movements(bot), 0, 11, 0);
    assert.deepEqual(['1,10,0', '-1,10,0', '0,10,1', '0,10,-1'].filter(hash => upward[hash]), [], 'no step down toward a goal above');
});

test('toward a goal deep in the ground, a route digs a staircase down from the surface; toward one near by, it does not', () => {
    // On top of a block of dirt 24 high, in the open: the cells under its top are only guessed at.
    const { bot, lookAround } = setup(w => w.fill('dirt', [-8, -11, -8], [8, 12, 8]), { position: [0.5, 13, 0.5] });
    lookAround();
    const stepsDown = () => {
        const moves = movesFrom(new pf.Movements(bot), 0, 13, 0);
        assert.ok(!moves['0,12,0'], 'never straight down onto dirt it has not seen');
        return ['1,12,0', '-1,12,0', '0,12,1', '0,12,-1'].filter(hash => moves[hash]?.dig > 0);
    };
    bot.pathfinder.setGoal(near(40, 5, 0, 1));
    assert.deepEqual(stepsDown(), [], 'a goal a little below, off across the land: no digging down into ground guessed at');
    bot.pathfinder.setGoal(near(0, -11, 0, 1));
    assert.equal(stepsDown().length, 4, 'a goal 24 blocks down, under sea level: a dug step down to the side, every way');
});

test('a staircase begun toward a goal deep in the ground is gone on with once the goal is nearer', () => {
    // On top of a block of dirt, in the open, a goal 24 blocks down. Two steps of a stair are dug: the bot in it is
    // 22 over the goal, with the sky still over the stair.
    const build = w => {
        w.fill('dirt', [-40, -11, -8], [8, 12, 8]);
        w.fill('air', [1, 12, 0], [1, 13, 0]);
        w.fill('air', [2, 11, 0], [2, 13, 0]);
    };
    const stepsDown = (bot, x, y, z) => {
        const moves = movesFrom(new pf.Movements(bot), x, y, z);
        return [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dz]) => `${x + dx},${y - 1},${z + dz}`).filter(hash => moves[hash]?.dig > 0);
    };
    const { bot, lookAround } = setup(build, { position: [0.5, 13, 0.5] });
    lookAround();
    bot.pathfinder.setGoal(near(0, -11, 0, 1));
    assert.equal(stepsDown(bot, 0, 13, 0).length > 0, true, 'from the top, 24 over the goal: a dug step down');
    bot.entity.position.set(2.5, 11, 0.5);
    lookAround();
    assert.ok(stepsDown(bot, 2, 11, 0).length > 0, 'two steps down its stair, 22 over the goal: it digs on down');
    // Sent again to the same spot, as an agent sends it after an action ends: still the stair it was digging.
    bot.pathfinder.setGoal(near(0, -11, 0, 1));
    assert.ok(stepsDown(bot, 2, 11, 0).length > 0, 'the same goal set again: it digs on down');
    // Another goal as near is a goal near by, as it would be to a bot that had never been far over it.
    bot.pathfinder.setGoal(near(4, -10, 0, 1));
    assert.deepEqual(stepsDown(bot, 2, 11, 0), [], 'another goal, 21 below: no digging down into ground guessed at');

    // The same goal, 22 below, come to across the land and not down a stair: far from where it was deep.
    const other = setup(build, { position: [0.5, 13, 0.5] });
    other.lookAround();
    other.bot.pathfinder.setGoal(near(-30, -11, 0, 1));
    assert.ok(stepsDown(other.bot, 0, 13, 0).length > 0, 'from the top, the goal is deep');
    other.bot.entity.position.set(2.5, 11, 0.5);
    other.bot.pathfinder.setGoal(near(40, -11, 0, 1));
    other.lookAround();
    assert.deepEqual(stepsDown(other.bot, 2, 11, 0), [], 'a bot that was never 24 over this goal does not dig down toward it');
});

test('a staircase toward a deep goal is gone on with after the bot has gone well aside on the way down', () => {
    // On top of a block of dirt, in the open, a goal 24 blocks down, and a trench open to the sky along x, two blocks
    // down, that the bot walks along: 30 blocks aside from where it stood 24 over the goal.
    const build = w => {
        w.fill('dirt', [-40, -11, -8], [8, 12, 8]);
        w.fill('air', [-34, 11, 0], [2, 13, 0]);
    };
    const stepsDown = (bot, x, y, z) => {
        const moves = movesFrom(new pf.Movements(bot), x, y, z);
        return [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dz]) => `${x + dx},${y - 1},${z + dz}`).filter(hash => moves[hash]?.dig > 0);
    };
    const { bot, lookAround } = setup(build, { position: [0.5, 13, 0.5] });
    lookAround();
    bot.pathfinder.setGoal(near(0, -11, 0, 1));
    assert.ok(stepsDown(bot, 0, 13, 0).length > 0, 'from the top, 24 over the goal: a dug step down');
    for (let x = 2; x >= -28; x -= 3) {
        bot.entity.position.set(x + 0.5, 11, 0.5);
        lookAround();
        assert.ok(stepsDown(bot, x, 11, 0).length > 0, `22 over the goal, ${(0.5 - (x + 0.5)).toFixed(0)} blocks aside: it digs on down`);
    }
});

test('a dug step is looked at the moment its dig ends: one that opened onto a cave below has the route planned again', async () => {
    // Underground in a pocket of dirt. Under the cell east of it, two blocks down, is a cave the bot can't see.
    const build = cave => w => {
        w.fill('dirt', [-8, 1, -8], [8, 14, 8]);
        w.fill('air', [-1, 11, -1], [0, 12, 1]);
        if (cave) w.fill('air', [1, 3, -1], [3, 9, 1]);
    };
    const tick = () => new Promise(resolve => setImmediate(resolve));
    for (const cave of [false, true]) {
        const { world, bot, legs, lookAround } = setup(build(cave), { position: [0.5, 11, 0.5] });
        lookAround();
        let replans = 0;
        const setMovements = bot.pathfinder.setMovements;
        bot.pathfinder.setMovements = movements => { replans++; return setMovements(movements); };
        bot.pathfinder.setGoal(near(4, 3, 0, 0));
        replans = 0;
        // The step under way: down a block east, its three blocks being dug (the pathfinder takes each off the list
        // as it begins it). The last one goes.
        const step = { hash: '1,10,0', x: 1.5, y: 10, z: 0.5, cost: 4, toBreak: [], toPlace: [] };
        bot.emit('path_update', { status: 'success', path: [step, { hash: '2,9,0', x: 2.5, y: 9, z: 0.5, cost: 8, toBreak: [], toPlace: [] }] });
        const dirt = world.registry.blocksByName.dirt.id, air = world.registry.blocksByName.air.id;
        for (const y of [12, 11, 10]) world.set('air', 1, y, 0);
        bot.emit('blockUpdate', { type: dirt, position: new Vec3(1, 10, 0) }, { type: air, position: new Vec3(1, 10, 0) });
        await tick();
        if (cave) {
            assert.equal(replans, 1, 'the floor under the dug cell is air, a cave: planned again before the bot steps in');
            assert.equal(legs.replanWhy.dugOpen, 1);
        } else {
            assert.equal(replans, 0, 'dirt under the dug cell: the step stands');
        }
        legs.stop();
    }
});

test('a dug step that uncovered a spike under it has the route planned again: the spike hangs from the block dug', async () => {
    // Underground in a pocket of dirt. Under the cell east of it, one block down, is the roof of a cave the bot
    // can't see, with something in the cave's top cell: dirt in one world, a spike hanging from the roof in the
    // others. The spike's cell is no floor: it falls once the block it hangs from is dug.
    const build = floor => w => {
        w.fill('dirt', [-8, 1, -8], [8, 14, 8]);
        w.fill('air', [-1, 11, -1], [0, 12, 1]);
        w.fill('air', [1, 3, -1], [3, 8, 1]);
        if (floor !== 'dirt') w.set(floor, 1, 9, 0, { vertical_direction: 'down', thickness: 'tip' });
    };
    const tick = () => new Promise(resolve => setImmediate(resolve));
    for (const floor of ['dirt', 'pointed_dripstone', 'sulfur_spike', 'icicle']) {
        const { world, bot, legs, lookAround } = setup(build(floor), { position: [0.5, 11, 0.5] });
        lookAround();
        let replans = 0;
        const setMovements = bot.pathfinder.setMovements;
        bot.pathfinder.setMovements = movements => { replans++; return setMovements(movements); };
        bot.pathfinder.setGoal(near(4, 3, 0, 0));
        replans = 0;
        // The step under way: down a block east, its three blocks being dug. The last one goes.
        const step = { hash: '1,10,0', x: 1.5, y: 10, z: 0.5, cost: 4, toBreak: [], toPlace: [] };
        bot.emit('path_update', { status: 'success', path: [step, { hash: '2,9,0', x: 2.5, y: 9, z: 0.5, cost: 8, toBreak: [], toPlace: [] }] });
        const dirt = world.registry.blocksByName.dirt.id, air = world.registry.blocksByName.air.id;
        for (const y of [12, 11, 10]) world.set('air', 1, y, 0);
        bot.emit('blockUpdate', { type: dirt, position: new Vec3(1, 10, 0) }, { type: air, position: new Vec3(1, 10, 0) });
        await tick();
        if (floor === 'dirt') {
            assert.equal(replans, 0, 'dirt under the dug cell: the step stands');
        } else {
            assert.equal(replans, 1, `${floor} under the dug cell: planned again before the bot steps in`);
            assert.equal(legs.replanWhy.dugOpen, 1);
        }
        legs.stop();
    }
});

test('water running into a cell the bot has just dug is plugged, the cell is not dug again, and the route is planned again', () => {
    // Underground in a pocket of dirt, with a lake over the dirt the bot has never seen. The step under way goes
    // east, digging two blocks; the upper one was the lake's bed, and the lake runs into it. A player who opens a
    // hole into water puts a block back into it and goes another way. A bot that dug up into a frozen lake let
    // the lake run down its tunnel, dug on along it under the water, and drowned.
    const build = w => {
        w.fill('dirt', [-12, 1, -8], [12, 12, 8]);
        w.fill('water', [-12, 13, -8], [12, 14, 8]);
        w.fill('air', [-1, 10, -1], [0, 11, 1]);
    };
    // The pathfinder plans again at every block its route digs while its search is still running, as on a long
    // climb out of a cave, and it hears of the block before fair legs do: the route is gone by the time they
    // hear the block went. A dig counted only with a route in hand, the water a bot dug up into near the top of
    // such a climb was no breach, and ran down its staircase and washed it thirteen blocks back down.
    for (const [blocks, searching] of [[true, false], [false, false], [true, true]]) {
        const { world, bot, legs, lookAround, now } = setup(build, { position: [0.5, 10, 0.5] });
        const dirtItem = world.registry.itemsByName.dirt;
        if (blocks) bot.inventory.items = () => [{ type: dirtItem.id, name: 'dirt', count: 16 }];
        lookAround();
        let replans = 0;
        const setMovements = bot.pathfinder.setMovements;
        bot.pathfinder.setMovements = movements => { replans++; return setMovements(movements); };
        bot.pathfinder.setGoal(near(40, 10, 0, 0));
        replans = 0;
        const step = { hash: '1,10,0', x: 1.5, y: 10, z: 0.5, cost: 4, toBreak: [{ x: 1, y: 10, z: 0 }], toPlace: [] };
        bot.emit('path_update', { status: 'success', path: [step, { hash: '2,10,0', x: 2.5, y: 10, z: 0.5, cost: 8, toBreak: [], toPlace: [] }] });
        const dirt = world.registry.blocksByName.dirt.id, air = world.registry.blocksByName.air.id, water = world.registry.blocksByName.water.id;
        const digWest = () => movesFrom(new pf.Movements(bot), -1, 10, 0)['-2,10,0'];
        const digFarWest = () => movesFrom(new pf.Movements(bot), -8, 10, 0)['-9,10,0'];
        const digJustUnder = () => movesFrom(new pf.Movements(bot), -1, 8, 0)['-2,8,0'];
        const digUnder = () => movesFrom(new pf.Movements(bot), -1, 7, 0)['-2,7,0'];
        assert.equal(digWest()?.dig, 2, 'before any water: the ground beside the bot can be dug');
        assert.equal(movesFrom(new pf.Movements(bot), 0, 10, 0)['-1,9,0'], undefined, 'and no step is dug down, on the way to a goal no lower');
        const underBefore = digUnder();
        // The upper block is dug; then the lake runs into it.
        world.set('air', 1, 11, 0);
        if (searching) bot.emit('path_reset', 'block_updated');
        bot.emit('blockUpdate', { type: dirt, position: new Vec3(1, 11, 0) }, { type: air, position: new Vec3(1, 11, 0) });
        world.set('water', 1, 11, 0);
        bot.emit('blockUpdate', { type: air, position: new Vec3(1, 11, 0) }, { type: water, name: 'water', position: new Vec3(1, 11, 0) });

        const m = new pf.Movements(bot);
        legs.planning = true;
        const digAgain = m.safeToBreak({ ...bot.blockAt(new Vec3(1, 11, 0)), name: 'dirt', type: dirt, position: new Vec3(1, 11, 0) });
        legs.planning = false;
        assert.equal(digAgain, false, 'the cell the water came in by is not dug again for a while');
        // The search hands over the best part of a route found so far, whatever it costs, and the bot walks it:
        // a price on digging beside the hole did not keep a bot from it, and it opened the lake again a block
        // over, three times in eight seconds, and was washed down its staircase.
        assert.equal(digWest(), undefined, 'nor is the ground near it, at the height the water came in');
        assert.equal(movesFrom(new pf.Movements(bot), -5, 10, 0)['-6,10,0'], undefined, 'as far as a pond goes: eight blocks');
        assert.equal(digJustUnder(), undefined, 'nor the ground just under that height, which a bed of sand comes down into');
        assert.equal(digFarWest()?.dig, 2, 'further off the ground can still be dug');
        const underAfter = digUnder();
        assert.equal(underAfter?.dig, 2, 'and so can the ground under that');
        assert.equal(underAfter.cost, underBefore.cost, 'at no more than before: there is ground left over it');
        // The way under is down from where the bot is, by steps along the floor of its own tunnel: there is air
        // over that floor, not a lake. Down four, and its head is under the ground kept.
        assert.equal(movesFrom(new pf.Movements(bot), 0, 10, 0)['-1,9,0']?.dig, 1, 'and so can the floor of its own tunnel: a step down along it');
        assert.equal(movesFrom(new pf.Movements(bot), -1, 10, 0)['-2,9,0'], undefined, 'not a step down into the wall, which is dug level with the hole');
        assert.equal(replans, 1, 'the route is planned again at once');
        assert.equal(legs.replanWhy.breach, 1);
        // The pathfinder takes up the new route: with a block to plug the hole, it begins by placing it.
        const next = [{ hash: '0,10,1', x: 0.5, y: 10, z: 1.5, cost: 1, remainingBlocks: 0, toBreak: [], toPlace: [] }];
        bot.emit('path_update', { status: 'success', path: next });
        if (!blocks) {
            assert.equal(next.length, 1, 'no block to plug it with: the new route just goes another way');
            legs.stop();
            continue;
        }
        assert.equal(next.length, 2, 'a step is put at the head of the new route');
        const plug = next[0].toPlace[0];
        assert.equal(next[0].hash, '0,10,0', 'standing where the bot is');
        assert.equal(next[0].toBreak.length, 0, 'digging nothing');
        assert.ok(plug, 'and placing a block');
        // A vector, as the pathfinder's steps are: it measures along the route with them when a block changes near
        // it, and a plain object threw there and stopped the bot.
        assert.equal(typeof next[0].min, 'function', 'the step is a vector');
        assert.equal(next[0].min(new Vec3(4, 10, 4)).x, 0.5);
        assert.deepEqual([plug.x + plug.dx, plug.y + plug.dy, plug.z + plug.dz], [1, 11, 0], 'into the cell the water came in by');
        assert.equal(world.registry.blocksByName[bot.blockAt(new Vec3(plug.x, plug.y, plug.z)).name].boundingBox, 'block', 'against a solid block');
        // The plug lands: the route is planned again, with the hole shut, and routes no longer begin with it.
        world.set('dirt', 1, 11, 0);
        bot.emit('blockUpdate', { type: water, position: new Vec3(1, 11, 0) }, { type: dirt, name: 'dirt', position: new Vec3(1, 11, 0) });
        assert.equal(replans, 2, 'planned again once the plug is in');
        assert.equal(legs.replanWhy.plugged, 1);
        const after = [{ hash: '0,10,1', x: 0.5, y: 10, z: 1.5, cost: 1, toBreak: [], toPlace: [] }];
        bot.emit('path_update', { status: 'success', path: after });
        assert.equal(after.length, 1);
        now.advance(60000);
        assert.equal(digWest(), undefined, 'a minute on, the lake is still there');
        now.advance(540000);
        assert.equal(digWest()?.dig, 2, 'ten minutes on, the ground near the hole can be dug again');
        legs.stop();
    }
});

test('the ground kept round a hole stops short of the goal, and is no wider for a second hole', () => {
    // Under ground full of flooded caves every few blocks there is another small water. Each hole keeps its own
    // pond's worth of ground and no more, and none of it reaches the place the bot is going to: wherever the
    // water is, it has to come up there.
    const build = w => {
        w.fill('dirt', [-30, 1, -4], [30, 12, 4]);
        w.fill('water', [-30, 13, -4], [30, 14, 4]);
        w.fill('air', [-1, 10, -1], [0, 11, 1]);
    };
    const { world, bot, legs, lookAround, now } = setup(build, { position: [0.5, 10, 0.5] });
    lookAround();
    const dirt = world.registry.blocksByName.dirt.id, air = world.registry.blocksByName.air.id, water = world.registry.blocksByName.water.id;
    const breakIn = (x, y, z) => {
        world.set('air', x, y, z);
        bot.emit('blockUpdate', { type: dirt, position: new Vec3(x, y, z) }, { type: air, position: new Vec3(x, y, z) });
        world.set('water', x, y, z);
        bot.emit('blockUpdate', { type: air, position: new Vec3(x, y, z) }, { type: water, name: 'water', position: new Vec3(x, y, z) });
        world.set('dirt', x, y, z);
        bot.emit('blockUpdate', { type: water, position: new Vec3(x, y, z) }, { type: dirt, name: 'dirt', position: new Vec3(x, y, z) });
    };
    const digAt = x => movesFrom(new pf.Movements(bot), x, 10, 0)[`${x + 1},10,0`];
    // A goal far off: eight blocks round each hole, the second no wider than the first.
    bot.pathfinder.setGoal(near(60, 14, 0, 0));
    breakIn(1, 11, 0);
    assert.equal(legs.replanWhy.breach, 1);
    assert.equal(digAt(8), undefined, 'eight blocks from the first hole the ground is kept');
    assert.equal(digAt(10)?.dig, 2, 'past that it is dug');
    now.advance(30000);
    bot.entity.position = new Vec3(10.5, 10, 0.5);
    breakIn(11, 11, 0);
    assert.equal(legs.replanWhy.breach, 2);
    assert.equal(digAt(18), undefined, 'eight blocks from the second hole too');
    assert.equal(digAt(20)?.dig, 2, 'and no further: a second hole is another water as likely as the same one');
    // A goal ten blocks past the second hole: the ground kept stops three blocks short of its column.
    bot.pathfinder.setGoal(near(21, 14, 0, 0));
    assert.equal(digAt(16), undefined, 'seven blocks from the hole it is still kept');
    assert.equal(digAt(18)?.dig, 2, 'by the goal it is dug: the bot has to come up there');
    // A goal right by the hole: three blocks round the hole stay kept.
    bot.pathfinder.setGoal(near(13, 14, 0, 0));
    assert.equal(digAt(13), undefined, 'three blocks from the hole');
    assert.equal(digAt(15)?.dig, 2, 'and past them it is dug');
    legs.stop();
});

test('a walk that finds no way just after a hole was shut waits for the water to run off, and plans again', async () => {
    // The lake came in over the bot's head and was plugged. What it let in is running down the stair the bot dug,
    // and a search steps down no stair under water: with the ground round the hole kept, it finds no way at all.
    // A player waits the few seconds the water takes to run off, and goes back down.
    const build = w => {
        w.fill('dirt', [-12, 1, -8], [12, 12, 8]);
        w.fill('water', [-12, 13, -8], [12, 14, 8]);
        w.fill('air', [0, 10, 0], [0, 11, 0]);
    };
    const waits = [];
    let now;
    const wait = async ms => { waits.push(ms); now.advance(ms); };
    const made = setup(build, { position: [0.5, 10, 0.5], wait });
    now = made.now;
    const { world, bot, legs, lookAround } = made;
    lookAround();
    const goal = near(6, 10, 0, 0);
    let goals = 0, ended = null;
    bot.on('goal_updated', to => { if (to === goal) goals++; });
    const walk = bot.pathfinder.goto(goal).then(() => { ended = 'reached'; }, error => { ended = error.name; });
    try {
        await waitUntil(() => goals === 1);
        const dirt = world.registry.blocksByName.dirt.id, air = world.registry.blocksByName.air.id, water = world.registry.blocksByName.water.id;
        world.set('air', 1, 11, 0);
        bot.emit('blockUpdate', { type: dirt, position: new Vec3(1, 11, 0) }, { type: air, position: new Vec3(1, 11, 0) });
        world.set('water', 1, 11, 0);
        bot.emit('blockUpdate', { type: air, position: new Vec3(1, 11, 0) }, { type: water, name: 'water', position: new Vec3(1, 11, 0) });
        now.advance(1000);
        world.set('dirt', 1, 11, 0);
        bot.emit('blockUpdate', { type: water, position: new Vec3(1, 11, 0) }, { type: dirt, name: 'dirt', position: new Vec3(1, 11, 0) });
        now.advance(1500);
        const before = goals;
        bot.emit('path_update', { status: 'noPath', path: [], cost: 0 });
        await waitUntil(() => goals > before || ended);
        assert.equal(ended, null, 'the walk goes on');
        assert.deepEqual(waits, [4500], 'after the rest of the six seconds the water takes to run off');
        assert.equal(goals, before + 1, 'it is planned again');
        // No way still, with the water gone: the walk ends, as any walk with no way does.
        bot.emit('path_update', { status: 'noPath', path: [], cost: 0 });
        await waitUntil(() => ended);
        assert.equal(ended, 'NoPath');
        assert.equal(waits.length, 1, 'with no more waiting');
    } finally {
        bot.pathfinder.setGoal(null);
        await Promise.race([walk, new Promise(resolve => setTimeout(resolve, 200))]);
        legs.stop();
    }
});

test('a hole the bot stands in as the water comes is plugged once it has stepped back out of it', () => {
    // The bot has dug the cell ahead at its feet and is walking into it when water comes in from beyond. No block
    // goes into a cell the bot is in. The route planned next walks it back, and the one after begins with the plug.
    const build = w => {
        w.fill('dirt', [-12, 1, -8], [12, 12, 8]);
        w.fill('water', [-12, 13, -8], [12, 14, 8]);
        w.fill('air', [-1, 10, 0], [0, 11, 0]);
    };
    const { world, bot, legs, lookAround } = setup(build, { position: [0.9, 10, 0.5] });
    const dirtItem = world.registry.itemsByName.dirt;
    bot.inventory.items = () => [{ type: dirtItem.id, name: 'dirt', count: 16 }];
    lookAround();
    bot.pathfinder.setGoal(near(6, 10, 0, 0));
    const dirt = world.registry.blocksByName.dirt.id, air = world.registry.blocksByName.air.id, water = world.registry.blocksByName.water.id;
    world.set('air', 1, 10, 0);
    bot.emit('blockUpdate', { type: dirt, position: new Vec3(1, 10, 0) }, { type: air, position: new Vec3(1, 10, 0) });
    world.set('water', 1, 10, 0);
    bot.emit('blockUpdate', { type: air, position: new Vec3(1, 10, 0) }, { type: water, name: 'water', position: new Vec3(1, 10, 0) });
    assert.equal(legs.replanWhy.breach, 1);
    const back = () => [{ hash: '-1,10,0', x: -0.5, y: 10, z: 0.5, cost: 1, remainingBlocks: 0, toBreak: [], toPlace: [] }];
    const first = back();
    bot.emit('path_update', { status: 'success', path: first });
    assert.equal(first.length, 1, 'standing in the hole, the bot puts no block into it');
    bot.entity.position = new Vec3(0.5, 10, 0.5);
    const second = back();
    bot.emit('path_update', { status: 'success', path: second });
    assert.equal(second.length, 2, 'out of it, the next route begins with the plug');
    const plug = second[0].toPlace[0];
    assert.deepEqual([plug.x + plug.dx, plug.y + plug.dy, plug.z + plug.dz], [1, 10, 0], 'into the cell the water came in by');
    legs.stop();
});

test('a bot the water has carried through the hole puts no block in behind it', () => {
    // Shut from there, the hole keeps the bot in with the water. Back on its own side of it, the bot plugs it.
    for (const { hole, through, side } of [
        { hole: [1, 9, 0], through: [1.5, 7, 0.5], side: 'under a hole it dug down into' },
        { hole: [0, 12, 0], through: [0.5, 13, 0.5], side: 'over a hole it dug from below' },
    ]) {
        const build = w => {
            w.fill('dirt', [-12, 1, -8], [12, 16, 8]);
            w.fill('air', [-1, 10, 0], [0, 11, 0]);
        };
        const { world, bot, legs, lookAround } = setup(build, { position: [0.5, 10, 0.5] });
        const dirtItem = world.registry.itemsByName.dirt;
        bot.inventory.items = () => [{ type: dirtItem.id, name: 'dirt', count: 16 }];
        lookAround();
        bot.pathfinder.setGoal(near(6, 10, 0, 0));
        const dirt = world.registry.blocksByName.dirt.id, air = world.registry.blocksByName.air.id, water = world.registry.blocksByName.water.id;
        const at = new Vec3(...hole);
        world.set('air', ...hole);
        bot.emit('blockUpdate', { type: dirt, position: at }, { type: air, position: at });
        world.set('water', ...hole);
        bot.emit('blockUpdate', { type: air, position: at }, { type: water, name: 'water', position: at });
        assert.equal(legs.replanWhy.breach, 1);
        const steps = () => {
            const path = [{ hash: '-1,10,0', x: -0.5, y: 10, z: 0.5, cost: 1, remainingBlocks: 0, toBreak: [], toPlace: [] }];
            bot.emit('path_update', { status: 'success', path });
            return path.length;
        };
        Object.assign(bot.entity, { position: new Vec3(...through), isInWater: true });
        assert.equal(steps(), 1, `${side}: no block`);
        bot.entity.position = new Vec3(0.5, 10, 0.5);
        assert.equal(steps(), 2, `back from ${side}: the plug`);
        legs.stop();
    }
});

test('a walk that finds no way with a hole still to plug puts the block in by hand, and plans again', async () => {
    // With the ground round the hole kept and water running down the bot's stair, a search can find no way at all:
    // then there is no route for the plug to go at the head of, and the hole stays open. A player plugs it first.
    const build = w => {
        w.fill('dirt', [-12, 1, -8], [12, 12, 8]);
        w.fill('water', [-12, 13, -8], [12, 14, 8]);
        w.fill('air', [0, 10, 0], [0, 11, 0]);
    };
    const waits = [];
    const { world, bot, legs, lookAround } = setup(build, { position: [0.5, 10, 0.5], wait: async ms => { waits.push(ms); } });
    const dirtItem = world.registry.itemsByName.dirt;
    bot.inventory.items = () => [{ type: dirtItem.id, name: 'dirt', count: 16 }];
    const dirt = world.registry.blocksByName.dirt.id, air = world.registry.blocksByName.air.id, water = world.registry.blocksByName.water.id;
    const placed = [];
    let refuse = true;
    bot.equip = async () => {};
    bot.placeBlock = async (against, face) => {
        const at = against.position.plus(face);
        placed.push([at.x, at.y, at.z]);
        if (refuse) throw new Error('Server refused to place dirt: the block is still water');
        // Afloat, with jump held for it to come up for air: it is held down under the hole while it places.
        Object.assign(bot.entity, { isInWater: true });
        bot.setControlState('jump', true);
        bot.emit('physicsTick');
        held.push([keys.jump, keys.sneak]);
        bot.entity.isInWater = false;
        world.set('dirt', at.x, at.y, at.z);
        bot.emit('blockUpdate', { type: water, position: at }, { type: dirt, name: 'dirt', position: at });
    };
    const held = [], keys = {};
    bot.setControlState = (key, on) => { keys[key] = on; };
    lookAround();
    const goal = near(6, 10, 0, 0);
    let goals = 0, ended = null;
    bot.on('goal_updated', to => { if (to === goal) goals++; });
    let walk = bot.pathfinder.goto(goal).then(() => { ended = 'reached'; }, error => { ended = error.name; });
    try {
        await waitUntil(() => goals === 1);
        world.set('air', 1, 11, 0);
        bot.emit('blockUpdate', { type: dirt, position: new Vec3(1, 11, 0) }, { type: air, position: new Vec3(1, 11, 0) });
        world.set('water', 1, 11, 0);
        bot.emit('blockUpdate', { type: air, position: new Vec3(1, 11, 0) }, { type: water, name: 'water', position: new Vec3(1, 11, 0) });
        // The server refuses the block (the bot bobbed up into the cell), each time it is tried: the walk ends, with no
        // waiting for water to run off under a hole that is still open.
        bot.emit('path_update', { status: 'noPath', path: [], cost: 0 });
        await waitUntil(() => ended);
        assert.equal(ended, 'NoPath');
        assert.ok(placed.length > 1 && placed.every(at => at.join() === '1,11,0'), 'the block was tried again');
        assert.ok(waits.every(ms => ms < 1000), 'and nothing else waited for: no water runs off while the hole is open');
        placed.length = 0;
        // The walk is sent again, as a stopped walk is; this time the block goes in.
        refuse = false;
        ended = null;
        const before = goals;
        walk = bot.pathfinder.goto(goal).then(() => { ended = 'reached'; }, error => { ended = error.name; });
        await waitUntil(() => goals === before + 1);
        bot.emit('path_update', { status: 'noPath', path: [], cost: 0 });
        await waitUntil(() => goals > before + 1 || ended);
        assert.equal(ended, null, 'the walk goes on');
        assert.deepEqual(placed, [[1, 11, 0]], 'the plug is put in by hand');
        assert.deepEqual(held, [[false, true]], 'from under the hole, not swimming up through it');
        assert.equal(Boolean(keys.sneak), false, 'and it is let go after');
        assert.equal(legs.replanWhy.plugged, 1);
        assert.equal(goals, before + 2, 'and the way is planned again');
    } finally {
        bot.pathfinder.setGoal(null);
        await Promise.race([walk, new Promise(resolve => setTimeout(resolve, 200))]);
        legs.stop();
    }
});

test('a plug at the head of a route goes against a side of the hole that is turned to the bot, and another when that fails', () => {
    // A stair up under a frozen pond broke into it over the bot's head. The block under the hole had its top over the bot's
    // eyes, where nobody can click, and every route began with a plug against it, for as long as plugs were tried. The
    // hole stayed open, and the pond ran down the whole stair.
    const build = w => {
        w.fill('dirt', [-12, 1, -8], [12, 13, 8]);
        w.fill('water', [-12, 14, -8], [12, 15, 8]);
        w.fill('air', [0, 10, 0], [0, 12, 0]);
    };
    const { world, bot, legs, lookAround } = setup(build, { position: [0.4, 10, 0.5] });
    bot.inventory.items = () => [{ type: world.registry.itemsByName.dirt.id, name: 'dirt', count: 16 }];
    lookAround();
    bot.pathfinder.setGoal(near(6, 10, 0, 0));
    const id = name => world.registry.blocksByName[name].id, hole = new Vec3(1, 12, 0);
    world.set('air', 1, 12, 0);
    bot.emit('blockUpdate', { type: id('dirt'), name: 'dirt', position: hole }, { type: id('air'), name: 'air', position: hole });
    world.set('water', 1, 12, 0);
    bot.emit('blockUpdate', { type: id('air'), name: 'air', position: hole }, { type: id('water'), name: 'water', position: hole });
    const plugOf = () => {
        const path = [{ hash: '-1,10,0', x: -0.5, y: 10, z: 0.5, cost: 1, remainingBlocks: 0, toBreak: [], toPlace: [] }];
        bot.emit('path_update', { status: 'success', path });
        const [{ x, y, z, dx, dy, dz }] = path[0].toPlace;
        assert.deepEqual([x + dx, y + dy, z + dz], [1, 12, 0], 'into the hole');
        return [dx + 0, dy + 0, dz + 0]; // no -0
    };
    assert.deepEqual(plugOf(), [-1, 0, 0], 'against the wall at the back of it, not the top of the block under it');
    bot.emit('path_reset', 'place_error');
    assert.notDeepEqual(plugOf(), [-1, 0, 0], 'that came to nothing: another side');
    legs.stop();
});

test('a plug the bot has no view of the side for goes in against another side of the hole', async () => {
    // The wall at the back of the hole is turned to the bot, and can't be clicked all the same: something the bot doesn't
    // know of is before it, say. The wall at the side of the hole can.
    const build = w => {
        w.fill('dirt', [-12, 1, -8], [12, 13, 8]);
        w.fill('water', [-12, 14, -8], [12, 15, 8]);
        w.fill('air', [0, 10, 0], [0, 12, 0]);
    };
    const { world, bot, perception, legs, lookAround } = setup(build, { position: [0.5, 10, 0.5], wait: async () => {} });
    const dirtItem = world.registry.itemsByName.dirt;
    bot.inventory.items = () => [{ type: dirtItem.id, name: 'dirt', count: 16 }];
    const dirt = world.registry.blocksByName.dirt.id, air = world.registry.blocksByName.air.id, water = world.registry.blocksByName.water.id;
    const hole = new Vec3(1, 12, 0);
    const clicked = [];
    bot.equip = async () => {};
    bot.placeBlock = async (against, face) => {
        clicked.push([face.x, face.y, face.z]);
        if (clicked.length === 1 || !perception.seesFace(against.position, face)) throw Object.assign(new Error('no view of that side'), { code: 'fair_play_reach' });
        const at = against.position.plus(face);
        world.set('dirt', at.x, at.y, at.z);
        bot.emit('blockUpdate', { type: water, position: at }, { type: dirt, name: 'dirt', position: at });
    };
    lookAround();
    const goal = near(6, 10, 0, 0);
    let goals = 0, ended = null;
    bot.on('goal_updated', to => { if (to === goal) goals++; });
    const walk = bot.pathfinder.goto(goal).then(() => { ended = 'reached'; }, error => { ended = error.name; });
    try {
        await waitUntil(() => goals === 1);
        world.set('air', hole.x, hole.y, hole.z);
        bot.emit('blockUpdate', { type: dirt, position: hole }, { type: air, position: hole });
        world.set('water', hole.x, hole.y, hole.z);
        bot.emit('blockUpdate', { type: air, position: hole }, { type: water, name: 'water', position: hole });
        bot.emit('path_update', { status: 'noPath', path: [], cost: 0 });
        await waitUntil(() => legs.replanWhy.plugged || ended);
        assert.deepEqual(clicked[0], [-1, 0, 0], 'the wall at the back was tried first, not the top of the block under it');
        assert.equal(legs.replanWhy.plugged, 1, `the hole is shut (clicked: ${JSON.stringify(clicked)})`);
        assert.equal(ended, null, 'and the walk goes on');
    } finally {
        bot.pathfinder.setGoal(null);
        await Promise.race([walk, new Promise(resolve => setTimeout(resolve, 200))]);
        legs.stop();
    }
});

test('ground kept for a hole into a lake is dug again when it shuts the bot in', () => {
    // The lake came in by the cell beside the bot's head, in a pocket the bot has no way back out of: every block
    // round it is at the height the water came in, or just under it. A rule that kept all of them would leave it
    // there for good, so a search that finds no way from inside that ground opens it again.
    const build = w => {
        w.fill('dirt', [-12, 1, -8], [12, 12, 8]);
        w.fill('water', [-12, 13, -8], [12, 14, 8]);
        w.fill('air', [0, 10, 0], [0, 11, 0]);
    };
    const { world, bot, legs, lookAround, now } = setup(build, { position: [0.5, 10, 0.5] });
    lookAround();
    bot.pathfinder.setGoal(near(6, 10, 0, 0));
    const dirt = world.registry.blocksByName.dirt.id, air = world.registry.blocksByName.air.id, water = world.registry.blocksByName.water.id;
    world.set('air', 1, 11, 0);
    bot.emit('blockUpdate', { type: dirt, position: new Vec3(1, 11, 0) }, { type: air, position: new Vec3(1, 11, 0) });
    world.set('water', 1, 11, 0);
    bot.emit('blockUpdate', { type: air, position: new Vec3(1, 11, 0) }, { type: water, name: 'water', position: new Vec3(1, 11, 0) });
    world.set('dirt', 1, 11, 0);
    bot.emit('blockUpdate', { type: water, position: new Vec3(1, 11, 0) }, { type: dirt, name: 'dirt', position: new Vec3(1, 11, 0) });
    const digOut = () => movesFrom(new pf.Movements(bot), 0, 10, 0)['-1,10,0'];
    assert.equal(digOut(), undefined, 'the ground round the pocket is kept');
    // The water the hole let in is still running down the bot's way back: a search made now finds no way down
    // a stair under water, and that is not being shut in.
    now.advance(1000);
    bot.emit('path_update', { status: 'noPath', path: [] });
    assert.equal(digOut(), undefined, 'no way found a moment after the hole was shut opens nothing: the water has not run off');
    now.advance(6000);
    bot.emit('path_update', { status: 'partial', path: [] });
    assert.equal(digOut(), undefined, 'a search still under way opens nothing');
    bot.emit('path_update', { status: 'noPath', path: [] });
    assert.equal(digOut()?.dig, 2, 'still no way at all: the bot digs out through it, level with itself');
    assert.equal(movesFrom(new pf.Movements(bot), 0, 10, 0)['1,11,0'], undefined, 'and still not up into the bed');
    legs.stop();
});

test('water from one hole running on into what the bot has dug is the same water, not another hole', () => {
    // The bot digs a staircase up under a lake: the step under way digs the cell ahead and the one over it, and the
    // upper one is the lake's bed. The lake comes in there, and a moment later runs on into the lower cell, dug a
    // second before. That is one hole, to plug once. Counted again for every cell the water ran into, one hole was
    // forty: each planned the route again and kept its cell from being dug, a block was put into water running
    // past, and the bot stood in its flooding staircase plugging until it ran out of air.
    const build = w => {
        w.fill('dirt', [-8, 1, -8], [8, 12, 8]);
        w.fill('water', [-8, 13, -8], [8, 14, 8]);
        w.fill('air', [-1, 10, -1], [0, 11, 1]);
    };
    // The lake's water is still; what runs out of it into the bot's diggings is running, told apart by its state.
    let still;
    const byState = { ...javaEdition, stillWater: block => (block?.name === 'water' ? block.stateId === still : null) };
    const { world, bot, legs, lookAround } = setup(build, { position: [0.5, 10, 0.5], edition: byState });
    still = world.stateIdOf('water');
    const dirtItem = world.registry.itemsByName.dirt;
    bot.inventory.items = () => [{ type: dirtItem.id, name: 'dirt', count: 16 }];
    lookAround();
    bot.pathfinder.setGoal(near(6, 12, 0, 0));
    const dirt = world.registry.blocksByName.dirt.id, air = world.registry.blocksByName.air.id, water = world.registry.blocksByName.water.id;
    const at = (x, y, z) => new Vec3(x, y, z);
    const dig = (x, y, z) => { world.set('air', x, y, z); bot.emit('blockUpdate', { type: dirt, position: at(x, y, z) }, { type: air, position: at(x, y, z) }); };
    const flood = (x, y, z) => { world.set('water', x, y, z, { level: 2 }); bot.emit('blockUpdate', { type: air, position: at(x, y, z) }, { type: water, name: 'water', position: at(x, y, z) }); };
    const mayDig = (x, y, z) => {
        const m = new pf.Movements(bot);
        legs.planning = true;
        try { return m.safeToBreak({ ...bot.blockAt(at(x, y, z)), name: 'dirt', type: dirt, position: at(x, y, z) }); } finally { legs.planning = false; }
    };
    dig(1, 10, 0);
    dig(1, 11, 0);
    dig(1, 12, 0);
    flood(1, 12, 0);
    assert.equal(legs.replanWhy.breach, 1, 'the lake comes in by the top cell: a hole');
    flood(1, 11, 0);
    flood(1, 10, 0);
    assert.equal(legs.replanWhy.breach, 1, 'and runs on down the two cells under it: the same water');
    assert.equal(mayDig(1, 12, 0), false, 'the hole is not dug again');

    // The bot sees the water standing in its staircase, and digs a cell beside it: the water runs in there too.
    lookAround();
    dig(1, 10, 1);
    flood(1, 10, 1);
    assert.equal(legs.replanWhy.breach, 1, 'running water the bot knew was beside the cell it dug: no news');

    // Another hole, a few blocks off, is another hole.
    dig(0, 11, -4);
    dig(0, 12, -4);
    flood(0, 12, -4);
    assert.equal(legs.replanWhy.breach, 2);

    // And so is one dug into the side of a pool, its still water in plain sight beside the cell.
    world.fill('air', [-2, 10, 2], [-1, 11, 2]);
    world.fill('water', [-2, 10, 2], [-2, 10, 2]);
    lookAround();
    dig(-3, 10, 2);
    flood(-3, 10, 2);
    assert.equal(legs.replanWhy.breach, 3, 'still water let in from the side is a hole to plug');
    legs.stop();
});

test('water coming in beside a hole the bot has plugged is another hole', () => {
    // Under a lake's bed, the bot opens a hole, plugs it, and a moment later digs the next block of the bed along.
    // The first hole is shut and lets nothing more in: the water in the new cell is the lake's, by a new hole.
    // What the first hole let in still runs down the bot's diggings under it, and that is no new hole.
    const build = w => {
        w.fill('dirt', [-8, 1, -8], [8, 12, 8]);
        w.fill('water', [-8, 13, -8], [8, 14, 8]);
        w.fill('air', [-1, 10, -1], [0, 11, 1]);
    };
    const { world, bot, legs, lookAround } = setup(build, { position: [0.5, 10, 0.5] });
    const dirtItem = world.registry.itemsByName.dirt;
    bot.inventory.items = () => [{ type: dirtItem.id, name: 'dirt', count: 16 }];
    lookAround();
    bot.pathfinder.setGoal(near(6, 12, 0, 0));
    const dirt = world.registry.blocksByName.dirt.id, air = world.registry.blocksByName.air.id, water = world.registry.blocksByName.water.id;
    const at = (x, y, z) => new Vec3(x, y, z);
    const dig = (x, y, z) => { world.set('air', x, y, z); bot.emit('blockUpdate', { type: dirt, position: at(x, y, z) }, { type: air, position: at(x, y, z) }); };
    const flood = (x, y, z) => { world.set('water', x, y, z); bot.emit('blockUpdate', { type: air, position: at(x, y, z) }, { type: water, name: 'water', position: at(x, y, z) }); };
    dig(1, 11, 0);
    dig(1, 12, 0);
    flood(1, 12, 0);
    assert.equal(legs.replanWhy.breach, 1, 'the lake comes in by the bed: a hole');
    world.set('dirt', 1, 12, 0);
    bot.emit('blockUpdate', { type: water, position: at(1, 12, 0) }, { type: dirt, name: 'dirt', position: at(1, 12, 0) });
    assert.equal(legs.replanWhy.plugged, 1, 'and is plugged');
    // What it let in runs on down into the cell under it.
    flood(1, 11, 0);
    assert.equal(legs.replanWhy.breach, 1, 'the water under the plug is the same water');
    // The next block of the bed, over the bot's head, level with the plug.
    dig(0, 12, 0);
    flood(0, 12, 0);
    assert.equal(legs.replanWhy.breach, 2, 'water in by the bed beside the plug is a new hole');
    legs.stop();
});

test('water a hole let into the bot\'s own stair is taken to be gone once the hole is shut', () => {
    // A stair down to the side of the bot, dug up out of by it, with the lake let in at its top: the bot sees the water
    // run down the steps, shuts the hole and goes on round the corner, and the last it saw of those steps was water.
    const build = w => {
        w.fill('dirt', [-8, 1, -8], [12, 14, 8]);
        w.fill('air', [0, 10, 0], [2, 11, 0]);
        w.fill('air', [1, 9, 0], [1, 10, 0]);
        w.fill('air', [2, 8, 0], [2, 9, 0]);
        w.fill('air', [0, 10, 1], [0, 11, 6]);
        w.fill('air', [-6, 10, 6], [0, 11, 6]);
    };
    let still;
    const byState = { ...javaEdition, stillWater: block => (block?.name === 'water' ? block.stateId === still : null) };
    const { world, bot, legs, lookAround, standAt, now } = setup(build, { position: [0.5, 10, 0.5], edition: byState });
    still = world.stateIdOf('water');
    lookAround();
    bot.pathfinder.setGoal(near(6, 12, 0, 0));
    const dirt = world.registry.blocksByName.dirt.id, air = world.registry.blocksByName.air.id, water = world.registry.blocksByName.water.id;
    const at = (x, y, z) => new Vec3(x, y, z);
    const flood = (x, y, z) => { world.set('water', x, y, z, { level: 2 }); bot.emit('blockUpdate', { type: air, position: at(x, y, z) }, { type: water, name: 'water', position: at(x, y, z) }); };
    const dry = (x, y, z) => { world.set('air', x, y, z); bot.emit('blockUpdate', { type: water, name: 'water', position: at(x, y, z) }, { type: air, position: at(x, y, z) }); };
    const steps = [[1, 10, 0], [1, 9, 0], [2, 9, 0], [2, 8, 0]];
    world.set('air', 1, 12, 0);
    bot.emit('blockUpdate', { type: dirt, position: at(1, 12, 0) }, { type: air, position: at(1, 12, 0) });
    flood(1, 12, 0);
    assert.equal(legs.replanWhy.breach, 1, 'the lake comes in over the stair');
    for (const step of [[1, 11, 0], ...steps]) flood(...step);
    lookAround();
    const way = () => steps.map(step => legs.cellNote(...step));
    assert.deepEqual(way(), ['water', 'water', 'water', 'water'], 'the stair is full of it');
    world.set('dirt', 1, 12, 0);
    bot.emit('blockUpdate', { type: water, position: at(1, 12, 0) }, { type: dirt, name: 'dirt', position: at(1, 12, 0) });

    // Round the corner, out of sight of the stair.
    standAt(-5.5, 10, 6.5);
    now.advance(1000);
    assert.deepEqual(way(), ['water', 'water', 'water', 'water'], 'it is still running off a moment after');
    for (const step of [[1, 11, 0], ...steps]) dry(...step);
    now.advance(6000);
    assert.deepEqual(way(), ['air', 'air', 'air', 'air'], 'and then it is gone, though the bot has not been back to look');

    // Water it finds there after all is there.
    for (const step of steps) flood(...step);
    standAt(0.5, 10, 0.5);
    lookAround();
    way();
    standAt(-5.5, 10, 6.5);
    now.advance(1000);
    assert.deepEqual(way().slice(0, 1), ['water'], 'water the bot saw there since is remembered like any other');
    legs.stop();
});

test('water from a hole that is still open is not taken to be gone with the one beside it that was shut', () => {
    const { world, bot, legs, lookAround, standAt, now } = setup(w => {
        w.fill('dirt', [-8, 1, -8], [12, 14, 8]);
        w.fill('air', [0, 10, 0], [1, 11, 0]);
        w.fill('air', [0, 10, 1], [0, 11, 6]);
        w.fill('air', [-6, 10, 6], [0, 11, 6]);
    }, { position: [0.5, 10, 0.5] });
    lookAround();
    bot.pathfinder.setGoal(near(6, 12, 0, 0));
    const turns = (from, to, x, y, z) => {
        const position = new Vec3(x, y, z), type = name => world.registry.blocksByName[name].id;
        world.set(to, x, y, z);
        bot.emit('blockUpdate', { type: type(from), name: from, position }, { type: type(to), name: to, position });
    };
    turns('dirt', 'air', 1, 12, 0);
    turns('air', 'water', 1, 12, 0);
    turns('water', 'dirt', 1, 12, 0);
    turns('dirt', 'air', 0, 12, 0);
    turns('air', 'water', 0, 12, 0);
    assert.equal(legs.replanWhy.breach, 2, 'two holes, the first of them shut');
    turns('air', 'water', 1, 10, 0);
    lookAround();
    assert.equal(legs.cellNote(1, 10, 0), 'water');
    standAt(-5.5, 10, 6.5);
    now.advance(7000);
    assert.equal(legs.cellNote(1, 10, 0), 'water', 'it runs in by the other still');
    legs.stop();
});

test('ice the bot breaks over water turning to water is not water breaking in', () => {
    // The bot swims under the ice of a pond and breaks the ice over its head to climb out. Broken ice over water
    // turns to water, and a server can say so in two steps: the cell goes to air, then to water. That is the
    // water the bot is swimming in, not a lake breaking in through its dig; plugging it shut the bot's way out,
    // and it ran out of air under the ice.
    const build = w => {
        w.fill('stone', [-8, 1, -8], [8, 4, 8]);
        w.fill('water', [-4, 5, -4], [4, 8, 4]);
        w.fill('ice', [-4, 9, -4], [4, 9, 4]);
    };
    const { world, bot, legs, lookAround } = setup(build, { position: [0.5, 7, 0.5] });
    const dirtItem = world.registry.itemsByName.dirt;
    bot.inventory.items = () => [{ type: dirtItem.id, name: 'dirt', count: 16 }];
    lookAround();
    let replans = 0;
    const setMovements = bot.pathfinder.setMovements;
    bot.pathfinder.setMovements = movements => { replans++; return setMovements(movements); };
    bot.pathfinder.setGoal(near(6, 10, 0, 0));
    replans = 0;
    const step = { hash: '0,8,0', x: 0.5, y: 8, z: 0.5, cost: 4, toBreak: [{ x: 0, y: 9, z: 0 }], toPlace: [] };
    bot.emit('path_update', { status: 'success', path: [step, { hash: '0,9,0', x: 0.5, y: 9, z: 0.5, cost: 8, toBreak: [], toPlace: [] }] });
    const ice = world.registry.blocksByName.ice.id, air = world.registry.blocksByName.air.id, water = world.registry.blocksByName.water.id;
    world.set('air', 0, 9, 0);
    bot.emit('blockUpdate', { type: ice, name: 'ice', position: new Vec3(0, 9, 0) }, { type: air, name: 'air', position: new Vec3(0, 9, 0) });
    world.set('water', 0, 9, 0);
    bot.emit('blockUpdate', { type: air, name: 'air', position: new Vec3(0, 9, 0) }, { type: water, name: 'water', position: new Vec3(0, 9, 0) });
    assert.equal(legs.replanWhy.breach ?? 0, 0, 'no breach');
    const next = [{ hash: '0,9,0', x: 0.5, y: 9, z: 0.5, cost: 1, remainingBlocks: 16, toBreak: [], toPlace: [] }];
    bot.emit('path_update', { status: 'success', path: next });
    assert.equal(next.length, 1, 'and no plug put at the head of the next route');
    legs.stop();
});

test('water following a swimmer into the block it digs is not water breaking in', () => {
    // The bot is on the floor of a pond under ice, its head under water, and digs into the basin's wall beside it.
    // The pond runs into the cell it opens: that is the water it is already in, and a block put into the cell
    // keeps no lake off it. Plugging it, a bot under a frozen pond spent the last of its air on the plug, and the
    // wall round the plug was then held shut against the dig it had begun.
    const build = w => {
        w.fill('stone', [-8, 1, -8], [8, 9, 8]);
        w.fill('water', [-4, 5, -4], [4, 8, 4]);
        w.fill('ice', [-4, 9, -4], [4, 9, 4]);
    };
    const { world, bot, legs, lookAround } = setup(build, { position: [4.5, 5, 0.5] });
    const kit = [['stone_pickaxe', 1], ['cobblestone', 64]].map(([name, count]) => ({ type: bot.registry.itemsByName[name].id, name, count }));
    bot.inventory.items = () => kit;
    lookAround();
    bot.pathfinder.setGoal(near(12, 10, 0, 0));
    const stone = world.registry.blocksByName.stone.id, air = world.registry.blocksByName.air.id, water = world.registry.blocksByName.water.id;
    const at = (x, y, z) => new Vec3(x, y, z);
    world.set('air', 5, 6, 0);
    bot.emit('blockUpdate', { type: stone, name: 'stone', position: at(5, 6, 0) }, { type: air, name: 'air', position: at(5, 6, 0) });
    world.set('water', 5, 6, 0, { level: 1 });
    bot.emit('blockUpdate', { type: air, name: 'air', position: at(5, 6, 0) }, { type: water, name: 'water', position: at(5, 6, 0) });
    assert.equal(legs.replanWhy.breach ?? 0, 0, 'no breach');
    const next = [{ hash: '4,6,0', x: 4.5, y: 6, z: 0.5, cost: 1, remainingBlocks: 64, toBreak: [], toPlace: [] }];
    bot.emit('path_update', { status: 'success', path: next });
    assert.equal(next.length, 1, 'and no plug put at the head of the next route');
    const m = new pf.Movements(bot);
    legs.planning = true;
    try {
        assert.equal(m.safeToBreak({ ...bot.blockAt(at(5, 7, 0)), position: at(5, 7, 0) }), true, 'the wall beside the cell may still be dug');
    } finally { legs.planning = false; }
    legs.stop();
});

test('a dug step whose last block was already gone is looked at once its digs are over, with no block update to go by', () => {
    // Underground in a pocket of dirt. East of it, the step's own cell is open already: in one world a cave
    // reaches up into it from far below, in the other it is a pocket with dirt under it.
    const build = cave => w => {
        w.fill('dirt', [-8, 1, -8], [8, 14, 8]);
        w.fill('air', [-1, 11, -1], [0, 12, 1]);
        if (cave) w.fill('air', [1, 3, -1], [3, 10, 1]);
        else w.set('air', 1, 10, 0);
    };
    for (const cave of [false, true]) {
        const { world, bot, legs, lookAround } = setup(build(cave), { position: [0.5, 11, 0.5] });
        lookAround();
        // Fair legs' own listener on the game's tick, the last one put on: the pathfinder's walking is not run here.
        const tick = bot.listeners('physicsTick').at(-1);
        let replans = 0;
        const setMovements = bot.pathfinder.setMovements;
        bot.pathfinder.setMovements = movements => { replans++; return setMovements(movements); };
        bot.pathfinder.setGoal(near(4, 3, 0, 0));
        replans = 0;
        // The step under way: down a block east. Its two upper blocks are dug; the last one on its list was
        // planned as rock, never seen, and is already open.
        const step = { hash: '1,10,0', x: 1, y: 10, z: 0, cost: 4, toBreak: [{ x: 1, y: 10, z: 0 }], toPlace: [] };
        bot.emit('path_update', { status: 'success', path: [step, { hash: '2,9,0', x: 2, y: 9, z: 0, cost: 8, toBreak: [], toPlace: [] }] });
        tick();
        for (const y of [12, 11]) world.set('air', 1, y, 0);
        lookAround();
        tick();
        assert.equal(replans, 0, 'a block still to dig: the step is not looked at yet');
        // The pathfinder passes by the block that is already gone: the step's digs are over, and no block changed.
        step.toBreak.shift();
        tick();
        if (cave) {
            assert.equal(replans, 1, 'the floor under the step is air, a cave: planned again before the bot steps in');
            assert.equal(legs.replanWhy.dugOpen, 1);
        } else {
            assert.equal(replans, 0, 'dirt under the step: it stands');
        }
        tick();
        assert.equal(replans, cave ? 1 : 0, 'looked at once');
        legs.stop();
    }
});

test('dark ground costs more: a lit way round is taken, and with no lit way the dark one still is', () => {
    // A roofed tunnel straight to the goal, unlit, beside an open way round it. Seen all around.
    const roofed = lamp => w => {
        w.fill('stone', [3, 1, -2], [16, 4, 2]);
        w.fill('air', [3, 1, 0], [16, 2, 0]);                        // the tunnel, along z 0
        if (lamp) w.fill('glowstone', [9, 3, 0], [9, 3, 0]);
    };
    const { bot, lookAround, legs } = setup(roofed(false));
    lookAround();
    assert.equal(legs.isDark(9, 1, 0), true, 'the tunnel is dark: roofed, no lamp');
    assert.equal(legs.isDark(1, 1, 6), false, 'the open ground beside it is not');
    const movements = new pf.Movements(bot);
    movements.canDig = false;
    const route = planRoute(bot, movements, near(20, 1, 0, 0));
    assert.equal(route.status, 'success');
    assert.ok(!route.cells.includes('9,1,0'), 'round the dark tunnel, not through it');

    // Lit inside, the tunnel is the short way and is taken.
    const lit = setup(roofed(true));
    lit.lookAround();
    assert.equal(lit.legs.isDark(9, 1, 0), false);
    const m2 = new pf.Movements(lit.bot);
    m2.canDig = false;
    assert.ok(planRoute(lit.bot, m2, near(20, 1, 0, 0)).cells.includes('9,1,0'), 'through the lit tunnel');

    // Walled in on both sides, the dark tunnel is the only way, and it is still taken.
    const only = setup(w => { roofed(false)(w); w.fill('stone', [3, 1, -20], [16, 6, -3]); w.fill('stone', [3, 1, 3], [16, 6, 20]); w.fill('stone', [3, 5, -2], [16, 6, 2]); });
    only.lookAround();
    const m3 = new pf.Movements(only.bot);
    m3.canDig = false;
    const through = planRoute(only.bot, m3, near(20, 1, 0, 0));
    assert.equal(through.status, 'success', 'it still goes');
    assert.ok(through.cells.includes('9,1,0'));
});

test('a lamp set down since the light was sent lights the ground round it; one the light sent shows adds nothing to it', () => {
    // A roofed tunnel, with the light as a Java server sends it with the chunk, and not again for a torch set there.
    const tunnel = lamp => w => {
        w.fill('stone', [3, 1, -2], [26, 4, 2]);
        w.fill('air', [3, 1, 0], [26, 2, 0]);
        if (lamp) w.set(lamp.name, 5, 1, 0, lamp.props);
    };
    const sent = lampLight => ({ ...javaEdition, lightAt: (bot, p) => ({ block: p.x === 5 && p.y === 1 && p.z === 0 ? lampLight : 0, sky: p.x >= 3 && p.y <= 2 && p.z === 0 ? 0 : 15 }) });
    const dark = (lamp, lampLight, x) => {
        const { legs, lookAround } = setup(tunnel(lamp), { edition: sent(lampLight) });
        lookAround();
        return legs.isDark(x, 1, 0);
    };
    assert.equal(dark(null, 0, 8), true, 'no lamp');
    assert.equal(dark({ name: 'torch' }, 0, 8), false, 'a torch set down since, three blocks off');
    assert.equal(dark({ name: 'torch' }, 0, 20), true, 'and out of its light');
    assert.equal(dark({ name: 'torch' }, 14, 8), true, 'the light sent has the torch in it: what it says of the cell stands');
    assert.equal(dark({ name: 'campfire', props: { lit: false } }, 0, 8), true, 'a campfire that is out lights nothing');
});

test('at night, ground near the bot that it has not seen is dark too, so a way out of sight is no cheaper', () => {
    // On flat ground at midnight, through a player's screen, facing north at a zombie: the ground round its feet
    // seen, the air over its head not. The ground it has seen is dark; the cells overhead it hasn't were priced
    // as nothing, and a flight from the zombie (which takes height for distance) built a pillar into them and
    // walked along on the unseen air at its top, instead of walking away. A player knows it is night overhead
    // too. Far off, the light of ground not seen yet is left unpriced: the route is planned again as it comes into
    // view, and a far search priced dark all the way went through a thousand times the cells.
    const { bot, lookAround, legs } = setup(() => {}, { position: [0.5, 1, 0.5], yaw: 0, rules: { fov_degrees: 70 } });
    const dirt = bot.registry.itemsByName.dirt;
    bot.inventory.items = () => [{ type: dirt.id, name: 'dirt', count: 64 }];
    bot.entity.pitch = -0.9;
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2, 0]) { bot.entity.yaw = yaw; lookAround(); }
    bot.entity.pitch = 0;
    lookAround();
    bot.time = { ...(bot.time ?? {}), timeOfDay: 18000 };
    assert.ok(legs.believed(0, 4, 0).unseen, 'the air over its head is out of sight');
    assert.equal(legs.isDark(0, 4, 0), true, 'and near it, at night, taken for dark');
    assert.equal(legs.isDark(40, 1, 0), null, 'far off, unseen ground is not priced');
    const zombie = { position: new Vec3(0.5, 1, -6.5) };
    const flight = planRoute(bot, new pf.Movements(bot), new pf.goals.GoalInvert(new pf.goals.GoalFollow(zombie, 25)));
    assert.equal(flight.status, 'success');
    assert.ok(flight.path.slice(0, 4).every(step => !step.toPlace?.length && step.y === 1), `it walks away: ${flight.cells.slice(0, 4).join(' ')}`);
    const far = planRoute(bot, new pf.Movements(bot), near(60, 1, 0, 1));
    assert.equal(far.status, 'success');
    assert.ok(far.visited < 2000, `a far walk at night still plans quickly (${far.visited} cells)`);
    // By day the same unseen cells are left unpriced, as ground not yet seen always was.
    bot.time = { ...(bot.time ?? {}), timeOfDay: 6000 };
    legs.stop();
    const day = setup(() => {}, { position: [0.5, 1, 0.5], yaw: 0, rules: { fov_degrees: 70 } });
    day.lookAround();
    assert.equal(day.legs.isDark(0, 4, 0), null);
    day.legs.stop();
});

test('by day, ground near the bot that it has not seen is not priced dark, even under a roof it saw', () => {
    // Dug out of gravel onto a mass of stone, a bot saw the stone's top and the blocks it placed, but not the ground
    // under them beside the stone. Judged dark by day for the roof it saw over it, every step down there cost more
    // than one along the top it had seen, and the bot built a bridge out from the stone, five blocks over the goal,
    // instead of going down to it. Ground not seen yet is priced for the dark only at night, when it is dark
    // whatever is over it.
    const { bot, legs, lookAround } = setup(w => {
        w.fill('stone', [-6, 4, -6], [6, 4, 6]);                    // a roof over the bot and round it
    }, { position: [0.5, 1, 0.5], yaw: 0, rules: { fov_degrees: 70 } });
    bot.entity.pitch = 0.6;                                           // looking a little up, northward
    lookAround();
    const p = bot.entity.position;
    const roofedUnseen = [];
    for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) {
        const cx = Math.floor(p.x) + x, cz = Math.floor(p.z) + z;
        const feet = legs.believed(cx, 1, cz), roof = legs.believed(cx, 4, cz);
        if (feet.unseen && !roof.unseen && roof.boundingBox === 'block') roofedUnseen.push([cx, 1, cz]);
    }
    assert.ok(roofedUnseen.length > 0, 'some ground near the bot is out of sight under the roof it saw');
    bot.time = { ...(bot.time ?? {}), timeOfDay: 6000 };
    for (const cell of roofedUnseen) assert.equal(legs.isDark(...cell), null, `by day, unseen ${cell} is not priced`);
    bot.time = { ...(bot.time ?? {}), timeOfDay: 18000 };
    for (const cell of roofedUnseen) assert.equal(legs.isDark(...cell), true, `at night, unseen ${cell} near the bot is dark`);
    legs.stop();
});

test('light the server sends with no daylight is taken for dark only under a roof the bot has seen', () => {
    // The sky's light can read none for cells of open ground: on a mountain's open slopes at noon, cell after cell
    // read no daylight with full daylight a few blocks over them. Each step there turned dear as it came into view,
    // and the bot turned back from the way up.
    const { bot, lookAround, legs } = setup(w => {
        w.fill('stone', [3, 1, -2], [16, 4, 2]);
        w.fill('air', [3, 1, 0], [16, 2, 0]);                        // a roofed tunnel, along z 0
    });
    bot.world.getColumnAt = () => ({});
    // No daylight sent in the tunnel, nor for a patch of open ground; full daylight elsewhere.
    bot.world.getSkyLight = p => ((p.z === 0 && p.x >= 3) || (p.x >= 5 && p.x <= 7 && p.z >= 5 && p.z <= 7) ? 0 : 15);
    bot.world.getBlockLight = () => 0;
    lookAround();
    assert.equal(legs.isDark(6, 1, 6), false, 'open ground, with no roof seen over it, has the sky\'s light');
    const far = legs.believed(40, 1, 40);
    assert.ok(far.unseen && !far.inferred, 'nor is the bot underground: land it has not seen is open ground, not rock');
    assert.equal(legs.isDark(9, 1, 0), true, 'the tunnel the bot saw roofed over is as dark as the light sent says');
    bot.world.getBlockLight = () => 12;
    assert.equal(legs.isDark(9, 1, 0), false, 'and a lamp\'s light sent for it still counts');
});

test('on the floor of a tall cavern, its roof out of sight, the bot is underground when the daylight is known', () => {
    // A cavern 34 blocks high in a mass of stone, the bot on its floor. Bedrock's server sends no light, and its
    // daylight was judged by the roofs the bot had seen within 24 blocks: here none, so the bot took itself for
    // standing in daylight and the rock it hadn't seen for open ground, and tunnelled sideways through it
    // instead of digging its way up. The sky's light is worked out from the blocks over a cell there, with no
    // lamp light to go with it.
    const cavern = w => {
        w.fill('stone', [-20, -12, -20], [20, 24, 20]);
        w.fill('air', [-8, -11, -8], [8, 22, 8]);
    };
    const inStone = p => Math.abs(p.x) <= 20 && Math.abs(p.z) <= 20 && p.y <= 23;
    const skyOnly = { ...javaEdition, lightAt: (bot, p) => ({ block: null, sky: inStone(p) ? 0 : 15 }) };

    const blind = setup(cavern, { position: [0.5, -11, 0.5] });
    blind.lookAround();
    assert.equal(blind.legs.underground(), null, 'with no light to go by, and no roof seen near, it cannot tell');

    const { legs, lookAround } = setup(cavern, { position: [0.5, -11, 0.5], edition: skyOnly });
    lookAround();
    assert.equal(legs.underground(), 'stone', 'no daylight in any cell near: underground');
    assert.equal(legs.believed(0, -11, 15).name, 'stone', 'and what it has not seen past the wall is rock');
    assert.equal(legs.isDark(3, -11, 3), true, 'the cavern floor is dark');
    // A lamp it has seen lights the floor near it, though no lamp light was sent.
    const lit = setup(w => { cavern(w); w.fill('torch', [5, -11, 3], [5, -11, 3]); }, { position: [0.5, -11, 0.5], edition: skyOnly });
    lit.lookAround();
    assert.equal(lit.legs.isDark(3, -11, 3), false, 'lit by the torch two blocks off');
    assert.equal(lit.legs.isDark(-8, -11, -8), true, 'and dark in the far corner');
});

test('in a room someone built underground, touching none of the rock, the bot is still underground', () => {
    // A dungeon in a mass of stone: a room of cobblestone, a cave leading out of its east wall. The bot stands
    // in the middle of the floor, with cobblestone under it and air on every side. Underground it walks to the
    // goal itself; on the surface, across country a stretch at a time, at whatever height: a level tunnel, when
    // the land is rock.
    const dungeon = w => {
        w.fill('stone', [-20, -12, -20], [20, 24, 20]);
        w.fill('cobblestone', [-4, -12, -4], [4, -6, 4]);
        w.fill('air', [-3, -11, -3], [3, -7, 3]);
        w.fill('air', [4, -11, -1], [9, -9, 1]);
    };
    const inStone = p => Math.abs(p.x) <= 20 && Math.abs(p.z) <= 20 && p.y <= 23;
    const skyOnly = { ...javaEdition, lightAt: (bot, p) => ({ block: null, sky: inStone(p) ? 0 : 15 }) };
    const { legs, lookAround } = setup(dungeon, { position: [0.5, -11, 0.5], edition: skyOnly });
    lookAround();
    assert.equal(legs.underground(), 'stone', 'the rock is the cave\'s, seen through the gap in the wall');
    assert.equal(legs.believed(0, -11, 15).name, 'stone', 'and what it has not seen past the room is rock');

    // With no rock in sight at all, there is nothing to say what the land round the room is made of.
    const sealed = setup(w => {
        w.fill('stone', [-20, -12, -20], [20, 24, 20]);
        w.fill('cobblestone', [-4, -12, -4], [4, -6, 4]);
        w.fill('air', [-3, -11, -3], [3, -7, 3]);
    }, { position: [0.5, -11, 0.5], edition: skyOnly });
    sealed.lookAround();
    assert.equal(sealed.legs.underground(), null, 'a closed room of cobblestone tells nothing of what is round it');
});

test('a roof seen over a cell is found the same, however many cells of its column were asked about before', () => {
    // A route search asks for the roof over every step it weighs, and each answer is kept for the cells looked up
    // through. Asked in any order, the kept answers must be the ones a look straight up would give.
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const { lookAround, legs, perception, standAt } = setup(w => {
        // Few enough that a look 24 blocks up often finds nothing, and the answers kept for the cells it went
        // through must not stand for more than was looked at. The floor is opened under them, so a column runs
        // the height of the world.
        w.fill('air', [-6, 0, -6], [6, 0, 6]);
        // And two columns asked in turn below: one stone high up, and two far apart.
        w.fill('stone', [8, 20, 8], [8, 20, 8]);
        w.fill('stone', [9, 2, 9], [9, 2, 9]);
        w.fill('stone', [9, 23, 9], [9, 23, 9]);
        w.fill('air', [8, 0, 8], [9, 0, 9]);
        for (let i = 0; i < 30; i++) {
            const x = Math.floor(random() * 9) - 4, z = Math.floor(random() * 9) - 4, y = -10 + Math.floor(random() * 34);
            w.fill(random() < 0.2 ? 'oak_leaves' : 'stone', [x, y, z], [x, y, z]);
        }
    });
    lookAround();
    // A look straight up through what the bot has seen (much is hidden behind other blocks), cell by cell.
    const straightUp = (x, y, z) => {
        for (let up = 1; up <= 24; up++) if (perception.believedAt(x, y + up, z, 24)?.name === 'stone') return true; // leaves are no roof
        return false;
    };
    const cells = [];
    for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) for (let y = -11; y <= 23; y++) cells.push([x, y, z]);
    for (let i = cells.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [cells[i], cells[j]] = [cells[j], cells[i]]; }
    const wrong = cells.filter(([x, y, z]) => legs.roofOver(x, y, z) !== straightUp(x, y, z));
    assert.deepEqual(wrong.slice(0, 5), []);
    assert.ok(cells.some(([x, y, z]) => straightUp(x, y, z)) && cells.some(([x, y, z]) => !straightUp(x, y, z)), 'both kinds of cell');
    // From the bottom of a column up, and from the top down: a look that found nothing in 24 blocks says nothing of
    // the cells above where it started, and one that found a roof says nothing of cells it is too far over.
    for (const [x, z] of [[8, 8], [9, 9]]) {
        for (const ys of [[-11, -5, 0, 1, 2, 3, 10, 19, 21], [21, 19, 10, 3, 2, 1, 0, -5, -11]]) {
            standAt(0.5, 1, 0.5); // a new believed list, and the roofs kept with it
            const asked = ys.map(y => [y, legs.roofOver(x, y, z)]), truth = ys.map(y => [y, straightUp(x, y, z)]);
            assert.deepEqual(asked, truth, `column ${x},${z} asked in the order ${ys.join(' ')}`);
        }
    }
});

test('powder snow is dug through and costs more: a way round on firm ground is taken, and from inside it the bot digs out', () => {
    // A drift of powder snow two blocks deep across the way to the goal, with open ground round both ends.
    const drift = walled => w => {
        w.fill('powder_snow', [4, 1, -4], [10, 2, 4]);
        if (walled) { w.fill('stone', [4, 1, -20], [10, 6, -5]); w.fill('stone', [4, 1, 5], [10, 6, 20]); }
    };
    const { bot, lookAround } = setup(drift(false));
    lookAround();
    const movements = new pf.Movements(bot);
    const route = planRoute(bot, movements, near(14, 1, 0, 0));
    assert.equal(route.status, 'success');
    assert.ok(!route.cells.some(cell => /^([4-9]|10),[12],-?[0-4]$/.test(cell)), `round the drift: ${route.cells.join(' ')}`);

    // Walled in at both ends, the drift is the only way, and the route digs through it, feet and head.
    const only = setup(drift(true));
    only.lookAround();
    const m2 = new pf.Movements(only.bot);
    const moves = movesFrom(m2, 3, 1, 0);
    assert.equal(moves['4,1,0'].dig, 2, 'both blocks of the step are dug');
    assert.ok(moves['4,1,0'].cost > moves['3,1,-1'].cost + 5, 'and the step costs more than one on firm ground');
    const through = planRoute(only.bot, m2, near(14, 1, 0, 0));
    assert.equal(through.status, 'success', 'it still goes');

    // A bot that has sunk into the drift: its first step out digs, whichever way it goes.
    const sunk = setup(drift(false), { position: [7.5, 1, 0.5] });
    sunk.lookAround();
    const m3 = new pf.Movements(sunk.bot);
    for (const [cell, move] of Object.entries(movesFrom(m3, 7, 1, 0))) {
        if (/^(6|8),1,0$|^7,1,(-1|1)$/.test(cell)) assert.ok(move.dig >= 4, `${cell} digs the snow the bot stands in, and the step's`);
    }
    // The snow the bot stands in is dug only on the first step, from where it stands: later steps don't dig it again.
    for (const move of Object.values(movesFrom(m3, 6, 1, 0))) assert.ok(move.dig <= 3);

    // A walk that may not dig is only charged for the powder snow, as it wades.
    const m4 = new pf.Movements(only.bot);
    m4.canDig = false;
    const wade = movesFrom(m4, 3, 1, 0)['4,1,0'];
    assert.equal(wade.dig, 0);
    assert.ok(wade.cost > 5);

    // But it never plans a step up out of the snow: a body in powder snow can't jump. Sunk in it beside a
    // block, only a walk that may dig climbs onto the block.
    const ledge = setup(w => { drift(false)(w); w.set('stone', 11, 1, 0); }, { position: [10.5, 1, 0.5] });
    ledge.lookAround();
    const climb = new pf.Movements(ledge.bot);
    assert.ok(movesFrom(climb, 10, 1, 0)['11,2,0'], 'digging, it climbs out');
    climb.canDig = false;
    assert.equal(movesFrom(climb, 10, 1, 0)['11,2,0'], undefined, 'not digging, it does not plan to');
});

test('snow lying too deep to step up onto is dug off the step, and snow the bot can walk onto is left', () => {
    // Snow along a level strip, thin as far as x 4 and deep from x 5; and beside it a step up a block, with
    // deep snow on top of it and thin snow at its foot.
    const snowy = w => {
        for (let x = 1; x <= 8; x++) w.set('snow', x, 1, 0, { layers: x <= 4 ? 2 : 7 });
        w.fill('stone', [3, 1, 3], [6, 1, 3]);
        w.set('snow', 2, 1, 3, { layers: 2 });
        w.set('snow', 3, 2, 3, { layers: 7 });
        w.set('snow', 3, 2, 4, { layers: 2 });
        w.fill('stone', [3, 1, 4], [3, 1, 4]);
    };
    const { bot, lookAround } = setup(snowy);
    lookAround();
    const movements = new pf.Movements(bot);
    assert.equal(movesFrom(movements, 3, 1, 0)['4,1,0'].dig, 0, 'thin snow onto thin snow: walked');
    const onto = movesFrom(movements, 4, 1, 0);
    assert.equal(onto['5,1,0'].dig, 1, 'thin snow onto deep snow is more than a step up: the deep snow is dug');
    assert.ok(onto['5,1,0'].cost > onto['3,1,0'].cost, 'and that costs more than a step it can walk');
    assert.equal(movesFrom(movements, 5, 1, 0)['6,1,0'].dig, 0, 'deep snow onto deep snow is level: walked');
    assert.equal(movesFrom(movements, 5, 1, 0)['4,1,0'].dig, 0, 'and down off deep snow: walked');

    // A bot that dug the snow it stepped into stands on the ground there, below the deep snow of the next cell.
    const dugIn = movements.getNeighbors({ x: 5, y: 1, z: 0, remainingBlocks: 0, toBreak: [new Vec3(5, 1, 0)] });
    assert.equal(dugIn.find(move => move.hash === '6,1,0').toBreak.length, 1, 'so the next cell is dug too');

    // Up a block: deep snow on the upper block is higher than a jump reaches, thin snow there is not.
    assert.equal(movesFrom(movements, 2, 1, 3)['3,2,3'].dig, 1, 'a jump up onto deep snow digs it');
    assert.equal(movesFrom(movements, 2, 1, 4)['3,2,4'].dig, 0, 'a jump up onto thin snow does not');

    // A walk that may not dig has no such step.
    const noDig = new pf.Movements(bot);
    noDig.canDig = false;
    assert.equal(movesFrom(noDig, 4, 1, 0)['5,1,0'], undefined, 'no step onto the deep snow without digging');
    assert.ok(movesFrom(noDig, 5, 1, 0)['6,1,0'], 'but along it, yes');
});

test('snow is dug where a body standing on it has no room under what hangs over', () => {
    // Snow along a level strip, two layers deep (an eighth of a block stood on) as far as x 2 and three (a quarter)
    // from x 3, with leaves two blocks over the ground from x 4 to x 6 and at x 1.
    const snowy = w => {
        for (let x = 0; x <= 8; x++) w.set('snow', x, 1, 0, { layers: x <= 2 ? 2 : 3 });
        w.fill('spruce_leaves', [4, 3, 0], [6, 3, 0]);
        w.set('spruce_leaves', 1, 3, 0);
    };
    const { bot, lookAround } = setup(snowy, { position: [3.5, 1, 2.5] });
    lookAround();
    const movements = new pf.Movements(bot);
    const digs = (x, to, toBreak = []) => movements.getNeighbors({ x, y: 1, z: 0, remainingBlocks: 0, toBreak })
        .find(move => move.hash === `${to},1,0`)?.toBreak.map(b => `${b.x},${b.y},${b.z}`);
    assert.deepEqual(digs(2, 1), [], 'an eighth of a block up, a body fits under the leaves');
    assert.deepEqual(digs(3, 4), ['4,1,0', '3,1,0'], 'a quarter up it does not: the snow it steps onto and the snow it goes in from are dug');
    assert.deepEqual(digs(4, 5, [new Vec3(4, 1, 0)]), ['5,1,0'], 'on the ground already, only the snow ahead');
    assert.deepEqual(digs(7, 8), [], 'in the open it is walked over');
    assert.deepEqual(digs(6, 7, [new Vec3(6, 1, 0)]), ['7,1,0'], 'the way out too: the body is still under the leaves as it steps up');

    const noDig = new pf.Movements(bot);
    noDig.canDig = false;
    assert.equal(movesFrom(noDig, 3, 1, 0)['4,1,0'], undefined, 'a walk that may not dig has no such step');
    assert.ok(movesFrom(noDig, 7, 1, 0)['8,1,0'], 'but it has the ones in the open');
});

test('how deep snow lies is kept in mind when the bot looks away', () => {
    // Snow under leaves that a walk may not dig, as above. The bot looks at it, and then turns its back.
    const { bot, lookAround, legs, now } = setup(w => {
        for (let x = 3; x <= 8; x++) w.set('snow', x, 1, 0, { layers: 3 });
        w.fill('spruce_leaves', [4, 3, 0], [6, 3, 0]);
    }, { position: [0.5, 1, 0.5], yaw: -Math.PI / 2, rules: { fov_degrees: 70 } });
    const walk = () => { const m = new pf.Movements(bot); m.canDig = false; return movesFrom(m, 3, 1, 0)['4,1,0']; };
    lookAround();
    assert.equal(walk(), undefined, 'in view, there is no step in under the leaves');
    bot.entity.yaw = Math.PI / 2;
    now.advance(1000);
    lookAround();
    assert.notEqual(legs.believed(4, 1, 0).rememberedAt, undefined, 'out of view now');
    assert.equal(walk(), undefined, 'nor is there one from memory');
});

test('no step goes across a corner between deep snow on both sides', () => {
    // A field of deep snow with thin snow before it. A step across a corner passes between the two cells beside
    // it: a body squeezes by one of them when the other is open, and not between two it can't step up onto.
    const { bot, lookAround } = setup(w => {
        for (let z = -3; z <= 3; z++) for (let x = 1; x <= 8; x++) w.set('snow', x, 1, z, { layers: x <= 4 ? 2 : 8 });
    });
    lookAround();
    const movements = new pf.Movements(bot);
    // From the thin snow, the corner step into the field has thin snow on one side of it.
    assert.equal(movesFrom(movements, 4, 1, 0)['5,1,1'].dig, 1, 'in from the edge across a corner: the deep snow there is dug');
    // In the field, standing on the ground in a cell it has dug, deep snow stands on both sides of every corner.
    const dugIn = movements.getNeighbors({ x: 5, y: 1, z: 0, remainingBlocks: 0, toBreak: [new Vec3(5, 1, 0)] });
    const hashes = dugIn.map(move => move.hash);
    assert.ok(!hashes.includes('6,1,1') && !hashes.includes('6,1,-1'), `no corner step on into the field: ${hashes.join(' ')}`);
    assert.equal(dugIn.find(move => move.hash === '6,1,0').toBreak.length, 1, 'straight on, digging the next cell: yes');
    // On top of the deep snow all of it is level, and corners are walked as anywhere.
    assert.equal(movesFrom(movements, 6, 1, 0)['7,1,1'].dig, 0, 'on top of the snow: across a corner, walked');
});

test('a walk goes round the ground under icicles a torch has lit, and under icicles that hold it walks on', () => {
    // An ice cave: a roof seven over the floor, and a band of icicles hanging from it across the bot's way, each
    // `length` long. A torch stands on the floor beside the band, if there is one.
    const cave = (length, torch) => w => {
        w.fill('packed_ice', [-2, 8, -8], [16, 8, 8]);
        for (let x = 4; x <= 10; x++) for (let z = -2; z <= 2; z++) {
            for (let i = 0; i < length; i++) w.set('icicle', x, 7 - i, z, { vertical_direction: 'down', thickness: i === length - 1 ? 'tip' : 'frustum' });
        }
        if (torch) w.set('torch', 7, 1, 4);
    };
    const plan = (length, torch) => {
        const { bot, lookAround } = setup(cave(length, torch));
        lookAround();
        const route = planRoute(bot, new pf.Movements(bot), near(14, 1, 0, 0));
        assert.equal(route.status, 'success');
        return route.cells;
    };
    // The torch at 7,1,4 lights a tip at height 5 to 5 or more where it is nine steps off or fewer: four up, so
    // five along the floor. Under those tips an icicle will land.
    const underLit = cell => { const [x, y, z] = cell.split(',').map(Number); return y === 1 && x >= 4 && x <= 10 && z >= -2 && z <= 2 && Math.abs(x - 7) + Math.abs(z - 4) <= 5; };
    assert.ok(underLit('7,1,0') && underLit('4,1,2') && !underLit('5,1,0') && !underLit('7,1,-2'), 'the lit ones are the near ones');

    const lit = plan(3, true);
    assert.ok(!lit.some(underLit), `round the ground under the lit icicles: ${lit.join(' ')}`);
    assert.ok(plan(3, false).includes('7,1,0'), 'no light: icicles overhead are a roof like any other');
    assert.ok(plan(1, true).includes('7,1,0'), 'icicles one block long never break off, torch or no torch');
});

test('a step that would hurt costs more: round a magma floor and a ripe berry patch, and walled in, bushes are broken', () => {
    // A patch across the way to the goal, open ground round it: magma to stand on, or ripe berry bushes to walk into.
    const patch = (kind, walled) => w => {
        for (let x = 4; x <= 10; x++) for (let z = -2; z <= 2; z++) {
            if (kind === 'magma') w.set('magma_block', x, 0, z);
            else w.set('sweet_berry_bush', x, 1, z, { age: 3 });
        }
        if (walled) { w.fill('stone', [4, 1, -20], [10, 6, -3]); w.fill('stone', [4, 1, 3], [10, 6, 20]); }
    };
    const inPatch = cell => /^([4-9]|10),1,-?[0-2]$/.test(cell);
    for (const kind of ['magma', 'bush']) {
        const { bot, lookAround } = setup(patch(kind, false));
        lookAround();
        const route = planRoute(bot, new pf.Movements(bot), near(14, 1, 0, 0));
        assert.equal(route.status, 'success');
        assert.ok(!route.cells.some(inPatch), `${kind}: round the patch: ${route.cells.join(' ')}`);
    }

    // Walled in, the bushes are broken on the way, which costs a little; the magma is crossed, at a price.
    const bushes = setup(patch('bush', true));
    bushes.lookAround();
    const step = movesFrom(new pf.Movements(bushes.bot), 3, 1, 0)['4,1,0'];
    assert.equal(step.dig, 1, 'the bush in the way is broken');
    assert.equal(planRoute(bushes.bot, new pf.Movements(bushes.bot), near(14, 1, 0, 0)).status, 'success', 'it still goes');
    const magma = setup(patch('magma', true));
    magma.lookAround();
    const m = new pf.Movements(magma.bot);
    const onto = movesFrom(m, 3, 1, 0);
    assert.ok(onto['4,1,0'].cost > onto['3,1,1'].cost + 5, 'a step onto magma costs more than one on stone');
    assert.equal(planRoute(magma.bot, m, near(14, 1, 0, 0)).status, 'success', 'it still goes');

    // A slantwise step that cuts the corner by a single bush costs more than the same step by grass: the body,
    // wider than half a block, brushes it. A slantwise step clear of it costs the same as on open ground.
    const corner = setup(w => w.set('sweet_berry_bush', 4, 1, 0, { age: 3 }));
    corner.lookAround();
    const plain = setup(() => {});
    plain.lookAround();
    const cost = (scene, from, to) => movesFrom(new pf.Movements(scene.bot), ...from)[to.join(',')]?.cost;
    assert.ok(cost(corner, [3, 1, 0], [4, 1, 1]) >= cost(plain, [3, 1, 0], [4, 1, 1]) + 10, 'the corner by the bush is priced');
    assert.equal(cost(corner, [3, 1, -1], [4, 1, -2]), cost(plain, [3, 1, -1], [4, 1, -2]), 'a step clear of it is not');
    // So is one that cuts the corner over a block of magma in the floor: the body passes over the corner of it,
    // and stood on there, it burns. A bot going round a magma floor cut its corner and was burnt.
    const magmaCorner = setup(w => w.set('magma_block', 4, 0, 0));
    magmaCorner.lookAround();
    assert.ok(cost(magmaCorner, [3, 1, 0], [4, 1, 1]) >= cost(plain, [3, 1, 0], [4, 1, 1]) + 10, 'the corner over the magma is priced');
    assert.equal(cost(magmaCorner, [3, 1, -1], [4, 1, -2]), cost(plain, [3, 1, -1], [4, 1, -2]), 'a step clear of it is not');

    // A sprout doesn't prick: a patch of them is walked through like grass.
    const sprouts = setup(w => { for (let x = 4; x <= 10; x++) for (let z = -2; z <= 2; z++) w.set('sweet_berry_bush', x, 1, z, { age: 0 }); });
    sprouts.lookAround();
    assert.equal(movesFrom(new pf.Movements(sprouts.bot), 3, 1, 0)['4,1,0'].dig, 0);
});

test('a step beside lava the bot has seen costs more: a route keeps a block away from a lava channel', () => {
    // A channel of lava sunk in the floor, straight across the way to the goal, open ground on both sides.
    const channel = w => { for (let x = 4; x <= 10; x++) w.set('lava', x, 0, 0); };
    const scene = setup(channel);
    scene.lookAround();
    const route = planRoute(scene.bot, new pf.Movements(scene.bot), near(14, 1, 0, 0));
    assert.equal(route.status, 'success');
    const byLava = cell => { const [x, y, z] = cell.split(',').map(Number); return x >= 3 && x <= 11 && y === 1 && Math.abs(z) <= 1; };
    assert.ok(!route.cells.some(byLava), `a block away from the lava: ${route.cells.join(' ')}`);

    // Beside it a step costs more than the same step on open ground; a block away, the same.
test('a ladder whose plate the game gives as a shape in a passable cell is climbed, not dug off the step like deep snow', () => {
    // A ladder up the west face of a tower. Bedrock's data has a ladder as a cell a body passes through, with
    // its plate as a shape at the cell's side; the test world's blocks are Java's, so the ladder is given that way.
    const { bot, lookAround } = setup(w => {
        w.fill('stone', [5, 1, -1], [7, 5, 1]);
        w.fill('ladder', [4, 1, 0], [4, 5, 0]);
    });
    const blockAt = bot.blockAt;
    bot.blockAt = pos => {
        const block = blockAt(pos);
        if (block?.name === 'ladder') { block.boundingBox = 'empty'; block.shapes = [[0.8125, 0, 0, 1, 1, 1]]; }
        return block;
    };
    lookAround();
    const onto = movesFrom(new pf.Movements(bot), 3, 1, 0)['4,1,0'];
    assert.ok(onto, 'the step into the ladder is one it can take');
    assert.equal(onto.dig, 0, 'and it leaves the ladder standing');
});

    const plain = setup(() => {});
    plain.lookAround();
    const cost = (s, from, to) => movesFrom(new pf.Movements(s.bot), ...from)[to.join(',')]?.cost;
    assert.ok(cost(scene, [5, 1, 2], [5, 1, 1]) >= cost(plain, [5, 1, 2], [5, 1, 1]) + 10, 'the edge is priced');
    assert.equal(cost(scene, [5, 1, 3], [6, 1, 2]), cost(plain, [5, 1, 3], [6, 1, 2]), 'a block away is not');
});

test('the step off the top of a ladder is there for one remembered without the way it faces', () => {
    // A shaft in a block of stone, and a ladder in it that ends a block under the top. Bedrock's default ladder faces no
    // way and has no plate, and that is what memory gives back for one it has only the name of.
    for (const shapes of [[[0.8125, 0, 0, 1, 1, 1]], []]) {
        const { bot, lookAround } = setup(w => {
            w.fill('stone', [-2, 1, -2], [2, 6, 2]);
            w.fill('air', [0, 1, 0], [0, 6, 0]);
            w.fill('ladder', [0, 1, 0], [0, 5, 0]);
        }, { position: [0.5, 6, 0.5] });
        const blockAt = bot.blockAt;
        bot.blockAt = pos => {
            const block = blockAt(pos);
            if (block?.name === 'ladder') { block.boundingBox = 'empty'; block.shapes = shapes; }
            return block;
        };
        lookAround();
        const off = movesFrom(new pf.Movements(bot), 0, 6, 0)['1,7,0'];
        assert.ok(off, `out onto the top, with ${shapes.length ? 'its plate' : 'no plate'}`);
        assert.equal(off.dig, 0);
    }
});

test('a climb up vines costs more than one up a ladder, so a route goes round a tree rather than up its vines', () => {
    // Two trunks side by side, one hung with vines and one with a ladder, each on its west face.
    const { bot, lookAround } = setup(w => {
        w.fill('oak_log', [5, 1, 0], [5, 6, 0]);
        w.fill('vine', [4, 1, 0], [4, 6, 0]);
        w.fill('oak_log', [5, 1, 6], [5, 6, 6]);
        w.fill('ladder', [4, 1, 6], [4, 6, 6]);
    });
    lookAround();
    const movements = new pf.Movements(bot);
    const up = (x, y, z) => movesFrom(movements, x, y, z)[`${x},${y + 1},${z}`]?.cost;
    const vine = up(4, 2, 0), ladder = up(4, 2, 6);
    assert.ok(vine && ladder, 'both can be climbed');
    assert.ok(vine >= ladder + 4, `a block up the vines ${vine}, up the ladder ${ladder}`);
    // Walking through the vines at the foot of the trunk costs nothing more.
    assert.equal(movesFrom(movements, 3, 1, 0)['4,1,0']?.cost, movesFrom(movements, 3, 1, 3)['4,1,3']?.cost);
});

test('a route goes round a field rather than across it, and never drops or jumps onto farmland', () => {
    // A field of farmland, x 3 to 7 and z -3 to 3, sunk a block into the stone floor, so that a step onto it
    // from the floor is a drop. The bot stands at its rim, where it sees down onto it.
    const { bot, lookAround } = setup(w => {
        w.fill('farmland', [3, -1, -3], [7, -1, 3]);
        w.fill('air', [3, 0, -3], [7, 0, 3]);
    }, { position: [2.5, 1, 0.5] });
    lookAround();
    const movements = new pf.Movements(bot);
    const into = (from, to) => movesFrom(movements, ...from)[to.join(',')]?.cost;
    // Along the field on it, against along the floor beside it.
    const onField = into([4, 0, 0], [5, 0, 0]), onFloor = into([4, 1, 8], [5, 1, 8]);
    assert.ok(onField && onFloor, 'both can be walked');
    assert.ok(onField >= onFloor + 3, `a step on the field ${onField}, on the floor ${onFloor}`);
    // Down off the floor onto it: a landing that tramples.
    const dropOnto = into([2, 1, 0], [3, 0, 0]);
    assert.ok(dropOnto >= onField + 30, `a drop onto the field ${dropOnto}`);
    // Over the field, the route goes round it.
    const route = planRoute(bot, movements, near(10, 1, 0));
    assert.equal(route.status, 'success');
    assert.ok(!route.path.some(step => step.y === 0 && step.x >= 3 && step.x <= 7 && Math.abs(step.z) <= 3),
        `no step on the field: ${route.path.map(s => `${s.x},${s.y},${s.z}`).join(' ')}`);
});

test('a route goes round to the door of a house rather than through its wall, and through the wall when the door is far off', () => {
    // A hut of planks round the goal, its door in the wall away from the bot, `long` blocks from corner to corner
    // each way of the middle. The bot has an axe, so the wall is quickly dug, and nothing says it may not be.
    const hut = (wall, long, door = true) => w => {
        w.fill(wall, [6, 1, -long], [12, 4, long]);
        w.fill('air', [7, 1, 1 - long], [11, 3, long - 1]);
        if (door) for (const y of [1, 2]) w.set('oak_door', 12, y, 0, { half: y === 1 ? 'lower' : 'upper', facing: 'west', open: false });
    };
    const digs = (wall, long, door) => {
        const { bot, lookAround, standAt } = setup(hut(wall, long, door));
        // It has been round the hut and knows its door.
        const along = Array.from({ length: Math.floor(long / 6) * 2 + 1 }, (_, i) => (i - Math.floor(long / 6)) * 6);
        for (const [x, z] of [...along.map(z => [18, z]), [9, long + 6], [9, -long - 6], ...along.map(z => [0, z]), [0, 0]]) { standAt(x + 0.5, 1, z + 0.5); lookAround(); }
        bot.pathfinder.bestHarvestTool = () => ({ type: bot.registry.itemsByName.diamond_axe.id });
        const route = planRoute(bot, Object.assign(new pf.Movements(bot), { canOpenDoors: true, allow1by1towers: false, scafoldingBlocks: [] }), near(9, 1, 0, 0));
        assert.equal(route.status, 'success');
        return route.path.flatMap(step => step.toBreak.map(p => `${p.x},${p.y},${p.z}`));
    };
    assert.deepEqual(digs('oak_planks', 4), [], 'round to the door');
    assert.equal(digs('oak_planks', 30).length, 2, 'a wall sixty blocks long is gone through');
    assert.equal(digs('oak_planks', 4, false).length, 2, 'with no door, through the wall');
    // Ground is not someone's wall: a bank of dirt in the way is dug as it was.
    assert.equal(digs('dirt', 4).length, 2, 'a hollow in a bank of dirt is dug into');
});

test('what someone built costs more to dig through, the ground and trees do not, nor what the bot stands on', () => {
    const cost = (name, to) => {
        const { bot, lookAround } = setup(w => { w.set(name, 1, 1, 0); w.set(name, 1, 2, 0); w.set('stone', 0, -1, 0); w.set(name, 0, 0, 0); });
        lookAround();
        bot.pathfinder.bestHarvestTool = () => null;
        const movements = Object.assign(new pf.Movements(bot), { digCost: 0 }); // what the dig itself takes, left out
        return movesFrom(movements, 0, 1, 0)[to]?.cost;
    };
    const ground = cost('dirt', '1,1,0');
    assert.ok(cost('oak_planks', '1,1,0') >= ground + 20, 'a wall of planks');
    assert.ok(cost('cobblestone', '1,1,0') >= ground + 20, 'a wall of cobblestone');
    for (const name of ['stone', 'oak_log', 'oak_leaves', 'iron_ore']) assert.equal(cost(name, '1,1,0'), ground, name);
    assert.equal(cost('oak_planks', '0,0,0'), cost('dirt', '0,0,0'), 'a pillar it built is dug back down as before');
});

test('a route digs on beside water, as a player swimming does, but not beside lava', () => {
    // A pocket of water in solid rock, two blocks high, with the bot in it: every block round it is beside the water.
    const pocket = lava => w => {
        w.fill('stone', [-6, 1, -6], [6, 8, 6]);
        w.set('water', 0, 1, 0);
        w.set('water', 0, 2, 0);
        if (lava) w.set('lava', 1, 1, 0);  // beside the water, where the bot feels it
    };
    const wet = setup(pocket(false));
    wet.bot.inventory.items = () => [{ type: wet.bot.registry.itemsByName.iron_pickaxe.id, name: 'iron_pickaxe', count: 1 }]; // by hand it would drown over it
    wet.lookAround();
    const dig = new pf.Movements(wet.bot);
    assert.equal(dig.dontCreateFlow, true, 'the library keeps from making water run, as a rule');
    const out = movesFrom(dig, 0, 1, 0);
    assert.ok(out['1,1,0']?.dig > 0, `it digs its way out of the water: ${JSON.stringify(out)}`);
    // Outside a route search the library's rule stands whole, for collecting blocks and the like.
    assert.equal(dig.safeToBreak(wet.bot.blockAt(new Vec3(1, 1, 0))), false);

    // Lava beside a block keeps it from being dug while a route is planned: it would run onto the bot.
    const hot = setup(pocket(true));
    hot.lookAround();
    const m = new pf.Movements(hot.bot);
    hot.legs.planning = true;
    try {
        assert.equal(m.safeToBreak(hot.bot.blockAt(new Vec3(1, 1, 1))), false, 'not the block beside the lava');
        assert.equal(m.safeToBreak(hot.bot.blockAt(new Vec3(-1, 1, 0))), true, 'the one beside the water only');
    } finally {
        hot.legs.planning = false;
    }
});

test('a route does not dig up into water in view with no air over it, as into a frozen lake from below', () => {
    // A pond on top of solid rock, the bot in a pocket in the rock under it, with a pane of glass for the
    // pocket's roof: through it the bot sees the pond's water right over the block it would dig. Digging the
    // glass lets the pond down onto it. Open to the sky, that does a player no harm: they swim up and breathe.
    // Under ice the only way out is up through the ice, dug while swimming, many times slower than on dry ground.
    // Coming up out of a cave, a bot dug into a frozen lake from below, the lake ran down its staircase, and it
    // drowned under the ice.
    const pond = cover => {
        const scene = setup(w => {
            w.fill('stone', [-6, 1, -6], [6, 3, 6]);
            w.fill('water', [-6, 4, -6], [6, 4, 6]);
            w.fill(cover, [-6, 5, -6], [6, 5, 6]);
            w.set('air', 0, 1, 0);
            w.set('air', 0, 2, 0);
            w.set('glass', 0, 3, 0);
        });
        scene.standAt(0.5, 1, 0.5);
        scene.lookAround();
        const m = new pf.Movements(scene.bot);
        scene.legs.planning = true;
        try {
            return m.safeToBreak(scene.bot.blockAt(new Vec3(0, 3, 0)));
        } finally {
            scene.legs.planning = false;
        }
    };
    assert.equal(pond('air'), true, 'under open water it digs up: the bot swims up to the air');
    assert.equal(pond('ice'), false, 'not up into water under ice');
});

test('a plug under a frozen pond is not dug again for the air over the ice', () => {
    // Coming up out of a cave, a bot dug up into the edge of a frozen pond: the cell it opened had the pond's water
    // beside it and the pond's ice over it, and the water ran in. It put a block in, planned again, and the next
    // route dug that block out, 136 times in one trip, till its time ran out. The air it remembered over the ice
    // was taken for open ground over the plug, which lets a block near a hole be dug; but the ice is the pond's
    // lid, with the water right under it.
    const { world, bot, legs, lookAround, standAt } = setup(w => {
        w.fill('dirt', [-12, 1, -8], [12, 12, 8]);
        w.fill('water', [2, 11, -3], [6, 11, 3]);
        w.fill('ice', [1, 12, -3], [6, 12, 3]);
        w.fill('air', [-1, 9, -1], [0, 10, 1]);
        w.fill('glass', [0, 11, -1], [0, 12, 1]); // where the bot sees up through the ice, as through the water in the game
    }, { position: [0.5, 9, 0.5] });
    lookAround();
    const dirtItem = world.registry.itemsByName.dirt;
    bot.inventory.items = () => [{ type: dirtItem.id, name: 'dirt', count: 16 }];
    bot.pathfinder.setGoal(near(40, 13, 0, 0));
    const dirt = world.registry.blocksByName.dirt.id, air = world.registry.blocksByName.air.id, water = world.registry.blocksByName.water.id;
    const hole = new Vec3(1, 11, 0);
    // The bot digs the cell, and the pond runs into it.
    world.set('air', 1, 11, 0);
    bot.emit('blockUpdate', { type: dirt, position: hole }, { type: air, position: hole });
    world.set('water', 1, 11, 0);
    bot.emit('blockUpdate', { type: air, position: hole }, { type: water, name: 'water', position: hole });
    assert.equal(legs.replanWhy.breach, 1, 'the water breaking in is seen');
    // The plug goes in.
    world.set('dirt', 1, 11, 0);
    bot.emit('blockUpdate', { type: water, position: hole }, { type: dirt, name: 'dirt', position: hole });
    assert.equal(legs.replanWhy.plugged, 1, 'and the plug');
    lookAround();
    const m = new pf.Movements(bot);
    legs.planning = true;
    try {
        assert.equal(m.safeToBreak(bot.blockAt(hole)), false, 'the plug is not dug out again');
        assert.equal(m.safeToBreak(bot.blockAt(new Vec3(1, 11, 1))), false, 'nor the ground beside it, under the same ice');
    } finally {
        legs.planning = false;
    }
    legs.stop();
});

test('brittle ice costs more the further it has cracked, and ice cracked through is no step: a way round on firm ground is taken', () => {
    // A crevasse across the way to the goal, as an ice cave has them: brittle ice level with the floor, three
    // blocks of air under it and then water. Open ground round both ends of it, or walls.
    const crevasse = (walled, age = 0) => w => {
        w.fill('water', [4, -6, -2], [10, -4, 2]);
        w.fill('air', [4, -3, -2], [10, -1, 2]);
        for (let x = 4; x <= 10; x++) for (let z = -2; z <= 2; z++) w.set('brittle_ice', x, 0, z, { age });
        if (walled) { w.fill('stone', [4, 1, -60], [10, 6, -3]); w.fill('stone', [4, 1, 3], [10, 6, 60]); }
    };
    const onIce = cell => /^([4-9]|10),1,-?[0-2]$/.test(cell);
    const open = setup(crevasse(false));
    open.lookAround();
    const round = planRoute(open.bot, new pf.Movements(open.bot), near(14, 1, 0, 0));
    assert.equal(round.status, 'success');
    assert.ok(!round.cells.some(onIce), `round the crevasse: ${round.cells.join(' ')}`);
    // Nor over its corner: a slantwise step past one stands on the ice for a tick, and cracks it.
    const slant = round.cells.map(cell => cell.split(',').map(Number)).filter(([x, , z], i, cells) => {
        if (!i || cells[i - 1][0] === x || cells[i - 1][2] === z) return false;
        return onIce(`${x},1,${cells[i - 1][2]}`) || onIce(`${cells[i - 1][0]},1,${z}`);
    });
    assert.deepEqual(slant, [], `no corner of the ice is cut: ${round.cells.join(' ')}`);
    const corner = setup(crevasse(false), { position: [3.5, 1, -2.5] });
    corner.lookAround();
    const byCorner = movesFrom(new pf.Movements(corner.bot), 3, 1, -2);
    assert.equal(byCorner['4,1,-3'].cost, byCorner['2,1,-3'].cost + 8, 'a step across the corner costs what one onto the ice does');

    // Walled in, the ice is the only way: it is crossed, each step at a price, and nothing is dug or set down.
    const onto = age => {
        const scene = setup(crevasse(true, age));
        scene.lookAround();
        const movements = new pf.Movements(scene.bot);
        return { scene, movements, moves: movesFrom(movements, 3, 1, 0) };
    };
    const whole = onto(0);
    const firm = whole.moves['3,1,1'].cost;
    assert.equal(whole.moves['4,1,0'].cost, firm + 8, 'a step onto whole brittle ice costs eight blocks of walking more');
    const across = planRoute(whole.scene.bot, whole.movements, near(14, 1, 0, 0));
    assert.equal(across.status, 'success', 'it still goes');
    assert.ok(across.cells.some(onIce), 'over the ice');
    assert.ok(across.path.every(step => !step.toBreak.length && !step.toPlace.length), 'breaking and building nothing');
    // The cracks show, and each stage costs as much again.
    assert.equal(onto(1).moves['4,1,0'].cost, firm + 16, 'cracked once');
    assert.equal(onto(2).moves['4,1,0'].cost, firm + 24, 'cracked twice');
    // Ice cracked through breaks at the touch: no step lands on it, level, slantwise or from above.
    const through = onto(3);
    for (const cell of ['4,1,0', '4,1,1', '4,1,-1']) assert.equal(through.moves[cell], undefined, `no step onto ${cell}`);
    assert.ok(through.moves['3,1,1'], 'the firm ground beside it is a step as ever');
    // Whatever way a route then finds (here, past where the bot has seen the wall go), it is not over that ice.
    const other = planRoute(through.scene.bot, through.movements, near(14, 1, 0, 0));
    assert.ok(!other.cells.some(onIce), `no route crosses it: ${other.cells.join(' ')}`);

    // One block cracked through in a floor of whole ice is walked round, on the ice beside it.
    const hole = setup(w => { crevasse(true)(w); w.set('brittle_ice', 7, 0, 0, { age: 3 }); });
    hole.lookAround();
    const past = planRoute(hole.bot, new pf.Movements(hole.bot), near(14, 1, 0, 0));
    assert.equal(past.status, 'success');
    assert.ok(!past.cells.includes('7,1,0'), `not over the block cracked through: ${past.cells.join(' ')}`);

    // Work done standing on brittle ice is done standing still, and costs more than the same work from firm
    // ground: here, the two blocks of a wall dug from in front of it.
    const wall = floor => {
        const scene = setup(w => { w.set(floor, 3, 0, 0); w.fill('dirt', [4, 1, -6], [4, 2, 6]); }, { position: [3.5, 1, 0.5] });
        scene.lookAround();
        return movesFrom(new pf.Movements(scene.bot), 3, 1, 0)['4,1,0'];
    };
    const fromIce = wall('brittle_ice'), fromStone = wall('stone');
    assert.equal(fromIce.dig, 2);
    assert.equal(fromIce.cost, fromStone.cost + 16, 'each block dug from the ice costs eight more');
});

test('brittle ice is ice over water: the piece over a swimmer is more of the sheet, and under it is no floor', async () => {
    // Water frozen to brittle ice in a stone basin (as beside blue ice), the bot two blocks under it.
    const { bot, legs, lookAround } = setup(w => {
        w.fill('stone', [-5, 1, -5], [5, 6, 5]);
        w.fill('water', [-4, 2, -4], [4, 5, 4]);
        w.fill('brittle_ice', [-4, 6, -4], [4, 6, 4]);
    }, { position: [0.5, 3, 0.5], yaw: -Math.PI / 2, rules: { fov_degrees: 70 } });
    bot.entity.pitch = 0;
    const look = bot.look.bind(bot);
    bot.look = async (...args) => { await look(...args); lookAround(); };
    lookAround();
    await legs.lookAhead(near(12, 7, 0, 0));
    assert.ok(!legs.believed(-2, 6, 0).inferred, 'it sees the ice a little way off');
    const overhead = legs.believed(0, 6, 0);
    assert.equal(overhead.name, 'brittle_ice', 'the piece over its head is brittle ice too');
    assert.equal(overhead.inferred, true, 'taken for ice, not seen');

    // Standing on a sheet of it beside a bank, the bot sees the ice and not what is under the ice just ahead.
    // Taken for open ground, those cells were a floor to a route.
    const top = setup(w => {
        w.fill('stone', [-12, -6, -12], [12, -6, 12]);
        w.fill('water', [-8, -5, -8], [8, -1, 8]);
        w.fill('brittle_ice', [-8, 0, -8], [8, 0, 8]);
        w.fill('stone', [9, -5, -8], [12, 0, 8]);
    }, { position: [0.5, 1, 0.5], yaw: -Math.PI / 2, rules: { fov_degrees: 70 } });
    top.lookAround();
    for (const [x, y, z] of [[2, -1, 0], [2, -3, 0], [2, -5, 0]]) {
        const under = top.legs.believed(x, y, z);
        assert.equal(under.name, 'water', `under the brittle ice at ${x},${y},${z}: water, not ${under.unseen ? 'open ground' : under.name}`);
    }
});

test('a plug under a frozen pond is not dug again for the air over the ice', () => {
    // Coming up out of a cave, a bot dug up into the edge of a frozen pond: the cell it opened had the pond's water
    // beside it and the pond's ice over it, and the water ran in. It put a block in, planned again, and the next
    // route dug that block out, 136 times in one trip, till its time ran out. The air it remembered over the ice
    // was taken for open ground over the plug, which lets a block near a hole be dug; but the ice is the pond's
    // lid, with the water right under it.
    const { world, bot, legs, lookAround, standAt } = setup(w => {
        w.fill('dirt', [-12, 1, -8], [12, 12, 8]);
        w.fill('water', [2, 11, -3], [6, 11, 3]);
        w.fill('ice', [1, 12, -3], [6, 12, 3]);
        w.fill('air', [-1, 9, -1], [0, 10, 1]);
        w.fill('glass', [0, 11, -1], [0, 12, 1]); // where the bot sees up through the ice, as through the water in the game
    }, { position: [0.5, 9, 0.5] });
    lookAround();
    const dirtItem = world.registry.itemsByName.dirt;
    bot.inventory.items = () => [{ type: dirtItem.id, name: 'dirt', count: 16 }];
    bot.pathfinder.setGoal(near(40, 13, 0, 0));
    const dirt = world.registry.blocksByName.dirt.id, air = world.registry.blocksByName.air.id, water = world.registry.blocksByName.water.id;
    const hole = new Vec3(1, 11, 0);
    // The bot digs the cell, and the pond runs into it.
    world.set('air', 1, 11, 0);
    bot.emit('blockUpdate', { type: dirt, position: hole }, { type: air, position: hole });
    world.set('water', 1, 11, 0);
    bot.emit('blockUpdate', { type: air, position: hole }, { type: water, name: 'water', position: hole });
    assert.equal(legs.replanWhy.breach, 1, 'the water breaking in is seen');
    // The plug goes in.
    world.set('dirt', 1, 11, 0);
    bot.emit('blockUpdate', { type: water, position: hole }, { type: dirt, name: 'dirt', position: hole });
    assert.equal(legs.replanWhy.plugged, 1, 'and the plug');
    lookAround();
    const m = new pf.Movements(bot);
    legs.planning = true;
    try {
        assert.equal(m.safeToBreak(bot.blockAt(hole)), false, 'the plug is not dug out again');
        assert.equal(m.safeToBreak(bot.blockAt(new Vec3(1, 11, 1))), false, 'nor the ground beside it, under the same ice');
    } finally {
        legs.planning = false;
    }
    legs.stop();
});

test('a plug with the bot\'s own tunnel over it is not dug again', () => {
    // A bot winding down through wet rock dug into water beside its tunnel, two blocks under a stretch of tunnel it
    // had come by, and shut the hole. A block under ground it knows to be open may be dug near a hole, so the next
    // route went by the plug, the water came in, and it shut the hole again: 49 times, till its time ran out.
    const { world, bot, legs, lookAround } = setup(w => {
        w.fill('stone', [-12, 1, -8], [12, 14, 8]);
        w.fill('water', [2, 5, -2], [4, 5, 2]);
        w.fill('air', [-3, 5, 0], [0, 6, 0]);
        w.fill('air', [-3, 5, 0], [-3, 9, 0]);
        w.fill('air', [-3, 8, 0], [4, 9, 0]);
    }, { position: [-2.5, 8, 0.5] });
    lookAround();
    bot.entity.position.set(0.5, 5, 0.5);
    lookAround();
    const dirtItem = world.registry.itemsByName.dirt;
    bot.inventory.items = () => [{ type: dirtItem.id, name: 'dirt', count: 16 }];
    bot.pathfinder.setGoal(near(40, 13, 0, 0));
    const stone = world.registry.blocksByName.stone.id, dirt = world.registry.blocksByName.dirt.id, air = world.registry.blocksByName.air.id, water = world.registry.blocksByName.water.id;
    const hole = new Vec3(1, 5, 0);
    world.set('air', 1, 5, 0);
    bot.emit('blockUpdate', { type: stone, position: hole }, { type: air, position: hole });
    world.set('water', 1, 5, 0);
    bot.emit('blockUpdate', { type: air, position: hole }, { type: water, name: 'water', position: hole });
    assert.equal(legs.replanWhy.breach, 1, 'the water breaking in is seen');
    world.set('dirt', 1, 5, 0);
    bot.emit('blockUpdate', { type: water, position: hole }, { type: dirt, name: 'dirt', position: hole });
    assert.equal(legs.replanWhy.plugged, 1, 'and the plug');
    lookAround();
    const m = new pf.Movements(bot);
    legs.planning = true;
    try {
        assert.equal(m.safeToBreak(bot.blockAt(new Vec3(0, 4, 0))), true, 'the tunnel\'s own floor beside it may be');
        assert.equal(m.safeToBreak(bot.blockAt(hole)), false, 'the plug may not, for the tunnel over it');
    } finally {
        legs.planning = false;
    }
    legs.stop();
});

test('water known of but out of view does not mark the block between the bot and it; digging near under it costs more', () => {
    // The bot crossed a frozen pond and saw its water and its bed through the ice, then came round into a pocket
    // in the rock under it. It remembers the pond exactly, but a player under a lake they crossed knows only
    // that the lake is up there, near: not which block is its bed. So no block is ruled out by it; every step
    // that digs a few blocks under it costs more, so routes keep under dry ground where they can.
    const pocket = liquid => {
        const scene = setup(w => {
            w.fill('stone', [-6, 1, -6], [6, 3, 6]);
            w.fill(liquid, [-6, 4, -6], [6, 4, 6]);
            w.fill('ice', [-6, 5, -6], [6, 5, 6]);
            w.set('air', 0, 1, 0);
            w.set('air', 0, 2, 0);
        });
        scene.standAt(3.5, 6, 0.5);
        scene.lookAround();
        scene.standAt(0.5, 1, 0.5);
        scene.lookAround();
        const m = new pf.Movements(scene.bot);
        scene.legs.planning = true;
        try {
            return { safe: m.safeToBreak(scene.bot.blockAt(new Vec3(0, 3, 0))), moves: movesFrom(m, 0, 1, 0) };
        } finally {
            scene.legs.planning = false;
        }
    };
    const lake = pocket('water'), dry = pocket('stone');
    assert.equal(lake.safe, true, 'the block over its head is not ruled out by water it only remembers');
    assert.equal(lake.moves['1,1,0']?.dig, 2, 'a step digs on sideways under the pond');
    assert.ok(lake.moves['1,1,0'].cost > dry.moves['1,1,0'].cost + 5,
        `that step costs more under the pond: ${lake.moves['1,1,0'].cost} against ${dry.moves['1,1,0'].cost}`);
});

test('a bot that has not seen the ground at its feet looks down toward the goal before it sets off, and can then go', async () => {
    // On flat ground, eyes on the horizon, through a player's screen: the ground right round its feet is out of view.
    const { bot, legs, lookAround } = setup(() => {}, { position: [0.5, 1, 0.5], yaw: -Math.PI / 2, rules: { fov_degrees: 70 } });
    bot.entity.pitch = 0;
    lookAround();
    assert.equal(legs.believed(1, 0, 0).unseen, true, 'the ground a step ahead is out of view');
    const movements = new pf.Movements(bot);
    movements.canDig = false; // a walk tries first without digging; digging, the only way left was down
    assert.equal(planRoute(bot, movements, near(12, 1, 0, 0)).status, 'noPath', 'no first step is on seen ground');

    // Before the walk plans, it looks down toward the goal, and the ground ahead comes into view.
    assert.equal(await legs.lookAhead(near(12, 1, 0, 0)), true);
    assert.ok(bot.entity.pitch < -0.3, 'it looked down');
    assert.ok(Math.abs(bot.entity.yaw + Math.PI / 2) < 0.2, 'toward the goal');
    lookAround();
    assert.ok(!legs.believed(1, 0, 0).unseen, 'and now it has seen the ground a step ahead');
    assert.equal(planRoute(bot, movements, near(12, 1, 0, 0)).status, 'success');

    // With that ground seen, or a goal where it stands, or one with no place, it keeps its eyes where they are.
    bot.entity.pitch = 0;
    assert.equal(await legs.lookAhead(near(12, 1, 0, 0)), false, 'nothing new to look at');
    assert.equal(await legs.lookAhead(near(0, 1, 0, 0)), false, 'already there');
    assert.equal(await legs.lookAhead(new pf.goals.GoalY(5)), false, 'no way to look toward');
    assert.equal(bot.entity.pitch, 0);
});

test('asked whether there is a way to a mob, the ground at its feet that the bot has not looked at is no reason to say no', async () => {
    // The bot looks level at a zombie across flat ground, or at one up on a pillar.
    for (const up of [0, 3]) {
        const { bot, legs, lookAround } = setup(world => { if (up) world.fill('stone', [7, 1, 0], [7, up, 0]); },
            { position: [0.5, 1, 0.5], yaw: -Math.PI / 2, rules: { fov_degrees: 70 } });
        bot.entity.pitch = 0;
        lookAround();
        assert.equal(legs.believed(1, 0, 0).unseen, true, 'the ground a step ahead is out of view');
        const zombie = { id: 7, name: 'zombie', position: new Vec3(7.5, 1 + up, 0.5) };
        assert.equal(await isClearPath(bot, zombie), !up, `${up} up`);
        assert.equal(await isEasyPath(bot, zombie), !up, `${up} up`);
        assert.equal(bot.entity.pitch, 0, 'it was asked, not sent: it keeps its eyes on the zombie');
        const walk = new pf.Movements(bot);
        walk.canDig = false;
        assert.equal(planRoute(bot, walk, near(6, 1, 0)).status, 'noPath', 'a walk there still looks at the ground first');
    }
});

test('a walk to within reach of a block begins with the same look at the ground', async () => {
    const { bot, legs, lookAround } = setup(() => {}, { position: [0.5, 1, 0.5], yaw: -Math.PI / 2, rules: { fov_degrees: 70 } });
    bot.entity.pitch = 0;
    lookAround();
    assert.equal(legs.believed(1, 0, 0).unseen, true, 'the ground a step ahead is out of view');
    // The goal a dig walks to keeps its block as a position of its own, not as x and z.
    const goal = new pf.goals.GoalLookAtBlock(new Vec3(12, 1, 0), bot.world);
    assert.equal(goal.x, undefined);
    const movements = new pf.Movements(bot);
    const stepEast = () => movesFrom(movements, 0, 1, 0)['1,1,0'];
    assert.equal(stepEast(), undefined, 'no plain step east, onto ground it has not looked at');

    assert.equal(await legs.lookAhead(goal), true);
    assert.ok(bot.entity.pitch < -0.3, 'it looked down');
    assert.ok(Math.abs(bot.entity.yaw + Math.PI / 2) < 0.2, 'toward the block');
    lookAround();
    assert.ok(!legs.believed(1, 0, 0).unseen, 'and now it has seen the ground a step ahead');
    assert.deepEqual(stepEast(), { cost: 1, dig: 0, place: 0 }, 'so the walk can take a plain step that way');
});

// A corridor a block wide, open to the sky, cut into cobblestone three blocks high: it runs south from z -4 to the
// bend at 6,1,0 and turns east there, on to x 12. The bot stands in the south arm two blocks short of the bend,
// facing east into the wall, through a player's screen: the floor round the bend it has never looked at.
const BEND = w => {
    w.fill('cobblestone', [2, 1, -6], [12, 3, 4]);
    w.fill('air', [6, 1, -4], [6, 3, 0]);
    w.fill('air', [6, 1, 0], [12, 3, 0]);
};
/** Resolves once `done()` is true, checked every few ms, or after `ms` whatever it says. */
const waitUntil = async (done, ms = 3000) => {
    const until = Date.now() + ms;
    while (!done() && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 5));
};
const shortOfTheBend = () => setup(BEND, { position: [6.5, 1, -1.5], yaw: -Math.PI / 2, rules: { fov_degrees: 70 } });

test('next to the bot, a step onto ground it can\'t see from where it stands is taken on trust; one onto ground it could see needs a look', () => {
    const { bot, legs, lookAround } = shortOfTheBend();
    lookAround();
    const lookedAt = (x, y, z) => { const block = legs.believed(x, y, z); return !block.unseen && !block.inferred; };
    assert.ok(!lookedAt(7, 0, 0) && !lookedAt(8, 0, 0), 'the floor round the bend has not been looked at');
    assert.ok(lookedAt(7, 2, -1), 'the corner of the wall has, at the height of its eyes');
    const movements = new pf.Movements(bot);
    // The floor of the second cell round the bend is behind the corner of the wall from where the bot stands: the
    // step onto it is planned as one further on is, and weighed again when the bot gets to where it can see it.
    assert.ok(movesFrom(movements, 7, 1, 0)['8,1,0'], 'the step onto ground behind the corner is kept');
    // The floor of the first cell round the bend is in sight past the corner from here, though the bot hasn't looked
    // at it: no step onto it until it has.
    assert.equal(movesFrom(movements, 6, 1, 0)['7,1,0'], undefined, 'the step onto ground it could look at is refused');
    // Once it has looked, the step is there.
    bot.entity.yaw = Math.atan2(-(7.5 - 6.5), -(0.5 + 1.5));
    bot.entity.pitch = -0.6;
    lookAround();
    assert.ok(lookedAt(7, 0, 0), 'a look round the corner shows the floor');
    assert.ok(movesFrom(new pf.Movements(bot), 6, 1, 0)['7,1,0'], 'and the step onto it is planned');
    legs.stop();
});

test('a level step whose ground the bot could see and hasn\'t looked at is planned again as it begins', () => {
    const { bot, legs, lookAround, standAt } = shortOfTheBend();
    lookAround();
    // Fair legs' own listener on the game's tick, the last one put on: the pathfinder's walking is not run here.
    const tick = bot.listeners('physicsTick').at(-1);
    let replans = 0;
    const setMovements = bot.pathfinder.setMovements;
    bot.pathfinder.setMovements = movements => { replans++; return setMovements(movements); };
    bot.pathfinder.setGoal(near(12, 1, 0, 0));
    replans = 0;
    // At the bend, still facing east into the wall: the step under way is round the bend, onto floor in sight from
    // the bend that the bot hasn't looked at. The look at the way ahead never ran in time to see it.
    standAt(6.5, 1, 0.5);
    bot.entity.yaw = 0;
    lookAround();
    const step = (x, y, z, cost) => ({ hash: `${x},${y},${z}`, x, y, z, cost, toBreak: [], toPlace: [] });
    bot.emit('path_update', { status: 'success', path: [step(7, 1, 0, 1), step(8, 1, 0, 2)] });
    tick();
    assert.equal(replans, 1, 'planned again before the bot steps round the corner');
    assert.equal(legs.replanWhy.unlookedStep, 1);
    // Looked at, the step is taken as it is.
    bot.entity.yaw = -Math.PI / 2;
    bot.entity.pitch = -0.6;
    lookAround();
    bot.emit('path_update', { status: 'success', path: [step(7, 1, 0, 1), step(8, 1, 0, 2)] });
    tick();
    assert.equal(replans, 1, 'ground it has looked at: the step stands');
    legs.stop();
});

test('a walk left with no way but onto ground it could see and hasn\'t looked at looks at that ground, and goes on', async () => {
    const { bot, legs, lookAround, standAt } = shortOfTheBend();
    lookAround();
    // Looks are taken in as the recorder does in the game, a few times a second.
    const look = bot.look;
    bot.look = async (...args) => { await look(...args); lookAround(); };
    const goal = near(12, 1, 0, 0);
    // The walk has set out (the look before it is made), and the bot has walked to the bend, its eyes on the way it
    // came along. The floor further round the bend, behind the corner from where it set out, it hasn't looked at.
    assert.equal(await legs.lookAhead(goal), true);
    standAt(6.5, 1, 0.5);
    bot.entity.yaw = Math.PI;
    bot.entity.pitch = 0;
    lookAround();
    const lookedAt = (x, y, z) => { const block = legs.believed(x, y, z); return !block.unseen && !block.inferred; };
    assert.ok(!lookedAt(8, 0, 0), 'the floor two cells round the bend has not been looked at');
    let goals = 0;
    bot.on('goal_updated', to => { if (to === goal) goals++; });
    let ended = null;
    const walk = bot.pathfinder.goto(goal).then(() => { ended = 'reached'; }, error => { ended = error.name; });
    try {
        assert.equal(goals, 1);
        // The route is planned from the bend: the step round onto that floor is refused. Here the search finds no
        // other way (the pathfinder's walking is not run in these tests, so its answer is given).
        assert.equal(movesFrom(bot.pathfinder.movements, 7, 1, 0)['8,1,0'], undefined, 'the step onto it is refused');
        const looks = bot.looks;
        bot.emit('path_update', { status: 'noPath', path: [], cost: 0 });
        await waitUntil(() => goals === 2 || ended);
        assert.equal(ended, null, 'the walk goes on');
        assert.equal(goals, 2, 'it is planned again');
        assert.equal(bot.looks, looks + 1, 'after a look');
        assert.ok(lookedAt(8, 0, 0), 'at the floor round the bend');
        assert.ok(movesFrom(new pf.Movements(bot), 7, 1, 0)['8,1,0'], 'and the step onto it is planned');
        // With nothing left it could look at, no way is no way.
        bot.emit('path_update', { status: 'noPath', path: [], cost: 0 });
        await waitUntil(() => ended);
        assert.equal(ended, 'NoPath', 'the walk ends');
    } finally {
        bot.pathfinder.setGoal(null);
        await Promise.race([walk, new Promise(resolve => setTimeout(resolve, 200))]);
        legs.stop();
    }
});


test('a walk sent by its goal alone, left with no way but onto such ground, looks at it too and is planned again', async () => {
    // A reflex that backs away from a mob hands the pathfinder its goal and waits: no goto ends when no way is found.
    const { bot, legs, lookAround, standAt } = shortOfTheBend();
    lookAround();
    const look = bot.look;
    bot.look = async (...args) => { await look(...args); lookAround(); };
    const goal = near(12, 1, 0, 0);
    standAt(6.5, 1, 0.5);
    bot.entity.yaw = Math.PI;
    bot.entity.pitch = 0;
    lookAround();
    const lookedAt = (x, y, z) => { const block = legs.believed(x, y, z); return !block.unseen && !block.inferred; };
    assert.ok(!lookedAt(8, 0, 0), 'the floor two cells round the bend has not been looked at');
    bot.pathfinder.setGoal(goal);
    try {
        assert.equal(movesFrom(bot.pathfinder.movements, 7, 1, 0)['8,1,0'], undefined, 'the step onto it is refused');
        const looks = bot.looks, plans = legs.replans;
        bot.emit('path_update', { status: 'noPath', path: [], cost: 0 });
        await waitUntil(() => legs.replans > plans, 500);
        assert.equal(bot.pathfinder.goal, goal, 'the walk goes on');
        assert.equal(legs.replans, plans + 1, 'it is planned again');
        assert.equal(bot.looks, looks + 1, 'after a look');
        assert.ok(lookedAt(8, 0, 0), 'at the floor round the bend');
        assert.ok(movesFrom(new pf.Movements(bot), 7, 1, 0)['8,1,0'], 'and the step onto it is planned');
        // With nothing left it could look at, the bot stands as it is.
        bot.emit('path_update', { status: 'noPath', path: [], cost: 0 });
        await new Promise(resolve => setTimeout(resolve, 50));
        assert.equal(bot.looks, looks + 1, 'no second look');
        assert.equal(legs.replans, plans + 1, 'and no second plan');
    } finally {
        bot.pathfinder.setGoal(null);
        legs.stop();
    }
});


test('a walk the pathfinder is sent on directly begins with the same look at the ground ahead', async () => {
    // A skill that walks by the pathfinder's own goto, as picking up an item does, not through travel.
    const { bot, legs, lookAround } = setup(() => {}, { position: [0.5, 1, 0.5], yaw: -Math.PI / 2, rules: { fov_degrees: 70 } });
    bot.entity.pitch = 0;
    lookAround();
    assert.equal(legs.believed(1, 0, 0).unseen, true, 'the ground a step ahead is out of view');
    const sent = [];
    const walk = bot.pathfinder.goto(near(12, 1, 0, 0)).then(() => sent.push('done'), () => sent.push('ended'));
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.ok(bot.entity.pitch < -0.3, 'it looked down before the walk planned');
    bot.pathfinder.setGoal(null);
    await Promise.race([walk, new Promise(resolve => setTimeout(resolve, 200))]);
    // With its fair legs taken off, a walk begins as the pathfinder's own does.
    legs.stop();
    bot.entity.pitch = 0;
    const plain = bot.pathfinder.goto(near(12, 1, 0, 0)).catch(() => {});
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(bot.entity.pitch, 0, 'no look without fair legs');
    bot.pathfinder.setGoal(null);
    await Promise.race([plain, new Promise(resolve => setTimeout(resolve, 200))]);
});

test('a trip that looked ahead for its goal is not made to look again when it sends the pathfinder there', async () => {
    // Travel looks ahead before it plans, then walks by the pathfinder's goto with the same goal.
    const rig = () => {
        const { bot, legs, lookAround } = setup(() => {}, { position: [0.5, 1, 0.5], yaw: -Math.PI / 2, rules: { fov_degrees: 70 } });
        bot.entity.pitch = 0;
        lookAround();
        // Sends the pathfinder to a goal, and resolves to where the bot's eyes are as the walk begins.
        const walkTo = async to => {
            bot.entity.pitch = 0;
            const walk = bot.pathfinder.goto(to).catch(() => {});
            await new Promise(resolve => setTimeout(resolve, 20));
            const pitch = bot.entity.pitch;
            bot.pathfinder.setGoal(null);
            await Promise.race([walk, new Promise(resolve => setTimeout(resolve, 200))]);
            return pitch;
        };
        return { legs, walkTo };
    };
    const goal = near(12, 1, 0, 0);
    const trip = rig();
    assert.equal(await trip.legs.lookAhead(goal), true, 'the trip looks down before it plans');
    assert.equal(await trip.walkTo(goal), 0, 'the walk to that goal begins without another look');
    // The look serves the one walk it was made for: the next walk looks for itself, to that goal or another.
    assert.ok(await trip.walkTo(goal) < -0.3, 'a second walk to the goal looks');
    const other = rig();
    assert.equal(await other.legs.lookAhead(goal), true);
    assert.ok(await other.walkTo(near(12, 1, 0, 0)) < -0.3, 'a walk to another goal looks');
});

test('a bot looks down before it sets off when the ground at its feet is only taken for ground', async () => {
    // From behind a stone wall, the floor past it is taken for stone behind the wall's face, and kept so until it
    // is seen. Carried past the wall, eyes on the horizon, the bot has that guess under every first step.
    const { bot, legs, lookAround, standAt } = setup(world => world.fill('stone', [-4, 1, -3], [-3, 3, 3]),
        { position: [-10.5, 1, 0.5], yaw: -Math.PI / 2, rules: { fov_degrees: 70 } });
    bot.entity.pitch = 0;
    lookAround();
    for (let x = -4; x <= 3; x++) for (let z = -2; z <= 2; z++) legs.believed(x, 0, z); // as a route search asks
    standAt(0.5, 1, 0.5);
    bot.entity.yaw = -Math.PI / 2; bot.entity.pitch = 0;
    lookAround();
    for (const z of [-1, 0, 1]) {
        const ground = legs.believed(1, 0, z);
        assert.ok(!ground.unseen && ground.inferred, `the ground of a first step is taken for ground, not seen (z ${z})`);
    }
    const movements = new pf.Movements(bot);
    movements.canDig = false;
    assert.equal(planRoute(bot, movements, near(12, 1, 0, 0)).status, 'noPath', 'no first step is on ground looked at');
    // It looks down toward the goal, and can then go.
    assert.equal(await legs.lookAhead(near(12, 1, 0, 0)), true);
    assert.ok(bot.entity.pitch < -0.3, 'it looked down');
    lookAround();
    assert.ok(!legs.believed(1, 0, 0).inferred, 'and has now seen the ground a step ahead');
    assert.equal(planRoute(bot, movements, near(12, 1, 0, 0)).status, 'success');
});

test('round the corner of a U-shaped corridor, the bot looks down the next arm before it plans, and walks it', async () => {
    // Two arms of a stone corridor, z 0 and z 2, joined at the east end, a dirt wall between them. Walked east
    // along the first arm, the bot took the second, behind the wall's face, for more earth. At the corner, its
    // eyes still on the first arm, the cheapest way back west to the far end of the second arm went back along
    // the first and dug through the wall.
    const L = 16;
    const { bot, legs, lookAround, standAt } = setup(world => {
        world.fill('stone', [-3, 0, -3], [L + 3, 3, 5]);
        world.fill('air', [0, 1, 0], [L, 2, 0]);
        world.fill('air', [0, 1, 2], [L, 2, 2]);
        world.fill('air', [L, 1, 1], [L, 2, 1]);
        world.fill('dirt', [0, 1, 1], [L - 1, 2, 1]);
    }, { position: [0.5, 1, 0.5], yaw: -Math.PI / 2, rules: { fov_degrees: 70 } });
    bot.entity.pitch = 0;
    for (let x = 0; x <= L - 2; x += 2) {
        standAt(x + 0.5, 1, 0.5); bot.entity.yaw = -Math.PI / 2; bot.entity.pitch = 0;
        lookAround();
        for (let cx = 0; cx <= L; cx++) for (let cz = 0; cz <= 2; cz++) for (const cy of [1, 2]) legs.believed(cx, cy, cz);
    }
    standAt(L + 0.5, 1, 2.5);
    bot.entity.yaw = Math.PI; bot.entity.pitch = -0.9; // facing south and down, the way it came round the corner
    lookAround();
    assert.ok(legs.believed(L - 3, 1, 2).inferred, 'the second arm is taken for the earth behind the wall');
    const goal = near(0, 1, 2, 0);
    // It looks west along the second arm, and sees it is open.
    assert.equal(await legs.lookAhead(goal), true);
    assert.ok(Math.abs(bot.entity.yaw - Math.PI / 2) < 0.2, `it looked west (yaw ${bot.entity.yaw})`);
    lookAround();
    assert.ok(!legs.believed(L - 3, 1, 2).inferred, 'and has seen the arm is open');
    const route = planRoute(bot, new pf.Movements(bot), goal);
    assert.equal(route.status, 'success');
    assert.ok(route.path.every(step => !step.toBreak?.length), 'a route along the arm, digging nothing');
    // From the same spot, it doesn't look that way again before the next walk.
    bot.entity.yaw = Math.PI;
    assert.equal(await legs.lookAhead(goal), false);
});

test('at the corner of a U-shaped corridor, the bot looks down the short way across before it plans, and walks it', async () => {
    // The same corridor, and the bot at the east end of the first arm, its eyes still along that arm. The far
    // arm is two steps south. The first of them is on ground it has seen; the ground of the second, round the
    // end of the wall, it has not looked at, and a step that near needs ground looked at.
    const L = 16;
    const { bot, legs, lookAround, standAt } = setup(world => {
        world.fill('stone', [-3, 0, -3], [L + 3, 3, 5]);
        world.fill('air', [0, 1, 0], [L, 2, 0]);
        world.fill('air', [0, 1, 2], [L, 2, 2]);
        world.fill('air', [L, 1, 1], [L, 2, 1]);
        world.fill('dirt', [0, 1, 1], [L - 1, 2, 1]);
    }, { position: [0.5, 1, 0.5], yaw: -Math.PI / 2, rules: { fov_degrees: 70 } });
    for (let x = 0; x <= L; x += 2) {
        standAt(x + 0.5, 1, 0.5); bot.entity.yaw = -Math.PI / 2; bot.entity.pitch = -0.44;
        lookAround();
        for (let cx = 0; cx <= L; cx++) for (let cz = 0; cz <= 2; cz++) for (const cy of [0, 1, 2]) legs.believed(cx, cy, cz);
    }
    const lookedAt = cell => !cell.unseen && !cell.inferred;
    assert.ok(lookedAt(legs.believed(L, 0, 1)), 'the ground of the first step south is seen');
    assert.ok(!lookedAt(legs.believed(L, 0, 2)), 'the ground of the second is not');
    const goal = near(L, 1, 2, 0);
    const walking = new pf.Movements(bot);
    walking.canDig = false;
    assert.equal(planRoute(bot, walking, goal).status, 'noPath', 'no way there on ground looked at');
    // It looks down that way, and the two steps are there to take.
    const looks = [], look = bot.look.bind(bot);
    bot.look = async (yaw, pitch, ...rest) => { await look(yaw, pitch, ...rest); looks.push({ yaw, pitch }); };
    assert.equal(await legs.lookAhead(goal), true);
    assert.ok(Math.abs(Math.abs(looks[0].yaw) - Math.PI) < 0.2, `it looked south (${JSON.stringify(looks)})`);
    assert.ok(looks[0].pitch < -0.3, `and down (${JSON.stringify(looks)})`);
    assert.ok(lookedAt(legs.believed(L, 0, 2)), 'and has seen the ground of the second step');
    const route = planRoute(bot, walking, goal);
    assert.equal(route.status, 'success');
    assert.equal(route.path.length, 2, 'two steps across');
    // From the same spot, it doesn't look that way again before the next walk.
    bot.entity.yaw = -Math.PI / 2; bot.entity.pitch = -0.44;
    assert.equal(await legs.lookAhead(goal), false);
});

test('under the ice of a pond, the bot looks round before it plans; in open water it does not', async () => {
    // A pond in a stone basin, the bot in it just under the surface, its eyes east toward the goal past the basin.
    // Under ice, the water behind it was never seen, and was open ground with air over it to the planner: the
    // route swam back there, planned again as each patch of the roof came into view, and the bot ran out of air.
    const pond = (roof, fov = 70) => {
        const scene = setup(w => {
            w.fill('stone', [-5, 1, -5], [5, 6, 5]);
            w.fill('water', [-4, 2, -4], [4, 5, 4]);
            w.fill(roof, [-4, 6, -4], [4, 6, 4]);
        }, { position: [0.5, 4, 0.5], yaw: -Math.PI / 2, rules: { fov_degrees: fov } });
        const { bot, lookAround } = scene;
        bot.entity.pitch = 0;
        // The recorder looks a few times a second in the game; here, after every turn of the head.
        const look = bot.look.bind(bot);
        bot.look = async (...args) => { await look(...args); lookAround(); };
        lookAround();
        return scene;
    };
    const goal = near(12, 7, 0, 0);

    const frozen = pond('ice');
    assert.ok(frozen.legs.believed(-3, 4, 0).unseen, 'under ice, the water behind it is unseen');
    assert.equal(await frozen.legs.lookAhead(goal), true);
    for (const [x, y, z] of [[-3, 4, 0], [0, 5, -3], [0, 5, 3]]) {
        assert.equal(frozen.legs.believed(x, y, z).name, 'water', `it has looked round, and seen the water at ${x},${y},${z}`);
    }
    assert.equal(frozen.legs.believed(-3, 6, 0).name, 'ice', 'and the ice over it');
    // From the same spot, it doesn't look round again before the next walk.
    frozen.bot.entity.yaw = -Math.PI / 2;
    const yaw = frozen.bot.entity.yaw;
    await frozen.legs.lookAhead(goal);
    assert.equal(frozen.bot.entity.yaw, yaw, 'no second look round');

    // In open water the surface is in sight ahead, and it sets off as it is.
    const open = pond('air');
    await open.legs.lookAhead(goal);
    assert.ok(open.legs.believed(-3, 4, 0).unseen, 'in open water, no look round');

    // Seeing all around, turning shows it nothing new, and under the ice it would only cost breath.
    const allRound = pond('ice', 360);
    let turns = 0;
    const look = allRound.bot.look;
    allRound.bot.look = async (...args) => { turns++; return look(...args); };
    await allRound.legs.lookAhead(goal);
    assert.equal(turns, 0, 'seeing all around, it does not turn to look round');
});

test('sent to a goal high above it, the bot looks up toward it before it plans, and climbs an open stair without digging', async () => {
    // A staircase three blocks high cut up through stone, the bot at its foot facing up it through a player's
    // screen, and the goal at its top. Looking level, the room over the steps is above the top of the screen, and
    // a cell out of view under rock the bot sees is taken for more of that rock: a jump up a step then has its
    // headroom to dig, and digging the riser ahead away comes out cheaper than climbing the steps as they are.
    const H = 10;
    // No daylight reaches into the rock: the bot is underground, and what it hasn't seen there is rock to it.
    const noSky = { ...javaEdition, lightAt: () => ({ block: 0, sky: 0 }) };
    const stair = (fov = 70) => {
        const scene = setup(w => {
            w.fill('stone', [-3, 1, -3], [14, 16, 3]);
            w.fill('air', [-2, 1, 0], [0, 3, 0]);
            for (let i = 1; i <= H; i++) w.fill('air', [i, i + 1, 0], [i, i + 3, 0]);
        }, { position: [0.5, 1, 0.5], yaw: -Math.PI / 2, rules: { fov_degrees: fov }, edition: noSky });
        const { bot, lookAround } = scene;
        bot.entity.pitch = 0;
        const kit = [['iron_pickaxe', 1], ['cobblestone', 16]].map(([name, count]) => ({ type: bot.registry.itemsByName[name].id, name, count }));
        bot.inventory.items = () => kit;
        // The recorder looks a few times a second in the game; here, after every turn of the head.
        const look = bot.look.bind(bot);
        scene.looks = [];
        bot.look = async (yaw, pitch, ...rest) => { scene.looks.push(pitch); await look(yaw, pitch, ...rest); lookAround(); };
        lookAround();
        return scene;
    };
    const goal = near(H, H + 1, 0, 0);
    const digsOf = scene => {
        scene.legs.planning = true;
        try {
            const route = planRoute(scene.bot, new pf.Movements(scene.bot), goal, { timeoutMs: 10000 });
            return { status: route.status, digs: route.path.flatMap(step => step.toBreak.map(b => `${b.x},${b.y},${b.z}`)), cells: route.cells };
        } finally { scene.legs.planning = false; }
    };

    const narrow = stair();
    const guessed = cell => cell.unseen === true || cell.inferred === true;
    assert.ok(guessed(narrow.legs.believed(1, 4, 0)), 'looking level from the foot, the room over the first step is not seen');
    assert.equal(await narrow.legs.lookAhead(goal), true);
    assert.ok(narrow.looks.some(pitch => pitch > 0.5), `it looked up toward the goal: ${narrow.looks.join(' ')}`);
    for (const i of [1, 4, 8]) assert.ok(!guessed(narrow.legs.believed(i, i + 3, 0)), `and saw the room over step ${i}`);
    const climb = digsOf(narrow);
    assert.equal(climb.status, 'success', climb.cells.join(' '));
    assert.deepEqual(climb.digs, [], `the stair is climbed as it is: ${climb.cells.join(' ')}`);
    // From the same spot, it doesn't look up again before the next walk.
    const before = narrow.looks.length;
    await narrow.legs.lookAhead(goal);
    assert.equal(narrow.looks.slice(before).filter(pitch => pitch > 0.5).length, 0, 'no second look up');

    // A goal ahead and a little higher is on a level screen already.
    const level = stair();
    await level.legs.lookAhead(near(12, 4, 0, 0));
    assert.equal(level.looks.filter(pitch => pitch > 0.5).length, 0, 'no look up toward a goal the screen shows');

    // Seeing all around, the look shows it nothing new.
    const allRound = stair(360);
    await allRound.legs.lookAhead(goal);
    assert.equal(allRound.looks.filter(pitch => pitch > 0.5).length, 0, 'seeing all around, it does not look up');
});

test('a block the route would dig on a guess, where the bot could see, is glanced at first; open, the route is planned again', async () => {
    // The same staircase, the bot at its foot looking level through a player's screen: the route digs the room
    // over the steps, which it takes for rock and has never looked at. Nothing it knows of stands between its
    // eye and the first of those cells, so it glances at it before it gets there, sees the stair is open, and
    // plans again. Behind a rock face it has looked at there is nothing to glance at, and it digs.
    const noSky = { ...javaEdition, lightAt: () => ({ block: 0, sky: 0 }) };
    const scene = (build, position) => {
        const made = setup(build, { position, yaw: -Math.PI / 2, rules: { fov_degrees: 70 }, edition: noSky });
        const { bot, lookAround } = made;
        bot.entity.pitch = 0;
        const kit = [['iron_pickaxe', 1], ['cobblestone', 16]].map(([name, count]) => ({ type: bot.registry.itemsByName[name].id, name, count }));
        bot.inventory.items = () => kit;
        const look = bot.look.bind(bot);
        made.looks = [];
        bot.look = async (yaw, pitch, ...rest) => { made.looks.push(pitch); await look(yaw, pitch, ...rest); lookAround(); };
        lookAround();
        return made;
    };
    const stairs = w => {
        w.fill('stone', [-3, 1, -3], [14, 16, 3]);
        w.fill('air', [-2, 1, 0], [0, 3, 0]);
        for (let i = 1; i <= 10; i++) w.fill('air', [i, i + 1, 0], [i, i + 3, 0]);
    };
    const goal = near(10, 11, 0, 0);
    const plan = made => {
        made.legs.planning = true;
        try { return planRoute(made.bot, new pf.Movements(made.bot), goal, { timeoutMs: 10000 }); } finally { made.legs.planning = false; }
    };

    const open = scene(stairs, [0.5, 1, 0.5]);
    const route = plan(open);
    const guessed = route.path.flatMap(step => step.toBreak).filter(b => open.legs.believed(b.x, b.y, b.z).inferred);
    assert.ok(guessed.length > 0, `the route digs room it only guesses is rock: ${route.cells.join(' ')}`);
    open.bot.pathfinder.setGoal(goal);
    open.bot.emit('path_update', route);
    open.now.advance(1000);
    assert.equal(open.legs.check(), false, 'the route stands while it glances');
    assert.ok(open.looks.some(pitch => pitch > 0.3), `it glanced up at the room over the steps: ${open.looks.join(' ')}`);
    await new Promise(resolve => setImmediate(resolve));
    open.now.advance(600);
    assert.equal(open.legs.check(), true, 'what it took for rock is open: plan again');
    assert.equal(open.legs.replanWhy.guessOpen, 1);
    const again = plan(open);
    assert.deepEqual(again.path.slice(0, 3).flatMap(step => step.toBreak), [], `the next route climbs the steps it has seen: ${again.cells.join(' ')}`);

    // A tunnel that ends in a rock face the bot has looked at: what is behind the face is out of sight.
    const shut = scene(w => {
        w.fill('stone', [-3, 1, -3], [14, 16, 3]);
        w.fill('air', [-2, 1, 0], [0, 2, 0]);
    }, [0.5, 1, 0.5]);
    const through = planRoute(shut.bot, new pf.Movements(shut.bot), near(6, 1, 0, 0), { timeoutMs: 10000 });
    assert.ok(through.path.some(step => step.toBreak.length), `the way on is dug: ${through.cells.join(' ')}`);
    shut.bot.pathfinder.setGoal(near(6, 1, 0, 0));
    shut.bot.emit('path_update', through);
    shut.now.advance(1000);
    const before = shut.looks.length;
    shut.legs.check();
    shut.now.advance(600);
    assert.equal(shut.legs.check(), false, 'the route stands');
    assert.equal(shut.looks.length, before, 'and it glanced at nothing: the rock behind the face is out of sight');
});

test('the ice right over a swimmer\'s head, never seen, is taken for more of the sheet it sees round it', async () => {
    // A frozen pond in a stone basin, the bot two blocks under the ice. Looking round, it sees the ice on every
    // side and not the piece over its own head.
    const { bot, legs, lookAround } = setup(w => {
        w.fill('stone', [-5, 1, -5], [5, 6, 5]);
        w.fill('water', [-4, 2, -4], [4, 5, 4]);
        w.fill('ice', [-4, 6, -4], [4, 6, 4]);
    }, { position: [0.5, 3, 0.5], yaw: -Math.PI / 2, rules: { fov_degrees: 70 } });
    bot.entity.pitch = 0;
    const look = bot.look.bind(bot);
    bot.look = async (...args) => { await look(...args); lookAround(); };
    lookAround();
    await legs.lookAhead(near(12, 7, 0, 0));
    assert.equal(legs.believed(-2, 6, 0).name, 'ice', 'it sees the ice a little way off');
    assert.ok(!legs.believed(-2, 6, 0).inferred);
    const overhead = legs.believed(0, 6, 0);
    assert.equal(overhead.name, 'ice', 'the piece over its head is ice too');
    assert.equal(overhead.inferred, true, 'taken for ice, not seen');
    assert.equal(overhead.boundingBox, 'block');
    // A way up from here breaks the ice: no route swims up through that cell as through a hole.
    const movements = new pf.Movements(bot);
    const up = planRoute(bot, movements, near(0, 7, 0, 0));
    assert.equal(up.status, 'success');
    assert.ok(up.path.some(step => step.toBreak.some(b => b.y === 6)), 'the route up breaks a block of the ice');
    // The basin's rim is level with the ice and beside it, with the basin's wall under it, not water: none of
    // it is taken for ice.
    for (let z = -4; z <= 4; z++) {
        for (const x of [-5, 5]) assert.notEqual(legs.believed(x, 6, z).name, 'ice', `the rim at ${x},6,${z}`);
    }
});

test('under a rim it could not see the foot of, no step lands on that unseen ground, level or down, near or far', () => {
    // A frozen basin of built stone (nothing is guessed behind a build), its rim level with the ice, and the bot on
    // the ice by the east rim. Outside the rim the wall goes down out of sight, and the cells there, never seen, are
    // open ground to a route: floor as well as air. Off the rim next to the bot a step down onto them is refused, so
    // the bot looks over, can't see the foot of the wall past the rim, and takes that stretch of rim for a drop
    // whose foot it hasn't seen, for a while. A route that went off the rim just past that stretch and then walked
    // along under it, level, at the height of the unseen ground, was refused again when the bot came near, and the
    // next went off past the other end: a bot climbing out of a frozen pond paced its ice for the rest of its trip.
    const { bot, legs, lookAround, standAt, now } = setup(w => {
        w.fill('stone_bricks', [0, 1, -4], [8, 5, 4]);
        w.fill('water', [1, 2, -3], [7, 4, 3]);
        w.fill('ice', [1, 5, -3], [7, 5, 3]);
    }, { position: [7.5, 6, 0.5] });
    lookAround();
    assert.ok(legs.believed(9, 3, 0).unseen, 'the foot of the wall outside the rim is out of sight');
    const movements = bot.pathfinder.movements;
    // The route it was walking: along the rim, then off it, two blocks down onto the unseen ground outside.
    const step = (x, y, z, cost) => ({ x, y, z, hash: `${x},${y},${z}`, cost, remainingBlocks: 0, toBreak: [], toPlace: [] });
    let replans = 0;
    const setMovements = bot.pathfinder.setMovements;
    bot.pathfinder.setMovements = m => { replans++; return setMovements(m); };
    bot.pathfinder.setGoal(near(16, 1, 0, 0));
    bot.emit('path_update', { status: 'success', path: [step(8, 6, 0, 1), step(9, 4, 0, 2), step(10, 4, 0, 3)] });
    assert.equal(legs.check(), true, 'next to the bot, the step off the rim onto ground it has not seen is refused');
    assert.equal(replans, 1);

    // Back across the ice, far from that stretch of rim, the route is planned again.
    standAt(1.5, 6, -2.5);
    lookAround();
    now.advance(1000);
    assert.equal(movesFrom(movements, 8, 6, 0)['9,4,0'], undefined, 'no step down off that stretch of rim');
    // Off the rim just past it, outside the wall, a step along under it is no better: it lands on the same unseen
    // ground.
    assert.equal(movesFrom(movements, 9, 4, 2)['9,4,1'], undefined, 'no step along under it either');
    // Further along, past the stretch held, the unseen ground is still open ground to a route far off.
    assert.ok(movesFrom(movements, 9, 4, 3)['9,4,4'], 'outside it, as before');
});

test('a way down a few steps ahead onto ground not looked at is looked at first, and held when it stays out of sight', async () => {
    // A deck of stone bricks over open air, the bot on it a few blocks back from its east end, looking east. The
    // deck's lip hides what is under its end: those cells are never seen, and never guessed (bricks are no natural
    // ground). A route builds out a block past the end and goes straight down there, through cells never seen,
    // which far ahead is how a route goes downhill over land not yet seen. Building out over the rim of a frozen
    // pond's basin, a bot planned again for each block it placed, each route went down a few blocks past what it
    // had built, never near enough to be refused, and nothing made it look down: it built on into the open air.
    const { world, bot, legs, lookAround, now } = setup(w => w.fill('stone_bricks', [0, 3, -3], [6, 3, 3]),
        { position: [2.5, 4, 0.5], yaw: -Math.PI / 2, rules: { fov_degrees: 70 } });
    bot.entity.pitch = 0;
    const dirt = world.registry.itemsByName.dirt;
    bot.inventory.items = () => [{ type: dirt.id, name: 'dirt', count: 16 }];
    lookAround();
    assert.ok(legs.believed(7, 2, 0).unseen, 'what is under the end of the deck is out of sight');
    const movements = bot.pathfinder.movements;
    const goal = near(12, 1, 0, 0);
    assert.ok(movesFrom(movements, 7, 4, 0)['7,3,0'], 'from a block built past the end, a step straight down there is planned');
    const looks = [];
    const look = bot.look.bind(bot);
    bot.look = async (yaw, pitch) => { looks.push({ yaw, pitch }); await look(yaw, pitch); lookAround(); };
    const node = (x, y, z, extra = {}) => ({ hash: `${x},${y},${z}`, x: x + 0.5, y, z: z + 0.5, cost: 10, toBreak: [], toPlace: [], ...extra });
    const route = { status: 'success', path: [node(6, 4, 0), node(7, 4, 0, { toPlace: [{ x: 7, y: 3, z: 0, dx: 1, dy: 0, dz: 0 }] }), node(7, 3, 0), node(7, 2, 0)] };
    bot.pathfinder.setGoal(goal);
    bot.emit('path_update', route);
    now.advance(1000);
    legs.check();
    // It looks down past the end of the deck, the way it is going down, before it gets there.
    assert.equal(looks.length, 1, 'it looks down the way it is going down');
    assert.ok(looks[0].pitch < -0.3, `down (pitch ${looks[0].pitch.toFixed(2)})`);
    await new Promise(resolve => setImmediate(resolve));
    // The deck's lip hides the foot of the drop from up here: that way down is held, and the next route doesn't
    // take it on faith, from near or far.
    assert.ok(legs.believed(7, 2, 0).unseen, 'still out of sight after the look');
    now.advance(1000);
    bot.emit('path_update', route);
    legs.check();
    assert.equal(movesFrom(movements, 7, 4, 0)['7,3,0'], undefined, 'that way down is no longer planned');
    assert.equal(looks.length, 1, 'and it looked once from where it stands');
});

test('a climb a few steps ahead is looked up before the bot is on it, and its top is planned on as it is', async () => {
    // A ladder up the west face of a tower, and a ledge sticking out of the tower over the top of the ladder, as
    // the branch a vine hangs from sticks out over it. The bot stands at the foot looking level: the top of the
    // ladder and the ledge are over its head, out of view, and a route climbs through where the ledge is.
    const { bot, legs, lookAround, now } = setup(w => {
        w.fill('stone', [5, 1, -1], [7, 8, 1]);
        w.fill('ladder', [4, 1, 0], [4, 5, 0]);
        w.set('stone', 4, 7, 0);
    }, { position: [2.5, 1, 0.5], yaw: -Math.PI / 2, rules: { fov_degrees: 70 } });
    bot.entity.pitch = 0;
    lookAround();
    assert.ok(legs.believed(4, 7, 0).unseen, 'the ledge over the ladder is out of sight from its foot');
    const looks = [];
    const look = bot.look.bind(bot);
    // The walk turns the bot's eyes level again at its next tick: what a look shows must be taken in at once.
    bot.look = async (yaw, pitch) => { looks.push({ yaw, pitch }); await look(yaw, pitch); bot.entity.pitch = 0; };
    const node = (x, y, z) => ({ hash: `${x},${y},${z}`, x: x + 0.5, y, z: z + 0.5, cost: 10, toBreak: [], toPlace: [] });
    const route = { status: 'success', path: [node(3, 1, 0), node(4, 1, 0), node(4, 2, 0), node(4, 3, 0), node(4, 4, 0), node(4, 5, 0), node(4, 6, 0)] };
    bot.pathfinder.setGoal(near(6, 9, 0, 1));
    bot.emit('path_update', route);
    // A look is no plan: the bot looks up in the middle of a step too, where it would not plan again.
    bot.entity.onGround = false;
    legs.check();
    assert.ok(looks.length >= 1, 'it looks up the ladder');
    bot.entity.onGround = true;
    now.advance(1000);
    legs.check();
    assert.ok(looks.every(({ pitch }) => pitch > 0.5), `up (pitch ${looks.map(({ pitch }) => pitch.toFixed(2))})`);
    // One look can take in only part of the way up: it looks again, from the same spot, for a cell still unseen.
    let plannedAgain = false;
    for (let i = 0; i < 4 && !plannedAgain; i++) {
        await new Promise(resolve => setImmediate(resolve));
        now.advance(1000);
        bot.emit('path_update', route);
        plannedAgain = legs.check();
    }
    assert.equal(legs.believed(4, 7, 0).name, 'stone', 'the ledge is seen');
    assert.ok(plannedAgain, 'and the route that climbed through it is planned again');
    assert.equal(legs.believed(4, 7, 0).unseen, undefined);
    const before = looks.length;
    now.advance(1000);
    bot.emit('path_update', { status: 'success', path: route.path.slice(0, 4) });
    legs.check();
    assert.equal(looks.length, before, 'and with the way up seen, it doesn\'t look again');
});

test('the steps that lead off the top of a climb are looked up with it', async () => {
    // Vines up a trunk into its crown: the way off the top of the vines is through leaves the bot has never seen.
    const { bot, legs, lookAround, now } = setup(w => {
        w.fill('oak_log', [5, 1, 0], [5, 5, 0]);
        w.fill('vine', [4, 1, 0], [4, 4, 0]);
        w.fill('oak_leaves', [3, 5, 1], [5, 6, 2]);
    }, { position: [2.5, 1, 0.5], yaw: -Math.PI / 2, rules: { fov_degrees: 70 } });
    bot.entity.pitch = 0;
    lookAround();
    assert.ok(legs.believed(4, 5, 1).unseen, 'the crown is over the bot\'s head, out of sight');
    const look = bot.look.bind(bot);
    bot.look = async (yaw, pitch) => { await look(yaw, pitch); bot.entity.pitch = 0; };
    const node = (x, y, z) => ({ hash: `${x},${y},${z}`, x: x + 0.5, y, z: z + 0.5, cost: 10, toBreak: [], toPlace: [] });
    const route = { status: 'success', path: [node(3, 1, 0), node(4, 1, 0), node(4, 2, 0), node(4, 3, 0), node(4, 4, 0), node(4, 5, 0), node(4, 5, 1), node(4, 5, 2)] };
    bot.pathfinder.setGoal(near(4, 5, 8, 1));
    bot.emit('path_update', route);
    // In the middle of a step, where nothing else looks at the way ahead: the looks up are all that tell.
    bot.entity.onGround = false;
    for (let i = 0; i < 6; i++) {
        now.advance(1000);
        legs.check();
        await new Promise(resolve => setImmediate(resolve));
        bot.emit('path_update', route);
    }
    assert.equal(legs.believed(4, 5, 1).name, 'oak_leaves', 'the first step off the top is seen for what it is');
    assert.equal(legs.believed(4, 5, 2).name, 'oak_leaves', 'and the one after it');
});

test('the cell over the top of a vine is a landing: a climb that comes out there is not planned again', () => {
    const { bot, legs, lookAround, now } = setup(w => {
        w.fill('stone', [5, 1, -1], [7, 3, 1]);
        w.fill('vine', [4, 1, 0], [4, 3, 0]);
    }, { position: [4.5, 1, 0.5] });
    lookAround();
    const node = (x, y, z) => ({ hash: `${x},${y},${z}`, x: x + 0.5, y, z: z + 0.5, cost: 10, toBreak: [], toPlace: [] });
    bot.pathfinder.setGoal(near(7, 4, 0, 0));
    // The bot is at the foot again, the climb behind it on the route: the step under way is to the cell over the top.
    bot.emit('path_update', { status: 'success', path: [node(4, 4, 0), node(5, 4, 0), node(6, 4, 0)] });
    now.advance(1000);
    assert.equal(legs.check(), false, 'nothing is under that cell but the vine, and that holds the bot up');
    // Over nothing at all, the same step is one onto ground that isn't there.
    bot.emit('path_update', { status: 'success', path: [node(3, 4, 0), node(4, 4, 0)] });
    now.advance(1000);
    assert.equal(legs.check(), true);
});

test('a bot at the edge of a ledge looks down at the ground under the drops beside it before it sets off', async () => {
    // A short walled path out to the edge of a ledge, its walls going on down into a pit two blocks deep past
    // it, and the goal across the pit's floor: the only way on is the drop straight ahead. The bot came up the path looking ahead and a little down, and saw the air over the pit from
    // back there, but not the pit's floor near the edge, which the lip hid; at the edge its eyes are level. The
    // drop rules need that floor seen before a step drops onto it.
    const ledge = w => {
        w.fill('air', [1, 0, -64], [64, 0, 64]);
        w.fill('stone', [1, -2, -64], [64, -2, 64]);
        w.fill('stone', [-4, -1, -1], [1, 2, -1]);
        w.fill('stone', [-4, -1, 1], [1, 2, 1]);
        w.fill('stone', [-4, 1, 0], [-4, 2, 0]);
    };
    const { bot, legs, lookAround, standAt } = setup(ledge,
        { position: [-1.5, 1, 0.5], yaw: -Math.PI / 2, rules: { fov_degrees: 70 } });
    bot.entity.pitch = -0.6;
    lookAround();
    legs.believed(1, 0, 0); // the routes it planned walking up read the cell, and the air there is kept
    standAt(0.5, 1, 0.5);
    bot.entity.pitch = 0;
    lookAround();
    assert.ok(!legs.believed(1, 0, 0).unseen, 'the air beside its feet is seen');
    assert.equal(legs.believed(1, -2, 0).unseen, true, 'the floor under it is not');
    const movements = new pf.Movements(bot);
    movements.canDig = false;
    const goal = near(12, -1, 0, 0);
    assert.equal(planRoute(bot, movements, goal).status, 'noPath', 'every way on is a drop onto unseen ground');

    // Before the walk plans, it looks down into the pit, toward the goal first, and then the drops have seen
    // ground to land on.
    let looks = 0, steepest = 0;
    while (legs.believed(1, -2, 0).unseen && looks < 4 && await legs.lookAhead(goal)) {
        looks++;
        steepest = Math.min(steepest, bot.entity.pitch);
        lookAround();
    }
    assert.ok(!legs.believed(1, -2, 0).unseen, 'and now it has seen the floor of the pit');
    assert.ok(looks <= 2 && steepest < -0.9, `it looked steeply down, at once (${looks} looks, pitch ${steepest.toFixed(2)})`);
    assert.equal(planRoute(bot, movements, goal).status, 'success');

    // It looks down each column once from where it stands: with the ones beside it seen too, it has done.
    looks = 0;
    while (await legs.lookAhead(goal)) { lookAround(); if (++looks > 8) break; }
    assert.ok(looks <= 8, 'it stops looking');
});

test('a step the bot got stuck on, or could not place or dig for, three times is left out of its routes for a while', () => {
    // The pathfinder gives a step 3.5 s and plans again; a running jump its walking works out it would miss is
    // planned first every time, and the bot stood at one for a whole trip.
    const { bot, legs, now } = setup();
    const stone = { name: 'stone', physical: true };
    const movements = { maxDropDown: 4, getBlock: () => stone };
    const move = (x, y, z) => ({ x, y, z, toBreak: [], toPlace: [] });
    const node = { x: 0, y: 1, z: 0 };
    const kept = () => legs.withoutBlindDrops(movements, node, [move(4, 0, 0), move(1, 1, 0)]).map(m => `${m.x},${m.y},${m.z}`);
    const fail = (hash, reason) => {
        const [x, y, z] = hash.split(',').map(Number);
        bot.emit('path_update', { status: 'success', path: [{ hash, x: x + 0.5, y, z: z + 0.5 }] });
        bot.emit('path_reset', reason);
    };
    assert.deepEqual(kept(), ['4,0,0', '1,1,0'], 'the jump down and the plain step are both planned');
    fail('4,0,0', 'stuck');
    fail('4,0,0', 'stuck');
    assert.deepEqual(kept(), ['4,0,0', '1,1,0'], 'a miss or two may be bad luck: it is tried again');
    fail('4,0,0', 'stuck');
    assert.deepEqual(kept(), ['1,1,0'], 'stuck three times on the jump, the bot plans another way');
    now.advance(121000);
    assert.deepEqual(kept(), ['4,0,0', '1,1,0'], 'after a while it may try the jump again');
    fail('4,0,0', 'goal_updated');
    fail('4,0,0', 'goal_updated');
    fail('4,0,0', 'goal_updated');
    assert.deepEqual(kept(), ['4,0,0', '1,1,0'], 'a route started over for another reason leaves its steps alone');
    for (const reason of ['place_error', 'dig_error', 'place_error']) fail('1,1,0', reason);
    assert.deepEqual(kept(), ['4,0,0'], 'a step whose block would not place or dig is left out too');
});

test('a step the bot got stuck on from a low block is left out too: its route began in the cell over that block', () => {
    const { bot, legs } = setup(w => w.set('ice_crystal', 0, 1, 0, { facing: 'up' }), { position: [0.5, 1.4375, 0.5] });
    const movements = { maxDropDown: 4, getBlock: () => ({ name: 'stone', physical: true }) };
    const kept = () => legs.withoutBlindDrops(movements, { x: 0, y: 2, z: 0 }, [{ x: 1, y: 2, z: 0, toBreak: [], toPlace: [] }]).length;
    const fail = () => {
        bot.emit('path_update', { status: 'success', path: [{ hash: '1,2,0', x: 1.5, y: 2, z: 0.5 }] });
        bot.emit('path_reset', 'stuck');
    };
    fail(); fail();
    assert.equal(kept(), 1);
    fail();
    assert.equal(kept(), 0, 'stuck three times, the bot plans another way');
});

test('a step of a climb the bot slid back down from three times is left out, though the bot is at the foot of it by then', () => {
    // Up three cells of vines, and the bot gives the second one up as stuck after sliding back to the ground:
    // the step that failed is from the first cell of the climb to the second, not from where the bot stands.
    const { bot, legs } = setup();
    const stone = { name: 'stone', physical: true };
    const movements = { maxDropDown: 4, getBlock: () => stone };
    const move = (x, y, z) => ({ x, y, z, toBreak: [], toPlace: [] });
    const kept = node => legs.withoutBlindDrops(movements, node, [move(node.x, node.y + 1, node.z)]).length;
    const climbAndSlide = () => {
        const path = ['0,2,0', '0,3,0', '0,4,0'].map(hash => ({ hash, x: 0.5, y: Number(hash.split(',')[1]), z: 0.5 }));
        bot.emit('path_update', { status: 'success', path });
        path.shift(); // the pathfinder drops the step the bot reached
        bot.emit('path_reset', 'stuck'); // and the bot, at (0, 1, 0), is stuck on the next
    };
    for (let i = 0; i < 3; i++) climbAndSlide();
    assert.equal(kept({ x: 0, y: 2, z: 0 }), 0, 'the step up from the first cell of the climb is planned no more');
    assert.equal(kept({ x: 0, y: 1, z: 0 }), 1, 'the step onto the climb, which never failed, still is');
    assert.equal(kept({ x: 0, y: 3, z: 0 }), 1, 'and so is the one above it');
});

test('ground only guessed at from ground seen above it is not looked-at ground: no step, jump or drop onto it near the bot', () => {
    // The ground rule takes a cell never seen, under natural ground the bot saw, for more of that ground. Good for
    // planning far ahead, but the top of an overhang hides the drop under it: a bot walked off a ledge onto rock
    // it had only guessed at, and fell thirty blocks.
    const { legs } = setup();
    const stone = { name: 'stone', physical: true }, guessed = { name: 'stone', physical: true, inferred: true };
    const move = (x, y, z) => ({ x, y, z, toBreak: [], toPlace: [] });
    const node = { x: 0, y: 1, z: 0 }; // where the bot stands (0.5, 1, 0.5)
    const movements = ground => ({ maxDropDown: 4, getBlock: (pos, dx, dy) => (dy === -1 && pos.x >= 1 ? ground : stone) });
    const kept = (ground, moves) => legs.withoutBlindDrops(movements(ground), node, moves).map(m => `${m.x},${m.y},${m.z}`);
    assert.deepEqual(kept(stone, [move(1, 1, 0), move(1, 0, 0)]), ['1,1,0', '1,0,0'], 'onto ground it has looked at');
    assert.deepEqual(kept(guessed, [move(1, 1, 0), move(1, 0, 0)]), [], 'not onto ground it only guessed at');
    const far = { x: 8, y: 1, z: 0 };
    assert.deepEqual(legs.withoutBlindDrops(movements(guessed), far, [move(9, 1, 0)]).map(m => m.x), [9], 'far ahead, the guess still plans');
});

test('a step that places needs something solid to place against: not air under the bot, nor snow anywhere', () => {
    // The game puts a block on the face clicked, unless the block clicked is one a placed block replaces (a thin
    // snow layer, grass), when it goes into that block's cell; and nothing can be placed against air. Routes
    // built pillars against the snow under the bot, and, planned from mid-jump, against the air under it: the
    // server refused them, and the same step was planned again and again.
    const tower = (x, y, z) => `${x},${y + 1},${z}`;
    {
        // Standing on stone, the bot can build a pillar under itself.
        const { bot, lookAround } = setup();
        lookAround();
        assert.ok(movesFrom(new pf.Movements(bot), 0, 1, 0, 8)[tower(0, 1, 0)], 'a pillar from the ground');
    }
    {
        // In mid-jump over air (it is planning from where it is), there is nothing yet to put the block against.
        const { bot, lookAround } = setup(() => {}, { position: [0.5, 2.3, 0.5] });
        lookAround();
        assert.equal(movesFrom(new pf.Movements(bot), 0, 2, 0, 8)[tower(0, 2, 0)], undefined, 'not from the air');
    }
    {
        // Further along a route, a pillar's next block goes on the one the step before placed: that cell is
        // empty now, and is let be. Against snow it is never let be.
        const { bot, lookAround } = setup(world => world.fill('snow', [4, 1, 0], [4, 1, 0]));
        lookAround();
        const movements = new pf.Movements(bot);
        assert.ok(movesFrom(movements, 0, 3, 0, 8)[tower(0, 3, 0)], 'on a block an earlier step placed');
        assert.equal(movesFrom(movements, 4, 2, 0, 8)[tower(4, 2, 0)], undefined, 'not against the snow');
    }
});

test('a block that falls when dug under is not dug under: red sand too, which the pathfinder alone misses', () => {
    const { bot, lookAround } = setup(world => {
        world.fill('dirt', [3, 1, 0], [3, 1, 0]); world.fill('red_sand', [3, 2, 0], [3, 2, 0]);
        world.fill('dirt', [3, 1, 2], [3, 1, 2]); world.fill('stone', [3, 2, 2], [3, 2, 2]);
    });
    lookAround();
    const movements = new pf.Movements(bot);
    assert.equal(movements.safeToBreak(movements.getBlock({ x: 3, y: 1, z: 0 }, 0, 0, 0)), false, 'red sand would drop into the hole');
    assert.equal(movements.safeToBreak(movements.getBlock({ x: 3, y: 1, z: 2 }, 0, 0, 0)), true, 'stone stays where it is');
});

test('gravel over a block is dug under at a price, and a bot buried in gravel digs its way out', () => {
    // A deposit of gravel in the rock, three blocks across, and the bot inside it, gravel at its feet and its
    // head. Every block round it has gravel over it, so the pathfinder's own rule digs none of them.
    const deposit = w => {
        w.fill('stone', [-3, 1, -3], [3, 6, 3]);
        w.fill('gravel', [-1, 2, -1], [1, 6, 1]);
        w.fill('gravel', [0, 1, 0], [0, 1, 0]);
    };
    const { bot, lookAround, legs } = setup(deposit);
    lookAround();
    const movements = new pf.Movements(bot);
    legs.planning = true;
    try {
        assert.equal(movements.safeToBreak(movements.getBlock({ x: 1, y: 1, z: 0 }, 0, 0, 0)), true, 'the stone beside its feet is dug');
    } finally { legs.planning = false; }
    assert.equal(movements.safeToBreak(movements.getBlock({ x: 1, y: 1, z: 0 }, 0, 0, 0)), false, 'other callers keep the library\'s rule');
    const out = planRoute(bot, movements, near(8, 1, 0));
    assert.equal(out.status, 'success', 'and there is a way out');

    // In a shaft with gravel over the stone on one side and stone over it on the other, the step that digs under
    // gravel costs more.
    const shaft = setup(w => {
        w.fill('stone', [-3, 1, -3], [3, 6, 3]);
        w.fill('air', [0, 1, 0], [0, 6, 0]);
        w.fill('gravel', [1, 3, 0], [1, 6, 0]);
    });
    shaft.lookAround();
    const moves = movesFrom(new pf.Movements(shaft.bot), 0, 1, 0);
    assert.ok(moves['1,1,0'] && moves['-1,1,0'], 'both steps are listed');
    assert.ok(moves['1,1,0'].cost >= moves['-1,1,0'].cost + 7, `under the gravel costs more: ${JSON.stringify(moves)}`);
});

test('the bot digs a staircase up, never straight up, and never under gravel', () => {
    // A shaft two blocks high with rock over it: gravel in one world, stone in the other. Dug straight up, the
    // gravel falls on the bot's head.
    const shaft = roof => setup(w => {
        w.fill('stone', [-3, 1, -3], [3, 8, 3]);
        w.fill('air', [0, 1, 0], [0, 2, 0]);
        w.fill(roof, [0, 3, 0], [0, 8, 0]);
    });
    const under = gravel => {
        const { bot, lookAround, legs } = shaft(gravel ? 'gravel' : 'stone');
        lookAround();
        // As a route search asks: with the library's own rule against digging under gravel lifted.
        legs.planning = true;
        try { return movesFrom(new pf.Movements(bot), 0, 1, 0, 8); } finally { legs.planning = false; }
    };
    const stone = under(false);
    // Through stone the way up is a stair, up the side. Straight up digs into what nobody can see over it.
    assert.ok(stone['1,2,0'], `up through stone, up the side is a step: ${JSON.stringify(stone)}`);
    assert.ok(!stone['0,2,0'], `never straight up through the block over its head: ${JSON.stringify(stone)}`);
    // Every way up digs the block over the bot's head, the room a step up needs: under gravel, none of them is
    // taken. The way out starts to the side, under no gravel.
    const moves = under(true);
    assert.deepEqual(Object.keys(moves).filter(hash => hash.split(',')[1] === '2'), [], `not up under gravel: ${JSON.stringify(moves)}`);
    assert.ok(moves['1,1,0'], 'a step to the side is left');
});

test('a block dug from under water costs what the dig takes there', () => {
    // Ice over the bot's head, the cell beside it open: in one world the bot floats in a pond under the ice, in
    // the other it stands on stone in the air. Digging the ice over the next cell takes a floating bot
    // twenty-five times as long, and a route prices it so: a channel dug along under a frozen lake isn't the
    // cheap way out that breaking one block and coming up for air is.
    const side = wet => {
        const { bot, lookAround, legs } = setup(w => {
            w.fill('stone', [-3, 0, -3], [3, 5, 3]);
            if (wet) w.fill('water', [-1, 1, -1], [1, 3, 1]);
            else w.fill('air', [-1, 3, -1], [1, 3, 1]);
            w.fill('ice', [-1, 4, -1], [1, 4, 1]);
        });
        lookAround();
        legs.planning = true;
        try { return movesFrom(new pf.Movements(bot), 0, 3, 0, 8)['1,3,0']; } finally { legs.planning = false; }
    };
    const dry = side(false), wet = side(true);
    assert.ok(dry?.dig === 1 && wet?.dig === 1, `both dig the ice: ${JSON.stringify({ dry, wet })}`);
    assert.ok(wet.cost > dry.cost + 10, `from the water the dig costs more: ${JSON.stringify({ dry, wet })}`);
});

test('a swimmer with its head out swims on to where it can climb out, sooner than dig through the bank', () => {
    // A canal with a wall of dirt two blocks high on its bank, and five blocks along a gap in it to climb out by. Afloat, with
    // nothing to stand on, a dig takes five times as long: the two blocks of dirt seven seconds, and the way by the gap four. In
    // water it can stand in, the bot is through the wall in a second and a half.
    const digs = depth => {
        const { bot, lookAround, standAt, legs } = setup(w => {
            w.fill('stone', [-8, -6, -16], [10, 0, 16]);
            w.fill('dirt', [1, 1, -16], [1, 2, 16]);
            w.fill('dirt', [2, 1, -16], [8, 1, 16]);
            w.fill('air', [1, 1, 5], [1, 2, 5]);
            w.fill('water', [-2, 1 - depth, -12], [0, 0, 12]);
        }, { position: [5.5, 2, 0.5] });
        lookAround();
        standAt(0.5, 0, 0.5);
        bot.entity.onGround = depth === 1;
        lookAround();
        legs.planning = true;
        try {
            const route = planRoute(bot, new pf.Movements(bot), near(4, 2, 0, 0), { timeoutMs: 5000 });
            assert.equal(route.status, 'success', route.cells.join(' '));
            return route.path.reduce((sum, step) => sum + step.toBreak.length, 0);
        } finally { legs.planning = false; }
    };
    assert.deepEqual({ afloat: digs(3), standing: digs(1) }, { afloat: 0, standing: 2 });
});

test('no step digs rock under water that takes longer than a breath: by hand there is no way out through it', () => {
    // A pocket of water closed in by rock, over a tunnel. A bot with no pickaxe swam up into one on its way out of a cave, to
    // dig on through the rock over it, and drowned there: floating with its head under water, one block of stone takes three
    // minutes by hand. With an iron pickaxe it takes nine seconds, and with its head in the air nobody drowns.
    const upFrom = (kit, cell, water) => {
        const { bot, lookAround, legs } = setup(w => {
            w.fill('stone', [-6, 1, -6], [6, 14, 6]);
            w.fill('air', [0, 2, 0], [0, 6, 0]);
            w.fill('water', [0, 2, 0], [0, water, 0]);
        }, { position: [0.5, cell, 0.5] });
        bot.inventory.items = () => kit.map(name => ({ type: bot.registry.itemsByName[name].id, name, count: 1 }));
        bot.entity.onGround = false;
        lookAround();
        legs.planning = true;
        try { return Object.values(movesFrom(new pf.Movements(bot), 0, cell, 0)).filter(move => move.dig > 0).length; } finally { legs.planning = false; }
    };
    assert.equal(upFrom([], 5, 6), 0, 'by hand, head under water: none');
    assert.ok(upFrom(['iron_pickaxe'], 5, 6) > 0, 'with an iron pickaxe there is time for it');
    assert.ok(upFrom([], 5, 5) > 0, 'by hand with the head in the air');
});

test('from under a frozen pond the route breaks the ice overhead and climbs out over its edge', () => {
    // A pond four deep in a stone basin standing on the floor, frozen over, the bot in the water under the ice and
    // the goal on the floor beyond the basin. A player breaks the ice over their head and climbs out onto it. Routes
    // swam along the pond's floor toward walls not yet seen, or dug out the basin's top block from the water, which
    // takes a floating bot fourteen seconds with a stone pickaxe: bots ran out of air.
    const G = 1;
    const { bot, lookAround, legs } = setup(w => {
        w.fill('stone', [10, G, -4], [18, G + 5, 4]);
        w.fill('water', [11, G + 1, -3], [17, G + 4, 3]);
        w.fill('ice', [11, G + 5, -3], [17, G + 5, 3]);
    }, { position: [14.5, G + 3, 0.5] });
    bot.entity.onGround = false;
    lookAround();
    legs.planning = true;
    let route;
    try { route = planRoute(bot, new pf.Movements(bot), near(24, G, 0), { timeoutMs: 2000 }); } finally { legs.planning = false; }
    const out = route.path.findIndex(step => step.y > G + 5);
    assert.ok(out >= 0 && out <= 2, `out over the ice within a step or two: ${route.cells.join(' ')}`);
    const dug = route.path.slice(0, out + 1).flatMap(step => step.toBreak.map(b => `${b.x},${b.y},${b.z}`));
    assert.ok(dug.length > 0 && dug.every(cell => Number(cell.split(',')[1]) === G + 5 && Number(cell.split(',')[0]) < 18),
        `only the ice is broken on the way out, not the basin: ${dug.join(' ')}`);
});

test('from the floor of a frozen pond the route goes up through the ice, not out through the basin wall', () => {
    // The same pond, the bot on its floor with a stone pickaxe and blocks to build with, where it sinks to while
    // it works out the way. A tunnel dug out through the basin's wall from down there fills with the pond as it
    // is dug: every block of it is dug under water, as slowly as the first. Priced as dry rock after the first
    // block, the tunnel cost less than the way up, and a bot that took it ran out of air in it.
    const G = 1;
    const { bot, lookAround, legs } = setup(w => {
        w.fill('stone', [10, G, -4], [18, G + 5, 4]);
        w.fill('water', [11, G + 1, -3], [17, G + 4, 3]);
        w.fill('ice', [11, G + 5, -3], [17, G + 5, 3]);
    }, { position: [16.5, G + 1, 0.5] });
    const kit = [['stone_pickaxe', 1], ['cobblestone', 64]].map(([name, count]) => ({ type: bot.registry.itemsByName[name].id, name, count }));
    bot.inventory.items = () => kit;
    lookAround();
    legs.planning = true;
    let route;
    try { route = planRoute(bot, new pf.Movements(bot), near(24, G, 0), { timeoutMs: 30000 }); } finally { legs.planning = false; }
    // The search runs to the end, on a slow machine too: cut off by its time limit it hands back the best
    // part-route it had, and from down here that can be the start of the tunnel.
    assert.equal(route.status, 'success', `the search finished: ${route.cells.join(' ')}`);
    const out = route.path.findIndex(step => step.y > G + 5);
    assert.ok(out >= 0 && out <= 5, `up and out over the ice: ${route.cells.join(' ')}`);
    const dug = route.path.slice(0, out + 1).flatMap(step => step.toBreak.map(b => `${b.x},${b.y},${b.z}`));
    assert.ok(dug.every(cell => Number(cell.split(',')[1]) === G + 5 && Number(cell.split(',')[0]) < 18),
        `only the ice is broken on the way out, not the basin: ${dug.join(' ')}`);
});

test('a tunnel up out of a pond is priced as flooded while the pond stands beside it', () => {
    // The bot on the floor of the pond, in its corner, by the basin's wall. A step up into the wall opens cells
    // beside the pond's water a block higher, and the pond runs into them as it does into a cell opened level:
    // the next blocks of the tunnel are dug under water too, in water with rock over it. Priced as dry rock from
    // the step up on, a tunnel up through the corner of the wall cost less than breaking the ice, and the bot
    // that took it ran out of air in it.
    const G = 1;
    const { bot, lookAround, legs } = setup(w => {
        w.fill('stone', [10, G, -4], [18, G + 5, 4]);
        w.fill('water', [11, G + 1, -3], [17, G + 4, 3]);
        w.fill('ice', [11, G + 5, -3], [17, G + 5, 3]);
    }, { position: [17.5, G + 1, -2.5] });
    const kit = [['stone_pickaxe', 1], ['cobblestone', 64]].map(([name, count]) => ({ type: bot.registry.itemsByName[name].id, name, count }));
    bot.inventory.items = () => kit;
    lookAround();
    legs.planning = true;
    try {
        const m = new pf.Movements(bot);
        const price = (from, to, extra = {}) => m.getNeighbors({ x: from[0], y: from[1], z: from[2], remainingBlocks: 64, ...extra })
            .filter(move => move.hash === to.join(',')).sort((a, b) => a.cost - b.cost)[0];
        // Up from the pond's floor into the wall north of it: the cell at the feet is beside the pond's water.
        const up = price([17, G + 1, -3], [17, G + 2, -4]);
        assert.ok(up?.toBreak.length === 2, `the step up digs its two cells: ${JSON.stringify(up)}`);
        assert.ok(up.flood > 0, 'and the pond runs into them');
        // On along the wall from there, level: dug under the water that came in.
        const wet = price([17, G + 2, -4], [16, G + 2, -4], { flood: up.flood });
        const dry = price([17, G + 2, -4], [16, G + 2, -4]);
        assert.ok(wet?.toBreak.length === 2 && dry?.toBreak.length === 2, `both dig two cells: ${JSON.stringify({ wet, dry })}`);
        assert.ok(wet.cost > dry.cost + 10, `the flooded dig costs more than the dry one: ${wet.cost} against ${dry.cost}`);
        // From a cell of water with a roof right over the head, nothing stands beside the cell a block up.
        const { bot: low, lookAround: lookLow, legs: lowLegs } = setup(w => {
            w.fill('stone', [10, G, -4], [18, G + 5, 4]);
            w.fill('water', [11, G + 1, -3], [17, G + 1, 3]);
        }, { position: [17.5, G + 1, -2.5] });
        low.inventory.items = () => kit;
        lookLow();
        lowLegs.planning = true;
        try {
            const upLow = new pf.Movements(low).getNeighbors({ x: 17, y: G + 1, z: -3, remainingBlocks: 64 }).find(move => move.hash === `17,${G + 2},-4`);
            assert.ok(!upLow || !upLow.flood, `water one block deep runs level, not up: ${JSON.stringify(upLow)}`);
        } finally { lowLegs.planning = false; }
    } finally { legs.planning = false; }
});

test('a bot whose shaft a frozen pond ran into breaks the ice over its head, though it is by the hole', () => {
    // Rock with a pond one block deep on it, frozen over. The bot has dug a shaft up under the pond, and the last
    // block it dug was the pond's bed: the water came in by that cell and ran down the shaft. It floats there with
    // its head in the pond and the ice right over it. The ground round the hole at that height is not dug for a
    // while; the ice is no ground, and breaking it is the one block between the bot and the air.
    const { world, bot, lookAround, legs } = setup(w => {
        w.fill('stone', [-8, 1, -8], [8, 8, 8]);
        w.fill('water', [-4, 9, -4], [4, 9, 4]);
        w.fill('stone', [0, 9, 0], [0, 9, 0]);
        w.fill('ice', [-4, 10, -4], [4, 10, 4]);
        w.fill('air', [0, 6, 0], [0, 8, 0]);
    }, { position: [0.5, 8, 0.5] });
    const kit = [['iron_pickaxe', 1]].map(([name, count]) => ({ type: bot.registry.itemsByName[name].id, name, count }));
    bot.inventory.items = () => kit;
    lookAround();
    bot.pathfinder.setGoal(near(7, 11, 0, 1));
    const step = { hash: '0,9,0', x: 0.5, y: 9, z: 0.5, cost: 4, toBreak: [{ x: 0, y: 9, z: 0 }], toPlace: [] };
    bot.emit('path_update', { status: 'success', path: [step, { hash: '0,10,0', x: 0.5, y: 10, z: 0.5, cost: 8, toBreak: [], toPlace: [] }] });
    const id = name => world.registry.blocksByName[name].id;
    const change = (from, to, x, y, z) => {
        world.set(to, x, y, z);
        bot.emit('blockUpdate', { type: id(from), name: from, position: new Vec3(x, y, z) }, { type: id(to), name: to, position: new Vec3(x, y, z) });
    };
    change('stone', 'air', 0, 9, 0);
    change('air', 'water', 0, 9, 0);
    assert.equal(legs.replanWhy.breach, 1, 'the water was seen coming in by the cell the bot dug');
    for (const y of [8, 7, 6]) change('air', 'water', 0, y, 0);
    bot.entity.onGround = false;
    lookAround();
    legs.planning = true;
    let route;
    try { route = planRoute(bot, new pf.Movements(bot), near(7, 11, 0, 1), { timeoutMs: 2000 }); } finally { legs.planning = false; }
    const out = route.path.findIndex(step => step.y > 10);
    assert.ok(out >= 0 && out <= 3, `up and out over the ice: ${route.status} ${route.cells.join(' ')}`);
    const dug = route.path.slice(0, out + 1).flatMap(step => step.toBreak.map(b => `${b.x},${b.y},${b.z}`));
    assert.ok(dug.length > 0 && dug.every(cell => Number(cell.split(',')[1]) === 10), `only ice is broken on the way out: ${dug.join(' ')}`);
    legs.stop();
});

test('a swimmer under water is offered no step up onto a block placed beside it; one wading is', () => {
    // A pond under ice. From its floor the pathfinder offers a jump up onto a block placed in the next column,
    // at the price of a stroke upward.
    const G = 1;
    const pond = w => {
        w.fill('stone', [10, G, -4], [18, G + 5, 4]);
        w.fill('water', [11, G + 1, -3], [17, G + 4, 3]);
        w.fill('ice', [11, G + 5, -3], [17, G + 5, 3]);
    };
    const kit = bot => [['stone_pickaxe', 1], ['cobblestone', 64]].map(([name, count]) => ({ type: bot.registry.itemsByName[name].id, name, count }));
    const stepsUpPlaced = (bot, legs, node) => {
        legs.planning = true;
        try {
            return new pf.Movements(bot).getNeighbors({ ...node, remainingBlocks: 64 })
                .filter(move => move.y > node.y && move.toPlace?.length).map(move => `${move.x},${move.y},${move.z}`);
        } finally { legs.planning = false; }
    };
    const deep = setup(pond, { position: [14.5, G + 1, 0.5] });
    deep.bot.inventory.items = () => kit(deep.bot);
    deep.lookAround();
    assert.deepEqual(stepsUpPlaced(deep.bot, deep.legs, { x: 14, y: G + 1, z: 0 }), [], 'none from the pond floor');
    // Water one block deep, with the head in the air: the bot stands on the bottom, and builds a step as on land.
    const shallow = setup(w => {
        w.fill('stone', [10, G, -4], [18, G + 1, 4]);
        w.fill('water', [11, G + 1, -3], [17, G + 1, 3]);
    }, { position: [14.5, G + 1, 0.5] });
    shallow.bot.inventory.items = () => kit(shallow.bot);
    shallow.lookAround();
    assert.ok(stepsUpPlaced(shallow.bot, shallow.legs, { x: 14, y: G + 1, z: 0 }).length > 0, 'some from water it wades in');
});

test('what water near a dig costs on top grows with the price the movements put on a dig', () => {
    // A walk that would rather not dig prices every dig ten times over. The way round water is more digging, so
    // what a dig near water costs on top is ten times as much there too: at a fixed price it weighed a tenth as
    // much against the way round, and a bot digging up under a pond dug up again a block from the hole it had
    // just plugged, hole after hole.
    const G = 1;
    const onTop = digCost => {
        const prices = pond => {
            const { bot, lookAround, legs } = setup(w => {
                w.fill('stone', [10, G, -4], [20, G + 5, 4]);
                w.fill(pond, [11, G + 1, -3], [17, G + 5, 3]);
            }, { position: [20.5, G + 6, 0.5] });
            lookAround();
            legs.planning = true;
            try {
                const m = new pf.Movements(bot);
                m.digCost = digCost;
                const step = { x: 18, y: G + 5, z: 1, cost: 2, toBreak: [new Vec3(18, G + 5, 1)], toPlace: [] };
                legs.priceSteps(m, { x: 18, y: G + 6, z: 0 }, [step]);
                return step.cost;
            } finally { legs.planning = false; }
        };
        return prices('water') - prices('stone');
    };
    const plain = onTop(1), careful = onTop(10);
    assert.ok(plain >= 15, `beside the water a dig costs more: ${plain}`);
    assert.equal(careful, 10 * plain, `and ten times that where a dig costs ten times as much: ${careful} against ${plain}`);
});

test('digging a block near water the bot knows of costs more, out of the water', () => {
    // A pond in a stone basin, full to the brim, its wall three blocks thick, and the bot on the wall. A step that
    // digs into the wall near the water may let the pond out onto the bot. A bot that had climbed out of a frozen
    // pond dug back down the pond's wall, let the pond out, and had to plug it. A player who knows the water is
    // there goes down somewhere else, and digs there only if there is no other way. How near is a band, not the
    // block: one or two blocks from the water cost the same, three cost nothing more. The same steps with stone
    // in the basin are the prices to compare with.
    const G = 1;
    const prices = pond => {
        const { bot, lookAround, legs } = setup(w => {
            w.fill('stone', [10, G, -4], [20, G + 5, 4]);
            w.fill(pond, [11, G + 1, -3], [17, G + 5, 3]);
        }, { position: [20.5, G + 6, 0.5] });
        lookAround();
        legs.planning = true;
        try {
            const m = new pf.Movements(bot);
            return [18, 19, 20].map(x => {
                const step = { x, y: G + 5, z: 1, cost: 2, toBreak: [new Vec3(x, G + 5, 1)], toPlace: [] };
                legs.priceSteps(m, { x, y: G + 6, z: 0 }, [step]);
                return step.cost;
            });
        } finally { legs.planning = false; }
    };
    const dry = prices('stone'), wet = prices('water');
    assert.ok(wet[0] >= dry[0] + 15, `beside the water the dig costs more: ${JSON.stringify({ dry, wet })}`);
    assert.ok(wet[1] >= dry[1] + 15, `two blocks from it too: ${JSON.stringify({ dry, wet })}`);
    assert.equal(wet[2], dry[2], `three blocks from it, nothing more: ${JSON.stringify({ dry, wet })}`);
});

test('a step up onto ground never seen costs more than one up ground the bot has seen', () => {
    // A block of dirt beside the bot, in view, and far off, land never seen. Cells never seen are open ground,
    // floor as well as air, so up there a route could climb a stair of them into the sky: up a mountain's face,
    // each step of it turned out to be air as the bot came near, and the bot paced the foot of the face.
    const { bot, lookAround, legs } = setup(w => { w.fill('dirt', [2, 1, 0], [2, 1, 0]); });
    lookAround();
    assert.ok(!legs.believed(2, 1, 0).unseen && legs.believed(41, 1, 40).unseen, 'the dirt is seen, the far land not');
    const movements = new pf.Movements(bot);
    const seen = movesFrom(movements, 1, 1, 0)['2,2,0'];
    const unseen = movesFrom(movements, 40, 1, 40)['41,2,40'];
    assert.ok(seen && unseen, `both steps up are listed: ${JSON.stringify({ seen, unseen })}`);
    assert.ok(unseen.cost >= seen.cost + 2, `up onto ground never seen costs more: ${JSON.stringify({ seen, unseen })}`);
});

test('a place the bot was told to go round is no place to follow a remembered way into, for as long as it goes round it', () => {
    const { bot, legs, now } = setup();
    assert.equal(wayPriceAt(bot, { x: 20.5, y: 1, z: 3.2 }), 0);
    legs.shun(20.4, 1, 3.7);
    assert.equal(legs.shunnedAt(20.5, 1, 3.2), true);
    assert.equal(legs.shunnedAt(25.9, 4, -2.5), true, 'a few blocks round it too');
    assert.equal(legs.shunnedAt(30, 1, 3), false, 'not farther off');
    assert.ok(wayPriceAt(bot, { x: 22, y: 1, z: 3 }) > 1, 'a way that enters it costs more than one is followed for');
    assert.equal(wayPriceAt(bot, { x: 40, y: 1, z: 3 }), 0);
    now.advance(4 * 60_000);
    assert.equal(legs.shunnedAt(20.5, 1, 3.2), false, 'once the legs no longer go round it');
    assert.equal(wayPriceAt(bot, { x: 22, y: 1, z: 3 }), 0);
});


// A pillar of cobblestone six high on open ground, the bot on its top, four blocks off a mass of stone four high
// with the goal on its top. The bot looks steeply down from the pillar, through a player's screen, as it does
// while it builds: the air round the pillar below its feet is seen, the air level with them and over it is not.
const PILLAR_BESIDE_A_MASS = w => {
    w.fill('cobblestone', [0, 1, 0], [0, 6, 0]);
    w.fill('stone', [5, 1, -4], [12, 4, 4]);
};
test('near the bot, a cell never seen over open air it has seen bears no weight: a route doesn\'t walk the sky', () => {
    const { bot, legs, lookAround } = setup(PILLAR_BESIDE_A_MASS, { position: [0.5, 7, 0.5], yaw: -Math.PI / 2, rules: { fov_degrees: 70 } });
    bot.entity.pitch = -1.2;
    bot.inventory.items = () => [{ type: bot.registry.itemsByName.cobblestone.id, name: 'cobblestone', count: 32 }];
    lookAround();
    assert.equal(legs.cellNote(2, 6, 0), 'air', 'the air beside the pillar, a level below the bot\'s feet, is seen');
    assert.equal(legs.cellNote(2, 9, 0), 'air? open hang', 'the air over it, at the height a route would build to, is not');
    const movements = new pf.Movements(bot);
    assert.equal(movements.getBlock(new Vec3(2, 7, 0), 0, 0, 0).physical, false, 'a cell never seen over that air bears no weight');
    // Each step of the route stands on something: a block the bot has seen, or one it places. None stands on a cell
    // never seen with open air seen under it.
    const route = planRoute(bot, movements, near(8, 5, 0, 0));
    assert.equal(route.status, 'success');
    const hanging = route.path.filter(step => {
        if (step.toPlace?.length) return false;
        const x = Math.floor(step.x), y = Math.floor(step.y) - 1, z = Math.floor(step.z);
        if (!legs.believed(x, y, z).unseen) return false;
        for (let below = y - 1; below > 0; below--) {
            const block = legs.believed(x, below, z);
            if (!block.unseen) return block.boundingBox === 'empty';
        }
        return false;
    }).map(step => step.hash);
    assert.deepEqual(hanging, [], `the route: ${route.cells.join(' ')}`);
    legs.stop();
});
