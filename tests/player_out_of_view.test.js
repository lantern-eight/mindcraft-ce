// SPDX-License-Identifier: CC0-1.0
// A player who is on the server but out of the bot's view is looked round for before a skill gives up on them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import { findPlayer } from '../src/agent/library/search_look.js';
import * as skills from '../src/agent/library/skills.js';
import { SEARCH_LOOK } from '../src/agent/library/points.js';
import { answer } from './helpers/slots.js';

/** Sam stands behind the bot, and is an entity it knows of only once it has looked round. */
function botWith({ online = true, there = true } = {}) {
    const me = { id: 1, type: 'player', username: 'Andy', position: new Vec3(0, 64, 0) };
    const bot = { username: 'Andy', players: online ? { Sam: { username: 'Sam' } } : {}, entities: { 1: me }, entity: me, output: '', looks: 0,
        modes: { isOn: () => false, pause() {} }, inventory: { items: () => [] } };
    answer(bot, SEARCH_LOOK, () => { bot.looks++; if (there) bot.entities[2] = { id: 2, type: 'player', username: 'Sam', position: new Vec3(0, 64, 9) }; return Promise.resolve(true); });
    return bot;
}

test('someone behind the bot is found by looking round, once', async () => {
    const bot = botWith();
    assert.equal((await findPlayer(bot, 'sam')).username, 'Sam');
    assert.equal((await findPlayer(bot, 'Sam')).username, 'Sam');
    assert.equal(bot.looks, 1);
});

test('nobody is looked for who is not on the server, and one too far off is not found', async () => {
    const away = botWith({ online: false });
    assert.equal(await findPlayer(away, 'Sam'), null);
    assert.equal(away.looks, 0);
    assert.equal(await findPlayer(botWith({ there: false }), 'Sam'), null);
});

test('handing something over, coming and following all look round first', async () => {
    const bot = botWith();
    await skills.giveToPlayer(bot, 'bread', 'Sam');
    assert.equal(bot.looks, 1);
    assert.match(bot.output, /do not have any bread/, 'it got past finding Sam');
    const far = botWith({ there: false });
    assert.equal(await skills.goToPlayer(far, 'Sam'), false);
    assert.equal(far.looks, 1);
    assert.match(far.output, /Could not find Sam/);
});
