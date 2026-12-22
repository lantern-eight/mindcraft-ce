// SPDX-License-Identifier: CC0-1.0
// What the installed libraries say of Bedrock's mobs, effects and entity flags: the bot takes a mob for what its
// entry in the game data says it is, and reads what a mob is up to from flags the protocol data names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import minecraftData from 'minecraft-data';
import { bedrockEdition } from '../../src/agent/bedrock/edition.js';
import { isHostile } from '../../src/agent/library/mobs.js';
import { needsBedrockLibraries } from '../helpers/bedrock_libraries.js';
import { BEDROCK_VERSION } from '../helpers/game_version.js';

const require = createRequire(import.meta.url);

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

test('a frostbite throwing is read from the bits a Bedrock server sends', { skip: needsBedrockLibraries }, () => {
    const { createSerializer, createDeserializer } = require('bedrock-protocol/src/transforms/serializer');
    const written = createSerializer(BEDROCK_VERSION), read = createDeserializer(BEDROCK_VERSION);
    // The flags as a 1.26.71 server sends them for a frostbite: number 88 of them, bit 24 of the second 64, is the
    // weapon held up at its target.
    const frostbite = bits => {
        const packet = written.createPacketBuffer({ name: 'set_entity_data', params: {
            runtime_entity_id: 7n, metadata: [{ key: 'flags_extended', type: 'long', legacy_type: 7, value: { _value: bits } }],
            properties: { ints: [], floats: [] }, tick: 0n,
        } });
        const [{ key, value }] = read.parsePacketBuffer(packet).data.params.metadata;
        return { name: 'frostbite', position: { x: 0, y: 64, z: 0 }, metadata: { flags: {}, [key]: value } };
    };
    const others = (1n << 62n) + (1n << 25n);
    assert.equal(bedrockEdition.isDrawing(null, frostbite(others + (1n << 24n))), true);
    assert.equal(bedrockEdition.isAiming(null, frostbite(others + (1n << 24n))), true);
    assert.equal(bedrockEdition.isDrawing(null, frostbite(others)), false);
    assert.equal(bedrockEdition.isAiming(null, frostbite(others)), false);
});
