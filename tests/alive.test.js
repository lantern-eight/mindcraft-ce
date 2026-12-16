// SPDX-License-Identifier: CC0-1.0
// A player or a mob is alive; an item, an orb, an arrow or a boat is not.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAlive } from '../src/agent/library/alive.js';
import minecraftData from 'minecraft-data';
import { GAME_VERSION } from './helpers/game_version.js';

test('players and mobs are alive, and the things lying about are not', () => {
    const bot = { registry: minecraftData(GAME_VERSION) };
    for (const name of ['player', 'cow', 'chicken', 'zombie', 'bat', 'cod'])
        assert.equal(isAlive(bot, { name, type: 'other' }), true, name);
    for (const name of ['item', 'experience_orb', 'arrow', 'egg', 'oak_boat', 'armor_stand'])
        assert.equal(isAlive(bot, { name, type: 'mob' }), false, name);
});

test('without game data, mineflayer\'s own type for the entity is used', () => {
    assert.equal(isAlive({}, { name: 'cow', type: 'animal' }), true);
    assert.equal(isAlive({}, { name: 'item', type: 'object' }), false);
    assert.equal(isAlive(null, { type: 'player' }), true);
});
