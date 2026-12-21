// SPDX-License-Identifier: CC0-1.0
// A hurt Bedrock bot eats to heal. Mindcraft-CE's self_preservation eats at once when the bot is hurt and not
// full (skills.shouldEatToHeal), with whatever food it carries. Bedrock's game data has no food table, so read
// from the game data no bread was food: on a Bedrock server the bot sat at 10 health and 15 food with eight
// loaves in its pack. The food table is asked of the edition seam (core hook 78).
import test from 'node:test';
import assert from 'node:assert/strict';
import registryFactory from 'prismarine-registry';
import { shouldEatToHeal } from '../../src/agent/library/skills.js';
import { BEDROCK_VERSION } from '../helpers/game_version.js';

const botWith = (registry, items) => ({ registry, health: 10, food: 15, inventory: { items: () => items } });

test('on Bedrock, a hurt bot that is not full and carries bread is one to eat', () => {
    const registry = registryFactory(`bedrock_${BEDROCK_VERSION}`);
    assert.equal(shouldEatToHeal(botWith(registry, [{ name: 'bread', count: 8 }])), true);
});

test('on Bedrock, wheat is still no meal', () => {
    const registry = registryFactory(`bedrock_${BEDROCK_VERSION}`);
    assert.equal(shouldEatToHeal(botWith(registry, [{ name: 'wheat', count: 8 }])), false);
});
