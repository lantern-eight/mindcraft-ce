// SPDX-License-Identifier: CC0-1.0
// The fight's small answers (Mindcraft-CE's, fight_reflex.js): a slime in reach is swiped at where the bot stands,
// and its weapon is swapped in only while the hand is free (src/agent/hand.js): never out of a meal or a draw. A
// busy hand swings with what it holds. Stand-in bot and mobs. No server, no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import { createFightReflex } from '../../src/agent/reflexes/fight_reflex.js';
import { createClaims } from '../../src/agent/reflexes/claims.js';
import { holdHand, itemInUse } from '../../src/agent/hand.js';

function slimeBot() {
    const slime = { id: 7, name: 'slime', type: 'hostile', position: new Vec3(1.5, 64, 0.5), height: 0.5 };
    const items = [{ name: 'iron_sword', type: 1 }, { name: 'dirt', type: 2 }];
    const bot = {
        username: 'Bot', health: 20, food: 20, game: { gameMode: 'survival' },
        entity: { id: 0, name: 'player', type: 'player', position: new Vec3(0.5, 64, 0.5), height: 1.8 },
        entities: { 7: slime },
        heldItem: { name: 'dirt' }, inventory: { items: () => items, slots: {} },
        modes: { isOn: () => false, behavior_log: '' },
        done: [],
        async equip(item) { this.done.push(['equip', item.name, itemInUse(bot)]); this.heldItem = { name: item.name }; },
        async lookAt() {},
        attack(entity) { this.done.push(['attack', entity.id, this.heldItem.name]); },
    };
    return { bot, agent: { bot, isIdle: () => true, shut_up: true, actions: { currentActionLabel: '' } } };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 20));

test('a slime in reach is swiped at with the weapon, swapped in while the hand is held for the swap', async () => {
    const { bot, agent } = slimeBot();
    const fight = createFightReflex({ claims: createClaims() });
    await fight.round(agent);
    await settle();
    assert.deepEqual(bot.done, [['equip', 'iron_sword', 'swap'], ['attack', 7, 'iron_sword']]);
    assert.equal(itemInUse(bot), null, 'the hand is let go once the swap is made');
});

test('with a meal in the hand the item stays: the swipe is made with what is held', async () => {
    const { bot, agent } = slimeBot();
    const fight = createFightReflex({ claims: createClaims() });
    const meal = holdHand(bot, 'eat');
    try {
        await fight.round(agent);
        await settle();
    } finally { meal(); }
    assert.deepEqual(bot.done, [['attack', 7, 'dirt']]);
});
