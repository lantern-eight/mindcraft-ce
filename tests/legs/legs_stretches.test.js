// SPDX-License-Identifier: CC0-1.0
// A long walk under fair legs is made a stretch at a time: toward a point on the way, then the next. Nothing
// walks here: a stand-in walk moves the bot to wherever each stretch's goal asks, or as far as a test says.
import test from 'node:test';
import assert from 'node:assert/strict';
import pf from 'mineflayer-pathfinder';
import { fixtureWorld, NO_BUDGETS } from '../helpers/fixture_world.js';
import { walkerBot } from '../helpers/walker_bot.js';
import { createPerception } from '../../src/agent/perception/perception.js';
import { resolvePolicy } from '../../src/agent/fairplay/policy.js';
import { fairLegsOf } from '../../src/agent/legs/points.js';
import { putOnLegs } from '../helpers/legs.js';
import { walkInStretches, stretchEndsOf, STRETCH, STRETCH_FROM } from '../../src/agent/legs/stretches.js';

function stoodBot({ legs = true } = {}) {
    const world = fixtureWorld({ min: [-16, -4, -16], max: [16, 8, 16] });
    world.fill('stone', [-16, 0, -16], [16, 0, 16]);
    const bot = walkerBot(world, { position: [0.5, 1, 0.5] });
    if (legs) {
        const policy = resolvePolicy({ fair_play: 'custom', fair_play_custom: { fov_degrees: 360 } });
        const perception = createPerception({ bot, rules: policy, ...NO_BUDGETS });
        putOnLegs(bot, { getPerception: () => perception, checkEveryMs: 0 });
    }
    return bot;
}

// A walk that gets the bot `share` of the way to each stretch's goal, straight toward the place the goal is round,
// and notes where each stretch ended.
function standInWalk(share = 1) {
    const goals = [];
    const walk = async (bot, goal) => {
        const p = bot.entity.position, range = Math.sqrt(goal.rangeSq ?? 0);
        const left = Math.hypot(goal.x - p.x, goal.z - p.z), k = left > range ? (left - range) / left * share : 0;
        bot.entity.position = p.offset((goal.x - p.x) * k, 0, (goal.z - p.z) * k);
        goals.push([bot.entity.position.x, bot.entity.position.z]);
    };
    return { goals, walk };
}

test('a far goal is walked to a stretch at a time, toward it, until it is near enough to plan to', async () => {
    const bot = stoodBot();
    const { goals, walk } = standInWalk();
    const walked = await walkInStretches(bot, new pf.goals.GoalNear(400, 64, 0, 2), undefined, { walk });
    assert.ok(walked >= 4, `${walked} stretches`);
    // Each stretch heads straight at the goal, about STRETCH blocks on from where the last one ended.
    for (const [, z] of goals) assert.ok(Math.abs(z) < 1);
    assert.ok(Math.abs(goals[0][0] - STRETCH) <= 1, `the first stretch ends ${goals[0][0]} blocks on`);
    // And it stops while the goal is still a stretch or so off, for the walk itself to plan to.
    const left = 400 - bot.entity.position.x;
    assert.ok(left <= STRETCH_FROM && left > STRETCH_FROM - STRETCH - 2, `${left} blocks left`);
});

test('a stretch ends anywhere a stretch nearer the goal, not only on the straight line to it', async () => {
    const bot = stoodBot();
    const given = [];
    const walk = async (b, goal) => { given.push(goal); b.entity.position = b.entity.position.offset(STRETCH, 0, 0); };
    await walkInStretches(bot, new pf.goals.GoalNear(400, 64, 0, 2), undefined, { walk });
    const first = given[0];
    // Round a mountain's face: well off the line, but as near the goal as a stretch along it would be.
    assert.ok(first.isEnd({ x: STRETCH + 6, y: 30, z: 30 }), 'a spot off to the side that much nearer');
    assert.ok(first.isEnd({ x: STRETCH + 1, y: 5, z: -12 }));
    // Not short of it, on the line or off it.
    assert.ok(!first.isEnd({ x: STRETCH - 8, y: 5, z: 0 }));
    assert.ok(!first.isEnd({ x: STRETCH, y: 5, z: 40 }));
});

test('stretching stops after two stretches that get the bot no nearer, and a near goal is not stretched to', async () => {
    const bot = stoodBot();
    const stuck = standInWalk(0);
    assert.equal(await walkInStretches(bot, new pf.goals.GoalNear(400, 64, 0, 2), undefined, { walk: stuck.walk }), 2);
    // Why it stopped is kept, for a trip's record.
    assert.deepEqual(stretchEndsOf(bot).map(({ why, walked, left }) => [why, walked, left]), [['stale', 2, 400]]);
    const near = standInWalk();
    assert.equal(await walkInStretches(bot, new pf.goals.GoalNear(STRETCH_FROM - 10, 64, 0, 2), undefined, { walk: near.walk }), 0);
    // A failed stretch counts by how far it got: one that threw is not the end of the trip.
    let calls = 0;
    const failing = async (b, goal) => { calls++; b.entity.position = b.entity.position.offset(STRETCH, 0, 0); throw new Error('No path'); };
    await walkInStretches(bot, new pf.goals.GoalNear(400, 64, 0, 2), undefined, { walk: failing });
    assert.ok(calls >= 3, `it went on after a stretch that threw (${calls})`);
});

test('no stretches without fair legs, for a goal that follows an entity, or inside a stretch', async () => {
    const plain = stoodBot({ legs: false });
    const { goals, walk } = standInWalk();
    assert.equal(await walkInStretches(plain, new pf.goals.GoalNear(400, 64, 0, 2), undefined, { walk }), 0);
    const bot = stoodBot();
    const follow = new pf.goals.GoalFollow({ position: { x: 400, y: 64, z: 0 } }, 2);
    assert.equal(await walkInStretches(bot, follow, undefined, { walk }), 0);
    // The walk of a stretch is itself a walk, and asks for stretches again: it gets none.
    let nested = -1;
    const inner = async (b, goal) => { nested = await walkInStretches(b, new pf.goals.GoalNear(900, 64, 0, 2), undefined, { walk }); b.entity.position = b.entity.position.offset(STRETCH, 0, 0); };
    await walkInStretches(bot, new pf.goals.GoalNear(400, 64, 0, 2), undefined, { walk: inner });
    assert.equal(nested, 0);
    assert.deepEqual(goals, []);
});

test('an interrupted trip stops stretching and says so', async () => {
    const bot = stoodBot();
    const walk = async b => { b.interrupt_code = true; throw new Error('interrupted'); };
    await assert.rejects(walkInStretches(bot, new pf.goals.GoalNear(400, 64, 0, 2), undefined, { walk }));
});

test('no stretches underground: in a cave a straight line is a tunnel, and a player follows the cave', async () => {
    const world = fixtureWorld({ min: [-16, -4, -16], max: [16, 12, 16] });
    world.fill('stone', [-16, -4, -16], [16, 12, 16]);
    world.fill('air', [-3, 1, -3], [3, 3, 3]);
    const bot = walkerBot(world, { position: [0.5, 1, 0.5] });
    const policy = resolvePolicy({ fair_play: 'custom', fair_play_custom: { fov_degrees: 360 } });
    const perception = createPerception({ bot, rules: policy, ...NO_BUDGETS });
    const legs = putOnLegs(bot, { getPerception: () => perception, checkEveryMs: 0 });
    bot.emit('blockUpdate', null, { position: bot.entity.position });
    assert.ok(legs.underground(), 'in a closed cave room');
    const { goals, walk } = standInWalk();
    assert.equal(await walkInStretches(bot, new pf.goals.GoalNear(400, 1, 0, 2), undefined, { walk }), 0);
    assert.deepEqual(goals, []);
});

test('no stretches toward a goal deep in the ground below the bot: a player heads for the way in they know', async () => {
    const bot = stoodBot();
    const { goals, walk } = standInWalk();
    // Far under sea level and far below the bot: the walk plans to the goal itself.
    assert.equal(await walkInStretches(bot, new pf.goals.GoalNear(400, -54, 0, 2), undefined, { walk }), 0);
    assert.deepEqual(goals, []);
    // A goal at the foot of a mountain the bot is on top of is no deeper than the land: it is stretched to.
    bot.entity.position = bot.entity.position.offset(0, 60, 0);
    assert.ok(await walkInStretches(bot, new pf.goals.GoalNear(400, 62, 0, 2), undefined, { walk }) > 0);
});

test('between stretches the travel guide is asked again, and a way it follows to near the goal ends the stretching', async () => {
    const bot = stoodBot();
    const calls = [];
    // The first stretch walks 64 east; then the guide takes the bot along a known way to 60 blocks from the goal.
    const walk = async b => { b.entity.position = b.entity.position.offset(STRETCH, 0, 0); };
    const between = async () => { calls.push(Math.round(bot.entity.position.x)); bot.entity.position = bot.entity.position.offset(340 - bot.entity.position.x, 0, 0); };
    const walked = await walkInStretches(bot, new pf.goals.GoalNear(400, 64, 0, 2), undefined, { walk, between });
    assert.equal(walked, 1);
    assert.deepEqual(calls, [STRETCH + 1], 'asked once, after the first stretch, not before it');
    assert.deepEqual(stretchEndsOf(bot).map(({ why }) => why).at(-1), 'near');
});

// A bot crossing land where a cave lies on the straight line to the goal: the cells from x 100 to 200, within 8
// blocks of that line, are underground. Its legs say so, and note what they are told to go round. Its walk goes
// a few blocks at a time, as a walk does, so the stretch walker sees the bot on the way: straight toward the
// goal, or `aside` blocks off the line when a test has it go round.
function caveOnTheWay() {
    const bot = stoodBot();
    const legs = fairLegsOf(bot);
    const shunned = [], backs = [];
    legs.underground = () => { const p = bot.entity.position; return p.x >= 100 && p.x <= 200 && Math.abs(p.z) < 8 ? 'stone' : null; };
    legs.shun = (x, y, z) => { shunned.push([Math.round(x), Math.round(z)]); };
    let stopped = false;
    bot.pathfinder.setGoal = goal => { if (goal === null) stopped = true; };
    const state = { aside: 0 };
    const pause = () => new Promise(resolve => setTimeout(resolve, 3));
    const walk = async (b, goal) => {
        stopped = false;
        const from = b.entity.position;
        if (typeof goal.y === 'number') {     // the walk back to a spot
            backs.push([goal.x, goal.z]);
            b.entity.position = from.offset(goal.x - from.x, 0, goal.z - from.z);
            return;
        }
        const range = Math.sqrt(goal.rangeSq), end = goal.x - range;
        for (let x = from.x; x < end; x += 4) {
            if (stopped) throw new Error('The goal was changed before it could be completed!');
            b.entity.position = b.entity.position.offset(Math.min(4, end - x), 0, state.aside - b.entity.position.z);
            await pause();
        }
    };
    return { bot, walk, shunned, backs, state };
}
const WATCHED = { watchMs: 1, underMs: 20 };

test('a walk across country that finds itself underground goes back out to the daylight and round', async () => {
    const { bot, walk, shunned, backs, state } = caveOnTheWay();
    const said = [];
    const log = (b, text) => { said.push(text); if (/underground/.test(text)) state.aside = 20; }; // it goes round from here on
    const walked = await walkInStretches(bot, new pf.goals.GoalNear(400, 64, 0, 2), log, { walk, ...WATCHED });
    assert.equal(backs.length, 1, 'it went back once');
    const [backX] = backs[0];
    assert.ok(backX < 100 && backX >= 100 - 48, `to a spot in the open, out of the cave: x ${backX}`);
    assert.ok(shunned.length === 2 && shunned.every(([x]) => x >= 96 && x <= 140), `and has its legs go round where it turned and where it went under: ${JSON.stringify(shunned)}`);
    assert.ok(shunned[0][0] - backX >= 16, 'the spot is well back from where it turned');
    assert.ok(shunned[1][0] - backX >= 10, 'and clear of where it went under');
    assert.ok(said.some(text => /underground/.test(text)), 'it says why it turned');
    assert.ok(400 - bot.entity.position.x <= STRETCH_FROM, 'then it stretches on to near the goal');
    assert.ok(walked >= 4);
    const whys = stretchEndsOf(bot).map(({ why }) => why);
    assert.deepEqual(whys.slice(-2), ['wentBack', 'near']);
});

test('a stretch that runs on underground is stopped there, not walked to its end', async () => {
    const { bot, walk, backs, state } = caveOnTheWay();
    const log = (b, text) => { if (/underground/.test(text)) state.aside = 20; };
    let deepest = 0;
    const watched = async (b, goal) => {
        const going = walk(b, goal);
        const timer = setInterval(() => { if (b.entity.position.z === 0) deepest = Math.max(deepest, b.entity.position.x); }, 1);
        try { await going; } finally { clearInterval(timer); }
    };
    await walkInStretches(bot, new pf.goals.GoalNear(400, 64, 0, 2), log, { walk: watched, watchMs: 1, underMs: 6 });
    assert.equal(backs.length, 1);
    // The second stretch would end at x 128, far into the cave: it was stopped a few steps in.
    assert.ok(deepest >= 100 && deepest < 128, `it got to x ${deepest} on the line`);
});

test('it goes back from one place twice, and then the walk is planned from where it is', async () => {
    const { bot, walk, backs } = caveOnTheWay();    // and never goes round: each stretch leads into the cave again
    await walkInStretches(bot, new pf.goals.GoalNear(400, 64, 0, 2), undefined, { walk, ...WATCHED });
    assert.equal(backs.length, 2);
    assert.ok(fairLegsOf(bot).underground(), 'the third time it stays');
    assert.equal(stretchEndsOf(bot).at(-1).why, 'underground');
});
