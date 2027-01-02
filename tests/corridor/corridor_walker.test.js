// SPDX-License-Identifier: CC0-1.0
// A long walk along a corridor: plan on the tile map, walk a leg, mark what failed, plan again. Nothing walks
// here: a stand-in walk moves the bot tile by tile over a drawn land, where some tiles can't be entered, and
// ends in the nearest tile the leg accepts, or goes nowhere when it can't reach one.
import test from 'node:test';
import assert from 'node:assert/strict';
import pf from 'mineflayer-pathfinder';
import { fixtureWorld, NO_BUDGETS } from '../helpers/fixture_world.js';
import { walkerBot } from '../helpers/walker_bot.js';
import { createPerception } from '../../src/agent/perception/perception.js';
import { resolvePolicy } from '../../src/agent/fairplay/policy.js';
import { fairLegsOf } from '../../src/agent/legs/points.js';
import { putOnLegs } from '../helpers/legs.js';
import { longWalkEndsOf } from '../../src/agent/legs/long_walk.js';
import { walkCorridor, corridorLegsOf, corridorPlanOf, tileMapOf, takeHandBack, FROM, NEAR } from '../../src/agent/corridor/walker.js';
import { tileOf, tileKey, TILE } from '../../src/agent/corridor/tiles.js';
import { GoalRegion } from '../../src/agent/corridor/leg_goal.js';
import { GoalOut, GoalLookout } from '../../src/agent/corridor/out_goal.js';

function stoodBot({ legs = true, at = [8.5, 1, 8.5] } = {}) {
    const world = fixtureWorld({ min: [-16, -4, -16], max: [16, 8, 16] });
    world.fill('stone', [-16, 0, -16], [16, 0, 16]);
    const bot = walkerBot(world, { position: at });
    if (legs) {
        const policy = resolvePolicy({ fair_play: 'custom', fair_play_custom: { fov_degrees: 360 } });
        const perception = createPerception({ bot, rules: policy, ...NO_BUDGETS });
        putOnLegs(bot, { getPerception: () => perception, checkEveryMs: 0 });
    }
    return bot;
}

const pause = () => new Promise(resolve => setTimeout(resolve, 4));
// The tiles round a tile, those straight across first: a walk over open land keeps to the line.
const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const FAST = { watchMs: 1 };

/**
 * A land of tiles, some of which can't be entered (`shut(tx, tz)`), and a walk over it: from the bot's tile to
 * the nearest tile the goal accepts, a tile at a time, no further than `reach` tiles of searching. `oneWay`
 * lists crossings that can be made only as a fall: [from tx, from tz, to tx, to tz].
 */
function land({ shut = () => false, reach = 8, oneWay = [] } = {}) {
    const visited = [];
    const drops = new Set(oneWay.map(([ax, az, bx, bz]) => `${ax},${az}>${bx},${bz}`));
    const climbs = new Set(oneWay.map(([ax, az, bx, bz]) => `${bx},${bz}>${ax},${az}`));
    const walk = async (bot, goal) => {
        const start = tileOf(bot.entity.position.x, bot.entity.position.z);
        const centre = t => ({ x: t.tx * TILE + 8, y: 1, z: t.tz * TILE + 8 });
        const isEnd = t => (goal instanceof GoalRegion ? goal.isEnd(centre(t)) : tileKey(t.tx, t.tz) === tileKey(...Object.values(tileOf(goal.x, goal.z))));
        const came = new Map([[tileKey(start.tx, start.tz), null]]);
        let queue = [start], found = null;
        while (queue.length && !found) {
            const next = [];
            for (const t of queue) {
                if (isEnd(t) && t !== start) { found = t; break; }
                for (const [dx, dz] of AROUND) {
                    const n = { tx: t.tx + dx, tz: t.tz + dz }, key = tileKey(n.tx, n.tz);
                    if (came.has(key) || shut(n.tx, n.tz) || climbs.has(`${t.tx},${t.tz}>${n.tx},${n.tz}`)) continue;
                    if (Math.max(Math.abs(n.tx - start.tx), Math.abs(n.tz - start.tz)) > reach) continue;
                    came.set(key, t);
                    next.push(n);
                }
            }
            queue = next;
        }
        if (!found) throw new Error('No path to the goal!');
        const way = [];
        for (let t = found; t; t = came.get(tileKey(t.tx, t.tz))) way.unshift(t);
        for (let i = 1; i < way.length; i++) {
            if (bot.interrupt_code) throw new Error('interrupted');
            const fell = drops.has(`${way[i - 1].tx},${way[i - 1].tz}>${way[i].tx},${way[i].tz}`);
            const c = centre(way[i]);
            bot.entity.position = bot.entity.position.offset(c.x - bot.entity.position.x, fell ? -6 : 0, c.z - bot.entity.position.z);
            visited.push([way[i].tx, way[i].tz]);
            await pause();
        }
    };
    return { walk, visited };
}

const goalAt = (x, z) => new pf.goals.GoalNear(x, 1, z, 2);
const leftOf = (bot, x, z) => Math.hypot(bot.entity.position.x - x, bot.entity.position.z - z);

test('a far goal is walked to along a corridor of legs, until it is near enough to plan to', async () => {
    const bot = stoodBot(), { walk, visited } = land();
    const legs = await walkCorridor(bot, goalAt(808, 8), () => {}, { walk, ...FAST });
    assert.ok(legs >= 10 && legs <= 30, `${legs} legs`);
    assert.ok(leftOf(bot, 808, 8) <= NEAR, `${leftOf(bot, 808, 8)} left`);
    assert.ok(visited.every(([, tz]) => tz === 0), 'straight along the line over open land');
    assert.equal(longWalkEndsOf(bot).at(-1).why, 'near');
    assert.ok(corridorLegsOf(bot).every(leg => leg.ok));
    assert.equal(corridorLegsOf(bot).length, legs, 'every leg is kept for the record');
    const plan = corridorPlanOf(bot);
    assert.ok(plan.field.toGo(plan.from) > plan.field.toGo(plan.aim), 'and the plan of the last leg, to draw');
});

test('a wall across the way is gone round: what failed is marked, and not tried again and again', async () => {
    // Tiles x 20 are shut for z from -12 to 6: the way round is by the south end, 7 tiles off the line.
    const bot = stoodBot(), { walk } = land({ shut: (tx, tz) => tx === 20 && tz >= -12 && tz <= 6, reach: 4 });
    const legs = await walkCorridor(bot, goalAt(808, 8), () => {}, { walk, ...FAST });
    assert.ok(leftOf(bot, 808, 8) <= NEAR, `arrived, ${leftOf(bot, 808, 8)} left after ${legs} legs`);
    const record = corridorLegsOf(bot), failed = record.filter(leg => leg.why);
    assert.ok(failed.length >= 1 && failed.length <= 12, `${failed.length} legs failed`);
    assert.ok(tileMapOf(bot).marksNow().length >= failed.length, 'each left a mark');
    assert.ok(legs <= 60, `${legs} legs`);
});

test('a pocket is left by the way in: the walk comes back out and round', async () => {
    // A pocket open to the west: walls at z -3 and z 3 from x 14 to 20, and its end wall at x 20.
    const shut = (tx, tz) => (tx === 20 && Math.abs(tz) <= 3) || (Math.abs(tz) === 3 && tx >= 14 && tx <= 20);
    const bot = stoodBot(), { walk, visited } = land({ shut, reach: 4 });
    await walkCorridor(bot, goalAt(808, 8), () => {}, { walk, ...FAST });
    assert.ok(leftOf(bot, 808, 8) <= NEAR, `arrived, ${leftOf(bot, 808, 8)} left`);
    assert.ok(visited.some(([tx, tz]) => tx > 14 && tx < 20 && Math.abs(tz) < 3), 'it went into the pocket first');
});

test('the trip back keeps to the way it came by: no leg fails at the wall a second time', async () => {
    const bot = stoodBot(), { walk } = land({ shut: (tx, tz) => tx === 20 && tz >= -12 && tz <= 2, reach: 4 });
    await walkCorridor(bot, goalAt(808, 8), () => {}, { walk, ...FAST });
    await pause();
    const turned = Date.now();
    await walkCorridor(bot, goalAt(8, 8), () => {}, { walk, ...FAST });
    assert.ok(leftOf(bot, 8, 8) <= NEAR, `back, ${leftOf(bot, 8, 8)} left`);
    const back = corridorLegsOf(bot).filter(leg => leg.at >= turned);
    assert.ok(back.length && back.every(leg => !leg.why), `every leg of the way back arrived: ${JSON.stringify(back.filter(leg => leg.why))}`);
});

test('a drop the bot fell down is not a way back up', async () => {
    // A cliff along x 10: every crossing from x 10 to x 11 is a fall. Back from the east, the way it came is no way.
    const oneWay = [];
    for (let z = -40; z <= 40; z++) for (let dz = -1; dz <= 1; dz++) oneWay.push([10, z, 11, z + dz]);
    const bot = stoodBot(), { walk } = land({ oneWay, reach: 4 });
    await walkCorridor(bot, goalAt(408, 8), () => {}, { walk, ...FAST });
    const map = tileMapOf(bot);
    assert.ok(map.hasWalked({ tx: 10, tz: 0 }, { tx: 11, tz: 0 }), 'down is walked');
    assert.ok(!map.hasWalked({ tx: 11, tz: 0 }, { tx: 10, tz: 0 }), 'up is not');
    assert.ok(map.hasWalked({ tx: 12, tz: 0 }, { tx: 11, tz: 0 }), 'level ground is walked both ways');
});

test('a leg has arrived on the ground of a tile, not at the bottom of a hole under it', async () => {
    // The region itself: a cell counts when it is in a tile the leg accepts and not far under its ground.
    const grounds = new Map([[tileKey(2, 0), 70]]);
    const region = new GoalRegion({ tx: 2, tz: 0 }, t => t.tx >= 2, t => grounds.get(tileKey(t.tx, t.tz)) ?? null);
    assert.ok(region.isEnd({ x: 40, y: 70, z: 8 }), 'on the ground');
    assert.ok(region.isEnd({ x: 40, y: 64, z: 8 }), 'a dip in it');
    assert.ok(region.isEnd({ x: 40, y: 95, z: 8 }), 'a hill on it');
    assert.ok(!region.isEnd({ x: 40, y: 40, z: 8 }), 'the bottom of a pit');
    assert.ok(region.isEnd({ x: 56, y: 40, z: 8 }), 'a tile whose ground is not known counts at any height');
    assert.ok(!region.isEnd({ x: 24, y: 70, z: 8 }), 'a tile the leg does not accept');

    // The walk: the bot walks at y 1, and the map knows the ground of one tile on its way to stand at 40, so
    // to be in that tile at y 1 is to be in a hole. No leg ends there, and the trip still arrives.
    const bot = stoodBot(), { walk } = land();
    const survey = (b, map) => map.survey(2, 0, { far: true, y: 40 });
    await walkCorridor(bot, goalAt(408, 8), () => {}, { walk, survey, ...FAST });
    assert.ok(leftOf(bot, 408, 8) <= NEAR);
    const legs = corridorLegsOf(bot);
    assert.ok(legs.length > 0 && legs.every(leg => leg.ok), JSON.stringify(legs));
    assert.ok(!legs.some(leg => leg.end[0] === 2 && leg.end[1] === 0), JSON.stringify(legs.map(leg => leg.end)));
});

test('a leg is steered at the ground of the tile aimed at, not at what lies under it', () => {
    // The tile aimed at stands at 110, and a gorge with its floor at 45 runs in under it. A search that can't
    // finish walks to the cell it found nearest, so the nearest must be up the slope, not in the gorge.
    const region = new GoalRegion({ tx: 2, tz: 0 }, t => t.tx >= 2, t => (t.tx === 2 && t.tz === 0 ? 110 : null));
    const inGorge = region.heuristic({ x: 36, y: 45, z: 8 }), onSlope = region.heuristic({ x: 22, y: 85, z: 8 });
    assert.ok(onSlope < inGorge, `${onSlope} on the slope, ${inGorge} in the gorge`);
    // Across, the gorge's end is the nearer of the two: that is what the search would walk to otherwise.
    assert.ok(region.across({ x: 36, y: 45, z: 8 }) < region.across({ x: 22, y: 85, z: 8 }));
    // On the tile's ground, and over it, height adds nothing.
    assert.equal(region.heuristic({ x: 22, y: 104, z: 8 }), region.across({ x: 22, y: 104, z: 8 }));
    assert.equal(region.heuristic({ x: 22, y: 140, z: 8 }), region.across({ x: 22, y: 140, z: 8 }));
    // A tile whose ground the map doesn't know is steered at across only.
    const unknown = new GoalRegion({ tx: 2, tz: 0 }, t => t.tx >= 2);
    assert.equal(unknown.heuristic({ x: 22, y: 45, z: 8 }), unknown.across({ x: 22, y: 45, z: 8 }));
    // Where the map can only guess at it, the guess steers the search but refuses no cell. What the map says
    // is asked again once it has changed.
    let seen = null;
    const late = new GoalRegion({ tx: 2, tz: 0 }, t => t.tx >= 2, (t, guessed) => seen ?? (guessed ? 110 : null));
    assert.ok(late.heuristic({ x: 36, y: 45, z: 8 }) > late.across({ x: 36, y: 45, z: 8 }));
    assert.ok(late.isEnd({ x: 36, y: 45, z: 8 }));
    seen = 110;
    late.fresh();
    assert.ok(!late.isEnd({ x: 36, y: 45, z: 8 }));
});

test('a leg is not steered down into a hollow beside its way for a few blocks nearer across', async () => {
    // The bot stands on a shelf at 79 under a hill whose ground is at 102, and a cave mouth below the shelf goes in
    // under the hill, its floor at 60. A search that ran out of time ended at the back of the cave.
    const tile = { tx: 2, tz: 0 }, steered = began => new GoalRegion(tile, t => t.tx >= 2, () => 102, { began });
    const shelf = { x: 3, y: 79, z: 8 }, cave = { x: 24, y: 60, z: 8 };
    assert.ok(steered(79.5).heuristic(cave) > steered(79.5).heuristic(shelf), 'the shelf is as near as any spot in the cave');
    assert.ok(steered(undefined).heuristic(cave) < steered(undefined).heuristic(shelf), 'though across, and up, the cave is the nearer');
    // Lower ground that the way leads down to is no hollow, nor is a dip, nor where the bot set out from.
    const down = new GoalRegion(tile, t => t.tx >= 2, () => 62, { began: 79.5 });
    assert.equal(down.heuristic(cave), down.across(cave));
    assert.equal(steered(79.5).heuristic({ x: 24, y: 75, z: 8 }), 8 + 19, 'a dip on the way counts for the climb');
    assert.equal(steered(60).heuristic(cave), 8 + 34, 'a bot that sets out from down there is steered up as before');
    // The walk tells each leg how high it began.
    const bot = stoodBot(), { walk } = land(), began = [];
    await walkCorridor(bot, goalAt(408, 8), () => {}, { walk: (b, goal) => { began.push(goal.began); return walk(b, goal); }, ...FAST });
    assert.ok(began.length > 0 && began.every(y => y === 1), `${began}`);
});

test('no corridor without fair legs, for a goal that follows an entity, near by, deep down, or inside a leg', async () => {
    const { walk } = land();
    assert.equal(await walkCorridor(stoodBot({ legs: false }), goalAt(808, 8), () => {}, { walk, ...FAST }), 0);
    const bot = stoodBot();
    assert.equal(await walkCorridor(bot, new pf.goals.GoalFollow({ position: bot.entity.position }, 2), () => {}, { walk, ...FAST }), 0);
    assert.equal(await walkCorridor(bot, goalAt(8 + FROM - 1, 8), () => {}, { walk, ...FAST }), 0);
    assert.equal(await walkCorridor(bot, new pf.goals.GoalNear(808, -40, 8, 2), () => {}, { walk, ...FAST }), 0);
    assert.equal(longWalkEndsOf(bot).at(-1).why, 'deep');
    // The walk of a leg is itself a walk, and asks for a corridor again: it gets none.
    let inner = null;
    const nested = async (b, goal) => { inner ??= await walkCorridor(b, goalAt(808, 8), () => {}, { walk, ...FAST }); return walk(b, goal); };
    await walkCorridor(bot, goalAt(808, 8), () => {}, { walk: nested, ...FAST });
    assert.equal(inner, 0);
});

test('an interrupted trip stops and says so', async () => {
    const bot = stoodBot(), { walk } = land();
    let legs = 0;
    const cut = async (b, goal) => { if (++legs === 3) b.interrupt_code = true; return walk(b, goal); };
    await assert.rejects(walkCorridor(bot, goalAt(808, 8), () => {}, { walk: cut, ...FAST }));
    assert.equal(longWalkEndsOf(bot).at(-1).why, 'interrupted');
});

test('between legs the travel guide is asked again, and a way it follows to near the goal ends the walk', async () => {
    const bot = stoodBot(), { walk } = land();
    let asked = 0;
    const between = async () => { if (++asked === 2) bot.entity.position = bot.entity.position.offset(780 - bot.entity.position.x, 0, 0); };
    const legs = await walkCorridor(bot, goalAt(808, 8), () => {}, { walk, between, ...FAST });
    assert.equal(legs, 2);
    assert.equal(longWalkEndsOf(bot).at(-1).why, 'near');
});

test('a travel guide that keeps walking the bot back to where a leg set out is asked no more on that trip', async () => {
    // A wall across the way, gone round by its south end; a trail that ends just short of the wall. Near that
    // end, the guide walks the bot back to it, nearer the goal as the crow flies than the way round: a leg round,
    // the guide back, the same leg again.
    const bot = stoodBot(), { walk } = land({ shut: (tx, tz) => tx === 20 && tz >= -12 && tz <= 6, reach: 4 });
    const end = { x: 19 * TILE + 8, z: 8 };
    let pulled = 0;
    const between = async () => {
        const here = tileOf(bot.entity.position.x, bot.entity.position.z);
        if (Math.max(Math.abs(here.tx - 19), Math.abs(here.tz)) > 3 || (here.tx === 19 && here.tz === 0)) return;
        pulled++;
        bot.entity.position = bot.entity.position.offset(end.x - bot.entity.position.x, 0, end.z - bot.entity.position.z);
    };
    const legs = await walkCorridor(bot, goalAt(808, 8), () => {}, { walk, between, ...FAST });
    assert.ok(leftOf(bot, 808, 8) <= NEAR, `arrived, ${leftOf(bot, 808, 8)} left after ${legs} legs, pulled back ${pulled} times`);
    assert.ok(pulled <= 3, `pulled back ${pulled} times`);
});

test('a walk that leads underground goes back out, marks the way in, and goes round', async () => {
    const bot = stoodBot(), fair = fairLegsOf(bot), { walk } = land();
    // A cave on the line: within tiles x 6 and 7, z 0, the bot is underground.
    fair.underground = () => { const t = tileOf(bot.entity.position.x, bot.entity.position.z); return t.tx >= 6 && t.tx <= 7 && t.tz === 0 ? 'stone' : null; };
    const shunned = [];
    fair.shun = (x, y, z) => { shunned.push([x, z]); };
    bot.pathfinder.setGoal = () => {};
    await walkCorridor(bot, goalAt(808, 8), () => {}, { walk, ...FAST });
    assert.ok(leftOf(bot, 808, 8) <= NEAR, `arrived, ${leftOf(bot, 808, 8)} left ${JSON.stringify(longWalkEndsOf(bot))} ${JSON.stringify(corridorLegsOf(bot))}`);
    assert.ok(shunned.length >= 2, 'the place is one its legs go round');
    assert.ok(longWalkEndsOf(bot).some(end => end.why === 'wentBack'));
    assert.ok(tileMapOf(bot).marksNow().some(([, , , , why]) => why === 'underground'), 'and the corridor is marked');
});

test('a leg that stands still too long is stopped and counts as a failure', async () => {
    const bot = stoodBot();
    let stopped = 0, release = null;
    bot.pathfinder.setGoal = goal => { if (goal === null) { stopped++; release?.(); } };
    // The first leg never moves the bot; after it is stopped the walk carries on over open land. The limit is far more
    // than a later leg takes even where other work holds this process up.
    const { walk } = land();
    let first = true;
    const stuck = async (b, goal) => {
        if (!first) return walk(b, goal);
        first = false;
        const alive = setInterval(() => {}, 5);
        await new Promise(resolve => { release = resolve; });
        clearInterval(alive);
        throw new Error('The goal was changed before it could be completed!');
    };
    await walkCorridor(bot, goalAt(808, 8), () => {}, { walk: stuck, watchMs: 1, stillMs: 500 });
    assert.equal(stopped, 1);
    assert.equal(corridorLegsOf(bot)[0].why, 'noWay');
    assert.ok(leftOf(bot, 808, 8) <= NEAR);
});

test('a leg that sets out for the same goal again after it was stopped is stopped again', async () => {
    // A walk stopped while the bot swims goes for the shore, and then for its goal again.
    const bot = stoodBot(), { walk } = land();
    let goalNow = null, release = null, first = true, rounds = 0;
    bot.pathfinder = Object.create(bot.pathfinder, {
        goal: { get: () => goalNow },
        setGoal: { value: goal => { goalNow = goal; if (goal === null) release?.(); } },
    });
    const swimsOn = async (b, goal) => {
        if (!first) return walk(b, goal);
        first = false;
        for (rounds = 1; rounds <= 2; rounds++) {
            const ended = new Promise(resolve => { release = resolve; });
            b.pathfinder.setGoal(goal);
            const stopped = await Promise.race([ended.then(() => true), new Promise(resolve => setTimeout(() => resolve(false), 3000))]);
            assert.ok(stopped, `stopped, time ${rounds}`);
            await pause();
        }
        throw new Error('The goal was changed before it could be completed!');
    };
    await walkCorridor(bot, goalAt(808, 8), () => {}, { walk: swimsOn, watchMs: 1, stillMs: 40 });
    assert.equal(rounds, 3, 'both times');
    assert.ok(leftOf(bot, 808, 8) <= NEAR);
});

test('a leg that goes back and forth and gets no nearer is stopped, though the bot keeps moving', async () => {
    const bot = stoodBot();
    let stopped = 0, release = null;
    bot.pathfinder.setGoal = goal => { if (goal === null) { stopped++; release?.(); } };
    const { walk } = land();
    let first = true;
    // The first leg paces up and down a face, ten blocks each way, and never comes nearer its aim.
    const pacing = async (b, goal) => {
        if (!first) return walk(b, goal);
        first = false;
        const from = b.entity.position.clone();
        let step = 0;
        const pace = setInterval(() => { step++; b.entity.position = from.offset(0, 0, step % 2 ? 10 : -10); }, 2);
        await new Promise(resolve => { release = resolve; });
        clearInterval(pace);
        b.entity.position = from.offset(0, 0, 10);
        throw new Error('The goal was changed before it could be completed!');
    };
    await walkCorridor(bot, goalAt(808, 8), () => {}, { walk: pacing, watchMs: 1, stillMs: 500 });
    assert.equal(stopped, 1);
    assert.equal(corridorLegsOf(bot)[0].why, 'stalled');
    assert.ok(tileMapOf(bot).marksNow().filter(([, , , , why]) => why === 'stalled').length >= 2, 'every way on from there is marked');
    assert.ok(leftOf(bot, 808, 8) <= NEAR);
});

// The map holds the land along the walk at one height, seen from far off: `y` is the height it gives a tile's ground.
const landAt = y => (b, map) => { for (let tx = -2; tx <= 52; tx++) for (let tz = -2; tz <= 2; tz++) map.survey(tx, tz, { far: true, y: y + 8 }); };

test('a leg that stops getting on down in a hollow is stopped soon and climbs back to where it began', async () => {
    const bot = stoodBot(), legs = fairLegsOf(bot);
    let stopped = 0, release = null;
    bot.pathfinder.setGoal = goal => { if (goal === null) { stopped++; release?.(); } };
    const shunned = [];
    legs.shun = (x, y, z) => shunned.push([Math.floor(x), Math.floor(y), Math.floor(z)]);
    const { walk } = land();
    const from = bot.entity.position.clone(), walks = [];
    // The first leg goes down a slope beside its way, six blocks under where it began, and paces the bottom.
    const intoHollow = async (b, goal) => {
        walks.push(goal);
        if (walks.length === 1) {
            let step = 0;
            const pace = setInterval(() => { step++; b.entity.position = from.offset(0, -6, step % 2 ? 12 : 22); }, 2);
            await new Promise(resolve => { release = resolve; });
            clearInterval(pace);
            throw new Error('The goal was changed before it could be completed!');
        }
        // The climb back is a walk to a spot, and puts the bot there.
        if (walks.length === 2) { b.entity.position = from.clone(); return; }
        return walk(b, goal);
    };
    const said = [], held = [];
    // The climb back holds the bot's stuck handling while it lasts, and no leg does.
    const holdStuck = () => { held.push(walks.length); return () => held.push(`let go after ${walks.length}`); };
    const lookUp = async () => { held.push('looked up'); };
    // The first way up it sees takes it out, so it looks from one spot alone.
    await walkCorridor(bot, goalAt(808, 8), (b, text) => said.push(text), { walk: intoHollow, survey: landAt(1), watchMs: 1, hollowMs: 20, stillMs: 5000, holdStuck, lookUp });
    assert.deepEqual(held, [1, 'looked up', 'let go after 2'], 'held from before the climb back to after it, which begins with a look up');
    assert.equal(stopped, 1, 'stopped long before a leg that only stands still would be');
    assert.ok(walks[1] instanceof pf.goals.GoalNear && walks[1].x === Math.floor(from.x) && walks[1].z === Math.floor(from.z), 'the second walk is back to where the leg began');
    assert.ok(said.some(text => /hollow/.test(text)));
    assert.ok(longWalkEndsOf(bot).some(end => end.why === 'climbedBack'));
    assert.ok(shunned.length >= 1 && shunned.every(([, y]) => y === from.y - 6), `the spots down there are shunned: ${JSON.stringify(shunned)}`);
    assert.ok(leftOf(bot, 808, 8) <= NEAR, 'and the trip goes on');
});

test('a bot that has climbed about as high as it came down from, and is still in the cave, goes on climbing', async () => {
    // The cave goes up as far as the shelf the bot came down from, twenty blocks in under the hill. Taken for out there,
    // the bot went back to the daylight by the way it remembered, down through the whole cave.
    const bot = stoodBot(), legs = fairLegsOf(bot);
    let release = null;
    bot.pathfinder.setGoal = goal => { if (goal === null) release?.(); };
    const { walk } = land();
    const from = bot.entity.position.clone(), walks = [], inCave = from.offset(0, -3, 20);
    legs.underground = () => (bot.entity.position.z === inCave.z ? 'stone' : null);
    const intoHollow = async (b, goal) => {
        walks.push(goal);
        if (walks.length === 1) {
            let step = 0;
            const pace = setInterval(() => { step++; b.entity.position = from.offset(0, -6, step % 2 ? 12 : 22); }, 2);
            await new Promise(resolve => { release = resolve; });
            clearInterval(pace);
            throw new Error('The goal was changed before it could be completed!');
        }
        if (walks.length === 2) { b.entity.position = inCave.clone(); return; }
        if (walks.length === 3) { b.entity.position = from.clone(); return; }
        return walk(b, goal);
    };
    await walkCorridor(bot, goalAt(808, 8), () => {}, { walk: intoHollow, survey: landAt(1), watchMs: 1, hollowMs: 20, stillMs: 5000 });
    assert.ok(walks[1] instanceof GoalOut && walks[2] instanceof GoalOut, `the walk after the first climb is another climb: ${walks.slice(1, 3).map(goal => goal.constructor.name)}`);
    assert.deepEqual(longWalkEndsOf(bot).map(end => end.why).slice(0, 2), ['stillDown', 'climbedBack']);
    assert.ok(leftOf(bot, 808, 8) <= NEAR, 'and the trip goes on');
});

test('a climb back out of a hollow that is stopped at the bottom shuns nothing: the way down is the way up', async () => {
    const bot = stoodBot(), legs = fairLegsOf(bot);
    let release = null;
    bot.pathfinder.setGoal = goal => { if (goal === null) release?.(); };
    const shunned = [];
    legs.shun = (x, y, z) => shunned.push([x, y, z]);
    const from = bot.entity.position.clone(), walks = [];
    const intoHollow = async (b, goal) => {
        walks.push(goal);
        if (walks.length === 1) {
            let step = 0;
            const pace = setInterval(() => { step++; b.entity.position = from.offset(0, -6, step % 2 ? 12 : 22); }, 2);
            await new Promise(resolve => { release = resolve; });
            clearInterval(pace);
            throw new Error('The goal was changed before it could be completed!');
        }
        // The climb back is stopped where it stands, at the bottom, by something else taking the bot.
        b.interrupt_code = true;
        throw new Error('interrupted');
    };
    await assert.rejects(walkCorridor(bot, goalAt(808, 8), () => {}, { walk: intoHollow, survey: landAt(1), watchMs: 1, hollowMs: 20, stillMs: 5000 }), /interrupted/);
    assert.equal(walks.length, 2, 'it began the climb back');
    assert.deepEqual(shunned, [], 'and shunned none of the way down');
});

test('a climb out of a hollow has arrived at any open ground about as high as the bot came down from, or at that spot', () => {
    const roofed = x => x === 40;
    const goal = new GoalOut({ x: 8.5, y: 70, z: 8.5 }, 4, roofed);
    assert.ok(goal.isEnd({ x: 9, y: 70, z: 8 }), 'where it came down from');
    assert.ok(goal.isEnd({ x: 30, y: 66, z: -20 }), 'open ground across the hollow, a little lower');
    assert.ok(!goal.isEnd({ x: 30, y: 65, z: -20 }), 'not ground lower than that');
    assert.ok(!goal.isEnd({ x: 40, y: 68, z: 8 }), 'nor a cave as high up: it has a roof');
    assert.ok(goal.heuristic({ x: 9, y: 50, z: 8 }) > goal.heuristic({ x: 60, y: 56, z: 60 }), 'higher up is nearer, wherever it is');
    // A step up dug through rock by hand costs a route 95: going down six blocks to the foot of a waterfall is less.
    assert.ok(goal.heuristic({ x: 9, y: 50, z: 8 }) - goal.heuristic({ x: 9, y: 56, z: 8 }) < 95, 'and a way round by lower ground is weighed before a stair dug where the bot stands');
});

test('a spot to look up from is no lower than the floor of the hollow: a way further down is no way to look for one out', () => {
    // A cave goes on down from the hollow's floor, and a drop is the cheapest step there is: bots looking round for a
    // way up went from one ledge to the next below it, fifty blocks down, and did not get out again.
    const goal = new GoalLookout([{ x: 0.5, y: 60, z: 0.5 }], 10, 60);
    assert.ok(goal.isEnd({ x: 12, y: 60, z: 0 }), 'across the floor');
    assert.ok(goal.isEnd({ x: 12, y: 66, z: 0 }), 'up on a ledge');
    assert.ok(goal.isEnd({ x: 12, y: 58, z: 0 }), 'a step or two down: no floor is level');
    assert.ok(!goal.isEnd({ x: 12, y: 54, z: 0 }), 'not down the next drop');
});

test('the trip keeps in mind the hollow it is down in: no leg sets out from the bottom, and a climb that fell short is made again', async () => {
    const bot = stoodBot(), legs = fairLegsOf(bot);
    let release = null;
    bot.pathfinder.setGoal = goal => { if (goal === null) release?.(); };
    const shunned = [];
    legs.shun = (x, y, z) => shunned.push(y);
    const { walk } = land();
    const from = bot.entity.position.clone(), walks = [];
    const intoHollow = async (b, goal) => {
        walks.push({ goal, y: b.entity.position.y });
        if (walks.length === 1) {
            let step = 0;
            const pace = setInterval(() => { step++; b.entity.position = from.offset(0, -10, step % 2 ? 12 : 22); }, 2);
            await new Promise(resolve => { release = resolve; });
            clearInterval(pace);
            throw new Error('The goal was changed before it could be completed!');
        }
        // The first climb gets partway up, and the second out onto the far side, a little under where it began.
        if (walks.length === 2) { b.entity.position = from.offset(0, -6, 12); throw new Error('stuck'); }
        if (walks.length === 3) { b.entity.position = from.offset(20, -3, 12); return; }
        return walk(b, goal);
    };
    await walkCorridor(bot, goalAt(808, 8), () => {}, { walk: intoHollow, survey: landAt(1), watchMs: 1, hollowMs: 20, stillMs: 5000 });
    assert.ok(walks[1].goal instanceof GoalOut && walks[2].goal instanceof GoalOut, 'climbed, and climbed again');
    assert.equal(walks[2].goal.y, Math.floor(from.y), 'up to where the bot first came down from, not to where the first climb ended');
    assert.ok(walks.slice(3).every(({ goal }) => goal instanceof GoalRegion || !(goal instanceof GoalOut)), 'then legs again');
    assert.deepEqual(longWalkEndsOf(bot).filter(end => /Down|climbed/.test(end.why)).map(end => end.why), ['stillDown', 'climbedBack']);
    assert.ok(shunned.length >= 1, 'the bottom is shunned once the bot is out');
    assert.ok(leftOf(bot, 808, 8) <= NEAR, 'and the trip goes on');
});

test('out of a hollow, the places its climb went through are shunned too, and no leg ends on low ground beside it', async () => {
    // The map knows the ground where the bot is, and nothing two tiles on, where it can only guess the same.
    const bot = stoodBot(), legs = fairLegsOf(bot);
    let release = null;
    bot.pathfinder.setGoal = goal => { if (goal === null) release?.(); };
    const shunned = [];
    legs.shun = (x, y, z) => shunned.push([Math.floor(x), Math.floor(y), Math.floor(z)]);
    const { walk } = land();
    const from = bot.entity.position.clone(), regions = [];
    const survey = (b, map) => { for (let tx = -1; tx <= 1; tx++) for (let tz = -1; tz <= 1; tz++) map.survey(tx, tz, { far: true, y: 14 }); };
    const low = { x: 40, y: -20, z: 8 };    // in the third tile on, which the map has not seen
    let first = true;
    const intoHollow = async (b, goal) => {
        if (goal instanceof GoalOut) {
            for (const spot of [from.offset(4, -20, 30), from.offset(-30, -12, 30)]) { b.entity.position = spot; await new Promise(resolve => setTimeout(resolve, 30)); }
            b.entity.position = from.clone();
            return;
        }
        regions.push({ low: goal.isEnd(low), level: goal.isEnd({ ...low, y: 1 }) });
        if (!first) return walk(b, goal);
        first = false;
        let step = 0;
        const pace = setInterval(() => { step++; b.entity.position = from.offset(0, -10, step % 2 ? 12 : 22); }, 2);
        await new Promise(resolve => { release = resolve; });
        clearInterval(pace);
        throw new Error('The goal was changed before it could be completed!');
    };
    await walkCorridor(bot, goalAt(808, 8), () => {}, { walk: intoHollow, survey, watchMs: 1, hollowMs: 20, stillMs: 5000 });
    assert.ok(shunned.some(([, y]) => y === from.y - 20) && shunned.some(([, y]) => y === from.y - 12), `where the climb went: ${JSON.stringify(shunned)}`);
    assert.ok(regions[0].low, 'before it went down, a leg could end there at any height: the guess may be wrong');
    assert.deepEqual(regions[1], { low: false, level: true }, 'after, only near the height the map guesses at');
});

test('a bot that has walked out of a hollow along low ground is not sent back up to where it came down', async () => {
    const bot = stoodBot();
    let release = null, climbs = 0, first = true;
    bot.pathfinder.setGoal = goal => { if (goal === null) release?.(); };
    fairLegsOf(bot).underground = () => null;
    const { walk } = land();
    const from = bot.entity.position.clone();
    const walkedOut = async (b, goal) => {
        if (goal instanceof GoalOut) { climbs++; b.entity.position = from.offset(100, -10, 0); throw new Error('stuck'); }
        if (!first) return walk(b, goal);
        first = false;
        let step = 0;
        const pace = setInterval(() => { step++; b.entity.position = from.offset(0, -10, step % 2 ? 12 : 22); }, 2);
        await new Promise(resolve => { release = resolve; });
        clearInterval(pace);
        throw new Error('The goal was changed before it could be completed!');
    };
    await walkCorridor(bot, goalAt(808, 8), () => {}, { walk: walkedOut, survey: landAt(1), watchMs: 1, hollowMs: 20, stillMs: 5000 });
    assert.equal(climbs, 1);
    assert.ok(leftOf(bot, 808, 8) <= NEAR);
});

test('a climb out looks up from one spot after another, on foot, and digs only when none shows a way', async () => {
    for (const shows of [2, Infinity]) {
        const bot = stoodBot();
        let release = null, looks = 0, first = true;
        bot.pathfinder.setGoal = goal => { if (goal === null) release?.(); };
        const { walk } = land();
        const from = bot.entity.position.clone(), climbs = [], spots = [];
        const intoHollow = async (b, goal) => {
            if (goal instanceof GoalLookout) {
                // The next spot, as far from the others as asked: seven steps across the bottom, and then no more.
                const next = b.entity.position.offset(4, 0, 0), k = spots.length;
                assert.ok(!goal.isEnd(b.entity.position) && !goal.isEnd(next), 'not here, nor a few steps on');
                if (k >= 3) throw new Error('No path to the goal!');
                spots.push(k);
                b.entity.position = b.entity.position.offset(12, 0, 0);
                assert.ok(goal.isEnd(b.entity.position));
                return;
            }
            if (goal instanceof GoalOut) {
                climbs.push(goal.onFoot ? 'on foot' : 'digging');
                if (goal.onFoot && looks < shows) throw new Error('shut in');
                b.entity.position = from.clone();
                return;
            }
            if (!first) return walk(b, goal);
            first = false;
            let step = 0;
            const pace = setInterval(() => { step++; b.entity.position = from.offset(0, -10, step % 2 ? 12 : 22); }, 2);
            await new Promise(resolve => { release = resolve; });
            clearInterval(pace);
            throw new Error('The goal was changed before it could be completed!');
        };
        await walkCorridor(bot, goalAt(808, 8), () => {}, { walk: intoHollow, survey: landAt(1), lookUp: async () => { looks++; }, watchMs: 1, hollowMs: 20, stillMs: 5000 });
        assert.deepEqual(climbs, shows === 2 ? ['on foot', 'on foot'] : ['on foot', 'on foot', 'on foot', 'on foot', 'digging']);
        assert.ok(leftOf(bot, 808, 8) <= NEAR);
    }
});

test('a climb out that gets nowhere on foot in its time digs its way out after that', async () => {
    // A large cave: the walk up to the open and the walks to another spot each search for as long as they are let.
    const bot = stoodBot();
    let release = null, first = true;
    bot.pathfinder.setGoal = goal => { if (goal === null) release?.(); };
    const { walk } = land();
    const from = bot.entity.position.clone(), climbs = [];
    const inCave = async (b, goal) => {
        const climbing = goal instanceof GoalOut || goal instanceof GoalLookout;
        if (climbing) climbs.push(goal instanceof GoalLookout ? 'lookout' : goal.onFoot ? 'on foot' : 'digging');
        if (climbs.at(-1) === 'digging') { if (climbing) { b.entity.position = from.clone(); return; } return walk(b, goal); }
        if (!climbing && !first) return walk(b, goal);
        first = false;
        let step = 0;
        const pace = setInterval(() => { step++; if (!climbing) b.entity.position = from.offset(0, -10, step % 2 ? 12 : 22); }, 2);
        await new Promise(resolve => { release = resolve; });
        clearInterval(pace);
        throw new Error('The goal was changed before it could be completed!');
    };
    await walkCorridor(bot, goalAt(808, 8), () => {}, { walk: inCave, survey: landAt(1), lookUp: async () => {}, watchMs: 1, hollowMs: 20, backMs: 60, stillMs: 5000 });
    assert.deepEqual(climbs, ['on foot', 'lookout', 'lookout', 'digging']);
    assert.ok(leftOf(bot, 808, 8) <= NEAR);
});

test('a leg that digs rock by hand is getting on, for all the seconds each block takes', async () => {
    for (const [what, pace, stops] of [['slow digs', 3000, 0], ['quick ones', 500, 1]]) {
        const bot = stoodBot(), realNow = Date.now;
        let clock = realNow(), release = null, stopped = 0, first = true;
        bot.pathfinder.setGoal = goal => { if (goal === null) { stopped++; release?.(); } };
        const { walk } = land();
        const digs = async (b, goal) => {
            if (!first) return walk(b, goal);
            first = false;
            let over = false;
            release = () => { over = true; };
            // Three blocks to a step up, and eight steps' worth of them one after another.
            for (let i = 0; i < 24 && !over; i++) {
                b.targetDigBlock = { name: 'stone', i };
                await pause();
                clock += pace;
                await pause();
                b.targetDigBlock = null;
                b.emit('diggingCompleted', {});
                clock += 100;
            }
            b.targetDigBlock = null;
            if (over) throw new Error('The goal was changed before it could be completed!');
        };
        Date.now = () => clock;
        try { await walkCorridor(bot, goalAt(808, 8), () => {}, { walk: digs, survey: landAt(1), watchMs: 1, stillMs: 10_000, mostMs: 1e9 }); } finally { Date.now = realNow; }
        assert.equal(stopped, stops, what);
    }
});

test('a leg that ends in a cave under a tile the map only guesses at has gone down into a hollow, and climbs out', async () => {
    const bot = stoodBot(), legs = fairLegsOf(bot);
    const { walk } = land();
    const from = bot.entity.position.clone();
    legs.underground = () => null;
    legs.roofOver = (x, y) => y < from.y - 5;
    const survey = (b, map) => { for (let tx = -1; tx <= 1; tx++) for (let tz = -1; tz <= 1; tz++) map.survey(tx, tz, { far: true, y: 14 }); };
    let first = true, climbed = 0;
    const intoCave = async (b, goal) => {
        if (goal instanceof GoalOut) { climbed++; b.entity.position = from.clone(); return; }
        if (!first) return walk(b, goal);
        first = false;
        b.entity.position = from.offset(32, -20, 0);
        await new Promise(resolve => setTimeout(resolve, 30));
        assert.ok(goal.isEnd({ x: 40, y: Math.floor(b.entity.position.y), z: 8 }), 'the tile takes it');
    };
    await walkCorridor(bot, goalAt(808, 8), () => {}, { walk: intoCave, survey, watchMs: 1, hollowMs: 5000, stillMs: 5000 });
    assert.equal(climbed, 1);
    assert.equal(corridorLegsOf(bot)[0].ok, false);
    assert.ok(leftOf(bot, 808, 8) <= NEAR);
});

test('a leg interrupted down in a hollow leaves the trip knowing where the bot came down from', async () => {
    const bot = stoodBot();
    let release = null;
    bot.pathfinder.setGoal = goal => { if (goal === null) release?.(); };
    const { walk } = land();
    const from = bot.entity.position.clone(), climbs = [];
    let legs = 0;
    const intoHollow = async (b, goal) => {
        if (goal instanceof GoalOut) { climbs.push([goal.x, goal.y]); b.entity.position = from.clone(); return; }
        if (++legs > 2) return walk(b, goal);
        if (legs === 1) {
            // Down it goes, and a reflex takes it.
            b.entity.position = from.offset(12, -10, 0);
            await new Promise(resolve => setTimeout(resolve, 30));
            b.interrupt_code = true;
            throw new Error('interrupted');
        }
        let step = 0;
        const pace = setInterval(() => { step++; b.entity.position = from.offset(0, -10, step % 2 ? 12 : 22); }, 2);
        await new Promise(resolve => { release = resolve; });
        clearInterval(pace);
        throw new Error('The goal was changed before it could be completed!');
    };
    const options = { walk: intoHollow, survey: landAt(1), watchMs: 1, hollowMs: 20, stillMs: 5000 };
    await assert.rejects(walkCorridor(bot, goalAt(808, 8), () => {}, options), /interrupted/);
    bot.interrupt_code = false;
    await walkCorridor(bot, goalAt(808, 8), () => {}, options);
    assert.deepEqual(climbs, [[Math.floor(from.x), Math.floor(from.y)]], 'the leg after it, which sets out from the bottom, is taken for one in a hollow all the same');
    assert.ok(leftOf(bot, 808, 8) <= NEAR);
});

test('a hollow the bot can\'t get out of is given up after a few climbs, and the trip goes on from the bottom', async () => {
    const bot = stoodBot();
    let release = null;
    bot.pathfinder.setGoal = goal => { if (goal === null) release?.(); };
    const { walk } = land();
    const from = bot.entity.position.clone();
    let climbs = 0, first = true;
    const intoHollow = async (b, goal) => {
        if (goal instanceof GoalOut) { climbs++; throw new Error('shut in'); }
        if (!first) return walk(b, goal);
        first = false;
        let step = 0;
        const pace = setInterval(() => { step++; b.entity.position = from.offset(0, -10, step % 2 ? 12 : 22); }, 2);
        await new Promise(resolve => { release = resolve; });
        clearInterval(pace);
        throw new Error('The goal was changed before it could be completed!');
    };
    await walkCorridor(bot, goalAt(808, 8), () => {}, { walk: intoHollow, survey: landAt(1), watchMs: 1, hollowMs: 20, stillMs: 5000 });
    assert.equal(climbs, 3);
    assert.ok(leftOf(bot, 808, 8) <= NEAR);
});

test('a climb out of a hollow goes on for as long as it digs', async () => {
    const bot = stoodBot();
    let release = null;
    bot.pathfinder.setGoal = goal => { if (goal === null) release?.(); };
    const { walk } = land();
    const from = bot.entity.position.clone();
    let first = true, cut = false;
    const digsOut = async (b, goal) => {
        if (goal instanceof GoalOut) {
            // Six blocks of rock dug one after another, each in less than the climb may go on without getting on, and
            // all of them in more.
            release = () => { cut = true; };
            for (let i = 0; i < 6; i++) { await new Promise(resolve => setTimeout(resolve, 60)); b.emit('diggingCompleted', {}); }
            b.entity.position = from.clone();
            return;
        }
        if (!first) return walk(b, goal);
        first = false;
        let step = 0;
        const pace = setInterval(() => { step++; b.entity.position = from.offset(0, -10, step % 2 ? 12 : 22); }, 2);
        await new Promise(resolve => { release = resolve; });
        clearInterval(pace);
        throw new Error('The goal was changed before it could be completed!');
    };
    await walkCorridor(bot, goalAt(808, 8), () => {}, { walk: digsOut, survey: landAt(1), watchMs: 1, hollowMs: 20, backMs: 200, stillMs: 5000 });
    assert.equal(cut, false, 'never stopped');
    assert.ok(longWalkEndsOf(bot).some(end => end.why === 'climbedBack'));
});

test('a leg down a hollow\'s sunlit side to a dark floor climbs back to where it began, not up the side', async () => {
    // A basin with a long slope in the open and a floor under an overhang: the open ground on the way down was
    // the basin's own side, and a walk back out to the daylight along it left the bot in the basin.
    const bot = stoodBot(), legs = fairLegsOf(bot);
    const from = bot.entity.position.clone(), walks = [];
    legs.underground = () => (bot.entity.position.y <= from.y - 10 ? 'stone' : null);
    let release = null;
    bot.pathfinder.setGoal = goal => { if (goal === null) release?.(); };
    legs.shun = () => {};
    const { walk } = land();
    const intoBasin = async (b, goal) => {
        walks.push(goal);
        if (walks.length === 1) {
            // Down the side, in the open, then out onto the dark floor, where it walks to and fro.
            for (let z = 3; z <= 45; z += 3) { b.entity.position = from.offset(0, -6, z); await pause(); }
            let step = 0;
            const pace = setInterval(() => { step++; b.entity.position = from.offset(0, -12, step % 2 ? 50 : 54); }, 2);
            await new Promise(resolve => { release = resolve; });
            clearInterval(pace);
            throw new Error('The goal was changed before it could be completed!');
        }
        if (walks.length === 2) { b.entity.position = from.clone(); return; }
        return walk(b, goal);
    };
    const said = [];
    await walkCorridor(bot, goalAt(808, 8), (b, text) => said.push(text), { walk: intoBasin, survey: landAt(1), watchMs: 1, underMs: 5, hollowMs: 5000, stillMs: 5000 });
    assert.ok(walks[1] instanceof pf.goals.GoalNear && walks[1].y === Math.floor(from.y) && walks[1].z === Math.floor(from.z),
        `the second walk is back up to where the leg began: ${JSON.stringify(walks[1])}`);
    assert.ok(longWalkEndsOf(bot).some(end => end.why === 'climbedBack'));
    assert.ok(!longWalkEndsOf(bot).some(end => end.why === 'wentBack'), 'not back along the open ground of the side');
    assert.equal(corridorLegsOf(bot)[0].why, 'stalled', 'and the way down into it counts as failed');
    assert.ok(leftOf(bot, 808, 8) <= NEAR, 'and the trip goes on');
});

test('a leg that goes down and keeps getting on, or down to low ground it is steered at, is left alone, and a climb back that takes too long is stopped', async () => {
    // Down a slope on its way: under where it began, and nearer its aim with every step.
    const bot = stoodBot();
    let stopped = 0;
    bot.pathfinder.setGoal = goal => { if (goal === null) stopped++; };
    const { walk } = land();
    let first = true;
    const downhill = async (b, goal) => {
        if (!first) return walk(b, goal);
        first = false;
        for (let i = 1; i <= 12; i++) { b.entity.position = b.entity.position.offset(3, -1, 0); await new Promise(resolve => setTimeout(resolve, 25)); }
    };
    await walkCorridor(bot, goalAt(808, 8), () => {}, { walk: downhill, survey: landAt(1), watchMs: 1, hollowMs: 200 });
    assert.equal(stopped, 0);
    assert.ok(!longWalkEndsOf(bot).some(end => end.why === 'climbedBack'));

    // Low ground the leg is steered down to is no hollow: a leg that stops getting on there is stopped as any
    // other is, and nothing is climbed back.
    const low = stoodBot();
    let lowStops = 0, lowRelease = null;
    low.pathfinder.setGoal = goal => { if (goal === null) { lowStops++; lowRelease?.(); } };
    const top = low.entity.position.clone();
    let began = 0, firstLeg = true;
    const valley = async (b, goal) => {
        if (!firstLeg) return walk(b, goal);
        firstLeg = false;
        began = Date.now();
        let step = 0;
        const pace = setInterval(() => { step++; b.entity.position = top.offset(0, -6, step % 2 ? 12 : 22); }, 2);
        await new Promise(resolve => { lowRelease = resolve; });
        clearInterval(pace);
        throw new Error('The goal was changed before it could be completed!');
    };
    await walkCorridor(low, goalAt(808, 8), () => {}, { walk: valley, survey: landAt(-5), watchMs: 1, hollowMs: 20, stillMs: 150 });
    assert.equal(lowStops, 1);
    assert.ok(Date.now() - began >= 150, 'stopped by the time any leg is given, not sooner');
    assert.ok(!longWalkEndsOf(low).some(end => end.why === 'climbedBack'));

    // A climb back that never gets there is stopped, and the trip goes on from where the bot is.
    const other = stoodBot();
    fairLegsOf(other).underground = () => null;    // a hollow open to the sky
    let release = null, stops = 0;
    other.pathfinder.setGoal = goal => { if (goal === null) { stops++; release?.(); } };
    const start = other.entity.position.clone(), goals = [];
    const noWayBack = async (b, goal) => {
        goals.push(goal);
        if (goals.length > 2) return walk(b, goal);
        let step = 0;
        const pace = goals.length === 1 ? setInterval(() => { step++; b.entity.position = start.offset(0, -6, step % 2 ? 12 : 22); }, 2) : setInterval(() => {}, 5);
        await new Promise(resolve => { release = resolve; });
        clearInterval(pace);
        throw new Error('The goal was changed before it could be completed!');
    };
    await walkCorridor(other, goalAt(808, 8), () => {}, { walk: noWayBack, survey: landAt(1), watchMs: 1, hollowMs: 20, backMs: 200, stillMs: 5000 });
    assert.equal(stops, 2, 'the leg, and then the climb back');
    assert.ok(leftOf(other, 808, 8) <= NEAR);
});

test('the land seen far off is taken in while a leg is walked, not only between legs', async () => {
    const bot = stoodBot(), { walk } = land();
    const slow = async (b, goal) => { await new Promise(resolve => setTimeout(resolve, 30)); return walk(b, goal); };
    let surveys = 0, glances = 0;
    const realNow = Date.now;
    // A second goes by at each look, so every look of the watch is a glance.
    let clock = realNow();
    Date.now = () => (clock += 1000);
    try {
        await walkCorridor(bot, goalAt(808, 8), () => {}, {
            walk: slow, watchMs: 1, stillMs: 1e9, mostMs: 1e9,
            survey: () => { surveys++; },
            glance: (b, map) => { assert.equal(map, tileMapOf(bot)); glances++; },
        });
    } finally {
        Date.now = realNow;
    }
    assert.ok(surveys >= 10, `${surveys} surveys`);
    assert.ok(glances > surveys, `${glances} glances over ${surveys} legs`);
});

test('the bot looks round before its first plan and after a leg that failed, and plans on what the looks showed', async () => {
    // A wall across the way, as the walk finds it: tiles x 20 are shut for z from -12 to 6.
    const bot = stoodBot(), { walk } = land({ shut: (tx, tz) => tx === 20 && tz >= -12 && tz <= 6, reach: 4 });
    const rounds = [];
    let glances = 0;
    const lookRound = async (b, each) => {
        rounds.push(corridorLegsOf(bot).length);
        const plansBefore = corridorPlanOf(bot);
        each();
        each();
        // What a look shows is in the map before the plan that follows is made.
        assert.equal(corridorPlanOf(bot), plansBefore);
    };
    await walkCorridor(bot, goalAt(808, 8), () => {}, { walk, ...FAST, lookRound, glance: () => { glances++; } });
    assert.ok(leftOf(bot, 808, 8) <= NEAR, 'arrived');
    const record = corridorLegsOf(bot), failed = record.filter(leg => leg.why).length;
    assert.ok(failed >= 1, 'a leg failed at the wall');
    assert.equal(rounds[0], 0, 'looked round before the first plan');
    assert.equal(rounds.length, 1 + failed, `once setting out and once for each of ${failed} failed legs: ${rounds}`);
    for (const legsThen of rounds.slice(1)) assert.ok(record[legsThen - 1].why, 'each later look round follows a leg that failed');
    // The way faced is looked at as well as each way turned to.
    assert.ok(glances >= 3 * rounds.length, `${glances} glances in ${rounds.length} looks round`);

    // A look round that the land makes nothing of, or that fails, doesn't stop the walk.
    const other = stoodBot(), open = land();
    await walkCorridor(other, goalAt(808, 8), () => {}, { walk: open.walk, ...FAST, lookRound: async () => { throw new Error('no head to turn'); } });
    assert.ok(leftOf(other, 808, 8) <= NEAR, 'arrived without it');
});

test('a walk that something changes for on the way stops and hands the trip back, once', async () => {
    const bot = stoodBot(), { walk } = land();
    let health = 20;
    // The bot is hurt once it has gone 200 blocks.
    const handBack = b => ({ health: b.entity.position.x > 200 ? (health = 5) : health, food: 20, timeOfDay: 6000, players: [] });
    const said = [];
    await walkCorridor(bot, goalAt(808, 8), (b, text) => said.push(text), { walk, handBack, ...FAST });
    assert.equal(longWalkEndsOf(bot).at(-1).why, 'handBack');
    const x = bot.entity.position.x;
    assert.ok(x > 200 && x < 300, `it stopped soon after it was hurt, at x ${x}`);
    assert.match(said.at(-1), /^Stopped the walk with \d+ blocks to go: it is hurt \(5 of 20 health\)/);
    assert.match(takeHandBack(bot), /it is hurt/);
    assert.equal(takeHandBack(bot), null, 'told once');
    // Sent on again, the same trip goes on to the end.
    await walkCorridor(bot, goalAt(808, 8), () => {}, { walk, handBack, ...FAST });
    assert.equal(longWalkEndsOf(bot).at(-1).why, 'near');
    // Hurt when it set out, a new trip doesn't stop for it.
    const hurt = stoodBot();
    await walkCorridor(hurt, goalAt(808, 8), () => {}, { walk: land().walk, handBack: () => ({ health: 5, food: 20, timeOfDay: 6000, players: [] }), ...FAST });
    assert.equal(longWalkEndsOf(hurt).at(-1).why, 'near');
});
