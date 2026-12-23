// SPDX-License-Identifier: CC0-1.0
// What a routed trip asks of memory (the slot ROUTE_MEMORY), answered from world memory's places and trail.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlaces } from '../../src/agent/memory/places.js';
import { createTrail } from '../../src/agent/memory/trail.js';
import { routeMemory } from '../../src/agent/memory/route_memory.js';

function setup() {
    let t = 1000;
    const now = () => t;
    const memory = { places: createPlaces({ scope: 'test', now }), trail: createTrail({ scope: 'test', now }) };
    const lines = [];
    const route = routeMemory(() => memory, { log: text => lines.push(text) });
    const walk = (from, to, y = 64) => {
        const steps = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 2);
        for (let i = 0; i <= steps; i++) {
            t += 500;
            memory.trail.visit({ x: from.x + (to.x - from.x) * i / steps, y, z: from.z + (to.z - from.z) * i / steps });
        }
    };
    return { memory, route, lines, walk, clock: { set: v => { t = v; }, get: () => t } };
}

test('no world open: nothing to ask, and nothing breaks', () => {
    const route = routeMemory(() => null, { log: () => {} });
    assert.equal(route.enabled, false);
    assert.deepEqual(route.placesNear(0, 0, 40), []);
    assert.equal(route.lookup('base'), null);
    route.rememberHere('bridge near (0,0)', 0, 64, 0);
});

test('the named places near a point, nearest first, across the ground; unnamed sites are left out', () => {
    const s = setup();
    s.memory.places.remember('Oak Hollow', { x: 30, y: 64, z: 0 });
    s.memory.places.remember('The Mine', { x: 0, y: 12, z: 20 });
    s.memory.places.remember('Far Farm', { x: 200, y: 64, z: 0 });
    s.memory.places.noteThing({ x: -20, y: 64, z: 0 }); // a chest: a site with no name
    const near = s.route.placesNear(0, 0, 40);
    assert.deepEqual(near.map(p => p.name), ['The Mine', 'Oak Hollow'], 'the height is not counted: the mine is 20 blocks off');
    assert.equal(near[1].x, 30);
    assert.equal(near[1].z, 0);
    assert.equal(s.route.enabled, true);
});

test('a place the bot has walked in was visited when it was last there; one only seen has no visit', () => {
    const s = setup();
    s.memory.places.remember('Oak Hollow', { x: 30, y: 64, z: 0 });
    let [hollow] = s.route.placesNear(0, 0, 40);
    assert.equal(hollow.visited, true);
    assert.equal(hollow.lastVisitTs, null, 'named, but never walked into');
    s.walk({ x: 0, z: 0 }, { x: 30, z: 0 });
    const there = s.clock.get();
    s.walk({ x: 30, z: 0 }, { x: 30, z: 60 });
    const end = s.clock.get();
    [hollow] = s.route.placesNear(0, 0, 40);
    assert.ok(hollow.lastVisitTs >= there && hollow.lastVisitTs < end - 20 * 500,
        `the last time it was at the place, as it left, not the walk on after (${hollow.lastVisitTs})`);
});

test('a place a player told of, never seen, is one the bot has only heard of', () => {
    const s = setup();
    s.memory.places.tell('the village', { x: 25, y: null, z: 0 }, { by: 'Alex' });
    const [village] = s.route.placesNear(0, 0, 40);
    assert.equal(village.name, 'the village');
    assert.equal(village.visited, false);
    assert.equal(village.lastVisitTs, null);
});

test('a bridge is kept as a place, unless it is part of a known one', () => {
    const s = setup();
    s.route.rememberHere('bridge near (100,0)', 100, 63, 0);
    assert.ok(s.route.lookup('bridge near (100,0)'));
    s.memory.places.remember('Dock', { x: 0, y: 63, z: 0 });
    s.route.rememberHere('bridge near (2,0)', 2, 63, 0);
    assert.equal(s.route.lookup('bridge near (2,0)'), null);
    assert.ok(s.route.lookup('Dock'), 'the place keeps its name');
});

test('how a trip ended goes to the log', () => {
    const s = setup();
    s.route.logExperience('trip towards (300,0) stopped: night has fallen');
    assert.deepEqual(s.lines, ['trip towards (300,0) stopped: night has fallen']);
});
