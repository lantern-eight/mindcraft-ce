// SPDX-License-Identifier: CC0-1.0
// The shield has one owner. With the threat reflexes' shield (reflexes/shield.js), Mindcraft-CE's projectile watch
// (tick_reflexes/reflexes.js) leaves it alone: two watches raising, lowering and turning the bot for the same
// shield blocked no arrow on Bedrock. The threat reflexes answer SHIELD_BEARER.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import { startTickPhase } from '../../src/utils/tick.js';
import { installReflexes } from '../helpers/tick_reflexes.js';
import { SHIELD_BEARER } from '../../src/agent/tick/points.js';
import { answer } from '../helpers/slots.js';

function shieldBot() {
    const bot = new EventEmitter();
    const me = { id: 0, name: 'player', type: 'player', position: new Vec3(0, 64, 0), height: 1.8, yaw: 0, pitch: 0, onGround: true, velocity: new Vec3(0, 0, 0) };
    Object.assign(bot, {
        username: 'Bot', health: 20, food: 20, entity: me, entities: { 0: me }, registry: undefined,
        game: { gameMode: 'survival' }, modes: { isOn: name => name === 'self_defense' },
        inventory: { slots: { 45: { name: 'shield', type: 1 } }, items: () => [] },
        actions: [], controls: new Map(),
        setControlState(key, value) { this.controls.set(key, value); },
        getControlState(key) { return !!this.controls.get(key); },
        look(yaw) { this.actions.push(['look', yaw]); return Promise.resolve(); },
        lookAt() { return Promise.resolve(); },
        activateItem(offHand) { this.actions.push(['activate', !!offHand]); },
        deactivateItem() { this.actions.push(['deactivate']); },
        blockAt: () => ({ name: 'air', boundingBox: 'empty' }),
    });
    startTickPhase(bot, 'early');
    startTickPhase(bot, 'late');
    return bot;
}

// An arrow eight blocks to the east, flying west at the bot's middle.
function shoot(bot) {
    const arrow = { id: 9, name: 'arrow', position: new Vec3(8, 64.9, 0), velocity: new Vec3(-2, 0, 0) };
    bot.entities[9] = arrow;
    bot.emit('entitySpawn', arrow);
    for (let i = 0; i < 3; i++) bot.emit('physicsTick');
}

test('without the threat reflexes\' shield, CE raises the shield against an arrow coming in and turns to it', () => {
    const bot = shieldBot();
    installReflexes(bot);
    shoot(bot);
    assert.ok(bot.actions.some(([what, offHand]) => what === 'activate' && offHand), JSON.stringify(bot.actions));
    assert.ok(bot.actions.some(([what]) => what === 'look'), JSON.stringify(bot.actions));
});

test('with the threat reflexes\' shield, CE\'s watch neither raises it nor turns the bot', () => {
    const bot = shieldBot();
    const agent = installReflexes(bot);
    answer(agent, SHIELD_BEARER, true); // as the threat reflexes' setup does
    shoot(bot);
    assert.deepEqual(bot.actions.filter(([what]) => what === 'activate' || what === 'look'), []);
});
