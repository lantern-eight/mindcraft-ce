// SPDX-License-Identifier: CC0-1.0
// The good-neighbor rules as the settings give them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { goodNeighborRules } from '../../src/agent/neighbor/rules.js';
import { resolvePolicy } from '../../src/agent/fairplay/policy.js';

const ALL_OFF = { protect_builds: false, protect_chests: false, protect_animals: false, protect_players: false, close_gates: false, break_out: false, protected_areas: [] };
const ALL_ON = { protect_builds: true, protect_chests: true, protect_animals: true, protect_players: true, close_gates: true, break_out: true, protected_areas: [] };

test('with neither setting given, no rule is on: stock behavior', () => {
    assert.deepEqual(goodNeighborRules({}), ALL_OFF);
    assert.deepEqual(goodNeighborRules({ fair_play: 'off' }), ALL_OFF);
});

test('with fair play on and the setting left out, every rule is on', () => {
    assert.deepEqual(goodNeighborRules({ fair_play: 'strict' }), ALL_ON);
    assert.deepEqual(goodNeighborRules({ fair_play: 'custom' }), ALL_ON);
});

test('a rule the setting leaves out is on, with fair play on or off', () => {
    const area = { name: 'spawn', x: 0, z: 0, radius: 16 };
    assert.deepEqual(goodNeighborRules({ fair_play: 'off', good_neighbor: { protect_chests: false, protected_areas: [area] } }),
        { ...ALL_ON, protect_chests: false, protected_areas: [area] });
    assert.deepEqual(goodNeighborRules({ fair_play: 'strict', good_neighbor: { protect_builds: false } }),
        { ...ALL_ON, protect_builds: false });
});

test("fair play's policy carries the same rules", () => {
    for (const settings of [{}, { fair_play: 'strict' }, { fair_play: 'off', good_neighbor: { protect_animals: false } }])
        assert.deepEqual(resolvePolicy(settings).good_neighbor, goodNeighborRules(settings));
});
