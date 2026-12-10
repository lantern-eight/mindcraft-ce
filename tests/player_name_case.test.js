// SPDX-License-Identifier: CC0-1.0
// Player names are unique on a server whatever their case, and a model often writes one in another case
// than the game's ("steve" for "Steve"). A player is found by the name as written first, and else by the
// same name in any case.
import test from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import * as world from '../src/agent/library/world.js';

function botNear(...usernames) {
    const me = { id: 1, type: 'player', username: 'Andy', position: new Vec3(0, 64, 0) };
    const others = usernames.map((username, i) => ({ id: i + 2, type: 'player', username, position: new Vec3(i + 2, 64, 0) }));
    const entities = Object.fromEntries([me, ...others].map(e => [e.id, e]));
    return { bot: { username: 'Andy', entity: me, entities }, others };
}

test('a player named in another case is found', () => {
    const { bot, others } = botNear('Steve');
    assert.equal(world.getPlayerEntity(bot, 'steve'), others[0]);
    assert.equal(world.getPlayerEntity(bot, 'STEVE'), others[0]);
});

test('the name as written wins over one that differs only in case', () => {
    const { bot, others } = botNear('steve', 'Steve');
    assert.equal(world.getPlayerEntity(bot, 'Steve'), others[1]);
    assert.equal(world.getPlayerEntity(bot, 'steve'), others[0]);
});

test('followPlayer takes a player online under another case for online', async () => {
    const skills = await import('../src/agent/library/skills.js');
    const me = { id: 1, type: 'player', username: 'Andy', position: new Vec3(0, 64, 0) };
    // Stopped before it starts waiting, so it only says what it would have waited for.
    const bot = { username: 'Andy', entity: me, entities: { 1: me }, players: { Steve: { username: 'Steve' } },
        output: '', interrupt_code: true, modes: { isOn: () => false, pause: () => {} } };
    assert.equal(await skills.followPlayer(bot, 'steve'), false);
    assert.doesNotMatch(bot.output, /not online/);
    assert.match(bot.output, /too far away to see/);
});

test('a name that is no player near is still not found', () => {
    const { bot } = botNear('Steve');
    assert.equal(world.getPlayerEntity(bot, 'Alex'), null);
});
