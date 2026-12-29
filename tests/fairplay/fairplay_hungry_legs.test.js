// SPDX-License-Identifier: CC0-1.0
// Too hungry to sprint, on both editions: at 6 food or less the sprint key stays up whoever presses it, a route plans
// no jump that takes a sprint, and both come back by themselves once the bot has eaten.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import pf from 'mineflayer-pathfinder';
import { walkWhenHungry } from '../../src/agent/fairplay/hungry_legs.js';
import { resolvePolicy } from '../../src/agent/fairplay/policy.js';
import { attach } from '../helpers/attach.js';
import { pathfinderBot, VERSION } from '../helpers/pathfinder_bot.js';

const flat = (x, y) => (y === 69 ? 'stone' : 'air');
// Two shores with a gap of two blocks between, x 2 and 3, over a drop; `bridge` adds a way round at z 6.
const shores = bridge => (x, y, z) => (y === 69 && (x < 2 || x > 3 || (bridge && z === 6)) ? 'stone' : 'air');

for (const [edition, version] of [['Java', VERSION], ['Bedrock', 'bedrock_1.26.70']]) {
    const setUp = (t, { blocks = flat, food = 20, x = 0 } = {}) => {
        const bot = pathfinderBot({ blocks, position: new Vec3(x + 0.5, 70, 0.5), version });
        t.after(() => bot.end());
        bot.food = food;
        const press = bot.setControlState;
        let sprints = 0;
        bot.setControlState = (control, state) => { if (control === 'sprint' && state && !bot.controlState.sprint) sprints++; press(control, state); };
        const piece = attach(bot, ctx => { walkWhenHungry(ctx); return { stop: ctx.stop }; });
        const movements = new pf.Movements(bot);
        movements.canDig = false;
        movements.scafoldingBlocks = [];
        bot.pathfinder.setMovements(movements);
        return { bot, movements, piece, sprints: () => sprints };
    };
    const walked = async (bot, goal, whileWalking = () => {}) => {
        let there = false;
        bot.once('goal_reached', () => { there = true; });
        bot.pathfinder.setGoal(goal);
        for (let i = 0; i < 400 && !there; i++) { await bot.tick(); whileWalking(); }
        return there;
    };

    test(`${edition}: the sprint key stays up at 6 food, comes up when the food falls that far, and goes down again after a meal`, async t => {
        const { bot, sprints } = setUp(t, { food: 7 });
        bot.setControlState('sprint', true);
        assert.equal(bot.controlState.sprint, true, 'at 7 a player sprints');
        bot.food = 6;
        await bot.tick();
        assert.equal(bot.controlState.sprint, false, 'at 6 the sprint ends');
        bot.setControlState('sprint', true);
        assert.equal(bot.controlState.sprint, false, 'and none begins');
        assert.equal(sprints(), 1);
        bot.food = 12;
        await bot.tick();
        assert.equal(bot.controlState.sprint, true, 'the key is still asked for');
        bot.food = 3;
        await bot.tick();
        bot.setControlState('sprint', false);
        bot.food = 20;
        await bot.tick();
        assert.equal(bot.controlState.sprint, false, 'let go of while hungry, it stays up');
        bot.setControlState('forward', true);
        assert.equal(bot.controlState.forward, true, 'no other key is held');
    });

    test(`${edition}: a player who can fly sprints however hungry, and a bot nobody has told of its food sprints`, t => {
        const { bot } = setUp(t, { food: 0 });
        bot.game.gameMode = 'creative';
        bot.setControlState('sprint', true);
        assert.equal(bot.controlState.sprint, true);
        const other = setUp(t);
        delete other.bot.food;
        other.bot.setControlState('sprint', true);
        assert.equal(other.bot.controlState.sprint, true);
    });

    test(`${edition}: hungry, it walks all the way without a sprint; eating on the way, it sprints the rest`, async t => {
        const hungry = setUp(t, { food: 6 });
        assert.equal(await walked(hungry.bot, new pf.goals.GoalBlock(12, 70, 0)), true, 'it arrives');
        assert.equal(hungry.sprints(), 0);
        const eats = setUp(t, { food: 6 });
        const before = () => { if (eats.bot.entity.position.x > 5) eats.bot.food = 20; else assert.equal(eats.sprints(), 0); };
        assert.equal(await walked(eats.bot, new pf.goals.GoalBlock(12, 70, 0), before), true);
        assert.ok(eats.sprints() > 0, 'it sprints once it has eaten');
    });

    test(`${edition}: a hungry bot plans no jump that takes a sprint, on any movements, and does again when fed`, t => {
        const { bot, movements, piece } = setUp(t, { blocks: shores(false) });
        const over = () => bot.pathfinder.getPathTo(movements, new pf.goals.GoalBlock(6, 70, 0), 2000).status;
        assert.equal(over(), 'success', 'two blocks of gap are a sprinting jump');
        bot.food = 6;
        assert.equal(movements.allowSprinting, false);
        assert.notEqual(over(), 'success');
        bot.food = 7;
        assert.equal(over(), 'success');
        movements.allowSprinting = false;
        assert.equal(movements.allowSprinting, false, 'a walk told not to sprint does not, fed or not');
        movements.allowSprinting = true;
        bot.food = 2;
        piece.stop();
        assert.equal(movements.allowSprinting, true, 'with the rule off, it is as the movements say');
    });

    test(`${edition}: hungry on the way to such a jump, it plans again and goes round`, async t => {
        const { bot } = setUp(t, { blocks: shores(true), x: -8 });
        const plans = [];
        bot.on('path_update', ({ path }) => plans.push({ food: bot.food, jumps: path.some(step => step.parkour) }));
        let lowest = 70;
        const there = await walked(bot, new pf.goals.GoalBlock(6, 70, 0), () => {
            if (bot.entity.position.x > -5) bot.food = 6;
            lowest = Math.min(lowest, bot.entity.position.y);
        });
        assert.deepEqual(plans[0], { food: 20, jumps: true }, 'it set out fed, for the jump');
        assert.deepEqual(plans.at(-1), { food: 6, jumps: false });
        assert.equal(there, true, 'it arrives');
        assert.ok(lowest > 69.9, `and never went down the gap: ${lowest}`);
    });
}

test('the rule is one of fair play\'s: on when strict, a switch of its own when custom, off with fair play', () => {
    assert.equal(resolvePolicy({ fair_play: 'strict' }).sprint_when_hungry, false);
    assert.equal(resolvePolicy({ fair_play: 'custom', fair_play_custom: { sprint_when_hungry: true } }).sprint_when_hungry, true);
    assert.equal(resolvePolicy({ fair_play: 'off' }).sprint_when_hungry, true);
    assert.throws(() => resolvePolicy({ fair_play: 'custom', fair_play_custom: { sprint_when_hungry: 'no' } }), /boolean/);
});
