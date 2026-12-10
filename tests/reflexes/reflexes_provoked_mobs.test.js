// SPDX-License-Identifier: CC0-1.0
// Endermen and zombified piglins are left alone until provoked. Once one has turned on the bot, raising
// its arms to attack as a player sees, the mob reflex and the fight count it among the mobs around.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import minecraftData from 'minecraft-data';
import { mobsAround } from '../../src/agent/reflexes/mobs.js';
import { GAME_VERSION } from '../helpers/game_version.js';

const registry = minecraftData(GAME_VERSION);
const AGGRESSIVE = 0x04; // mob_flags: the mob has a target

function mob(id, name, x, { aggressive = false } = {}) {
    const kind = registry.entitiesByName[name];
    const metadata = [];
    if (aggressive) metadata[kind.metadataKeys.indexOf('mob_flags')] = AGGRESSIVE;
    return { id, name, type: kind.type, position: new Vec3(x, 64, 0), height: kind.height, metadata };
}

function botAmong(...mobs) {
    const self = { id: 0, name: 'player', type: 'player', position: new Vec3(0, 64, 0), height: 1.8 };
    return { registry, entity: self, entities: Object.fromEntries([self, ...mobs].map(e => [e.id, e])), game: {} };
}

test('a calm enderman or zombified piglin is not among the mobs around', () => {
    const bot = botAmong(mob(1, 'enderman', 4), mob(2, 'zombified_piglin', 6), mob(3, 'zombie', 8));
    assert.deepEqual(mobsAround(bot).map(m => m.name), ['zombie']);
});

test('one that has turned on the bot is', () => {
    const bot = botAmong(mob(1, 'enderman', 4, { aggressive: true }), mob(2, 'zombified_piglin', 6, { aggressive: true }));
    const around = mobsAround(bot);
    assert.deepEqual(around.map(m => m.name), ['enderman', 'zombified_piglin']);
    assert.ok(around.every(m => m.aggressive));
});
