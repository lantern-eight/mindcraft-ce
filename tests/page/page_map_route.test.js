// SPDX-License-Identifier: CC0-1.0
// The planned route on the map (src/mindcraft/public/panels_route.js): the line to where the bot is going, and in words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pageFunctions, pageText } from '../helpers/page_script.js';

const script = pageText('panels_route.js');
const ROUTE = { status: 'success', points: [[0, 64, 0], [4, 64, 0], [4, 66, 6]], steps: 10, digs: 0, places: 0, goal: { x: 4, y: 66, z: 6 } };

/** Draws a route on a map of 32 blocks a side and 320 pixels, with its corner at -16, -16, and answers what the pen did. */
function drawn(route) {
    const calls = [];
    const pen = new Proxy({}, { get: (_of, name) => (...args) => { calls.push([name, ...args]); }, set: (_of, name, value) => { calls.push([`${name}=`, value]); return true; } });
    const { drawRoute } = pageFunctions(script, ['drawRoute', 'ontoMap'], { routeOf: () => route, goalMark: () => calls.push(['mark']) });
    drawRoute(pen, { n: 'Andy', picture: { x: -16, z: -16, size: 32 }, at: (x, z) => [10 * (x + 16), 10 * (z + 16)], dpr: 1 });
    return calls;
}
const lines = calls => calls.filter(([name]) => name === 'moveTo' || name === 'lineTo');

test('the route is a line through the middle of its blocks, with a mark where it ends', () => {
    const calls = drawn(ROUTE);
    assert.deepEqual(lines(calls).slice(0, 3), [['moveTo', 165, 165], ['lineTo', 205, 165], ['lineTo', 205, 225]]);
    assert.ok(calls.some(([name]) => name === 'mark'));
    assert.deepEqual(calls.find(([name]) => name === 'setLineDash'), ['setLineDash', []]);
});

test('a route still being looked for is dashed, and one with no goal of its own has no mark', () => {
    const calls = drawn({ ...ROUTE, status: 'partial', goal: null });
    assert.notDeepEqual(calls.find(([name]) => name === 'setLineDash'), ['setLineDash', []]);
    assert.ok(!calls.some(([name]) => name === 'mark'));
});

test('with no route nothing is drawn', () => assert.deepEqual(drawn(null), []));

test('a goal past the edge of the map is marked at the edge, on the line to it', () => {
    const { ontoMap } = pageFunctions(script, ['ontoMap'], {});
    assert.deepEqual(ontoMap([50, 60], [100, 100], 200), { spot: [100, 100], inside: true });
    assert.deepEqual(ontoMap([100, 100], [500, 100], 200), { spot: [200, 100], inside: false });
    assert.deepEqual(ontoMap([100, 100], [100, -300], 200), { spot: [100, 0], inside: false });
    assert.deepEqual(ontoMap([100, 100], [500, 300], 200), { spot: [200, 150], inside: false });
});

test('beside the map\'s title is where the bot is going, how far, and what it digs and places', () => {
    const { routeWords } = pageFunctions(script, ['routeWords'], {});
    assert.equal(routeWords(null), 'not walking');
    assert.equal(routeWords(ROUTE), '10 steps to 4, 66, 6');
    assert.equal(routeWords({ ...ROUTE, steps: 1, digs: 3, places: 1, goal: { x: 4, y: null, z: 6 } }), '1 step to 4, 6 · digs 3 · places 1');
    assert.equal(routeWords({ ...ROUTE, status: 'partial' }), '10 steps so far toward 4, 66, 6');
    assert.equal(routeWords({ ...ROUTE, goal: null }), '10 steps');
});

test('the map is drawn again only when the route changed and the map is open', () => {
    const redrawn = [], said = {};
    const open = { Andy: true, Bea: false };
    const scope = { routes: {}, isPanelOpen: n => open[n], drawMap: n => redrawn.push(n), agentEl: n => said[n] ??= {} };
    const { onRoutes } = pageFunctions(script, ['onRoutes', 'routeWords'], scope);
    const states = route => ({ Andy: { answers: { planned_route: route } }, Bea: { answers: { planned_route: route } }, Carl: { error: 'gone' }, Old: {} });
    onRoutes(states(ROUTE));
    onRoutes(states({ ...ROUTE }));
    assert.deepEqual(redrawn, ['Andy']);
    assert.equal(said.Bea.textContent, '10 steps to 4, 66, 6', 'a folded map says it too');
    onRoutes(states(null));
    assert.deepEqual(redrawn, ['Andy', 'Andy']);
    assert.equal(said.Andy.textContent, 'not walking');
    assert.equal(said.Old, undefined, 'a bot that tells of no route says nothing');
});
