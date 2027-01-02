// SPDX-License-Identifier: CC0-1.0
// The stuck ladder: a walk that ends shut in or stuck tries the next thing, once each at a place, and says so
// when nothing is left.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import pf from 'mineflayer-pathfinder';
import { Vec3 } from 'vec3';
import { createLadder, STUCK_LIMIT, REMEMBER_MS, SPENT_MS, GOES_ON_MOST } from '../../src/agent/recovery/ladder.js';
import { createHandDig } from '../../src/agent/recovery/hand_dig.js';

const tick = (ms = 2) => new Promise(resolve => setTimeout(resolve, ms));
const named = (name, message = name) => Object.assign(new Error(message), { name });

// A bot that stands at x 0 and notes what is asked of it. Its pathfinder's own goto (the walk back) arrives at once.
function standIn({ mayDig, holdStuck, openLid, falls, makePickaxe, isUnderRock } = {}) {
    const bot = new EventEmitter();
    Object.assign(bot, {
        entity: { position: new Vec3(0, 64, 0), yaw: 0, onGround: true },
        output: [], falls: [], looks: [], backedTo: [], shunned: [],
        look: async yaw => { bot.looks.push(yaw); bot.entity.yaw = yaw; },
        pathfinder: {
            goal: null,
            setGoal(goal) { bot.pathfinder.goal = goal; bot.emit('goal_updated', goal); },
            async goto(goal) { bot.backedTo.push(goal); bot.entity.position = new Vec3(goal.x, goal.y, goal.z); },
        },
    });
    const handDig = createHandDig({ isUnderRock });
    const clock = { t: 1_000_000 };
    const ladder = createLadder({ handDig, shun: (b, spot) => bot.shunned.push(spot), now: () => clock.t, sampleMs: 1, ...(mayDig ? { mayDig } : {}), ...(holdStuck ? { holdStuck } : {}), ...(openLid ? { openLid } : {}), ...(makePickaxe ? { makePickaxe } : {}),
        ...(falls ? { falls: () => falls, allowFall: (b, blocks) => { bot.falls.push(blocks); return () => bot.falls.push(0); } } : {}) });
    const log = (b, text) => bot.output.push(text);
    return { bot, handDig, ladder, log, clock };
}

// Ways a walk can go, as the pathfinder's goto would.
const arrives = bot => async goal => { bot.pathfinder.goal = goal; await tick(); bot.pathfinder.goal = null; };
const shutIn = bot => async goal => { bot.pathfinder.goal = goal; await tick(); bot.pathfinder.goal = null; throw named('NoPath', 'No path to the goal!'); };
// Walks east two blocks at a time as far as `toX`, then gives its step up as stuck until its goal is taken away.
const sticksAt = (bot, toX, resets = STUCK_LIMIT) => goal => new Promise((resolve, reject) => {
    bot.pathfinder.goal = goal;
    const onGoal = now => { if (now === null) { bot.off('goal_updated', onGoal); reject(named('GoalChanged')); } };
    bot.on('goal_updated', onGoal);
    (async () => {
        while (bot.entity.position.x < toX) { bot.entity.position = bot.entity.position.offset(2, 0, 0); await tick(4); }
        for (let i = 0; i < resets; i++) bot.emit('path_reset', 'stuck');
        if (resets < STUCK_LIMIT) { bot.off('goal_updated', onGoal); bot.pathfinder.goal = null; resolve(); }
    })();
});
// Runs the ways in turn, one for each time the ladder walks.
function script(bot, ...ways) {
    const goal = { x: 100, y: 64, z: 0 };
    let calls = 0;
    const go = () => (ways[Math.min(calls++, ways.length - 1)])(goal);
    return { goal, go, get calls() { return calls; } };
}

test('a walk that arrives is made once, and digs nothing by hand', async () => {
    const { bot, ladder, handDig, log } = standIn();
    const walk = script(bot, arrives(bot));
    await ladder.walk(bot, walk.goal, log, walk.go);
    assert.equal(walk.calls, 1);
    assert.deepEqual(bot.output, []);
    assert.equal(handDig.allowed(bot), false);
});

test('shut in, the walk is made again with rock dug by hand, for that walk only', async () => {
    const { bot, ladder, handDig, log } = standIn();
    let allowedOnTheWay = null;
    const secondTry = async goal => { bot.pathfinder.goal = goal; allowedOnTheWay = handDig.allowed(bot); bot.pathfinder.goal = null; };
    const walk = script(bot, shutIn(bot), secondTry);
    await ladder.walk(bot, walk.goal, log, walk.go);
    assert.equal(walk.calls, 2);
    assert.equal(allowedOnTheWay, true);
    assert.match(bot.output.join('\n'), /digging rock by hand/);
    bot.pathfinder.goal = walk.goal;
    assert.equal(handDig.allowed(bot), false, 'not after the walk');
});

test('shut in where digging finds no way either, the walk ends saying so, and the next one there ends at once', async () => {
    const { bot, ladder, log } = standIn();
    const walk = script(bot, shutIn(bot));
    await assert.rejects(ladder.walk(bot, walk.goal, log, walk.go), /shut in at 0, 64, 0.*pickaxe/);
    assert.equal(walk.calls, 2, 'once as it was, once digging');

    const again = script(bot, shutIn(bot));
    await assert.rejects(ladder.walk(bot, again.goal, log, again.go), /shut in at/);
    assert.equal(again.calls, 1, 'the dig was tried here already');
});

test('shut in, a bot that can make a pickaxe walks again with it, and digs by hand only if that leads nowhere', async () => {
    let makings = 1;
    const { bot, ladder, handDig, log } = standIn({ makePickaxe: () => Promise.resolve(makings-- > 0) });
    const byHand = [];
    const watch = then => goal => { bot.pathfinder.goal = goal; byHand.push(handDig.allowed(bot)); return then(goal); };
    const walk = script(bot, watch(shutIn(bot)), watch(shutIn(bot)), watch(arrives(bot)));
    await ladder.walk(bot, walk.goal, log, walk.go);
    assert.deepEqual(byHand, [false, false, true]);
});

test('deep in rock, a walk makes a pickaxe and digs by hand from its start; one that gets away from something does neither, nor does a hop', async () => {
    // A hop only aims for an x and z: dug by hand, it is a tunnel under the hill.
    const hop = Object.assign(new pf.goals.GoalNearXZ(100, 0, 3), { isHop: true });
    for (const [goal, does] of [[new pf.goals.GoalBlock(100, 64, 0), true], [new pf.goals.GoalNearXZ(100, 0, 3), true], [hop, false], [new pf.goals.GoalInvert(new pf.goals.GoalNear(0, 64, 0, 8)), false]]) {
        let made = 0, byHand = null;
        const { bot, ladder, handDig, log } = standIn({ isUnderRock: () => true, makePickaxe: () => { made++; return Promise.resolve(true); } });
        await ladder.walk(bot, goal, log, async () => { bot.pathfinder.goal = goal; byHand = handDig.allowed(bot); await tick(); });
        assert.deepEqual([made, byHand], [does ? 1 : 0, does]);
    }
});

// A walk that digs some stone by hand and then ends as `error` says, or arrives.
const stone = { name: 'stone', canHarvest: type => type === 'pickaxe' };
const digsAndEnds = (bot, handDig) => (error, digs = 1) => async goal => {
    bot.pathfinder.goal = goal;
    for (let i = 0; i < digs; i++) { handDig.noteByHand(bot, stone); bot.emit('diggingCompleted', stone); }
    await tick();
    bot.pathfinder.goal = null;
    if (error) throw named(error);
};

test('deep in rock, a walk by hand that stops at ore or runs out of time to plan goes on, as long as it digs on', async () => {
    // What was taken for stone turns out to be ore, which no hand digs: the walk takes itself off it. And a search is long done
    // with its time before a stair dug by hand is two blocks higher. Given up for that, the walk went on at the height it was at.
    const { bot, ladder, handDig, log } = standIn({ isUnderRock: () => true });
    const ends = digsAndEnds(bot, handDig);
    const walk = script(bot, ends('CannotHarvest'), ends('Timeout', 3), ends('CannotHarvest'), ends(null));
    await ladder.walk(bot, walk.goal, log, walk.go);
    assert.equal(walk.calls, 4);
    assert.deepEqual(bot.output, ['No pickaxe: digging rock by hand where no other way is shorter.'], 'said once for the whole walk');
    const idle = script(bot, ends('Timeout'), ends('Timeout', 0));
    await assert.rejects(ladder.walk(bot, idle.goal, log, idle.go), /Timeout/, 'not one that digs nothing');
    assert.equal(idle.calls, 2);
    const other = script(bot, ends('GoalChanged'));
    await assert.rejects(ladder.walk(bot, other.goal, log, other.go), /GoalChanged/, 'nor one that was given another goal');
});

test('a walk that comes upon a block its tools would waste is planned again, for a while', async () => {
    // A cobweb in a cave, with a pickaxe in hand. Given up for it, the walk went on in hops at the height the bot was at.
    const { bot, ladder, log } = standIn();
    const wastes = async () => { await tick(); throw named('CannotHarvest', 'Cannot break web with current tools'); };
    const walk = script(bot, wastes, wastes, arrives(bot));
    await ladder.walk(bot, walk.goal, log, walk.go);
    assert.equal(walk.calls, 3);
    assert.deepEqual(bot.output, [], 'nothing is dug by hand for it');
    let walks = 0;
    await assert.rejects(ladder.walk(bot, walk.goal, log, () => { walks++; return wastes(); }), /Cannot break web/);
    assert.equal(walks, GOES_ON_MOST + 1, 'not for ever, where that gets it no nearer');
});

test('a walk by hand that is told to stop is over, though it digs on', async () => {
    // The bot is hurt, say, and whoever runs the trip stops the walk, once. Gone on with, it dug on hurt.
    const { bot, ladder, handDig, log } = standIn({ isUnderRock: () => true });
    const ends = digsAndEnds(bot, handDig);
    const walk = script(bot, ends('CannotHarvest'), ends('PathStopped'), ends(null));
    await assert.rejects(ladder.walk(bot, walk.goal, log, walk.go), { name: 'PathStopped' });
    assert.equal(walk.calls, 2);
});

test('a walk by hand is given up once it has dug on for a while and is no nearer and no higher', async () => {
    const { bot, ladder, handDig, log } = standIn({ isUnderRock: () => true });
    const ends = digsAndEnds(bot, handDig), goal = new pf.goals.GoalBlock(100, 64, 0);
    let walks = 0;
    await assert.rejects(ladder.walk(bot, goal, log, () => ends(++walks < 50 ? 'Timeout' : 'NeverEnds')(goal)), /Timeout/);
    assert.equal(walks, GOES_ON_MOST + 1);

    // One that goes up a block, or nearer, between two such ends goes on for as long as it does.
    walks = 0;
    await ladder.walk(bot, goal, log, () => {
        bot.entity.position = bot.entity.position.offset(walks % 2, (walks + 1) % 2, 0);
        return ends(++walks < 4 * GOES_ON_MOST ? 'CannotHarvest' : null)(goal);
    });
    assert.equal(walks, 4 * GOES_ON_MOST);
});

test('a pickaxe is made where the last one breaks on the way, and the walk goes on', async () => {
    // Setting out the bot has one, so none is made. It breaks, and the first block of rock dug by hand tells.
    const asked = [];
    let tool = 'pickaxe', hasMakings = true;
    const { bot, ladder, handDig, log } = standIn({ isUnderRock: () => true, makePickaxe: async (b, what) => {
        asked.push(what);
        if (tool || !hasMakings) return false;
        // To the table and back is a walk of its own, which may dig nothing.
        const table = { x: 5, y: 64, z: 0, onFoot: true };
        await ladder.walk(bot, table, log, () => arrives(bot)(table));
        tool = 'pickaxe';
        return true;
    } });
    bot.pathfinder.bestHarvestTool = () => (tool ? { type: tool } : null);
    bot.inventory = { items: () => [{ name: 'iron_pickaxe' }] };
    const goal = new pf.goals.GoalBlock(100, 64, 0), ends = digsAndEnds(bot, handDig), price = [];
    let walks = 0;
    const go = async () => {
        bot.pathfinder.goal = goal;
        price.push(handDig.allowed(bot));
        if (++walks === 4) hasMakings = false;
        tool = null; // worn out again a little further on
        return ends(walks < 5 ? 'GoalChanged' : null)(goal);
    };
    await ladder.walk(bot, goal, log, go);
    assert.deepEqual(asked[0], { ifNone: true }, 'as it sets out, only where it has none');
    assert.equal(asked.length, 1 + 4, 'and then with the first rock dug by hand, each time it has come to that');
    assert.deepEqual(price, [true, true, true, true, true], 'the walk to the table leaves it what it may dig');
    assert.deepEqual(bot.output, ['No pickaxe to spare: digging rock by hand where no other way is shorter.'], 'said once none could be made, and of a worn one in the bag');
});

test('a walk that digs by hand as its last resort goes on past ore as one deep in rock does', async () => {
    const { bot, ladder, handDig, log } = standIn({ isUnderRock: () => true });
    const ends = digsAndEnds(bot, handDig);
    const walk = script(bot, shutIn(bot), ends('GoalChanged'), ends('CannotHarvest'), ends('Timeout'), ends(null));
    await ladder.walk(bot, walk.goal, log, walk.go);
    assert.equal(walk.calls, 5);
    assert.equal(bot.output.filter(line => /by hand/.test(line)).length, 1, 'the digging is told once');
});

test('shut in, the walk may also take down what the bot built by itself; stuck, it may not, until it is shut in too', async () => {
    const own = { x: 1, y: 65, z: 0, name: 'dirt', own: 'kept', owner: null };
    const { bot, ladder, handDig, log } = standIn();
    const seen = [];
    const watch = then => goal => { bot.pathfinder.goal = goal; seen.push(Boolean(handDig.takesDown(bot, own))); return then(goal); };
    const walk = script(bot, watch(shutIn(bot)), watch(arrives(bot)));
    await ladder.walk(bot, walk.goal, log, walk.go);
    assert.deepEqual(seen, [false, true], 'only once it was shut in');
    assert.match(bot.output.join('\n'), /taking down what I built/);

    // Stuck first, then shut in: digging was on already, and now what it built may go as well.
    seen.length = 0;
    bot.entity.position = new Vec3(40, 64, 0);
    const slow = async () => { throw named('Timeout', 'Took to long to decide path to goal!'); };
    const next = script(bot, sticksAt(bot, 54), sticksAt(bot, 54), sticksAt(bot, 54), watch(shutIn(bot)), watch(slow));
    await assert.rejects(ladder.walk(bot, next.goal, log, next.go), /Took to long/);
    assert.deepEqual(seen, [false, true]);
});

test('shut in, a lid over the bot\'s head is opened before the walk is made again, and never for a bot that is only stuck', async () => {
    const order = [];
    const { bot, ladder, log } = standIn({ openLid: async () => { order.push('lid'); } });
    const walk = script(bot, async goal => { order.push('walk'); return shutIn(bot)(goal); }, async goal => { order.push('walk'); return arrives(bot)(goal); });
    await ladder.walk(bot, walk.goal, log, walk.go);
    assert.deepEqual(order, ['walk', 'lid', 'walk']);
    order.length = 0;
    const stuck = script(bot, sticksAt(bot, 14));
    await assert.rejects(ladder.walk(bot, stuck.goal, log, stuck.go), /stuck at/);
    assert.deepEqual(order, []);
});

test('shut in up high where digging finds no way, the walk takes a longer drop, and then the longest it can stand', async () => {
    const { bot, ladder, handDig, log } = standIn({ falls: { drop: 6, dropFar: 15 } });
    const tries = [];
    const watch = then => goal => { bot.pathfinder.goal = goal; tries.push([bot.falls.at(-1) ?? 0, handDig.allowed(bot)]); return then(goal); };
    const walk = script(bot, watch(shutIn(bot)), watch(shutIn(bot)), watch(arrives(bot)));
    await ladder.walk(bot, walk.goal, log, walk.go);
    assert.deepEqual(tries, [[0, false], [0, true], [6, true]], 'digging comes first: over a cave a drop leads only further down');
    assert.equal(bot.falls.at(-1), 0, 'the next walk drops no further than any other');
    assert.match(bot.output.join('\n'), /a longer drop: taking one of up to 6 blocks/);

    tries.length = 0;
    const down = script(bot, watch(shutIn(bot)));
    await assert.rejects(ladder.walk(bot, down.goal, log, down.go), /nothing leads out, not even a drop of 15 blocks, and digging rock/);
    assert.deepEqual(tries, [[0, false], [0, true], [6, true], [15, true]]);
    assert.equal(bot.falls.at(-1), 0);
});

test('a later walk from the same height goes as far at once as the one before it did, and one told not to dig may drop', async () => {
    const { bot, ladder, handDig, log } = standIn({ falls: { drop: 6, dropFar: 15 } });
    const slow = async () => { throw named('Timeout', 'Took to long to decide path to goal!'); };
    const first = script(bot, shutIn(bot), shutIn(bot), shutIn(bot), slow);
    await assert.rejects(ladder.walk(bot, first.goal, log, first.go), /Took to long/);
    let last = null;
    const again = script(bot, shutIn(bot), async goal => { bot.pathfinder.goal = goal; last = [bot.falls.at(-1), handDig.allowed(bot)]; bot.pathfinder.goal = null; });
    await ladder.walk(bot, again.goal, log, again.go);
    assert.deepEqual(last, [15, true]);

    const kept = standIn({ mayDig: () => false, falls: { drop: 6 } });
    const walk = script(kept.bot, shutIn(kept.bot));
    await assert.rejects(kept.ladder.walk(kept.bot, walk.goal, kept.log, walk.go), /nothing leads out on foot, not even a drop of 6 blocks, and this trip was told not to dig/);
    assert.equal(walk.calls, 2);

    // A look for a way out on foot ends there instead: what comes after it digs up, not down.
    const out = standIn({ falls: { drop: 6, dropFar: 15 } }), look = script(out.bot, shutIn(out.bot));
    look.goal.onFoot = true;
    await assert.rejects(out.ladder.walk(out.bot, look.goal, out.log, look.go), /nothing leads out on foot, and this walk digs no rock/);
    assert.equal(look.calls, 1);
});

test('a dig made between two tries of a walk is made under what that walk may dig, and only while it lasts', async () => {
    const handDig = createHandDig();
    const goal = {}, bot = { pathfinder: { goal: null } }, own = { own: 'kept', owner: null };
    assert.equal(await handDig.digFor(bot, async () => 'dug'), undefined, 'no walk, no dig');
    handDig.allowFor(bot, goal, { ownBlocks: true });
    assert.equal(handDig.takesDown(bot, own), false);
    assert.equal(await handDig.digFor(bot, async () => handDig.takesDown(bot, own)), true);
    assert.equal(handDig.takesDown(bot, own), false);
});

test('a place given up on is tried afresh a minute after, however many walks end there meanwhile', async () => {
    const { bot, ladder, log, clock } = standIn();
    const walk = script(bot, shutIn(bot));
    await assert.rejects(ladder.walk(bot, walk.goal, log, walk.go), /shut in at .*pickaxe/);
    // Walks keep ending there at once, every few seconds, as a trip's would.
    for (let t = 0; t < 10; t++) {
        clock.t += SPENT_MS / 10 - 1;
        const again = script(bot, shutIn(bot));
        await assert.rejects(ladder.walk(bot, again.goal, log, again.go), /shut in at/);
        assert.equal(again.calls, 1, `still given up on, ${t + 1} walks on`);
    }
    // A minute after it was given up on, the next walk there starts at the bottom of the ladder and digs.
    clock.t += 20;
    const fresh = script(bot, shutIn(bot), arrives(bot));
    await ladder.walk(bot, fresh.goal, log, fresh.go);
    assert.equal(fresh.calls, 2, 'once as it was, once digging');
});

test('shut in, it names only what it doesn\'t hold of a pickaxe and blocks to build with', async () => {
    const { bot, ladder, log } = standIn();
    bot.inventory = { items: () => [{ name: 'iron_pickaxe' }] };
    const walk = script(bot, shutIn(bot));
    const error = await ladder.walk(bot, walk.goal, log, walk.go).catch(e => e);
    assert.match(error.message, /shut in at .*Blocks to build with would get out, or another place to go/);
    assert.doesNotMatch(error.message, /pickaxe/);

    // With blocks its walks build with too, it names neither.
    const { bot: other, ladder: otherLadder } = standIn();
    other.inventory = { items: () => [{ name: 'iron_pickaxe', type: 1 }, { name: 'dirt', type: 9 }] };
    other.pathfinder.movements = { scafoldingBlocks: [9] };
    const again = script(other, shutIn(other));
    const told = await otherLadder.walk(other, again.goal, log, again.go).catch(e => e);
    assert.match(told.message, /shut in at .*it needs another place to go$/);
    assert.doesNotMatch(told.message, /would get out/);
});

test('on a trip told not to dig, a walk shut in says so at once and digs nothing by hand', async () => {
    const { bot, ladder, handDig, log } = standIn({ mayDig: () => false });
    let allowedOnTheWay = false;
    const watch = async goal => { allowedOnTheWay ||= handDig.allowed(bot); return shutIn(bot)(goal); };
    const walk = script(bot, watch);
    await assert.rejects(ladder.walk(bot, walk.goal, log, walk.go), /shut in at 0, 64, 0.*told not to dig/);
    assert.equal(walk.calls, 1);
    assert.equal(allowedOnTheWay, false);
    assert.doesNotMatch(bot.output.join('\n'), /digging rock by hand/);
});

test('on a trip told not to dig, a stuck walk looks round and backs out, and then says so', async () => {
    const { bot, ladder, handDig, log } = standIn({ mayDig: () => false });
    const walk = script(bot, sticksAt(bot, 20));
    await assert.rejects(ladder.walk(bot, walk.goal, log, walk.go), /stuck at .*told not to dig/);
    assert.equal(walk.calls, 3, 'as it was, after looking round, after backing out');
    assert.equal(handDig.allowed(bot), false);
});

test('a walk that is to leave rock alone digs none by hand, and leaves the place as it was for the one after it', async () => {
    const { bot, ladder, handDig, log } = standIn();
    const look = script(bot, shutIn(bot));
    look.goal.onFoot = true;
    await assert.rejects(ladder.walk(bot, look.goal, log, look.go), /this walk digs no rock/);
    assert.equal(look.calls, 1);
    let dug = false;
    const walk = script(bot, shutIn(bot), async goal => { bot.pathfinder.goal = goal; dug = handDig.allowed(bot); bot.pathfinder.goal = null; });
    await ladder.walk(bot, walk.goal, log, walk.go);
    assert.equal(dug, true);
});

test('a place given up on by walks to a goal is new to a climb out of it', async () => {
    const { bot, ladder, handDig, log } = standIn();
    const walk = script(bot, shutIn(bot));
    await assert.rejects(ladder.walk(bot, walk.goal, log, walk.go), /shut in/);
    await assert.rejects(ladder.walk(bot, walk.goal, log, walk.go), /shut in/);
    assert.equal(walk.calls, 3, 'the second walk ends at once');
    let dug = false;
    const climb = script(bot, shutIn(bot), async goal => { bot.pathfinder.goal = goal; dug = handDig.allowed(bot); bot.pathfinder.goal = null; });
    climb.goal.climbsOut = true;
    await ladder.walk(bot, climb.goal, log, climb.go);
    assert.equal(dug, true, 'the climb digs');
});

test('a later walk shut in where the one before was digging digs again, and only then says so', async () => {
    const { bot, ladder, handDig, log } = standIn();
    const slow = async () => { throw named('Timeout', 'Took to long to decide path to goal!'); };
    // The first walk digs, and ends for another reason before the digging has shown anything.
    const first = script(bot, shutIn(bot), slow);
    await assert.rejects(ladder.walk(bot, first.goal, log, first.go), /Took to long/);

    let allowedOnTheWay = null;
    const digsOut = async goal => { bot.pathfinder.goal = goal; allowedOnTheWay = handDig.allowed(bot); bot.pathfinder.goal = null; };
    const second = script(bot, shutIn(bot), digsOut);
    await ladder.walk(bot, second.goal, log, second.go);
    assert.equal(second.calls, 2, 'once as it was, once digging');
    assert.equal(allowedOnTheWay, true);
    assert.equal(bot.output.filter(line => /digging rock by hand/.test(line)).length, 2, 'said each time it began to dig');
});

test('stuck, it looks round, then backs out and shuns the spot, then digs, then says it is stuck', async () => {
    const { bot, ladder, handDig, log } = standIn();
    const order = [];
    const stuck = (note) => goal => { order.push(`${note} looks ${bot.looks.length} backs ${bot.backedTo.length} dig ${handDig.allowed({ pathfinder: { goal } }) || handDig.price({ pathfinder: { goal } }, { name: 'stone' }) < 100}`); return sticksAt(bot, 14)(goal); };
    // Each try walks back up to x 14 and sticks there.
    const walk = script(bot, stuck('first'), stuck('second'), stuck('third'), stuck('fourth'));
    await assert.rejects(ladder.walk(bot, walk.goal, log, walk.go), /stuck at 14, 64, 0.*looked round, backed out/);
    assert.equal(walk.calls, 4);
    assert.equal(bot.looks.length, 4, 'one full turn, a quarter at a time');
    assert.equal(bot.backedTo.length, 1);
    assert.ok(bot.backedTo[0].x <= 4, `it backed out ten blocks or more: to x ${bot.backedTo[0].x}`);
    assert.deepEqual(bot.shunned.map(spot => spot.x), [14]);
    assert.match(order[1], /looks 4 backs 0/);
    assert.match(order[2], /looks 4 backs 1/);
    assert.match(bot.output.join('\n'), /backed out to try another way/);
    assert.match(bot.output.join('\n'), /Still stuck: digging rock by hand/);
    assert.equal(bot.pathfinder.goal, null, 'the walk given up has no goal left');
});

test('a later walk that sticks at the same place carries on up the ladder, and one somewhere else starts over', async () => {
    const { bot, ladder, log, clock } = standIn();
    const slow = async () => { throw named('Timeout', 'Took to long to decide path to goal!'); };
    const first = script(bot, sticksAt(bot, 14), slow);
    await assert.rejects(ladder.walk(bot, first.goal, log, first.go), /Took to long/);
    assert.equal(bot.looks.length, 4, 'the first rung: a look round');

    bot.entity.position = new Vec3(12, 64, 0);
    const second = script(bot, sticksAt(bot, 14), arrives(bot));
    await ladder.walk(bot, second.goal, log, second.go);
    assert.equal(bot.looks.length, 4, 'not another look round');
    assert.equal(bot.backedTo.length, 1, 'the second rung: back out');

    // That walk arrived, so the place is like any other again: stuck there once more, it starts with a look.
    bot.entity.position = new Vec3(12, 64, 0);
    const third = script(bot, sticksAt(bot, 14), slow);
    await assert.rejects(ladder.walk(bot, third.goal, log, third.go), /Took to long/);
    assert.equal(bot.looks.length, 8, 'a look round again');

    bot.entity.position = new Vec3(60, 64, 0);
    const elsewhere = script(bot, sticksAt(bot, 64), slow);
    await assert.rejects(ladder.walk(bot, elsewhere.goal, log, elsewhere.go), /Took to long/);
    assert.equal(bot.looks.length, 12, 'a new place starts with a look round');

    // And a place is a new one again once it is long enough ago.
    clock.t += REMEMBER_MS + 1;
    bot.entity.position = new Vec3(62, 64, 0);
    const later = script(bot, sticksAt(bot, 64), slow);
    await assert.rejects(ladder.walk(bot, later.goal, log, later.go), /Took to long/);
    assert.equal(bot.looks.length, 16);
});

test('a step given up once or twice is no reason to stop a walk', async () => {
    const { bot, ladder, log } = standIn();
    const walk = script(bot, sticksAt(bot, 6, STUCK_LIMIT - 1));
    await ladder.walk(bot, walk.goal, log, walk.go);
    assert.equal(walk.calls, 1);
    assert.equal(bot.looks.length, 0);
});

test('a walk that fails for another reason, or is interrupted, fails as it always did', async () => {
    const { bot, ladder, log } = standIn();
    const slow = script(bot, async () => { throw named('Timeout', 'Took to long to decide path to goal!'); });
    await assert.rejects(ladder.walk(bot, slow.goal, log, slow.go), /Took to long/);
    assert.equal(slow.calls, 1);

    const stopped = script(bot, async () => { bot.interrupt_code = true; throw named('NoPath', 'No path to the goal!'); });
    await assert.rejects(ladder.walk(bot, stopped.goal, log, stopped.go), /No path/);
    assert.equal(stopped.calls, 1);
    assert.deepEqual(bot.output, []);
});

test('each rung is carried out holding the bot\'s stuck recovery, and let go after it', async () => {
    const events = [];
    const holdStuck = () => { events.push('hold'); return () => events.push('let go'); };
    const { bot, ladder, log } = standIn({ holdStuck });
    const lookRound = bot.look;
    bot.look = async yaw => { events.push('look'); await lookRound(yaw); };
    const walk = script(bot, sticksAt(bot, 10), sticksAt(bot, 10), arrives(bot));
    await ladder.walk(bot, walk.goal, log, walk.go);
    // the look round, then the walk back: each inside its own hold
    const looks = events.indexOf('look');
    assert.ok(events.indexOf('hold') < looks && events.indexOf('let go') > events.lastIndexOf('look'), events.join(' '));
    assert.equal(events.filter(e => e === 'hold').length, 2);
    assert.equal(events.filter(e => e === 'let go').length, 2);
    assert.equal(bot.backedTo.length, 1);
});
