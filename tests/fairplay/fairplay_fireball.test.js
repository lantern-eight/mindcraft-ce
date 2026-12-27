// SPDX-License-Identifier: CC0-1.0
// A ghast's fireball batted back under fair play: the tick reflex that swings at it and the reach guard that lets a
// swing out go by the same place, where the ball is by now. A ball is flown as the game flies one, with the server's
// word of it every ten ticks, past the real reflex and the real guard.
import test from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import { fixtureWorld, stubBot, NO_BUDGETS } from '../helpers/fixture_world.js';
import { createPerception } from '../../src/agent/perception/perception.js';
import { createReachGuard, guardReach } from '../../src/agent/fairplay/reach_guard.js';
import { resolvePolicy } from '../../src/agent/fairplay/policy.js';
import { hitDistance } from '../../src/agent/library/hit_reach.js';
import { ask } from '../../src/agent/framework/index.js';
import { IN_FLIGHT } from '../../src/agent/tick/points.js';
import { startTickPhase } from '../../src/utils/tick.js';
import { attach } from '../helpers/attach.js';
import { installReflexes } from '../helpers/tick_reflexes.js';

const EYE = new Vec3(0.5, 2.62, 0.5);

/** A bot in the open with the reflexes and the guard, and what each swing that went out had to reach. */
function scene() {
    const world = fixtureWorld({ min: [-32, -4, -16], max: [32, 16, 16] });
    world.fill('stone', [-32, 0, -16], [32, 0, 16]);
    const bot = stubBot(world, { entities: [] });
    const reached = [];
    let where = null;
    Object.assign(bot, {
        health: 20, setControlState: () => {}, getControlState: () => false, lookAt: async () => {}, look: async () => {},
        attack: entity => { reached.push(hitDistance(EYE, entity, where)); },
    });
    startTickPhase(bot, 'early');
    startTickPhase(bot, 'late');
    const perception = createPerception({ bot, rules: resolvePolicy({ fair_play: 'custom', fair_play_custom: { fov_degrees: 360 } }), ...NO_BUDGETS });
    const guard = createReachGuard({
        policy: resolvePolicy({ fair_play: 'strict' }), getPerception: () => perception, getRegistry: () => bot.registry,
        whereNow: entity => ask(bot, IN_FLIGHT)?.(entity) ?? null,
    });
    installReflexes(bot);
    attach(bot, ctx => guardReach(ctx, guard, { deciding: () => false }));
    return { bot, reached, guard, setWhere: at => { where = at; } };
}

/** Flies one ball at the bot from the east. `offset`: the tick of its flight the server's words of it fall on. */
function fly({ bot, setWhere }, offset = 0) {
    const ghast = { id: 40, name: 'ghast', type: 'hostile', width: 4, height: 4, position: new Vec3(24.5, 1, 0.5) };
    const ball = { id: 41, name: 'fireball', type: 'projectile', width: 1, height: 1, position: new Vec3(20.5, 3.5, 0.5), velocity: new Vec3(0, 0, 0) };
    bot.entities[40] = ghast;
    bot.entities[41] = ball;
    bot.emit('entitySpawn', ball);
    const way = new Vec3(0.5, 1.4, 0.5).minus(ball.position).normalize();
    let where = ball.position.clone(), speed = 0.1;
    for (let tick = 1; tick <= 80; tick++) {
        speed = (speed + 0.1) * 0.95;
        where = where.plus(way.scaled(speed));
        if (where.x < 1.3) break; // it blows up at the bot
        setWhere(where);
        if (tick % 10 === offset) ball.position = where.clone();
        bot.emit('physicsTick');
    }
    return ball;
}

test('every ball that comes at the bot is swung at, whenever the server last said where it was', () => {
    for (let offset = 0; offset < 10; offset++) {
        const at = scene();
        fly(at, offset);
        assert.ok(at.reached.length >= 1, `with its words on tick ${offset} of ten: ${at.reached.length} swings`);
        assert.ok(at.reached.every(distance => distance <= 3.3), `and from no farther than a player reaches: ${at.reached.map(d => d.toFixed(1))}`);
    }
});

test('a ball is judged by where it is now, a block wide of its body, and never past that', () => {
    const { guard } = scene();
    const ball = x => ({ id: 50, name: 'fireball', type: 'projectile', width: 1, height: 1, position: new Vec3(x, 2, 0.5) });
    assert.equal(guard.withinReach(ball(4.9)), true, 'its middle 4.4 blocks off, the box a player aims at 2.9');
    assert.equal(guard.withinReach(ball(5.1)), false);
    assert.equal(guard.withinReach({ ...ball(4.9), name: 'zombie' }), false, 'a mob that size is not aimed at so widely');
});
