// SPDX-License-Identifier: CC0-1.0
// Standing up for the people around: whom a mob is after as someone watching would tell it, and the fight taking that mob on
// by its own rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import registryFactory from 'prismarine-registry';
import { Vec3 } from 'vec3';
import { createAfterWhom } from '../../src/agent/defend_friends/after_whom.js';
import { installDefendFriends } from '../../src/agent/defend_friends/index.js';
import { chooseFight, decideMobThreat, joinsFight } from '../../src/agent/reflexes/mob_decide.js';
import { mobsAround } from '../../src/agent/reflexes/mobs.js';
import { BEDROCK_VERSION, GAME_VERSION } from '../helpers/game_version.js';

const AGGRESSIVE = 0x04; // mob_flags: arms up
const EDITIONS = { java: registryFactory(GAME_VERSION), bedrock: registryFactory(`bedrock_${BEDROCK_VERSION}`) };
const facing = (from, to) => Math.atan2(-(to.x - from.x), -(to.z - from.z));

/** A bot at 0, Sam `sam` blocks along x, and the judge of whom the mobs about are after, looked at again every `see`. */
function scene(edition, { sam = 12 } = {}) {
    const registry = EDITIONS[edition];
    const person = (id, username, x, z = 0) => ({ id, username, name: 'player', type: 'player', position: new Vec3(x, 64, z), height: 1.8 });
    const bot = Object.assign(new EventEmitter(), { registry, username: 'Andy', entity: person(0, 'Andy', 0), entities: {}, game: {} });
    const Sam = person(1, 'Sam', sam);
    for (const entity of [bot.entity, Sam]) bot.entities[entity.id] = entity;
    let time = 0, nextId = 2;
    const after = createAfterWhom(bot, { now: () => time });
    return {
        bot, Sam, after, person,
        mob(name, x, z, { at = Sam, arms = true } = {}) {
            const kind = registry.entitiesByName[name], position = new Vec3(x, 64, z);
            const metadata = edition === 'java' ? [] : { flags: {} };
            if (arms && edition === 'java') metadata[kind.metadataKeys.indexOf('mob_flags')] = AGGRESSIVE;
            const mob = { id: nextId++, name, type: kind.type, position, height: kind.height ?? 1.8, width: 0.6, metadata, headYaw: facing(position, at.position), yaw: 0 };
            return bot.entities[mob.id] = mob;
        },
        /** Some looks, a quarter of a second apart, the mob walking `step` blocks toward someone between them. */
        see(mob, { looks = 3, step = 0.3, toward = Sam } = {}) {
            let who = null;
            for (let i = 0; i < looks; i++) {
                who = after.of(mob)?.name ?? null;
                time += 250;
                const way = toward.position.minus(mob.position);
                mob.position = mob.position.plus(way.scaled(step / (way.norm() || 1)));
            }
            return who;
        },
        wait(ms) { time += ms; },
    };
}

for (const edition of ['java', 'bedrock']) {
    test(`${edition}: a zombie that comes at a player, looking at them, is after them`, () => {
        const { mob, see } = scene(edition);
        const zombie = mob('zombie', 12, 8);
        assert.equal(see(zombie, { looks: 1 }), null, 'one look does not tell');
        assert.equal(see(zombie), 'Sam');
    });

    test(`${edition}: one that stands at hand, looking at them, is too; one that only stands farther off is not`, () => {
        const { mob, see } = scene(edition);
        assert.equal(see(mob('zombie', 12, 2), { step: 0 }), 'Sam');
        assert.equal(see(mob('zombie', 12, 8), { step: 0 }), null);
    });

    test(`${edition}: one that looks elsewhere is after nobody, and one that looks at the bot is after nobody else`, () => {
        const { mob, see, bot } = scene(edition);
        assert.equal(see(mob('zombie', 12, 2, { at: { position: new Vec3(12, 64, 20) } }), { step: 0 }), null);
        const zombie = mob('zombie', 12, 2);
        assert.equal(see(zombie), 'Sam');
        zombie.headYaw = facing(zombie.position, bot.entity.position);
        assert.equal(see(zombie, { looks: 2, step: 0 }), null);
    });

    test(`${edition}: it is after them for a few seconds beyond the last sign of it`, () => {
        const { mob, see, wait } = scene(edition);
        const zombie = mob('zombie', 12, 2);
        see(zombie, { step: 0 });
        zombie.headYaw += Math.PI;
        assert.equal(see(zombie, { looks: 2, step: 0 }), 'Sam');
        wait(4000);
        assert.equal(see(zombie, { looks: 1 }), null);
    });

    test(`${edition}: a player who is hurt with a mob at hand was hit by it`, () => {
        const { mob, after, Sam } = scene(edition);
        const zombie = mob('zombie', 12, 1.5), far = mob('zombie', 12, 9);
        after.hurt(Sam);
        assert.equal(after.of(zombie)?.name, 'Sam');
        assert.equal(after.of(far), null);
    });

    test(`${edition}: a mob seen to swing at a player at hand is after them, arms down or not`, () => {
        const { mob, after, bot } = scene(edition);
        const zombie = mob('zombie', 12, 1.5, { arms: false }), far = mob('zombie', 12, 9, { arms: false });
        const other = mob('zombie', 1.5, 0, { arms: false, at: bot.entity });
        for (const one of [zombie, far, other]) after.swung(one);
        assert.equal(after.of(zombie)?.name, 'Sam');
        assert.equal(after.of(far), null);
        assert.equal(after.of(other), null, 'one that swings at the bot is the bot\'s');
    });

    test(`${edition}: a player out of view is nobody to stand up for`, () => {
        const { mob, see, after, Sam } = scene(edition);
        Sam.lastSeenAt = 1;
        const zombie = mob('zombie', 12, 2);
        after.hurt(Sam);
        assert.equal(see(zombie), null);
    });

    test(`${edition}: an archer that holds its bow at them is after them from where it shoots`, () => {
        const { mob, see } = scene(edition);
        assert.equal(see(mob('skeleton', 12, 10), { step: 0 }), 'Sam');
    });
}

test('java: a zombie with its arms down only walks by', () => {
    const { mob, see } = scene('java');
    assert.equal(see(mob('zombie', 12, 6, { arms: false })), null);
});

test('of two players a mob looks toward, it is after the nearer', () => {
    const { mob, see, bot, person } = scene('java');
    bot.entities[90] = person(90, 'Kim', 12, -6);
    assert.equal(see(mob('zombie', 12, 6)), 'Sam');
});

// ---- the fight ----
const fit = { health: 20, food: 20, armed: true, armor: 0, gameMode: 'survival', position: { x: 0, y: 64, z: 0 } };
let nextId = 100;
const SAM = { name: 'Sam', position: { x: 12, y: 64, z: 0 } };
const seen = (name, x, fields = {}) => ({ id: nextId++, name, position: { x, y: 64, z: 0 }, distance: x, seenNow: true, aiming: false, aggressive: true, spared: false, after: null, ...fields });

test('the fight takes on a mob that is after someone in view, farther off than one it waits for itself', () => {
    const theirs = seen('zombie', 12, { after: SAM });
    assert.equal(chooseFight([theirs], fit), theirs);
    assert.equal(chooseFight([seen('zombie', 12)], fit), null, 'one after nobody is left to come');
    assert.equal(chooseFight([seen('zombie', 18, { after: SAM })], fit), null, 'too far to be of help');
    assert.ok(joinsFight(theirs));
    assert.ok(chooseFight([{ ...theirs, aggressive: false }], fit), 'its arms down between two blows');
    assert.ok(!joinsFight(seen('zombie', 12)));
});

test('what has come for the bot goes first', () => {
    const mine = seen('zombie', 6), theirs = seen('zombie', 5, { position: { x: 0, y: 64, z: 11 }, distance: 11, after: SAM });
    assert.equal(chooseFight([mine, theirs], fit), mine);
});

test('it takes on no more for someone else than for itself', () => {
    const pack = n => Array.from({ length: n }, (_, i) => seen('zombie', 11 + i / 2, { after: i ? null : SAM, aggressive: !i }));
    assert.ok(chooseFight(pack(3), fit));
    assert.equal(chooseFight(pack(4), fit), null, 'those round it count, whoever they are after');
    assert.equal(chooseFight(pack(2), { ...fit, armed: false }), null, 'bare hands take on one');
    assert.ok(chooseFight(pack(1), { ...fit, armed: false }));
    // One on either side of whoever they are after: far from each other, and both where the bot is going.
    const beside = z => seen('zombie', 13, { position: { x: 12, y: 64, z }, after: z > 0 ? SAM : null });
    assert.equal(chooseFight([beside(6), beside(-6)], { ...fit, armed: false }), null);
    assert.equal(chooseFight([beside(6), { ...beside(-6), seenNow: false }], { ...fit, armed: false }), null, 'one just gone from view is still there');
    assert.equal(chooseFight(pack(1), { ...fit, health: 9 }), null);
    assert.equal(chooseFight(pack(1), { ...fit, food: 5 }), null);
    assert.equal(chooseFight([seen('ravager', 11, { after: SAM })], fit), null);
    assert.equal(chooseFight([seen('zombie', 11, { after: SAM, seenNow: false })], fit), null, 'one out of view');
});

test('standing orders hold: one to keep away from is left alone, and one to fight is no order to fight a pack of them for others', () => {
    const under = stance => ({ orderOf: () => ({ stance }) });
    const zombie = () => seen('zombie', 11, { after: SAM });
    assert.equal(chooseFight([zombie()], fit, under('flee')), null); // as for one that is someone's
    assert.equal(chooseFight([zombie()], fit, under('ignore')), null);
    assert.ok(chooseFight([zombie()], fit, under('fight')));
    assert.equal(chooseFight([zombie(), zombie(), zombie(), zombie()], fit, under('fight')), null);
});

test('a mob after someone else is no reason for the bot to get away', () => {
    assert.equal(decideMobThreat([seen('zombie', 11, { after: SAM }), seen('zombie', 12, { after: SAM })], { ...fit, armed: false }).stance, 'ignore');
});

// ---- the module ----
const install = (bot, config, profile = {}) => installDefendFriends({ name: 'Andy', bot, prompter: { profile } }, { config });

test('it is there for a companion and for a helper, and for no other bot or with the setting off', () => {
    const on = config => Boolean(install(scene('java').bot, config));
    assert.ok(on({ defend_friends: true, agent_mode: 'companion' }));
    assert.ok(on({ defend_friends: true, agent_mode: 'helper' }));
    assert.ok(!on({ defend_friends: true, agent_mode: false }));
    assert.ok(!on({ defend_friends: false, agent_mode: 'companion' }));
});

test('the mobs around say whom they are after, and an angry neutral one after someone else is not among them', t => {
    t.mock.timers.enable({ apis: ['Date'] });
    const { bot, mob } = scene('java', { sam: 6 });
    const zombie = mob('zombie', 6, 2), piglin = mob('zombified_piglin', 6, -2);
    assert.deepEqual(mobsAround(bot).map(({ name, after }) => [name, after]), [['zombie', null], ['zombified_piglin', null]]);
    install(bot, { defend_friends: true, agent_mode: 'companion' });
    assert.deepEqual(mobsAround(bot).map(({ name }) => name), ['zombie'], 'before it is told whom they are after');
    t.mock.timers.tick(300);
    assert.deepEqual(mobsAround(bot).map(({ id, after }) => [id, after?.name]), [[zombie.id, 'Sam']]);
    piglin.headYaw = facing(piglin.position, bot.entity.position); // it turns on the bot
    t.mock.timers.tick(300);
    assert.deepEqual(mobsAround(bot).map(({ name }) => name).sort(), ['zombie', 'zombified_piglin']);
    piglin.headYaw = Math.PI; // to nobody
    bot.entities[1].lastSeenAt = 1;
    t.mock.timers.tick(300);
    assert.deepEqual(mobsAround(bot).map(({ name }) => name).sort(), ['zombie', 'zombified_piglin'], 'with nobody else about it is the bot\'s');
});
