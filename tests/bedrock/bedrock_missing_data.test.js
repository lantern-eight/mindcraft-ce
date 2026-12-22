// SPDX-License-Identifier: CC0-1.0
// The mobs and the effect a Bedrock server has and the installed game data doesn't list: filled in, so the bot
// takes them for what they are.
import test from 'node:test';
import assert from 'node:assert/strict';
import minecraftData from 'minecraft-data';
import { fillMissingData } from '../../src/agent/bedrock/missing_data.js';
import { isHostile } from '../../src/agent/library/mobs.js';
import { BEDROCK_VERSION } from '../helpers/game_version.js';

const SIZES = { bogged: 1.9, breeze: 1.77, creaking: 2.7, frostbite: 1.9, parched: 1.9, warden: 2.9 };

test('the hostile mobs Bedrock\'s data lacks are filled in, once, with a size and as hostile', () => {
    const data = minecraftData(`bedrock_${BEDROCK_VERSION}`);
    fillMissingData(data);
    const count = data.entitiesArray.length;
    for (const [name, height] of Object.entries(SIZES)) {
        // As the adapter fills in a mob it has just been told of.
        const listed = data.entitiesArray.filter(entry => entry.name === name);
        assert.equal(listed.length, 1, name);
        assert.equal(listed[0].height, height);
        assert.equal(isHostile({ name, type: listed[0].type }), true, name);
        assert.equal(data.entitiesByName[name], listed[0]);
    }
    assert.equal(new Set(data.entitiesArray.filter(entry => SIZES[entry.name]).map(entry => entry.id)).size, 6, 'a number each');
    assert.equal(data.effectsByName.Freezing.id, 38);
    fillMissingData(data);
    assert.equal(data.entitiesArray.length, count, 'asked again: nothing more');
});

test('what the data does list is left as it is, and data without a list is no error', () => {
    const own = { id: 7, name: 'frostbite', height: 2 }, effect = { id: 40, name: 'Freezing' };
    const data = { entitiesArray: [own], entitiesByName: { frostbite: own }, effectsArray: [effect], effectsByName: { Freezing: effect } };
    fillMissingData(data);
    assert.equal(data.entitiesByName.frostbite, own);
    assert.equal(data.entitiesByName.warden.id > 7, true);
    assert.equal(data.effectsByName.Freezing, effect);
    fillMissingData({});
    fillMissingData(undefined);
});
