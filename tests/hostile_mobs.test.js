// SPDX-License-Identifier: CC0-1.0
// Which mobs self_defense and cowardice treat as enemies. The game data's "mob" and "hostile" types
// include mobs that never attack a player who leaves them alone: golems, the allay, fish, tadpoles, and
// the neutral mobs that fight back only when provoked.
import test from 'node:test';
import assert from 'node:assert/strict';
import minecraftData from 'minecraft-data';
import { isHostile } from '../src/utils/mcdata.js';

const entity = (data, name) => ({ name, type: data.entitiesByName[name]?.type });

test('mobs that attack on sight are hostile', () => {
    const data = minecraftData('1.21.11');
    for (const name of ['zombie', 'skeleton', 'creeper', 'spider', 'witch', 'piglin', 'ghast', 'slime',
        'magma_cube', 'phantom', 'shulker', 'blaze', 'warden', 'zoglin']) {
        assert.equal(isHostile(entity(data, name)), true, name);
    }
});

test('the frostbite of Java Edition 26.4 is hostile, and the ice ball it throws is no mob', () => {
    const data = minecraftData('26.4');
    assert.equal(isHostile(entity(data, 'frostbite')), true);
    assert.equal(isHostile(entity(data, 'ice_ball')), false);
});

test('neutral mobs, golems, the allay and fish are not hostile', () => {
    for (const version of ['1.21.6', '1.21.11', '26.3', '26.4']) {
        const data = minecraftData(version);
        if (!data) continue;  // a version the installed game data doesn't know yet
        for (const name of ['enderman', 'zombified_piglin', 'iron_golem', 'snow_golem', 'allay',
            'cod', 'salmon', 'pufferfish', 'tropical_fish', 'tadpole', 'copper_golem']) {
            if (!data.entitiesByName[name]) continue;
            assert.equal(isHostile(entity(data, name)), false, `${name} on ${version}`);
        }
    }
});

test('a zombified piglin is not hostile on Bedrock, where it is a zombie_pigman', () => {
    // On Bedrock the game data names it `zombie_pigman` and types it "hostile".
    assert.equal(isHostile({ name: 'zombie_pigman', type: 'hostile' }), false);
    assert.equal(isHostile({ name: 'enderman', type: 'hostile' }), false);
});

test('a mob with no name is not hostile', () => {
    assert.equal(isHostile(null), false);
    assert.equal(isHostile({ type: 'hostile' }), false);
});
