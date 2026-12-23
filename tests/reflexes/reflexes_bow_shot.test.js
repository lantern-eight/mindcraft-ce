// SPDX-License-Identifier: CC0-1.0
// Whether the bot would shoot at a mob from where it stands, seeing through a player's screen: a skeleton whose
// feet show at the edge of the screen is one to turn to and shoot, not one to hide from. The eyes are perception's
// own, in a hand-built world.
import test from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import { createPerception } from '../../src/agent/perception/perception.js';
import { fairQueries, registerFairPlay } from '../../src/agent/fairplay/fair_queries.js';
import { resolvePolicy } from '../../src/agent/fairplay/policy.js';
import { WORLD_QUERIES } from '../../src/agent/library/world_queries.js';
import { archersInSight } from '../../src/agent/library/skills.js';
import { createClaims } from '../../src/agent/reflexes/claims.js';
import { createMobReflex } from '../../src/agent/reflexes/mob_reflex.js';
import { faceForShot, inBowShot, mobsAround } from '../../src/agent/reflexes/mobs.js';
import { answer } from '../helpers/slots.js';
import { fixtureWorld, stubBot, NO_BUDGETS } from '../helpers/fixture_world.js';

// A skeleton aiming from the edge of a ledge three high, 13 blocks east of the bot, which has a bow and arrows.
function ledge({ change = () => {} } = {}) {
    const world = fixtureWorld().fill('stone', [-20, 0, -20], [24, 0, 20]).fill('stone', [12, 1, -2], [20, 3, 2]);
    change(world);
    const flags = world.registry.entitiesByName.skeleton.metadataKeys.indexOf('mob_flags');
    const skeleton = { id: 5, type: 'hostile', name: 'skeleton', position: new Vec3(13.5, 4, 0.5), height: 1.99, width: 0.6,
        yaw: 0, pitch: 0, metadata: { [flags]: 0x04 } };
    const bot = stubBot(world, { position: [0.5, 1, 0.5], entities: [skeleton] });
    const item = name => ({ name, type: world.registry.itemsByName[name].id, count: 64 });
    Object.assign(bot, { health: 20, food: 20, inventory: { items: () => [item('bow'), item('arrow')], slots: [] } });
    const policy = resolvePolicy({ fair_play: 'strict' });
    registerFairPlay(bot, { policy, perception: createPerception({ bot, rules: policy, ...NO_BUDGETS }) });
    answer(bot, WORLD_QUERIES, fairQueries);
    const degrees = Math.PI / 180;
    return { bot, facing: (off, pitch) => bot.look(-Math.PI / 2 + off * degrees, pitch * degrees) };
}
const inView = bot => mobsAround(bot).find(mob => mob.seenNow);

test('a skeleton in view anywhere on the screen is one the bot would shoot, and facing it the line is clear', async () => {
    const { bot, facing } = ledge();
    let partly = 0;
    for (let pitch = -40; pitch <= 40; pitch += 10) for (let off = 0; off <= 60; off += 2) {
        await facing(off, pitch);
        const mob = inView(bot);
        if (!mob) continue;
        if (!archersInSight(bot).length) partly++;
        assert.ok(inBowShot(bot)(mob), `${off} degrees off, pitch ${pitch}`);
        assert.equal(await faceForShot(bot, mob.id), true, `${off} degrees off, pitch ${pitch}`);
        assert.equal(archersInSight(bot).length, 1);
    }
    assert.ok(partly > 0, 'some of those looks show only part of it');
});

test('one whose head is behind a block the bot sees is not shot at', async () => {
    const { bot, facing } = ledge({ change: world => world.fill('stone', [12, 5, -3], [12, 5, 3]) });
    await facing(0, 10);
    const mob = inView(bot);
    assert.ok(mob, 'its legs show under the block');
    assert.equal(inBowShot(bot)(mob), false);
    assert.equal(await faceForShot(bot, mob.id), false);
});

test('a skeleton aiming from the edge of the screen is left to the bow, not hidden from', async () => {
    const { bot, facing } = ledge();
    await facing(40, -20);
    assert.ok(inView(bot)?.aiming, 'in view, and aiming');
    const ran = [];
    bot.modes = { getJson: () => ({ mob_safety: true }), behavior_log: '', flushBehaviorLog() {} };
    const agent = { bot, shut_up: true, actions: { runAction: async label => { ran.push(label); } }, isIdle: () => true };
    const { round } = createMobReflex({ claims: createClaims() });
    round(agent);
    assert.deepEqual(ran, []);
});
