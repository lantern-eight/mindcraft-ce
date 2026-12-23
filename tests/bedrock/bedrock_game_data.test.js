// SPDX-License-Identifier: CC0-1.0
// What the installed libraries say of Bedrock's mobs and effects: the bot takes a mob for what its entry in the game
// data says it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import minecraftData from 'minecraft-data';
import { isHostile } from '../../src/agent/library/mobs.js';
import { BEDROCK_VERSION } from '../helpers/game_version.js';

test('the game data lists the hostile mobs a Bedrock server has, each with its size', () => {
    const { entitiesByName } = minecraftData(`bedrock_${BEDROCK_VERSION}`);
    const heights = { bogged: 1.9, breeze: 1.77, creaking: 2.7, frostbite: 1.9, parched: 1.9, warden: 2.9 };
    for (const [name, height] of Object.entries(heights)) {
        assert.equal(entitiesByName[name]?.height, height, name);
        assert.equal(isHostile({ name, type: entitiesByName[name].type }), true, name);
    }
    // The ones that leave a player alone are no enemies, whatever kind the data gives them.
    for (const name of ['turtle', 'squid', 'allay', 'copper_golem', 'happy_ghast', 'iron_golem', 'camel', 'frog',
        'sulfur_cube', 'camel_husk', 'zombie_horse']) {
        assert.equal(isHostile({ name, type: entitiesByName[name].type }), false, name);
    }
});

test('the game data numbers the effects as a Bedrock server sends them', () => {
    const { effectsByName } = minecraftData(`bedrock_${BEDROCK_VERSION}`);
    assert.equal(effectsByName.Freezing.id, 38);
    assert.equal(effectsByName.Levitation.id, 24);
    assert.equal(effectsByName.SlowFalling.id, 27);
});
