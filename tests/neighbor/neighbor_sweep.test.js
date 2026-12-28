// SPDX-License-Identifier: CC0-1.0
// Good-neighbor rules: a sword's blow that would also hurt someone beside its target is struck from a hop. Whom a
// blow reaches (sweep.js), whom it must not (mobs.js), and how the guard strikes it (enforce.js). Plain objects stand
// in for the bot and the mobs. No server, no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { onGroundSoon, sweepsOver } from '../../src/agent/neighbor/sweep.js';
import { createMobRule } from '../../src/agent/neighbor/mobs.js';
import { guardSweeps } from '../../src/agent/neighbor/enforce.js';
import { javaEdition } from '../../src/agent/edition/java.js';
import { bedrockEdition } from '../../src/agent/bedrock/edition.js';
import { attach } from '../helpers/attach.js';

const at = (x, z, y = 64) => ({ x, y, z });
const me = { id: 0, position: at(0, 0) };
const zombie = { id: 1, name: 'zombie', type: 'hostile', position: at(2.5, 0), width: 0.6, height: 1.95 };
const wolf = position => ({ id: 2, name: 'wolf', type: 'animal', position, width: 0.6, height: 0.85 });
const sweep = javaEdition.sweepOf('stone_sword');
const over = (others, options = {}) => sweepsOver({ me, target: zombie, sweep, others: () => others, spare: () => true, ...options });

test('a sword reaches who stands within a block beside its target and three of the bot, and nobody farther', () => {
    assert.equal(over([wolf(at(2.4, 1.5))]), true, 'its side a block from the zombie\'s');
    assert.equal(over([wolf(at(2.4, 2.2))]), false, 'too far to the side');
    assert.equal(over([wolf(at(3.8, 0))]), false, 'beside the zombie, but more than three blocks from the bot');
    assert.equal(over([wolf(at(2.4, 1, 67))]), false, 'on a ledge over it');
    assert.equal(over([]), false);
});

test('only those a blow must not reach count, never the target or the bot itself', () => {
    assert.equal(over([wolf(at(2.4, 1))], { spare: () => false }), false);
    assert.equal(over([zombie, { ...me, name: 'player', width: 0.6, height: 1.8 }]), false);
});

test('only a sword sweeps, only on Java, and never past a fireball', () => {
    for (const item of ['iron_axe', 'mace', 'stick', undefined]) assert.equal(javaEdition.sweepOf(item), null, `${item}`);
    assert.equal(bedrockEdition.sweepOf('stone_sword'), null);
    assert.equal(over([wolf(at(2.4, 1))], { sweep: null }), false);
    assert.equal(over([wolf(at(2.4, 1))], { target: { ...zombie, name: 'fireball', type: 'projectile' } }), false);
});

test('a player, a pet, a villager, a golem and a calm mob are spared; a mob in the fight is not', () => {
    const rule = createMobRule({
        rules: { players: true, animals: true }, isHostile: e => e.name === 'zombie', isBaby: () => false, isTamed: e => Boolean(e.tamed),
        nameTagOf: () => null, onLead: () => false, penned: () => false, isCalm: e => e.name === 'enderman' && !e.angry,
    });
    const named = (name, marks = {}) => ({ id: 9, name, type: 'mob', position: at(0, 0), ...marks });
    for (const who of [{ id: 9, type: 'player', name: 'player', username: 'Steve', position: at(0, 0) }, named('wolf', { tamed: true }),
        named('villager'), named('iron_golem'), named('enderman')]) assert.equal(rule.bystander(who), true, who.name);
    for (const who of [named('zombie'), named('enderman', { angry: true }), named('cow')]) assert.equal(rule.bystander(who), false, who.name);
    assert.equal(rule.refusal(named('iron_golem')), null, 'told to, the bot may still fight one');
});

/** A bot that leaves the ground a tick after its jump key goes down (or never), under the guard. */
function hopper({ sweeps = () => true, jumps = true, grounded } = {}) {
    const bot = new EventEmitter();
    Object.assign(bot, {
        entity: { ...me, onGround: true }, struck: [], keys: [],
        attack: entity => { bot.struck.push({ id: entity.id, fromGround: bot.entity.onGround }); },
        setControlState: (key, state) => {
            bot.keys.push(`${key} ${state}`);
            if (key === 'jump' && state && jumps) setTimeout(() => { bot.entity.onGround = false; }, 40);
        },
    });
    attach(bot, ctx => { guardSweeps(ctx, { sweeps, ...(grounded && { grounded: () => grounded(bot) }) }); });
    return bot;
}

test('a blow that would sweep over someone is struck once the bot is off the ground, and says so', async () => {
    const bot = hopper();
    const blow = bot.attack(zombie);
    assert.deepEqual(bot.struck, [], 'not from the ground');
    assert.equal(bot.attack(zombie), false, 'the same blow asked for again is one blow');
    assert.equal(await blow, true);
    assert.deepEqual(bot.struck, [{ id: 1, fromGround: false }]);
    assert.deepEqual(bot.keys, ['jump true', 'jump false']);
    bot.attack(zombie);
    assert.equal(bot.struck.length, 2, 'in the air already, it strikes at once');
});

test('with nobody beside the target the blow is struck at once', () => {
    const bot = hopper({ sweeps: () => false });
    assert.equal(bot.attack(zombie), undefined);
    assert.deepEqual(bot.struck, [{ id: 1, fromGround: true }]);
    assert.deepEqual(bot.keys, []);
});

test('a bot that can\'t get off the ground strikes all the same, soon', async () => {
    const bot = hopper({ jumps: false });
    const started = Date.now();
    assert.equal(await bot.attack(zombie), true);
    assert.deepEqual(bot.struck, [{ id: 1, fromGround: true }]);
    assert.ok(Date.now() - started < 1000);
});

test('a blow from a hop that comes to nothing answers false, and never rejects', async () => {
    const gone = hopper();
    const target = { ...zombie };
    const blow = gone.attack(target);
    target.isValid = false;
    assert.equal(await blow, false);
    const stopped = hopper();
    const second = stopped.attack(zombie);
    stopped.interrupt_code = true;
    assert.equal(await second, false);
    // Refused for reach by then, by a guard further in.
    const out = new EventEmitter();
    Object.assign(out, { entity: { ...me, onGround: true }, attack: () => { throw new Error('out of reach'); },
        setControlState: () => { out.entity.onGround = false; } });
    attach(out, ctx => { guardSweeps(ctx, { sweeps: () => true }); });
    assert.equal(await out.attack(zombie), false);
    assert.deepEqual([gone.struck, stopped.struck], [[], []]);
});

test('a bot about to land counts as on the ground: the server has it there a tick or two early', () => {
    const ground = (x, y) => y < 64;
    const soon = (y, speed, groundAt = ground, x = 0.5) => onGroundSoon({ position: at(x, 0.5, y), velocity: { x: 0, y: speed, z: 0 }, onGround: false, width: 0.6 }, groundAt);
    // The end of a fall after a knock back, as it was seen on a real server: 0.58, 0.30, and on the ground.
    assert.equal(soon(64.30, -0.36), true);
    assert.equal(soon(64.58, -0.28), true, 'two ticks before');
    assert.equal(soon(64.91, -0.12), false, 'near the top of it');
    assert.equal(soon(64.42, 0.33), false, 'going up, a tick after it left the ground');
    assert.equal(soon(64.30, -0.36, () => false), false, 'over a drop');
    assert.equal(soon(64.30, -0.36, (x, y) => y < 64 && x === 1, 0.8), true, 'its side comes down on the next block');
    assert.equal(onGroundSoon({ position: at(0, 0), onGround: true }, () => false), true);
});

test('one about to land lands and hops before it strikes', async () => {
    const bot = hopper({ jumps: false, grounded: ({ entity }) => entity.onGround || entity.falling });
    Object.assign(bot.entity, { onGround: false, falling: true });
    const blow = bot.attack(zombie);
    assert.deepEqual(bot.struck, [], 'not on its way down');
    setTimeout(() => Object.assign(bot.entity, { onGround: true, falling: false }), 40);
    setTimeout(() => Object.assign(bot.entity, { onGround: false }), 90);
    assert.equal(await blow, true);
    assert.deepEqual(bot.struck, [{ id: 1, fromGround: false }]);
});
