// SPDX-License-Identifier: CC0-1.0
// Out of the water: when a bot that floats with nothing to do sets out for the shore, and when it stays where it was sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import pf from 'mineflayer-pathfinder';
import { createShore, isGoalInWater } from '../../src/agent/reflexes/shore.js';
import { WORLD_QUERIES } from '../../src/agent/library/world_queries.js';
import { answer } from '../helpers/slots.js';

const { GoalBlock, GoalCompositeAny, GoalFollow, GoalInvert, GoalNear, GoalNearXZ } = pf.goals;
// A lake to the east of x 0, its water's top at y 62, and land to the west.
const lakeAt = pos => (pos.y > 62 ? { name: 'air', boundingBox: 'empty' } : pos.x >= 0 ? { name: 'water', boundingBox: 'empty' } : { name: 'sand', boundingBox: 'block' });
const swimmer = at => ({ name: 'salmon', position: at });

function afloat({ out = true, mobs = [] } = {}) {
    const clock = { now: 0 }, swims = [];
    const bot = {
        entity: { position: new Vec3(10.5, 62.4, 0.5), onGround: false, isInWater: true }, game: { gameMode: 'survival' },
        modes: { behavior_log: '' },
    };
    answer(bot, WORLD_QUERIES, { believedAt: (_bot, pos) => lakeAt(pos), nearestEntity: (_bot, match) => mobs.find(match) ?? null });
    const shore = createShore({ now: () => clock.now, ashore: () => { swims.push(clock.now); return Promise.resolve(out); } });
    const agent = { bot, shut_up: true, actions: { currentActionLabel: '', async runAction(label, fn) {
        this.currentActionLabel = label;
        await fn();
        this.currentActionLabel = '';
        shore.actionOver();
        return {};
    } } };
    return {
        bot, swims, shore, clock,
        /** Rounds of the mode until `seconds` have passed. */
        async idle(seconds) {
            for (const end = clock.now + seconds * 1000; clock.now < end;) {
                clock.now += 250;
                if (!shore.mode.active) shore.mode.update(agent);
                await Promise.resolve();
            }
            await new Promise(resolve => setImmediate(resolve));
        },
        /** An action that walks to `goal` and ends. */
        act: (label, goal) => agent.actions.runAction(label, () => shore.goalSet(agent, goal)),
    };
}

test('a bot that floats with nothing to do swims ashore after a few seconds, and says so', async () => {
    const { idle, swims, bot } = afloat();
    await idle(4.5);
    assert.equal(swims.length, 0, 'the next thing to do may be a moment away');
    await idle(1);
    assert.equal(swims.length, 1);
    assert.match(bot.modes.behavior_log, /getting out of the water\.\nOut of the water\./);
});

test('on the ground, in a boat or dry, it has nothing to get out of', async () => {
    for (const how of [{ onGround: true }, { vehicle: true }, { dry: true }]) {
        const { idle, swims, bot } = afloat();
        if (how.onGround) bot.entity.onGround = true;
        if (how.vehicle) bot.vehicle = {};
        if (how.dry) { bot.entity.isInWater = false; bot.entity.position = new Vec3(-5, 63, 0); }
        await idle(20);
        assert.equal(swims.length, 0, JSON.stringify(how));
    }
});

test('every action that ends starts the wait again', async () => {
    const { idle, act, swims } = afloat();
    for (let i = 0; i < 5; i++) { await idle(4); await act('action:placeHere', null); }
    assert.equal(swims.length, 0);
});

test('sent into the water, the bot stays two minutes; sent ashore, or there by a reflex, it doesn\'t', async () => {
    const spot = afloat();
    await spot.act('action:goToCoordinates', new GoalNear(10, 62, 0, 1));
    await spot.idle(119);
    assert.equal(spot.swims.length, 0);
    await spot.idle(3);
    assert.equal(spot.swims.length, 1);

    const land = afloat();
    await land.act('action:goToCoordinates', new GoalNear(-20, 63, 0, 1)); // it stopped short of it
    await land.idle(6);
    assert.equal(land.swims.length, 1);

    const fled = afloat();
    await fled.act('mode:mob_safety', new GoalBlock(10, 62, 0));
    await fled.idle(6);
    assert.equal(fled.swims.length, 1);
});

test('with no way ashore it says so, and tries again after a minute', async () => {
    const { idle, swims, bot } = afloat({ out: false });
    await idle(60);
    assert.equal(swims.length, 1);
    assert.match(bot.modes.behavior_log, /Still afloat, with no shore in view that I can get to/);
    await idle(10);
    assert.equal(swims.length, 2);
});

test('a try that failed says nothing of the next water the bot is in', async () => {
    const { idle, swims, bot } = afloat({ out: false });
    await idle(6);
    assert.equal(swims.length, 1);
    bot.entity.position = new Vec3(50.5, 62.4, 0.5);
    await idle(6);
    assert.equal(swims.length, 2);
});

test('with a hostile mob about, it stays for the reflexes that deal with it', async () => {
    const mobs = [{ name: 'drowned', type: 'hostile', kind: 'Hostile mobs', position: new Vec3(14, 61, 0) }];
    const { idle, swims } = afloat({ mobs });
    await idle(10);
    assert.equal(swims.length, 0);
    mobs.length = 0;
    await idle(1);
    assert.equal(swims.length, 1);
});

test('a goal is in the water when the spot, one of the spots, or the one followed is', () => {
    const { bot } = afloat();
    const inWater = goal => isGoalInWater(bot, goal);
    assert.equal(inWater(new GoalBlock(5, 61, 5)), true);
    assert.equal(inWater(new GoalBlock(-5, 63, 5)), false, 'on the land');
    assert.equal(inWater(new GoalNearXZ(5, 5, 2)), true, 'at the bot\'s own height');
    assert.equal(inWater(new GoalCompositeAny([new GoalBlock(-5, 63, 5), new GoalBlock(5, 61, 5)])), true);
    const fish = swimmer(new Vec3(20.5, 60.2, 3.5));
    assert.equal(inWater(new GoalFollow(fish, 2)), true);
    assert.equal(inWater(new GoalInvert(new GoalFollow(fish, 2))), false, 'away from it is no place');
    fish.position = new Vec3(-20, 63, 3);
    assert.equal(inWater(new GoalFollow(fish, 2)), false, 'where it is now');
    assert.equal(inWater(null), false);
});
