// SPDX-License-Identifier: CC0-1.0
// goToSurface under fair play, and the pits it climbs out of. Mindcraft-CE's goToSurface finds the ground level
// in the columns around the bot from what the bot knows and goes there (tests/go_to_surface.test.js). The fork's
// part (core hook 20, look_first.js) is here: it looks up the column before it judges, it judges on its feet, a
// climb that drops back short is climbed again, and a cell at the level around it but walled in is a pit to climb
// out of, not the surface.
import test from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import { fixtureWorld, NO_BUDGETS } from '../helpers/fixture_world.js';
import { diggingBot, loadGameData } from '../helpers/digging_bot.js';
import { WORLD_QUERIES } from '../../src/agent/library/world_queries.js';
import { SEARCH_LOOK } from '../../src/agent/library/points.js';
import { answer } from '../helpers/slots.js';
import { fairQueries, registerFairPlay, unregisterFairPlay } from '../../src/agent/fairplay/fair_queries.js';
import { resolvePolicy } from '../../src/agent/fairplay/policy.js';
import { createPerception } from '../../src/agent/perception/perception.js';
import { goToSurface } from '../../src/agent/library/skills.js';

// A bot whose every walk ends where it was sent, or nowhere when `arrives` is false. A walk straight up its own
// column ends on the pillar it built. It records each goal.
function walkingBot(world, position, { arrives = true, onArrive = null } = {}) {
    const goals = [];
    const bot = diggingBot(world, {
        position,
        onGoto: (b, goal) => {
            const from = b.entity.position.floored();
            goals.push(new Vec3(goal.x, goal.y, goal.z));
            if (!arrives) return Promise.reject(Object.assign(new Error('No path to the goal!'), { name: 'NoPath' }));
            if (goal.x === from.x && goal.z === from.z) {
                for (let y = from.y; y < goal.y; y++) world.set('stone', goal.x, y, goal.z);
            }
            b.entity.position = new Vec3(goal.x + 0.5, goal.y, goal.z + 0.5);
            onArrive?.(b, goal, goals.length);
            return Promise.resolve();
        },
    });
    return { bot, goals };
}

function underFairPlay(t, bot, world) {
    const policy = resolvePolicy({ fair_play: 'strict' });
    const perception = createPerception({ bot, rules: policy, getStateId: (x, y, z) => world.getStateId(x, y, z), ...NO_BUDGETS });
    registerFairPlay(bot, { perception, policy });
    answer(bot, WORLD_QUERIES, fairQueries);
    t.after(() => unregisterFairPlay(bot));
}

// Flat stone ground, its top at y 20.
function ground() {
    loadGameData();
    const world = fixtureWorld({ min: [-8, -2, -8], max: [8, 30, 8] });
    world.fill('stone', [-8, -2, -8], [8, 20, 8]);
    return world;
}

// The ground with a pocket dug in it: the bot's cell and the cells east and north of it, at 19 and 20. A climb
// up dug it, so at head height two sides are open, but only onto more of the pocket. As in a live scene on
// Bedrock, where the bot said it had reached the surface at 79, two blocks down in a hilltop.
function pocket() {
    const world = ground();
    for (const [x, z] of [[0, 0], [1, 0], [0, -1]]) world.fill('air', [x, 19, z], [x, 20, z]);
    return world;
}

test('under a ceiling the first words do not give the surface away', async t => {
    loadGameData();
    const world = fixtureWorld({ min: [-8, -4, -8], max: [8, 30, 8] });
    world.fill('stone', [-8, -1, -8], [8, 20, 8]);
    world.fill('air', [-1, 0, -1], [1, 2, 1]);
    const { bot, goals } = walkingBot(world, [0.5, 0, 0.5], { arrives: false });
    underFairPlay(t, bot, world);
    await goToSurface(bot);
    assert.ok(goals[0].y <= 4, `toward the cave roof first (${goals[0].y})`);
    assert.doesNotMatch(bot.output.split('\n')[0], /21/);
});

test('from a sealed cave under fair play it climbs, round after round, until it is out on top', async t => {
    // As the live scene has it: a hill of stone ten blocks over the ground, with a cave two high in it at the
    // ground's level. The cave's roofs are all the bot knows of the rock: their level is no surface, and the
    // way is up.
    loadGameData();
    const world = fixtureWorld({ min: [-10, -4, -10], max: [10, 30, 10] });
    world.fill('stone', [-10, -4, -10], [10, -1, 10]);
    world.fill('stone', [-6, 0, -6], [6, 10, 6]);
    world.fill('air', [-2, 0, -2], [2, 1, 2]);
    const { bot, goals } = walkingBot(world, [0.5, 0, 0.5], {
        // the climb digs its way: the cells it stands and has its head in are open
        onArrive: (b, goal) => world.fill('air', [goal.x, goal.y, goal.z], [goal.x, goal.y + 1, goal.z]),
    });
    underFairPlay(t, bot, world);
    assert.equal(await goToSurface(bot), true, bot.output);
    assert.ok(goals.every((goal, i) => i === 0 || goal.y > goals[i - 1].y), `each climb went higher: ${goals.map(g => g.y)}`);
    assert.equal(Math.floor(bot.entity.position.y), 11);
    assert.match(bot.output, /Reached the surface at y=11/);
});

test('out on top, the bot is at the surface, whatever it takes the ground to be from the walls of its own shaft', async () => {
    // It came up a shaft seven deep and has seen the rock round it only from inside, up to a few blocks under the
    // ground: as far as it knows, that is as high as the rock there goes. As in a live scene, where a bot out on a
    // hilltop went back down, to a place in the middle of the rock.
    const world = ground();
    world.fill('air', [-1, 14, 0], [-1, 20, 0]);
    const known = new Set();
    const see = (x, y, z) => known.add([x, y, z].join());
    for (let y = 13; y <= 24; y++) see(-1, y, 0);
    for (const [x, z] of [[-2, 0], [-1, 1], [-1, -1]]) for (let y = 14; y <= 17; y++) see(x, y, z);
    const { bot, goals } = walkingBot(world, [-0.5, 14, 0.5], {
        onArrive: (b, goal, n) => {
            if (n > 1) return;
            b.entity.position = new Vec3(0.5, 21, 0.5); // out, beside the shaft
            for (let y = 20; y <= 24; y++) see(0, y, 0);
        },
    });
    answer(bot, WORLD_QUERIES, { blockAt: (b, pos) => (known.has([pos.x, pos.y, pos.z].map(Math.floor).join()) ? b.blockAt(pos) : null) });
    assert.equal(await goToSurface(bot), true, bot.output);
    assert.equal(goals.length, 1, `it stayed out: ${goals.map(g => g.toString()).join(' ')}`);
    assert.match(bot.output, /Reached the surface at y=21/);
});

test('a ledge the climb stopped on, open to the sky but below the ground around, is not the surface', async () => {
    const world = ground();
    world.fill('air', [-2, 10, -2], [2, 20, 2]); // a pit five across
    world.fill('stone', [1, 10, -2], [2, 14, 2]); // with a ledge along one side, half way up
    const { bot, goals } = walkingBot(world, [-0.5, 10, 0.5], {
        onArrive: (b, goal, n) => { if (n === 1) b.entity.position = new Vec3(1.5, 15, 0.5); },
    });
    assert.equal(await goToSurface(bot), true, bot.output);
    assert.ok(goals.length > 1, 'it went on from the ledge');
    assert.match(bot.output, /Reached the surface at y=21/);
});

test('in a cave two high, a floor whose roof the bot has not seen yet is no surface: the way is still up', async t => {
    // As a live scene in the narrow view had it: the bot knows the cave's floor and the two open cells over each
    // cell of it, but has seen the roof only over its own head. Two open cells over ground are all a cave two
    // high has, so they say nothing of open air; it walked along the floor, got no higher, and gave up.
    loadGameData();
    const world = fixtureWorld({ min: [-10, -4, -10], max: [10, 30, 10] });
    world.fill('stone', [-10, -4, -10], [10, -1, 10]);
    world.fill('stone', [-6, 0, -6], [6, 10, 6]);
    world.fill('air', [-2, 0, -2], [2, 1, 2]);
    const known = new Set([[0, 2, 0]].map(cell => cell.join()));
    for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) for (const y of [-1, 0, 1]) known.add([x, y, z].join());
    const { bot, goals } = walkingBot(world, [0.5, 0, 0.5], { arrives: false });
    answer(bot, WORLD_QUERIES, { blockAt: (b, pos) => (known.has([pos.x, pos.y, pos.z].map(Math.floor).join()) ? b.blockAt(pos) : null) });
    await goToSurface(bot);
    assert.equal(goals[0]?.y, 3, `up through the roof over its head first, not along the floor: ${goals.map(g => g.toString()).join(' ')}`);
});

test('at the surface already, the bot says so and stays', async () => {
    const { bot, goals } = walkingBot(ground(), [0.5, 21, 0.5]);
    assert.equal(await goToSurface(bot), true, bot.output);
    assert.equal(goals.length, 0);
    assert.match(bot.output, /Already on the surface at y=21/);
});

test('a climb that gets no higher stops and says so', async () => {
    const world = ground();
    world.fill('air', [0, 10, 0], [0, 20, 0]);
    const { bot } = walkingBot(world, [0.5, 10, 0.5], { arrives: false });
    assert.equal(await goToSurface(bot), false);
    assert.match(bot.output, /Could not reach the surface/);
});

test('at the bottom of a shaft open to the sky, the bot goes to the ground beside it', async () => {
    const world = ground();
    world.fill('air', [0, 10, 0], [0, 20, 0]);
    const { bot, goals } = walkingBot(world, [0.5, 10, 0.5]);
    assert.equal(await goToSurface(bot), true, bot.output);
    assert.equal(goals[0].y, 21);
    assert.match(bot.output, /Reached the surface at y=21/);
});

test('in a pocket its climb dug, open to the sky on more than one side, the bot still climbs out on top', async () => {
    const { bot, goals } = walkingBot(pocket(), [0.5, 19, 0.5]);
    assert.equal(await goToSurface(bot), true, bot.output);
    assert.deepEqual(goals.map(g => g.y), [21]);
    assert.match(bot.output, /walls all round: climbing to y=21[\s\S]*Reached the surface at y=21/);
});

test('under fair play the pocket is a pit by the walls the bot has seen, the cells beyond them unseen', async t => {
    const world = pocket();
    const { bot, goals } = walkingBot(world, [0.5, 19, 0.5]);
    underFairPlay(t, bot, world);
    assert.equal(await goToSurface(bot), true, bot.output);
    assert.equal(goals[0].y, 21);
    assert.match(bot.output, /walls all round: climbing to y=21/);
});

test('in a trench that runs on, the bot is at the surface: open ground it can walk along is no pit', async () => {
    loadGameData();
    const world = fixtureWorld({ min: [-8, -2, -8], max: [8, 30, 8] });
    for (const z of [-1, 1]) world.fill('stone', [-8, 0, z], [8, 20, z]);
    world.fill('stone', [-8, 0, 0], [8, 18, 0]);
    const { bot, goals } = walkingBot(world, [0.5, 19, 0.5]);
    assert.equal(await goToSurface(bot), true, bot.output);
    assert.equal(goals.length, 0);
    assert.match(bot.output, /Already on the surface/);
});

test('a climb that ends at the top of a jump waits to land, and climbs again when it drops back short', async () => {
    const world = pocket();
    const { bot, goals } = walkingBot(world, [0.5, 19, 0.5], {
        onArrive: (b, goal, walks) => {
            // The walk ends mid-jump. A moment later it lands: back a block short the first time, on top the next.
            b.entity.position = new Vec3(goal.x + 0.5, goal.y + 0.2, goal.z + 0.5);
            b.entity.onGround = false;
            setTimeout(() => {
                if (walks === 1) world.set('air', goal.x, goal.y - 1, goal.z);
                b.entity.position = new Vec3(goal.x + 0.5, walks === 1 ? goal.y - 1 : goal.y, goal.z + 0.5);
                b.entity.onGround = true;
            }, 120);
        },
    });
    assert.equal(await goToSurface(bot), true, bot.output);
    assert.deepEqual(goals.map(g => g.y), [21, 21], 'it climbed again once it found itself back a block short');
    assert.equal(Math.floor(bot.entity.position.y), 21);
});

test('left in a hole a block deep, the bot steps up and out onto the ground beside it', async () => {
    const world = ground();
    world.set('air', 0, 20, 0);
    const { bot, goals } = walkingBot(world, [0.5, 20, 0.5]);
    assert.equal(await goToSurface(bot), true, bot.output);
    assert.equal(goals.length, 1);
    assert.equal(goals[0].y, 21);
    assert.notDeepEqual([goals[0].x, goals[0].z], [0, 0], 'onto the ground beside, not up its own column');
    assert.match(bot.output, /Reached the surface at y=21/);
});

test('a look up cut short by a newer look is asked again until the bot faces up', async () => {
    const { bot } = walkingBot(ground(), [0.5, 21, 0.5]);
    let looks = 0;
    bot.entity.pitch = 0;
    // The first look up is overtaken half way, as a paced turn is by a newer look.
    bot.look = async (yaw, pitch) => { looks++; bot.entity.pitch = looks === 1 ? pitch / 2 : pitch; };
    await goToSurface(bot);
    assert.ok(looks >= 2, `looked again (${looks} looks)`);
});

// The top of the hill at 20, and the bot on the top step of the stairs its climb dug, its head out over the hill:
// the step it came up by is open on one side (south), and another cell the climb dug, open to below, on another
// (west). As in a live scene, where the bot said it had reached the surface at 80, a block down in a hilltop
// whose top was 81.
function notch() {
    const world = ground();
    world.set('air', 0, 20, 0);
    world.fill('air', [-1, 18, 0], [-1, 20, 0]);
    world.set('air', 0, 20, -1);
    return world;
}

test('on the top step of its stairs, a block down in the hilltop, the bot steps up onto the top', async () => {
    const { bot, goals } = walkingBot(notch(), [0.5, 20, 0.5]);
    assert.equal(await goToSurface(bot), true, bot.output);
    assert.equal(goals.length, 1, bot.output);
    assert.equal(goals[0].y, 21);
    assert.match(bot.output, /Reached the surface at y=21/);
});

test('under fair play too, by the ground it has seen beside it', async t => {
    const world = notch();
    const { bot, goals } = walkingBot(world, [0.5, 20, 0.5]);
    underFairPlay(t, bot, world);
    assert.equal(await goToSurface(bot), true, bot.output);
    assert.equal(goals[0]?.y, 21, bot.output);
});

test('in a notch in the hilltop with holes on its other sides, one step up is enough to take', async () => {
    // As a live scene on Bedrock ended, a block short of the top: rock at its feet on two sides, and on the other two
    // the holes its climb had dug, whose floor it hadn't seen. Over one of the rocks it hadn't seen a player's height.
    const world = ground();
    world.fill('air', [0, 20, 0], [0, 20, 0]);
    world.fill('air', [1, 18, 0], [1, 20, 0]);
    world.fill('air', [0, 18, -1], [0, 20, -1]);
    const known = new Set();
    const see = (x, y, z) => known.add([x, y, z].join());
    for (let y = 19; y <= 24; y++) for (const [x, z] of [[0, 0], [0, 1]]) see(x, y, z);
    for (const [x, z] of [[1, 0], [0, -1]]) for (let y = 20; y <= 24; y++) see(x, y, z);
    see(-1, 20, 0); see(-1, 21, 0);
    const { bot, goals } = walkingBot(world, [0.5, 20, 0.5], { onArrive: b => { for (let y = 21; y <= 24; y++) see(b.entity.position.x - 0.5, y, b.entity.position.z - 0.5); } });
    answer(bot, WORLD_QUERIES, { blockAt: (b, pos) => (known.has([pos.x, pos.y, pos.z].map(Math.floor).join()) ? b.blockAt(pos) : null) });
    assert.equal(await goToSurface(bot), true, bot.output);
    assert.deepEqual(goals.map(goal => goal.y), [21], bot.output);
});

// What a bot knows of a world, cell by cell, for a test that says what it has seen.
function seeingOnly(bot) {
    const known = new Set();
    answer(bot, WORLD_QUERIES, { blockAt: (b, pos) => (known.has([pos.x, pos.y, pos.z].map(Math.floor).join()) ? b.blockAt(pos) : null) });
    return (from, to = from) => {
        for (let x = from[0]; x <= to[0]; x++) for (let y = from[1]; y <= to[1]; y++) for (let z = from[2]; z <= to[2]; z++) known.add([x, y, z].join());
    };
}

test('rock beside a pocket whose top the bot has not seen is no step out of it', async () => {
    // Two cells, two deep, as a climb dug them. Of the rock at the far end it has seen the lower block alone.
    const world = ground();
    world.fill('air', [0, 19, -1], [0, 20, 0]);
    const { bot, goals } = walkingBot(world, [0.5, 19, 0.5]);
    const see = seeingOnly(bot);
    see([0, 18, -1], [0, 24, 0]);
    for (const [x, z] of [[-1, 0], [1, 0], [0, 1], [-1, -1], [1, -1]]) see([x, 19, z], [x, 22, z]);
    see([0, 19, -2]);
    assert.equal(await goToSurface(bot), true, bot.output);
    assert.equal(goals[0]?.y, 21, `out of the pocket: ${bot.output}`);
});

test('a step up beside the next cell of the pocket is a way out of it, as one beside its own is', async () => {
    const world = ground();
    world.fill('air', [0, 19, -1], [0, 20, 0]);
    world.set('air', 0, 20, -2);
    const { bot, goals } = walkingBot(world, [0.5, 19, 0.5]);
    assert.equal(await goToSurface(bot), true, bot.output);
    assert.equal(goals[0]?.toString(), '(0, 20, -2)', bot.output);
    assert.match(bot.output, /Reached the surface at y=21/);
});

test('out under the open sky after a climb, the bot looks round before it says it is there', async () => {
    // It came up into a pocket and has seen nothing of its walls: it looked up all the while.
    const world = ground();
    world.fill('air', [0, 19, 0], [1, 20, 0]);
    world.fill('air', [-1, 10, 0], [-1, 20, 0]);
    let looks = 0;
    const { bot } = walkingBot(world, [-0.5, 10, 0.5], { onArrive: (b, goal, n) => { if (n === 1) b.entity.position = new Vec3(0.5, 19, 0.5); see([0, 18, 0], [0, 24, 0]); } });
    const see = seeingOnly(bot);
    see([-1, 9, 0], [-1, 24, 0]);
    see([-2, 10, 0], [-2, 13, 0]);
    answer(bot, SEARCH_LOOK, async b => {
        const { x, y, z } = b.entity.position.floored();
        if (y < 19) return false;
        looks++;
        see([x - 3, y - 2, z - 3], [x + 3, y + 3, z + 3]);
        return true;
    });
    assert.equal(await goToSurface(bot), true, bot.output);
    assert.ok(looks > 0, 'it looked round');
    assert.match(bot.output, /Reached the surface at y=21/);
});
