// SPDX-License-Identifier: CC0-1.0
// The navigator: long trips follow the trail the bot has walked.
//
// These tests lay a real trail by walking a pretend bot, then hand the navigator pretend legs: a tiny
// stand-in for the pathfinder that can say "yes, I can walk there without digging" and move. Each test
// decides what the pretend world lets the legs do (a wall here, nothing there), so no server is needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrail } from '../../src/agent/memory/trail.js';
import { createThings } from '../../src/agent/memory/things.js';
import { createCells } from '../../src/agent/memory/cells.js';
import { createNavigator, targetOf } from '../../src/agent/memory/navigator.js';

const SCOPE = 'local:55916/w1/overworld';
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const at = (x, z, y = 64) => ({ x, y, z });

function clock(start = 1_000_000) {
    let t = start;
    const now = () => t;
    now.advance = ms => { t += ms; };
    return now;
}

/** Walks a pretend bot through the corners in straight lines, a quarter block per game tick. */
function walk(trail, now, corners) {
    let p = corners[0];
    trail.visit(p);
    for (const corner of corners.slice(1)) {
        const steps = Math.max(1, Math.round(dist(p, corner) / 0.25));
        const from = p;
        for (let i = 1; i <= steps; i++) {
            const f = i / steps;
            p = { x: from.x + (corner.x - from.x) * f, y: from.y + (corner.y - from.y) * f, z: from.z + (corner.z - from.z) * f };
            now.advance(50);
            trail.visit(p);
        }
    }
}

/** A memory with a trail laid along the given walks. Each walk is its own stretch unless it meets an older one. */
function laid(...walks) {
    const now = clock();
    const trail = createTrail({ scope: SCOPE, now });
    for (const corners of walks) { trail.breakStretch(); walk(trail, now, corners); }
    return { trail, things: createThings({ scope: SCOPE, now }), now };
}

/** Puts the pretend bot at a spot, the way a fresh session finds itself standing somewhere. */
function stand(memory, pos) {
    memory.trail.breakStretch();
    memory.trail.visit(pos);
    return pos;
}

/**
 * Pretend legs. `open(a, b)` says whether the straight way between two spots can be walked without
 * digging; `through(a, b)` says whether an ordinary path (one that may dig) gets there, and `detour(a, b)`
 * how long that path is, in blocks (the straight line, unless a test says otherwise). `short` is how far from a spot
 * a walk to it stops.
 */
function legs(start, { open = () => true, through = () => false, detour = dist, planReach = 30, short = 0 } = {}) {
    let pos = { ...start };
    let interrupted = false;
    const walked = [], plans = [];
    const can = p => dist(pos, p) <= planReach && open(pos, p);
    const moveTo = (p, extra = {}) => {
        const f = dist(pos, p) > short ? 1 - short / dist(pos, p) : 0;
        const to = { x: pos.x + (p.x - pos.x) * f, y: pos.y + (p.y - pos.y) * f, z: pos.z + (p.z - pos.z) * f };
        walked.push({ from: pos, to, ...extra });
        pos = to;
    };
    return {
        walked, plans,
        get pos() { return pos; },
        interrupt() { interrupted = true; },
        position: () => ({ ...pos }),
        interrupted: () => interrupted,
        canWalkTo: async (p, budgetMs) => { plans.push({ to: p, ok: can(p), budgetMs }); return can(p); },
        walkTo: async p => { if (!can(p)) throw new Error('No path'); moveTo(p); },
        pushThrough: async (p, budgetMs, atMost = Infinity) => {
            if (!through(pos, p) || detour(pos, p) > atMost) return false;
            moveTo(p, { dug: true });
            return true;
        },
    };
}

/** Does the straight line from a to b cross the wall at `x`, between z `from` and z `to`? */
const crossesX = (x, from, to) => (a, b) => {
    if ((a.x - x) * (b.x - x) >= 0) return false;
    const z = a.z + (b.z - a.z) * ((x - a.x) / (b.x - a.x));
    return z >= from && z <= to;
};
/** The same for a wall along `z`, between x `from` and x `to`. */
const crossesZ = (z, from, to) => (a, b) => {
    if ((a.z - z) * (b.z - z) >= 0) return false;
    const x = a.x + (b.x - a.x) * ((z - a.z) / (b.z - a.z));
    return x >= from && x <= to;
};

test('a long way the bot knows is walked in hops of about 20 blocks, to the crumb nearest the target', async () => {
    const memory = laid([at(0, 0), at(100, 0)]);
    const body = legs(stand(memory, at(0.5, 2)));
    const said = [];
    const result = await createNavigator({ memory, legs: body }).follow({ x: 100, y: 64, z: 0, range: 2 }, { say: text => said.push(text) });

    assert.equal(result.followed, true);
    assert.equal(result.reached, 'end');
    assert.ok(dist(body.pos, at(100, 0)) <= 2, `ended at ${JSON.stringify(body.pos)}`);
    assert.ok(body.walked.length >= 5 && body.walked.length <= 7, `${body.walked.length} hops`);
    for (const hop of body.walked) assert.ok(dist(hop.from, hop.to) <= 20.5, 'no hop is longer than the pathfinder plans well');
    assert.ok(body.walked.every(hop => !hop.dug), 'nothing was dug');
    assert.match(said.join('\n'), /way you have walked before/);
});

test('with no trail near the bot, or no trail at all, nothing happens and travel is left as it was', async () => {
    const empty = { trail: createTrail({ scope: SCOPE }), things: createThings({ scope: SCOPE }) };
    const idle = legs(at(0, 0));
    assert.equal((await createNavigator({ memory: empty, legs: idle }).follow({ x: 50, y: 64, z: 0, range: 2 })).followed, false);

    const memory = laid([at(0, 0), at(100, 0)]);
    const far = legs(stand(memory, at(0, 120))); // further from every crumb than the trail is ever joined from
    const result = await createNavigator({ memory, legs: far }).follow({ x: 100, y: 64, z: 0, range: 2 });
    assert.equal(result.followed, false);
    assert.equal(far.walked.length + idle.walked.length, 0);
    assert.equal(far.plans.length + idle.plans.length, 0, 'it never even asked the pathfinder');
});

test('a way that doubles back is cut short where the far end is close and walkable', async () => {
    // East 40, across 8, back west 40: the end is 8 blocks from the start over open ground.
    const memory = laid([at(0, 0), at(40, 0), at(40, 8), at(0, 8)]);
    const body = legs(stand(memory, at(0, 0)));
    const result = await createNavigator({ memory, legs: body }).follow({ x: 0, y: 64, z: 8, range: 1 });

    assert.equal(result.reached, 'end');
    assert.equal(body.walked.length, 1, 'one hop, straight across');
    assert.ok(dist(body.pos, at(0, 8)) <= 1.5);
});

test('with rock between the two arms, the same way is followed round, and never through', async () => {
    const memory = laid([at(0, 0), at(40, 0), at(40, 8), at(0, 8)]);
    const wall = crossesZ(4, -10, 38); // rock between the arms, open only at the far end
    const body = legs(stand(memory, at(0, 0)), { open: (a, b) => !wall(a, b) });
    const result = await createNavigator({ memory, legs: body }).follow({ x: 0, y: 64, z: 8, range: 1 });

    assert.equal(result.reached, 'end');
    assert.ok(dist(body.pos, at(0, 8)) <= 1.5, `ended at ${JSON.stringify(body.pos)}`);
    for (const hop of body.walked) assert.ok(!wall(hop.from, hop.to), 'no hop crosses the rock');
    assert.ok(body.walked.every(hop => !hop.dug));
    // Trying the short cut and finding rock costs a plan each time, so it must not be tried at every hop.
    assert.ok(body.plans.filter(plan => !plan.ok).length <= 4, `${body.plans.filter(plan => !plan.ok).length} failed plans`);
});

test('a place the bot walked to is a place the trail leads to, though its last crumb lies short of it', async () => {
    // The same two arms with rock between them. The walk back west ends most of a crumb's spacing past its last
    // crumb, and the way there is asked for by the block the bot stopped in, whose corner is farther still.
    const stop = at(0.9, 8.5), block = { x: 0, y: 64, z: 8 };
    const memory = laid([at(0.5, 0.5), at(41, 0.5), at(41, 8.5), stop]);
    const last = memory.trail.nearest(stop, { maxDistance: 8 });
    assert.ok(dist(last, stop) > 3 && dist(last, stop) < 4, `the last crumb is ${dist(last, stop).toFixed(2)} short of where the walk ended`);
    assert.ok(dist(last, block) > 4.5, `and ${dist(last, block).toFixed(2)} from the block's corner`);
    const wall = crossesZ(4, -10, 38);
    const body = legs(stand(memory, at(0.5, 0.5)), { open: (a, b) => !wall(a, b) });
    const result = await createNavigator({ memory, legs: body }).follow(block);

    assert.equal(result.followed, true, `the way round is known: ${JSON.stringify(result)}`);
    assert.equal(result.reached, 'end');
    assert.ok(dist(body.pos, last) <= 0.5, `ended at ${JSON.stringify(body.pos)}`);
    for (const hop of body.walked) assert.ok(!wall(hop.from, hop.to), 'no hop crosses the rock');
});

test('at the end of the way, a block short of its last crumb, the bot is there: it does not go back for the trail', async () => {
    // The last crumb is just near enough to the target to count as being there. A walk to a crumb ends within a block
    // of it, so the bot stops a little further off than that.
    const memory = laid([at(60.5, 0.5), at(0.5, 0.5)]);
    const target = { x: -4, y: 64, z: 0 }, last = memory.trail.nearest(target);
    assert.ok(dist(last, target) > 4.5 && dist(last, target) <= 5.5, `the last crumb is ${dist(last, target).toFixed(2)} from the target`);
    const body = legs(stand(memory, at(60.5, 0.5)), { short: 1, through: () => true });
    const result = await createNavigator({ memory, legs: body }).follow(target);

    assert.ok(dist(body.pos, target) > 5.5, `it stopped ${dist(body.pos, target).toFixed(2)} from the target`);
    assert.equal(result.reached, 'end', JSON.stringify(result));
    assert.equal(result.rejoins, undefined);
    assert.ok(body.walked.every(hop => hop.to.x < hop.from.x), 'and never turned round');
});

test('a remembered thing is approached from where it was seen, not from the crumb nearest to it', async () => {
    // Two tunnels side by side, joined at the west end. The chest was seen from tunnel A; tunnel B
    // passes right behind its wall.
    const memory = laid([at(30, 0), at(0, 0), at(0, 10), at(30, 10)]);
    const seenFrom = memory.trail.nearest(at(28, 0)).id;
    memory.things.see({ x: 30, y: 64, z: 7 }, 'chest', { from: seenFrom, fromDistance: 7 });
    assert.equal(Math.round(memory.trail.nearest({ x: 30, y: 64, z: 7 }).z), 10, 'the nearest crumb really is in tunnel B');

    const body = legs(stand(memory, at(0, 10)));
    const result = await createNavigator({ memory, legs: body }).follow({ x: 30, y: 64, z: 7, range: 4 });
    assert.equal(result.reached, 'end');
    assert.equal(Math.round(body.pos.z), 0, `ended at ${JSON.stringify(body.pos)}: tunnel A`);
    assert.ok(body.pos.x >= 24, 'at its far end, where the chest was seen from');
});

test('a blocked way is marked and said, and the bot goes round by another way it knows', async () => {
    // A direct way east, and a longer way round to the same spot.
    const memory = laid([at(0, 0), at(40, 0), at(40, 12), at(0, 12), at(0, 0)]);
    const wall = crossesX(22, -3, 3); // someone walled up the direct way
    const body = legs(stand(memory, at(0, 0)), { open: (a, b) => !wall(a, b) });
    const said = [];
    const result = await createNavigator({ memory, legs: body }).follow({ x: 40, y: 64, z: 0, range: 1 }, { say: text => said.push(text) });

    assert.equal(result.reached, 'end');
    assert.ok(dist(body.pos, at(40, 0)) <= 1.5);
    for (const hop of body.walked) assert.ok(!wall(hop.from, hop.to), 'it never went through the wall');
    assert.match(said.join('\n'), /blocked near \d+, 64, 0/);
    assert.match(said.join('\n'), /Going around/);
    const before = memory.trail.nearest(at(20, 0)), after = memory.trail.nearest(at(24, 0));
    assert.equal(memory.trail.get(before.id).links.find(link => link.to === after.id).blocked, true, 'the link is remembered as blocked');
    assert.equal(memory.trail.route(before.id, after.id).ids.length > 2, true, 'and routes now avoid it');
});

test('with no other way known, the bot pushes on to the next crumb by an ordinary path, then carries on', async () => {
    const memory = laid([at(0, 0), at(60, 0)]);
    const wall = crossesX(22, -3, 3);
    const body = legs(stand(memory, at(0, 0)), { open: (a, b) => !wall(a, b), through: () => true });
    const said = [];
    const result = await createNavigator({ memory, legs: body }).follow({ x: 60, y: 64, z: 0, range: 1 }, { say: text => said.push(text) });

    assert.equal(result.reached, 'end');
    assert.equal(body.walked.filter(hop => hop.dug).length, 1, 'one stretch by an ordinary path');
    assert.match(said.join('\n'), /blocked near/);
    assert.doesNotMatch(said.join('\n'), /Going around/);
});

test('a spot past a blockage that only a long way round reaches is not pushed on to: the trail is left there', async () => {
    // A wall across the way, with an ordinary path to every spot beyond it, each two hundred blocks long:
    // round the wall's far end.
    const memory = laid([at(0, 0), at(60, 0)]);
    const wall = crossesX(22, -3, 3);
    const body = legs(stand(memory, at(0, 0)), { open: (a, b) => !wall(a, b), through: () => true, detour: () => 200 });
    const result = await createNavigator({ memory, legs: body }).follow({ x: 60, y: 64, z: 0, range: 1 });

    assert.equal(result.reached, 'part');
    assert.equal(result.reason, 'blocked');
    assert.equal(body.walked.filter(hop => hop.dug).length, 0, 'no long way round to get back on the old way');
    assert.ok(dist(body.pos, at(20, 0)) <= 1, 'it is standing at the last crumb before the wall');
});

test('past a blockage it aims for the farthest spot ahead that is close, not back onto the old route', async () => {
    // A corridor out and back, the two arms side by side. The bot is half-way down the second arm,
    // going back to the start, and finds it walled up. The start is close by through the side wall;
    // the next spot on its old route is the long way round.
    const memory = laid([at(0, 0), at(40, 0), at(40, 6), at(0, 6)]);
    const sideWall = crossesZ(3, -5, 39.5), newWall = crossesX(21, 5, 7);
    const body = legs(stand(memory, at(0, 6)), { open: (a, b) => !sideWall(a, b) && !newWall(a, b), through: (a, b) => !newWall(a, b) });
    const result = await createNavigator({ memory, legs: body }).follow({ x: 0, y: 64, z: 0, range: 1 });

    assert.equal(result.reached, 'end');
    assert.ok(dist(body.pos, at(0, 0)) <= 1.5);
    const push = body.walked.find(hop => hop.dug);
    assert.ok(Math.round(push.to.z) === 0 && push.to.x < 10, `it pushed through to ${JSON.stringify(push.to)}: the first arm, near where it was going`);
    assert.ok(Math.max(...body.walked.map(hop => hop.to.x)) < 21, 'and never went round to the far side of the wall');
});

test('when the next spots past a blockage can\'t be reached either, it joins the way further on', async () => {
    // The top of a staircase plugged with a pond over it: the next spots are under the plug, and only a short
    // way dug beside it reaches the way, some spots lower down.
    const memory = laid([at(0, 0), at(60, 0)]);
    const wall = crossesX(22, -3, 3);
    const body = legs(stand(memory, at(0, 0)), { open: (a, b) => !wall(a, b), through: (a, b) => b.x >= 34 });
    const result = await createNavigator({ memory, legs: body }).follow({ x: 60, y: 64, z: 0, range: 1 });

    assert.equal(result.reached, 'end');
    const push = body.walked.find(hop => hop.dug);
    assert.ok(push && push.to.x >= 34, `it joined the way further on, at ${JSON.stringify(push?.to)}`);
});

test('blocked with no way round and no way through, it stops where it is and says how far it got', async () => {
    const memory = laid([at(0, 0), at(60, 0)]);
    const wall = crossesX(22, -3, 3);
    const body = legs(stand(memory, at(0, 0)), { open: (a, b) => !wall(a, b) });
    const result = await createNavigator({ memory, legs: body }).follow({ x: 60, y: 64, z: 0, range: 1 });

    assert.equal(result.followed, true);
    assert.equal(result.reached, 'part');
    assert.equal(result.reason, 'blocked');
    assert.ok(dist(body.pos, at(20, 0)) <= 1, 'it is standing at the last crumb before the wall');
});

test('an interrupt ends the trip at once, as an error the caller sees', async () => {
    const memory = laid([at(0, 0), at(100, 0)]);
    const body = legs(stand(memory, at(0, 0)));
    const walkTo = body.walkTo;
    body.walkTo = async p => { await walkTo(p); body.interrupt(); };
    await assert.rejects(createNavigator({ memory, legs: body }).follow({ x: 100, y: 64, z: 0, range: 1 }), /interrupted/);
    assert.equal(body.walked.length, 1, 'it stopped after the hop it was on');
});

test('a trip the trail cannot shorten is left to ordinary travel', async () => {
    const memory = laid([at(0, 0), at(40, 0)]);
    // The target is far off to the side: no crumb is meaningfully nearer to it than the bot is.
    const body = legs(stand(memory, at(0, 0)));
    assert.equal((await createNavigator({ memory, legs: body }).follow({ x: 20, y: 64, z: -300, range: 2 })).followed, false);
    // Already there: nothing to do.
    assert.equal((await createNavigator({ memory, legs: body }).follow({ x: 1, y: 64, z: 0, range: 4 })).followed, false);
    assert.equal(body.walked.length, 0);
});

test('where the trail ends short of the target, it is followed as far as it helps', async () => {
    const memory = laid([at(0, 0), at(60, 0)]);
    const body = legs(stand(memory, at(0, 0)));
    const result = await createNavigator({ memory, legs: body }).follow({ x: 200, y: 64, z: 0, range: 2 });
    assert.equal(result.reached, 'end');
    assert.ok(dist(body.pos, at(60, 0)) <= 1.5, 'it is at the end of the trail, 140 blocks from the target; the rest is ordinary travel');
});

test('a bot set down beside the trail, on a spot it has never walked, still joins it', async () => {
    const memory = laid([at(0, 0), at(60, 0)]);
    const body = legs(stand(memory, at(10, 6))); // six blocks off: a crumb of its own, linked to nothing
    const result = await createNavigator({ memory, legs: body }).follow({ x: 60, y: 64, z: 0, range: 1 });
    assert.equal(result.reached, 'end');
    assert.ok(dist(body.pos, at(60, 0)) <= 1.5);
});

test('one trip at a time: a hop never starts another trip', async () => {
    const memory = laid([at(0, 0), at(60, 0)]);
    const body = legs(stand(memory, at(0, 0)));
    const navigator = createNavigator({ memory, legs: body });
    const first = navigator.follow({ x: 60, y: 64, z: 0, range: 1 });
    assert.deepEqual(await navigator.follow({ x: 60, y: 64, z: 0, range: 1 }), { followed: false, reason: 'busy' });
    assert.equal((await first).reached, 'end');
});

/** Open flat ground the bot has seen all of: grass at 63, looked down on from eye height. */
function flatGround(cells, { from = -10, to = 30 } = {}) {
    for (let x = from; x <= to; x++) for (let z = from; z <= to; z++) {
        cells.write(x, 63, z, 'grass_block');
        cells.sawEmpty(x, 64, z, 65);
    }
}

test('a spot a few steps ahead over open ground the bot sees is walked to, not reached back along the trail', async () => {
    // The bot walked east and stopped. Its next errand is just out of reach (a block to place, say, from four
    // blocks away), over open ground. A crumb behind the bot is near enough to it to count as being there.
    const memory = laid([at(0.5, 0.5), at(10.5, 0.5)]);
    memory.cells = createCells();
    flatGround(memory.cells);
    const blocksWay = name => name === 'dirt' || name === 'grass_block';
    for (const target of [at(11, 5), at(11, -5), at(13, 4)]) {
        const body = legs(at(10.5, 0.5));
        const result = await createNavigator({ memory, legs: body, blocksWay }).follow({ ...target, range: 4 });
        assert.deepEqual(body.walked, [], `${JSON.stringify(target)}: it walked nowhere first`);
        assert.equal(result.followed, false);
    }
});

test('a near spot past a wall, a drop or ground the bot never saw is still reached by the way it knows', async () => {
    // Round three sides of a square: the end is four blocks from where the bot stands, and 44 on foot.
    const between = { wall: cells => { for (let x = -5; x <= 15; x++) for (const y of [64, 65]) cells.write(x, y, 2, 'dirt'); },
        trench: cells => { for (let x = -5; x <= 15; x++) cells.write(x, 63, 2, 'air'); },
        unseen: null };
    const blocksWay = name => name === 'dirt' || name === 'grass_block';
    for (const [what, change] of Object.entries(between)) {
        const memory = laid([at(0.5, 0.5), at(20.5, 0.5), at(20.5, 4.5), at(0.5, 4.5)]);
        memory.cells = createCells();
        if (change) { flatGround(memory.cells); change(memory.cells); }
        const across = crossesZ(2.5, -5, 16);
        const body = legs(stand(memory, at(0.5, 0.5)), { open: (a, b) => !across(a, b) });
        const result = await createNavigator({ memory, legs: body, blocksWay }).follow({ x: 0, y: 64, z: 4, range: 0 });
        assert.equal(result.reached, 'end', `${what}: ${JSON.stringify(result)}`);
        assert.ok(body.walked.length > 1, `${what}: walked round`);
    }
});

test('a crumb close to the target but behind a wall the bot remembers is not a way there', async () => {
    // The bot walked one arm of a corridor and round the corner. The target is at the far end of the
    // other arm, which it has not walked: straight ahead, and two blocks from where it started, through
    // the wall between the arms. It saw that wall. Going back to the start would be going the wrong way.
    const memory = laid([at(0, 0), at(40, 0), at(40, 2)]);
    memory.cells = createCells();
    for (let x = 0; x < 40; x++) for (const y of [64, 65]) memory.cells.write(x, y, 1, 'dirt');
    const body = legs(at(40, 2));
    const navigator = createNavigator({ memory, legs: body, blocksWay: name => name === 'dirt' });
    // Not the start, two blocks from the target. And not a spot half-way back along the arm it walked
    // either, though that one is 20 blocks closer to the target: the same wall is still in between.
    assert.equal((await navigator.follow({ x: 0, y: 64, z: 2, range: 0 })).followed, false);
    assert.equal(body.walked.length, 0);

    // With no wall remembered there, the same spot counts as being there, and the known way is taken.
    const open = laid([at(0, 0), at(40, 0), at(40, 2)]);
    open.cells = createCells();
    const free = legs(at(40, 2));
    const result = await createNavigator({ memory: open, legs: free, blocksWay: name => name === 'dirt' }).follow({ x: 0, y: 64, z: 2, range: 0 });
    assert.equal(result.reached, 'end');
    assert.ok(dist(free.pos, at(0, 0)) <= 1.5);
});

test('a known way that ends short is only taken when it is a fairly direct way to get much closer', async () => {
    // The trail runs 100 blocks east, 40 across, and 100 back: its end is 40 blocks from its start.
    const memory = laid([at(0, 0), at(100, 0), at(100, 40), at(0, 40)]);
    const body = legs(stand(memory, at(0, 0)));
    // The target is 80 blocks away, straight past that end. The trail would bring the bot 40 blocks
    // closer, by walking 240. Ordinary travel should just set off.
    assert.equal((await createNavigator({ memory, legs: body }).follow({ x: 0, y: 64, z: 80, range: 2 })).followed, false);
    assert.equal(body.walked.length, 0);
    // The far end of the trail itself is a place the bot has been, however long the way round is.
    // (Here the way is open, so it is cut short. With rock in between it would be walked in full.)
    const result = await createNavigator({ memory, legs: body }).follow({ x: 0, y: 64, z: 40, range: 1 });
    assert.equal(result.reached, 'end');
});

test('targetOf reads a fixed spot out of a pathfinder goal, and nothing out of a moving or inverted one', () => {
    assert.deepEqual(targetOf({ x: 5, y: 64, z: -3, rangeSq: 16 }), { x: 5, y: 64, z: -3, range: 4 });
    assert.deepEqual(targetOf({ x: 5, y: 64, z: -3 }), { x: 5, y: 64, z: -3, range: 0 });
    assert.equal(targetOf({ x: 5, y: 64, z: -3, climbsOut: true }), null, 'a climb out of a hollow may end somewhere else');
    assert.equal(targetOf({ x: 5, y: 64, z: -3, rangeSq: 9, stands: new Set(['4,64,-3']) }), null, 'a place to stand is one of those cells, and not anywhere near the spot');
    assert.equal(targetOf({ x: 5, y: 64, z: -3, rangeSq: 4, entity: {} }), null, 'following something that moves');
    assert.equal(targetOf({ goal: { x: 5, y: 64, z: -3 } }), null, 'moving away from somewhere');
    assert.equal(targetOf({ x: 5, z: -3 }), null, 'no height given');
    assert.equal(targetOf(null), null);
});

test('a way that leads deeper into a priced place (a danger zone) is left to ordinary travel; one leading out is followed', async () => {
    // A place priced 20 at its middle, at x 50, falling to nothing 15 blocks out.
    const priceAt = p => Math.max(0, 20 * (1 - Math.hypot(p.x - 50, p.z) / 15));
    const memory = laid([at(0, 0), at(100, 0)]);

    const through = legs(stand(memory, at(0.5, 2)));
    const result = await createNavigator({ memory, legs: through, priceAt }).follow({ x: 100, y: 64, z: 0, range: 2 });
    assert.equal(result.followed, false, 'the way runs through the middle of it');
    assert.equal(through.walked.length, 0);

    const unpriced = legs(stand(memory, at(0.5, 2)));
    assert.equal((await createNavigator({ memory, legs: unpriced, priceAt: () => 0 }).follow({ x: 100, y: 64, z: 0, range: 2 })).followed, true);

    const inside = legs(stand(memory, at(50.5, 1)));
    const out = await createNavigator({ memory, legs: inside, priceAt }).follow({ x: 100, y: 64, z: 0, range: 2 });
    assert.equal(out.followed, true, 'from inside, the way out is followed');
    assert.equal(out.reached, 'end');
});

test('a way that starts inside a priced place is not walked into from outside it; from inside, it is the way out', async () => {
    // A place priced the same all through (a protected area), from x 40 to 48. The bot once walked from the
    // middle of it out to the east, so no step along that way goes up in price: getting onto it does.
    const priceAt = p => (p.x >= 40 && p.x < 49 && Math.abs(p.z) <= 4 ? 16 : 0);
    const memory = laid([at(44, 0), at(100, 0)]);

    const outside = legs(stand(memory, at(38.5, 1)));
    const result = await createNavigator({ memory, legs: outside, priceAt }).follow({ x: 100, y: 64, z: 0, range: 2 });
    assert.equal(result.followed, false, 'joining the way means walking into the place');
    assert.equal(outside.walked.length, 0);

    const unpriced = legs(stand(memory, at(38.5, 1)));
    assert.equal((await createNavigator({ memory, legs: unpriced, priceAt: () => 0 }).follow({ x: 100, y: 64, z: 0, range: 2 })).followed, true,
        'with nothing priced there, the same way is joined and followed');

    const inside = legs(stand(memory, at(42.5, 1)));
    const out = await createNavigator({ memory, legs: inside, priceAt }).follow({ x: 100, y: 64, z: 0, range: 2 });
    assert.equal(out.followed, true, 'from inside, the way out is followed');
    assert.equal(out.reached, 'end');
});

test('a way that ends in a place the bot turned back from is not followed, from inside it either; one leading out of it is', async () => {
    // A place the bot gave up on, six blocks round x 50, priced the same all through. The trail runs through it.
    const givenUpAt = p => Math.abs(p.x - 50) <= 6;
    const priceAt = p => (givenUpAt(p) ? 20 : 0);
    const memory = laid([at(0, 0), at(100, 0)]);

    // Standing just inside it, where a way deeper in costs no more at its end than at its start.
    const deeper = legs(stand(memory, at(45.5, 1)));
    const result = await createNavigator({ memory, legs: deeper, priceAt, givenUpAt }).follow({ x: 54, y: 64, z: 0, range: 2 });
    assert.equal(result.followed, false, 'the way ends in the place');
    assert.equal(deeper.walked.length, 0);

    const out = legs(stand(memory, at(45.5, 1)));
    const left = await createNavigator({ memory, legs: out, priceAt, givenUpAt }).follow({ x: 100, y: 64, z: 0, range: 2 });
    assert.equal(left.followed, true, 'the way through and out the far side is followed');
    assert.equal(left.reached, 'end');
});

/** A wall across x = 22, from z -3 to 3, two high, remembered: `tag` marks it as seen put up. */
function rememberWall(memory, name, { tag = null, x = 22 } = {}) {
    memory.cells ??= createCells();
    for (let z = -3; z <= 3; z++) for (const y of [64, 65]) {
        memory.cells.write(x, y, z, name);
        if (tag) memory.cells.tag(x, y, z, tag);
    }
}
const someone = cell => (cell.name === 'oak_planks' ? { why: 'built', text: 'I saw someone put it there' } : null);
const blocksSolid = name => name !== 'oak_door' && name !== 'air';

test('a way someone walled up since the bot walked it is found from memory before setting off, and gone round', async () => {
    const memory = laid([at(0, 0), at(40, 0), at(40, 12), at(0, 12), at(0, 0)]);
    rememberWall(memory, 'oak_planks', { tag: 'built' });
    const wall = crossesX(22, -3, 3);
    const body = legs(stand(memory, at(0, 0)), { open: (a, b) => !wall(a, b), through: () => true });
    const said = [];
    const result = await createNavigator({ memory, legs: body, blocksWay: blocksSolid, ownerOf: someone })
        .follow({ x: 40, y: 64, z: 0, range: 1 }, { say: text => said.push(text) });

    assert.equal(result.reached, 'end');
    assert.ok(body.plans.every(plan => !(plan.to.x > 22 && plan.to.x < 30 && Math.abs(plan.to.z) < 3)), 'never even planned a hop past it');
    assert.ok(body.walked.every(hop => !wall(hop.from, hop.to)), 'never went through it');
    assert.ok(Math.min(...body.walked.map(hop => hop.to.x)) >= 0);
    assert.equal(body.walked.filter(hop => hop.dug).length, 0, 'dug nothing');
    assert.match(said.join('\n'), /blocked near 2\d, 64, -?\d: oak_planks someone built\./);
    assert.match(said.join('\n'), /won't dig past or round it/);
    assert.equal(result.noDigging, true, 'and the rest of the trip digs nothing either');
});

test('a wall the bot itself built to stay, across a way it walked before, is gone round like anyone\'s', async () => {
    const memory = laid([at(0, 0), at(40, 0), at(40, 12), at(0, 12), at(0, 0)]);
    rememberWall(memory, 'oak_planks', { tag: 'kept' });
    for (let z = -3; z <= 3; z++) for (const y of [64, 65]) memory.cells.tag(22, y, z, 'kept', 'Steve');
    const wall = crossesX(22, -3, 3);
    const body = legs(stand(memory, at(0, 0)), { open: (a, b) => !wall(a, b), through: () => true });
    const ownerOf = cell => (cell.name === 'oak_planks' ? { why: 'kept', owner: 'Steve', text: 'I built it for Steve' } : null);
    const said = [];
    const result = await createNavigator({ memory, legs: body, blocksWay: blocksSolid, ownerOf })
        .follow({ x: 40, y: 64, z: 0, range: 1 }, { say: text => said.push(text) });

    assert.equal(result.reached, 'end');
    assert.ok(body.plans.every(plan => !(plan.to.x > 22 && plan.to.x < 30 && Math.abs(plan.to.z) < 3)), 'never even planned a hop past it');
    assert.ok(body.walked.every(hop => !wall(hop.from, hop.to)), 'never went through it');
    assert.equal(body.walked.filter(hop => hop.dug).length, 0, 'dug nothing');
    assert.equal(result.noDigging, true, 'and the rest of the trip digs nothing either');
    assert.match(said.join('\n'), /blocked near 2\d, 6\d, -?\d: oak_planks I built for Steve\./);
    assert.match(said.join('\n'), /It is someone's/);
});

test('of a wall the bot built for nobody it doesn\'t say that somebody is to be asked', async () => {
    const memory = laid([at(0, 0), at(40, 0), at(40, 12), at(0, 12), at(0, 0)]), wall = crossesX(22, -3, 3), said = [];
    rememberWall(memory, 'oak_planks', { tag: 'kept' });
    const body = legs(stand(memory, at(0, 0)), { open: (a, b) => !wall(a, b), through: () => true });
    const result = await createNavigator({ memory, legs: body, blocksWay: blocksSolid, ownerOf: () => ({ why: 'kept', owner: null, text: 'I built it to keep' }) })
        .follow({ x: 40, y: 64, z: 0, range: 1 }, { say: text => said.push(text) });
    assert.deepEqual([result.reached, result.noDigging], ['end', true]);
    assert.match(said.join('\n'), /oak_planks I built to keep\.\nIt is my own work, so I won't dig past or round it/);
    assert.doesNotMatch(said.join('\n'), /someone's/);
});

test('blocked by someone\'s build with no other way known, it doesn\'t push through, and says why', async () => {
    const memory = laid([at(0, 0), at(60, 0)]);
    const wall = crossesX(22, -3, 3);
    const body = legs(stand(memory, at(0, 0)), { open: (a, b) => !wall(a, b), through: () => true });
    // Planks across the way, not seen going up: not natural ground, so someone's all the same.
    rememberWall(memory, 'oak_planks');
    const said = [];
    const ownerOf = cell => (cell.name === 'oak_planks' ? { why: 'made', text: "isn't natural ground" } : null);
    const result = await createNavigator({ memory, legs: body, blocksWay: blocksSolid, ownerOf })
        .follow({ x: 60, y: 64, z: 0, range: 1 }, { say: text => said.push(text) });

    assert.equal(result.reason, 'blocked');
    assert.equal(result.noDigging, true);
    assert.equal(body.walked.filter(hop => hop.dug).length, 0, 'no ordinary path that may dig');
    assert.match(said.join('\n'), /oak_planks, which isn't natural ground, so someone's\./);
});

test('gravel that fell across the way is pushed through as before, and named', async () => {
    const memory = laid([at(0, 0), at(60, 0)]);
    rememberWall(memory, 'gravel');
    const wall = crossesX(22, -3, 3);
    const body = legs(stand(memory, at(0, 0)), { open: (a, b) => !wall(a, b), through: () => true });
    const said = [];
    const result = await createNavigator({ memory, legs: body, blocksWay: blocksSolid, ownerOf: someone })
        .follow({ x: 60, y: 64, z: 0, range: 1 }, { say: text => said.push(text) });

    assert.equal(result.reached, 'end');
    assert.equal(result.noDigging, false);
    assert.equal(body.walked.filter(hop => hop.dug).length, 1);
    assert.match(said.join('\n'), /blocked near 2\d, 64, -?\d: gravel that fell in\./);
});

test('a blocker the bot never saw is not named, and a door on the way is called shut', async () => {
    const wall = crossesX(22, -3, 3);
    const unseen = laid([at(0, 0), at(60, 0)]);
    unseen.cells = createCells();
    const said = [];
    await createNavigator({ memory: unseen, legs: legs(stand(unseen, at(0, 0)), { open: (a, b) => !wall(a, b) }), blocksWay: blocksSolid })
        .follow({ x: 60, y: 64, z: 0, range: 1 }, { say: text => said.push(text) });
    assert.match(said.join('\n'), /: something I can't see from here\./);

    const door = laid([at(0, 0), at(60, 0)]);
    door.cells = createCells();
    for (const y of [64, 65]) door.cells.write(22, y, 0, 'oak_door');
    const told = [];
    await createNavigator({ memory: door, legs: legs(stand(door, at(0, 0)), { open: (a, b) => !wall(a, b) }), blocksWay: blocksSolid, isDoor: name => name.endsWith('_door') })
        .follow({ x: 60, y: 64, z: 0, range: 1 }, { say: text => told.push(text) });
    assert.match(told.join('\n'), /: a shut oak_door\./);
});

test('a block the bot remembers on a way, but never saw put up, is not taken for a wall before it gets there', async () => {
    // A straight line between two spots can clip a corner the bot really walked round; only a block seen
    // going up is a sign the way was walled since.
    const memory = laid([at(0, 0), at(60, 0)]);
    rememberWall(memory, 'stone');
    const body = legs(stand(memory, at(0, 0)));
    const said = [];
    const result = await createNavigator({ memory, legs: body, blocksWay: blocksSolid }).follow({ x: 60, y: 64, z: 0, range: 1 }, { say: text => said.push(text) });
    assert.equal(result.reached, 'end');
    assert.deepEqual(said.filter(text => /blocked/.test(text)), []);
});

test('round a corner, a straight line between two spots clipping a block seen built is no wall: the bot walked round it', async () => {
    // East along z 0 to x 20, then north to z -20. The inside of the bend is a block someone put up, seen going
    // up: the straight line between the spots either side of the corner crosses it, the L-shaped way the bot
    // walked does not.
    const memory = laid([at(2, 0), at(20, 0), at(20, -20)]);
    memory.cells = createCells();
    for (let x = 17; x <= 19; x++) for (let z = -3; z <= -1; z++) for (const y of [64, 65]) {
        memory.cells.write(x, y, z, 'oak_planks');
        memory.cells.tag(x, y, z, 'built');
    }
    const body = legs(stand(memory, at(2, 0)));
    const said = [];
    const result = await createNavigator({ memory, legs: body, blocksWay: blocksSolid, ownerOf: someone })
        .follow({ x: 20, y: 64, z: -20, range: 1 }, { say: text => said.push(text) });
    assert.equal(result.reached, 'end');
    assert.deepEqual(said.filter(text => /blocked/.test(text)), []);
    assert.equal(result.noDigging, false);
});

test('set down beside the trail, the bot joins it on its own side of a wall it remembers, not through the wall', async () => {
    // A U-shaped corridor: east along z 0, back west along z 4, dirt between. The bot is set down at the far
    // end, on a spot it never stood on; the nearest crumb is the start, four blocks off through the dirt.
    const memory = laid([at(0, 0), at(40, 0), at(40, 4), at(6, 4)]);
    memory.cells = createCells();
    for (let x = 0; x < 40; x++) for (let z = 1; z <= 3; z++) for (const y of [64, 65]) memory.cells.write(x, y, z, 'dirt');
    const wall = crossesZ(2, -1, 39.5);
    const body = legs(stand(memory, at(0, 4)), { open: (a, b) => !wall(a, b) });
    const result = await createNavigator({ memory, legs: body, blocksWay: blocksSolid }).follow({ x: 0, y: 64, z: 0, range: 1 });
    assert.equal(result.reached, 'end', JSON.stringify(result));
    assert.ok(dist(body.pos, at(0, 0)) <= 1.5);
    assert.ok(Math.max(...body.walked.map(hop => hop.to.x)) >= 38, 'it went round by the corner');
});

/** Walks a pretend bot east along z = 0 from x0 to x1 at height y, then steps off and falls `drop` blocks. */
function walkThenFall(trail, now, x0, x1, y, drop) {
    walk(trail, now, [at(x0, 0, y), at(x1, 0, y)]);
    for (let f = 0.5; f < drop; f += 0.5) { now.advance(50); trail.visit({ x: x1 + 0.5, y: y - f, z: 0 }, { supported: false }); }
    now.advance(50);
    trail.visit(at(x1 + 1, 0, y - drop));
}

test('back up a two-block step it hopped down, the hop up the ledge gets time to find the step', async () => {
    const now = clock();
    const trail = createTrail({ scope: SCOPE, now });
    walkThenFall(trail, now, 0, 40, 66, 2);
    walk(trail, now, [at(41, 0, 64), at(80, 0, 64)]);
    const memory = { trail, things: createThings({ scope: SCOPE, now }), now };
    const body = legs(stand(memory, at(80, 0)));
    const result = await createNavigator({ memory, legs: body }).follow({ x: 0, y: 66, z: 0, range: 0 });
    assert.equal(result.reached, 'end');
    // The hop that goes up the ledge (from below it to above it) is planned with time to look along it
    // for a step; every other hop with the usual time.
    const hops = body.walked.map(hop => ({ ...hop, plan: body.plans.find(plan => plan.ok && plan.to.x === hop.to.x && plan.to.y === hop.to.y) }));
    const up = hops.filter(hop => hop.from.y < 66 && hop.to.y >= 66);
    assert.equal(up.length, 1, 'one hop goes up the ledge');
    assert.equal(up[0].plan.budgetMs, 1500);
    assert.ok(hops.filter(hop => hop !== up[0]).every(hop => hop.plan.budgetMs === 200));
});

test('a ledge with no step up near it is marked one way, said nothing of, and the trail is left there', async () => {
    const now = clock();
    const trail = createTrail({ scope: SCOPE, now });
    walkThenFall(trail, now, 0, 40, 66, 2);
    walk(trail, now, [at(41, 0, 64), at(80, 0, 64)]);
    const memory = { trail, things: createThings({ scope: SCOPE, now }), now };
    const said = [];
    // Nothing reaches the top from below.
    const body = legs(stand(memory, at(80, 0)), { open: (a, b) => !(a.y < 66 && b.y >= 66) });
    const result = await createNavigator({ memory, legs: body }).follow({ x: 0, y: 66, z: 0, range: 0 }, { say: text => said.push(text) });
    assert.equal(result.reached, 'part');
    assert.ok(body.pos.x <= 42 && body.pos.x >= 40, 'it got to the foot of the ledge');
    assert.equal(said.some(text => /blocked/.test(text)), false, 'no blocked way to report');
    const top = trail.nearest(at(40, 0, 66), { maxDistance: 1.5 });
    const foot = trail.nearest(at(41, 0, 64), { maxDistance: 1.5 });
    assert.ok(trail.get(foot.id).links.find(l => l.to === top.id).blocked, 'up is marked');
    assert.equal(trail.get(top.id).links.find(l => l.to === foot.id).blocked, false, 'down is not');
});

test('down a cliff no one climbs, the way back is followed to its foot, and travel does the rest', async () => {
    const now = clock();
    const trail = createTrail({ scope: SCOPE, now });
    walkThenFall(trail, now, 0, 20, 74, 10);
    walk(trail, now, [at(21, 0, 64), at(120, 0, 64)]);
    const memory = { trail, things: createThings({ scope: SCOPE, now }), now };
    const body = legs(stand(memory, at(120, 0)));
    const result = await createNavigator({ memory, legs: body }).follow({ x: 0, y: 74, z: 0, range: 0 });
    assert.equal(result.followed, true);
    assert.ok(body.pos.x <= 24 && body.pos.y === 64, 'at the foot of the cliff, the joined spot nearest the start');
});

test('down a cliff no one climbs, a way up to the trail it came by is found, and that trail followed on', async () => {
    // The trip out went along the top and fell down the cliff at x 20. Back from the far end, the trail is
    // followed to the cliff's foot; the way on is the trail along the top, a few blocks up and over.
    const now = clock();
    const trail = createTrail({ scope: SCOPE, now });
    walkThenFall(trail, now, 0, 20, 74, 10);
    walk(trail, now, [at(21, 0, 64), at(120, 0, 64)]);
    const memory = { trail, things: createThings({ scope: SCOPE, now }), now };
    const said = [];
    // Nothing walks up the cliff, but an ordinary path (one that may dig and build) gets onto the top.
    const body = legs(stand(memory, at(120, 0)), { open: (a, b) => !(a.y < 74 && b.y >= 74), through: (a, b) => b.y >= 74 && b.x <= 20 });
    const result = await createNavigator({ memory, legs: body }).follow({ x: 0, y: 74, z: 0, range: 0 }, { say: text => said.push(text) });
    assert.equal(result.reached, 'end');
    assert.ok(dist(body.pos, at(0, 0, 74)) <= 3, `it got back to the start, at ${JSON.stringify(body.pos)}`);
    assert.equal(body.walked.filter(hop => hop.dug).length, 1, 'by one ordinary path up onto the old trail');
    assert.match(said.join('\n'), /Back on a way you walked before/);
});

test('off its trail, the bot heads for the part that leads on, not for one that leads only back', async () => {
    // A way east, broken where the bot was carried 30 blocks sideways: one piece from the start to x 40 and
    // one from x 40, 30 blocks south, on to the target. Set down at the end of the first piece, the trail
    // that leads on is the second, 30 blocks off.
    const memory = laid([at(0, 0), at(40, 0)], [at(40, 30), at(140, 30)]);
    const body = legs(stand(memory, at(40, 0)), { through: (a, b) => dist(a, b) <= 40 });
    const said = [];
    const result = await createNavigator({ memory, legs: body }).follow({ x: 140, y: 64, z: 30, range: 1 }, { say: text => said.push(text) });
    assert.equal(result.reached, 'end');
    assert.ok(dist(body.pos, at(140, 30)) <= 1.5);
    const push = body.walked.find(hop => hop.dug);
    assert.ok(push && Math.abs(push.to.z - 30) < 1, `it went over to the piece that leads on, at ${JSON.stringify(push?.to)}`);
});

test('off its trail, the bot does not walk into a priced place to get back on it: it joins the part outside', async () => {
    // The same two pieces. The near end of the piece that leads on lies in a place priced the same all through
    // (a protected area), out to x 60; the bot stands outside it.
    const priceAt = p => (p.x >= 30 && p.x <= 60 && p.z >= 24 && p.z <= 36 ? 16 : 0);
    const memory = laid([at(0, 0), at(40, 0)], [at(40, 30), at(140, 30)]);
    const body = legs(stand(memory, at(40, 0)), { through: (a, b) => dist(a, b) <= 40 });
    const result = await createNavigator({ memory, legs: body, priceAt }).follow({ x: 140, y: 64, z: 30, range: 1 });
    assert.equal(result.reached, 'end');
    assert.deepEqual(body.walked.filter(hop => priceAt(hop.to) > 0), [], 'no hop ends in the place');
    const push = body.walked.find(hop => hop.dug);
    assert.ok(push && push.to.x > 60, `it went over to the piece past the place, at ${JSON.stringify(push?.to)}`);
});

test('off its trail, a part that leads on is not joined by a path much longer than the trip is worth', async () => {
    // The same two pieces, with rock between them: an ordinary path to the second piece is three times the
    // straight line to it. With the way on from there, that is far more than the trip straight to the target.
    const memory = laid([at(0, 0), at(40, 0)], [at(40, 30), at(140, 30)]);
    const body = legs(stand(memory, at(40, 0)), { through: () => true, detour: (a, b) => 3 * dist(a, b) });
    const result = await createNavigator({ memory, legs: body }).follow({ x: 140, y: 64, z: 30, range: 1 });
    assert.notEqual(result.reached, 'end');
    assert.equal(body.walked.filter(hop => hop.dug).length, 0, 'it did not go the long way over to the old trail');
});

test('a hop the quick check can\'t plan is checked once more with time to think, and walked, not blocked', async () => {
    const memory = laid([at(0, 0), at(60, 0)]);
    const body = legs(stand(memory, at(0, 0)));
    // The hops past x 20 need more than a quick check's thinking time.
    const canWalkTo = body.canWalkTo;
    body.canWalkTo = async (p, budgetMs) => (p.x > 22 && budgetMs < 1000 ? false : canWalkTo(p, budgetMs));
    const said = [];
    const result = await createNavigator({ memory, legs: body }).follow({ x: 60, y: 64, z: 0, range: 1 }, { say: text => said.push(text) });
    assert.equal(result.reached, 'end');
    assert.doesNotMatch(said.join('\n'), /blocked/);
    assert.ok(body.walked.every(hop => !hop.dug), 'nothing was dug');
});

test('a way blocked by something the bot never saw is avoided for a while, not for a day', async () => {
    const memory = laid([at(0, 0), at(60, 0)]);
    const wall = crossesX(22, -3, 3);
    const body = legs(stand(memory, at(0, 0)), { open: (a, b) => !wall(a, b) });
    await createNavigator({ memory, legs: body }).follow({ x: 60, y: 64, z: 0, range: 1 });
    const before = memory.trail.nearest(at(20, 0)), after = memory.trail.nearest(at(24, 0));
    const link = () => memory.trail.get(before.id).links.find(l => l.to === after.id);
    assert.equal(link().blocked, true, 'blocked for now');
    memory.now.advance(11 * 60 * 1000);
    assert.equal(link().blocked, false, 'and tried again on a later trip');
});

test('a walk that fails within reach of the last spot has reached the end of the way', async () => {
    const memory = laid([at(0, 0), at(12, 0)]);
    const body = legs(stand(memory, at(0.5, 2)));
    // The last hop gets the bot to within a block of the end, and then fails, as a walk that sticks on arrival does.
    body.walkTo = async p => { body.walked.push({ to: p }); Object.assign(body, { position: () => ({ x: p.x - 1, y: p.y, z: p.z }) }); throw new Error('stuck'); };
    const result = await createNavigator({ memory, legs: body }).follow({ x: 12, y: 64, z: 0, range: 2 }, { say: () => {} });
    assert.equal(result.reached, 'end', JSON.stringify(result));
    assert.equal(body.walked.length, 1, 'one walk, not asked again');
});
