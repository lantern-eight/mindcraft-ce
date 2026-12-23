// SPDX-License-Identifier: CC0-1.0
// A long walk routed over Cartography's map: when the route goes, when the fork's own walk takes over, and what
// a route that stopped short hands back.
import test from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import { mapRouteFor, targetOf, withHandBackLimits } from '../../src/agent/corridor/map_route.js';
import { followKnownWay } from '../../src/agent/library/travel_guide.js';
import { LONG_WALK, MAP_ROUTE } from '../../src/agent/library/points.js';
import { answer } from '../helpers/slots.js';
import { LIMITS } from '../../src/agent/corridor/hand_back.js';

const config = { topography_handback: {} };

function setup({ profile = { cartography_enabled: true }, result = null, moveBy = 0 } = {}) {
    const bot = { entity: { position: new Vec3(0, 64, 0) } };
    const agent = { bot, prompter: { profile } };
    const routes = [];
    const route = async (seen, target, options) => {
        routes.push({ seen, target, options });
        bot.entity.position.x += moveBy;
        return typeof result === 'function' ? result() : result;
    };
    const lines = [];
    const log = (b, text) => lines.push(text);
    const walks = [];
    const longWalk = async (b, goal, l, options) => { walks.push({ goal, options }); return { walked: true }; };
    const walk = mapRouteFor(agent, { route, config });
    const goal = { x: 400, y: 70, z: 0, rangeSq: 4 };
    const go = (g = goal, between = null) => walk(bot, g, log, { between, longWalk });
    return { bot, agent, routes, lines, walks, go, walk, log, longWalk };
}

test('where a goal sends the bot: x and z, the height if it has one, how close counts', () => {
    assert.deepEqual(targetOf({ x: 10, y: 70, z: -5, rangeSq: 9 }), { x: 10, y: 70, z: -5, closeness: 3 });
    assert.deepEqual(targetOf({ x: 10, z: -5 }), { x: 10, y: null, z: -5, closeness: 1 }, 'GoalXZ: no height');
    assert.equal(targetOf({ x: 10, y: 70, z: 0, rangeSq: 0 }).closeness, 1);
    assert.equal(targetOf({ entity: {} }), null, 'following something has no fixed place');
    assert.equal(targetOf(null), null);
});

test('with the map off, the walk is the fork\'s own and the route is never asked', async () => {
    for (const profile of [{}, { cartography_enabled: false }, { cartography_enabled: true, topography_routing: false }]) {
        const s = setup({ profile, result: { status: 'ok', text: 'arrived' } });
        assert.deepEqual(await s.go(), { walked: true });
        assert.equal(s.routes.length, 0);
        assert.equal(s.walks.length, 1);
    }
});

test('with the map on, the route goes first, to the goal\'s place, and its arrival is the walk', async () => {
    const s = setup({ result: { status: 'ok', text: 'You have reached (400, 70, 0). Trip: 3 legs.' } });
    assert.equal(await s.go(), null);
    assert.equal(s.routes.length, 1);
    assert.deepEqual(s.routes[0].target, { x: 400, y: 70, z: 0 });
    assert.deepEqual(s.routes[0].options, { closeness: 2 });
    assert.deepEqual(s.walks, [], 'no walk of the fork\'s own after an arrival');
    assert.deepEqual(s.lines, ['You have reached (400, 70, 0). Trip: 3 legs.']);
});

test('where the map can\'t help, the fork\'s own walk, with the same `between`', async () => {
    const between = async () => {};
    const s = setup({ result: null });
    assert.deepEqual(await s.go(undefined, between), { walked: true }, 'not far, or no answer from the service');
    assert.equal(s.walks[0].options.between, between);
    const noPlace = setup({ result: { status: 'ok', text: '' } });
    await noPlace.go({ entity: {} });
    assert.equal(noPlace.routes.length, 0, 'a goal with no place is not routed');
    assert.equal(noPlace.walks.length, 1);
});

test('another bot\'s walk is not this agent\'s to route', async () => {
    const s = setup({ result: { status: 'ok', text: '' } });
    const other = { entity: { position: new Vec3(0, 64, 0) } };
    await s.walk(other, { x: 400, y: 70, z: 0 }, s.log, { between: null, longWalk: s.longWalk });
    assert.equal(s.routes.length, 0);
    assert.equal(s.walks.length, 1);
});

test('at the edge of the map, the fork\'s own walk carries on over land it has no route for', async () => {
    const s = setup({ moveBy: 120, result: { status: 'partial', code: 'frontier', text: 'The route ends at the edge of the map.' } });
    assert.deepEqual(await s.go(), { walked: true });
    assert.equal(s.walks.length, 1);
    assert.match(s.lines.join('\n'), /The map ends here; going on over land it has no route for\./);
});

test('no route from where the bot stands: the fork\'s walk, unless the route already got the bot somewhere', async () => {
    const blocked = { status: 'partial', code: 'route_blocked', text: 'No route from here: cliffs all round.' };
    const s = setup({ result: blocked });
    assert.deepEqual(await s.go(), { walked: true });
    assert.match(s.lines.join('\n'), /The map has no route from here; going on without it\./);
    const on = setup({ moveBy: 50, result: blocked });
    assert.deepEqual(await on.go(), { handBack: blocked.text }, 'blocked on the way: the trip is handed back where the bot stands');
    assert.equal(on.walks.length, 0);
    assert.deepEqual(on.lines, [blocked.text]);
});

test('a hand-back or a cancel ends the walk where the bot stands, saying why', async () => {
    const back = { status: 'partial', code: 'handback', text: 'Stopped the trip: night has fallen.' };
    const s = setup({ moveBy: 80, result: back });
    assert.deepEqual(await s.go(), { handBack: back.text });
    assert.equal(s.walks.length, 0);
    const cancelled = setup({ result: { status: 'cancelled', code: 'cancelled', text: 'you were interrupted' } });
    assert.deepEqual(await cancelled.go(), { handBack: 'you were interrupted' });
    assert.equal(cancelled.walks.length, 0);
});

test('a long walk inside a route (each leg is walked by goToGoal again) is the fork\'s own', async () => {
    let inner = null;
    const s = setup({ result: async () => { inner = await s.go({ x: 40, y: 70, z: 0 }); return { status: 'ok', text: 'arrived' }; } });
    assert.equal(await s.go(), null);
    assert.equal(s.routes.length, 1, 'the leg was not routed again');
    assert.deepEqual(inner, { walked: true });
    await s.go();
    assert.equal(s.routes.length, 2, 'once the route is over, the next long walk is routed again');
});

test('a route that throws lets the next walk be routed again', async () => {
    const s = setup({ result: () => { throw Object.assign(new Error('interrupted'), { code: 'interrupted' }); } });
    await assert.rejects(s.go(), /interrupted/);
    await assert.rejects(s.go(), /interrupted/);
    assert.equal(s.routes.length, 2);
});

test('the route hands back by the same list of limits as a corridor walk, the agent itself untouched', () => {
    const profile = { cartography_enabled: true, topography_handback: { lowHealth: 10, playerNear: null } };
    const agent = { bot: {}, name: 'Andy', prompter: { profile } };
    const seen = withHandBackLimits(agent, { topography_handback: { lowFood: 4 } });
    const limits = seen.prompter.profile.topography_handback;
    assert.equal(limits.lowHealth, 10, 'the profile');
    assert.equal(limits.lowFood, 4, 'the settings');
    assert.equal(limits.playerNear, null, 'off');
    assert.equal(limits.nightStart, LIMITS.nightStart, 'the rest as a corridor walk has them');
    assert.equal(seen.prompter.profile.cartography_enabled, true);
    assert.equal(seen.bot, agent.bot);
    assert.equal(seen.name, 'Andy');
    assert.deepEqual(agent.prompter.profile.topography_handback, { lowHealth: 10, playerNear: null });
});

test('followKnownWay hands the long walk to the map route, which may make it or hand back', async () => {
    const calls = [];
    const stretches = async () => { calls.push('stretches'); return null; };
    const bot = {};
    answer(bot, LONG_WALK, stretches);
    answer(bot, MAP_ROUTE, async (b, goal, log, { longWalk }) => { calls.push('map'); return longWalk(b, goal, log, {}); });
    assert.equal((await followKnownWay(bot, {}, () => {})), null);
    assert.deepEqual(calls, ['map', 'stretches']);
    answer(bot, MAP_ROUTE, async () => ({ handBack: 'Stopped: a player is near.' }));
    assert.match((await followKnownWay(bot, {}, () => {})).handBack, /a player is near/);
    answer(bot, MAP_ROUTE, null);
    calls.length = 0;
    await followKnownWay(bot, {}, () => {});
    assert.deepEqual(calls, ['stretches'], 'with no map route, the long walk as before');
});
