// SPDX-License-Identifier: CC0-1.0
// attackEntity, told to land one hit, walks to the mob first only when it can't hit it from where it stands.
// Stock that means more than five blocks away. Fair play holds the bot to a survival player's reach, three
// blocks to a mob, so it installs its own answer: otherwise the skill swings from four blocks and the swing
// is refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import { attackEntity } from '../src/agent/library/skills.js';
import { withinAttackReach } from '../src/agent/library/attack_reach.js';
import { ATTACK_REACH, FACE_BEFORE_HIT } from '../src/agent/library/points.js';
import { answer } from './helpers/slots.js';

// Cheat mode stands in for the walk: goToPosition then teleports, which the test can see in chat. A bot
// that is `stuck` stays where it is.
function botNear({ stuck = false } = {}) {
    const said = [], hits = [];
    const bot = {
        output: '', interrupt_code: false,
        entity: { position: new Vec3(0, 64, 0) }, entities: {},
        inventory: { items: () => [] },
        modes: { isOn: mode => mode === 'cheat' },
        chat: message => {
            said.push(message);
            const [x, y, z] = message.match(/^\/tp @s (\S+) (\S+) (\S+)/)?.slice(1).map(Number) ?? [];
            if (z !== undefined && !stuck) bot.entity.position = new Vec3(x, y, z);
        },
        attack: async entity => { hits.push(entity.id); },
    };
    return { bot, said, hits };
}

test('stock: a mob four blocks away is hit from where the bot stands', async () => {
    const { bot, said, hits } = botNear();
    const cow = { id: 3, name: 'cow', position: new Vec3(4, 64, 0) };
    await attackEntity(bot, cow, false);
    assert.deepEqual(said, [], 'no walk');
    assert.deepEqual(hits, [3]);
    assert.equal(withinAttackReach(bot, { position: new Vec3(5.5, 64, 0) }), false);
});

test('with a reach installed, a mob beyond it is walked to first, and one within it is not', async () => {
    const { bot, said, hits } = botNear();
    answer(bot, ATTACK_REACH, entity => bot.entity.position.distanceTo(entity.position) <= 3);
    await attackEntity(bot, { id: 3, name: 'cow', position: new Vec3(4, 64, 0) }, false);
    assert.equal(said.length, 1, 'walked to the cow');
    assert.match(said[0], /^\/tp @s 4 64 0/);
    await attackEntity(bot, { id: 4, name: 'pig', position: new Vec3(6, 64, 0) }, false);
    assert.equal(said.length, 1, 'the pig is near enough');
    assert.deepEqual(hits, [3, 4]);
    answer(bot, ATTACK_REACH, null);
    assert.equal(withinAttackReach(bot, { position: new Vec3(4, 64, 0) }), true, 'removed: stock again');
});

test('after a walk that got nowhere, a mob still out of reach is left alone, and one that came to the bot is hit', async () => {
    const { bot, hits } = botNear({ stuck: true });
    const cow = { id: 3, name: 'cow', position: new Vec3(9, 64, 0) };
    assert.equal(await attackEntity(bot, cow, false), false);
    assert.deepEqual(hits, []);
    assert.match(bot.output, /Could not get close enough to the cow to hit it/);
    const { chat } = bot;
    bot.chat = message => { chat(message); cow.position = new Vec3(2, 64, 0); };
    assert.equal(await attackEntity(bot, cow, false), true);
    assert.deepEqual(hits, [3]);
});

test('with a look installed, the bot faces the mob before the single hit; with none, it just swings', async () => {
    const { bot, hits } = botNear();
    const order = [];
    bot.attack = async entity => { order.push(`hit ${entity.id}`); hits.push(entity.id); };
    const cow = { id: 4, name: 'cow', position: new Vec3(2, 64, 0) };
    await attackEntity(bot, cow, false);
    assert.deepEqual(order, ['hit 4'], 'stock: no look');
    answer(bot, FACE_BEFORE_HIT, async entity => { order.push(`look ${entity.id}`); });
    await attackEntity(bot, cow, false);
    assert.deepEqual(order, ['hit 4', 'look 4', 'hit 4'], 'faced it, then hit it');
    answer(bot, FACE_BEFORE_HIT, null);
});
