// SPDX-License-Identifier: CC0-1.0
// What the MindServer hands on between a helper and its lead, and what it refuses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTeams } from '../../src/mindcraft/teams.js';

function server(...names) {
    const got = Object.fromEntries(names.map(name => [name, []]));
    const teams = createTeams({ socketOf: name => (got[name] ? { emit: (event, given) => got[name].push([event, given]) } : null) });
    return { teams, got };
}

test('how a bot is goes to its lead and to its helpers, and to nobody else', () => {
    const { teams, got } = server('Andy', 'Tess', 'Kim', 'Mia');
    teams.told('Tess', { lead: 'Andy', state: { doing: 'free' } });
    teams.told('Kim', { lead: 'Andy' });
    teams.told('Andy', { state: { doing: 'job' } });
    assert.deepEqual(got.Andy, [['team', { name: 'Tess', lead: 'Andy', state: { doing: 'free' } }], ['team', { name: 'Kim', lead: 'Andy', state: null }]]);
    for (const name of ['Tess', 'Kim']) assert.deepEqual(got[name], [['team', { name: 'Andy', lead: null, state: { doing: 'job' } }]]);
    assert.deepEqual(got.Mia, []);
});

test('one that is its helper no more tells its lead that', () => {
    const { teams, got } = server('Andy', 'Tess');
    teams.told('Tess', { lead: 'Andy' });
    teams.told('Tess', { lead: null });
    assert.deepEqual(got.Andy.at(-1), ['team', { name: 'Tess', lead: null, state: null }]);
    assert.throws(() => teams.say('Andy', { to: 'Tess', text: 'come' }), /neither your helper/);
});

test('words go between a lead and its helper only', () => {
    const { teams, got } = server('Andy', 'Tess', 'Mia');
    teams.told('Tess', { lead: 'Andy' });
    teams.say('Andy', { to: 'Tess', text: 'come' });
    teams.say('Tess', { to: 'Andy', text: 'yes' });
    assert.deepEqual(got.Tess.at(-1), ['team-said', { from: 'Andy', text: 'come', more: null }]);
    assert.deepEqual(got.Andy.at(-1), ['team-said', { from: 'Tess', text: 'yes', more: null }]);
    assert.throws(() => teams.say('Mia', { to: 'Tess', text: 'come' }), /neither your helper/);
    assert.throws(() => teams.say('Andy', { to: 'Tess', text: '' }), /characters/);
    assert.throws(() => teams.say('Andy', { to: 'Tess', text: 'x'.repeat(2001) }), /characters/);
    teams.left('Tess');
    assert.throws(() => teams.say('Andy', { to: 'Tess', text: 'come' }), /not in the game/);
});

test('nobody leads itself, or the one that leads it', () => {
    const { teams } = server('Andy', 'Tess', 'Mia');
    assert.throws(() => teams.told('Tess', { lead: 'Tess' }), /can't help itself/);
    teams.told('Tess', { lead: 'Andy' });
    teams.told('Andy', { lead: 'Mia' });
    assert.throws(() => teams.told('Mia', { lead: 'Tess' }), /which is its helper/);
    assert.throws(() => teams.told('Andy', { lead: 7 }), /name of a bot/);
});
