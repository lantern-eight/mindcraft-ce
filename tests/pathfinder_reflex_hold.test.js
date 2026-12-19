// SPDX-License-Identifier: CC0-1.0
// Two things Mindcraft-CE's reflexes ask of the pathfinder. A reflex that has the bot for a moment (an arrow or a
// fireball coming at it) sets holdUntil, and the walk leaves the keys alone until then. The fight asks
// workAhead whether the next steps dig or build, the bot about to slow to a crawl in an archer's sight.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import pf from 'mineflayer-pathfinder';
import { pathfinderBot } from './helpers/pathfinder_bot.js';

// A stone floor at y 69, open air over it, and a wall two high across x = 4.
const walled = (x, y) => y <= 69 ? 'stone' : x === 4 && y <= 71 ? 'stone' : 'air';

test('while a reflex holds the bot, the walk leaves it standing, and goes on after', async t => {
    const bot = pathfinderBot({ blocks: walled, position: new Vec3(0.5, 70, 0.5) });
    t.after(() => bot.end());
    bot.pathfinder.setGoal(new pf.goals.GoalBlock(0, 70, 6));
    for (let tick = 0; tick < 5; tick++) await bot.tick();
    bot.pathfinder.holdUntil = performance.now() + 300;
    for (const key of ['forward', 'back', 'left', 'right', 'sprint', 'jump']) bot.setControlState(key, false);
    const held = bot.entity.position.clone();
    for (let tick = 0; tick < 4; tick++) {
        await bot.tick();
        for (const key of ['forward', 'sprint', 'jump']) assert.equal(bot.getControlState(key), false, `${key} held`);
    }
    assert.ok(bot.entity.position.distanceTo(held) < 0.5, 'it stood');
    await new Promise(resolve => setTimeout(resolve, 320));
    for (let tick = 0; tick < 200 && bot.pathfinder.goal; tick++) await bot.tick();
    assert.equal(bot.pathfinder.goal, null, 'the goal was reached once the hold was over');
});

test('workAhead says whether the next steps dig, and not for a plain walk', async t => {
    const bot = pathfinderBot({ blocks: walled, position: new Vec3(0.5, 70, 0.5) });
    t.after(() => bot.end());
    assert.equal(bot.pathfinder.workAhead(), false, 'nothing to walk');
    bot.pathfinder.setGoal(new pf.goals.GoalBlock(0, 70, 3));
    await bot.tick();
    assert.equal(bot.pathfinder.workAhead(), false, 'a walk on open ground');
    bot.pathfinder.setGoal(new pf.goals.GoalBlock(6, 70, 0));
    await bot.tick();
    await bot.tick();
    assert.equal(bot.pathfinder.workAhead(), true, 'a way through the wall');
});
