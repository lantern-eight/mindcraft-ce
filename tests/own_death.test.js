// SPDX-License-Identifier: CC0-1.0
// Whose death a message tells of: the bot's own, and not that of a player whose name begins with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ownDeath } from '../src/agent/agents/deaths.js';
import { nameAtStart } from '../src/utils/names.js';

const DEATH = { translate: 'death.attack.mob' };
const agent = { name: 'Andy', bot: { players: { 'Andy': {}, 'Andy2': {}, 'Andy Smith': {}, 'Sam': {} } } };

test('the bot\'s own death is told by its name at the start', () => {
    assert.equal(ownDeath(agent, 'Andy was slain by Zombie', DEATH), 'Andy was slain by Zombie');
    assert.equal(ownDeath({ name: 'Andy' }, 'Andy drowned', DEATH), 'Andy drowned', 'before the bot is in the world');
    assert.equal(ownDeath(agent, 'Andy went to the mine', { translate: 'chat.type.text' }), null);
    assert.equal(ownDeath(agent, 'Andy drowned', {}), null);
});

test('the death of someone whose name begins with the bot\'s is theirs', () => {
    for (const text of ['Andy2 was slain by Zombie', 'Andy_the_2nd drowned', 'Andy Smith drowned', 'Sam was slain by Andy']) assert.equal(ownDeath(agent, text, DEATH), null, text);
});

test('of several names that fit, the longest is meant', () => {
    assert.equal(nameAtStart('Cool Guy 77 using Sword', ['Cool Guy', 'Cool Guy 77', 'Cool']), 'Cool Guy 77');
    assert.equal(nameAtStart('Zombie', ['Zo']), null);
});
