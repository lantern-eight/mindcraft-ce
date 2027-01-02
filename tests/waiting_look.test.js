// SPDX-License-Identifier: CC0-1.0
// Every loop in which the bot stands and waits asks for a look about once a round (the WAITING_LOOK slot).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import * as skills from '../src/agent/library/skills.js';
import { lookWhileWaiting } from '../src/agent/library/search_look.js';
import { WAITING_LOOK } from '../src/agent/library/points.js';
import { answer } from './helpers/slots.js';

function botWith(extra = {}) {
    const bot = { username: 'Andy', entity: { id: 1, position: new Vec3(0, 64, 0) }, entities: {}, players: {}, output: '', interrupt_code: false, looks: 0,
        modes: { exists: () => true, isOn: () => false, pause() {}, unpause() {} }, inventory: { items: () => [] }, blockAt: () => null, setControlState() {}, ...extra };
    answer(bot, WAITING_LOOK, asked => { assert.equal(asked, bot); bot.looks++; });
    return bot;
}

test('waiting and staying look about', async () => {
    const waits = botWith();
    assert.equal(await skills.wait(waits, 20), true);
    assert.ok(waits.looks >= 1); // a timer may end a millisecond early, and the wait then takes another round
    const stays = botWith();
    assert.equal(await skills.stay(stays, 0.6), true);
    assert.ok(stays.looks >= 2);
});

test('with no module that looks about, a wait is a wait', async () => {
    const bot = { entity: { position: new Vec3(0, 64, 0) }, interrupt_code: false };
    lookWhileWaiting(bot);
    assert.equal(await skills.wait(bot, 20), true);
});
