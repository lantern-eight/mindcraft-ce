// SPDX-License-Identifier: CC0-1.0
// Good-neighbor rules where a skill, a mode or a reflex picks what to attack: each asks which mobs are left
// alone before it picks, so the bot takes the wild cow and not the calf beside it, and never stands swinging at
// one it may not hit. Stand-in bots and a stand-in rule. No server, no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import minecraftData from 'minecraft-data';
import * as skills from '../../src/agent/library/skills.js';
import { initModes } from '../../src/agent/modes.js';
import { LAST_KNOWN, SEARCH_LOOK } from '../../src/agent/library/points.js';
import { answer } from '../helpers/slots.js';
import { mobsAround, ordersFor } from '../../src/agent/reflexes/mobs.js';
import { chooseFight, decideMobThreat, joinsFight } from '../../src/agent/reflexes/mob_decide.js';
import { GAME_VERSION } from '../helpers/game_version.js';
import { MOB_RULE } from '../../src/agent/library/points.js';
import { dies } from '../helpers/deaths.js';

const registry = minecraftData(GAME_VERSION);

// A bot with what the attack skills and the modes touch, at the origin with these mobs around. A mob the
// combat plugin is told to attack dies at once, where the bot sees it die.
function botAmong(mobs) {
    const attacked = [];
    const bot = {
        username: 'Bot', output: '', interrupt_code: false, registry, game: {},
        entity: { id: 0, name: 'player', type: 'player', position: new Vec3(0, 64, 0), height: 1.8 },
        entities: {},
        modes: { pause: () => {}, isOn: () => false },
        inventory: { items: () => [] },
        pvp: { attack: mob => { attacked.push(mob.id); dies(mob); mobs.splice(mobs.indexOf(mob), 1); delete bot.entities[mob.id]; }, stop: () => {} },
        pathfinder: {
            movements: null, setMovements: () => {}, goto: async () => {},
            getPathTo: async () => ({ status: 'success', path: [] }),
            getPathFromTo: function* () { yield { result: { status: 'success', path: [] } }; },
        },
        nearestEntity(match) {
            return mobs.filter(match).sort((a, b) => a.position.distanceTo(this.entity.position) - b.position.distanceTo(this.entity.position))[0] ?? null;
        },
    };
    for (const mob of mobs) bot.entities[mob.id] = mob;
    // The rule spares the mobs marked `kept`, with the reason marked on them.
    answer(bot, MOB_RULE, { refusal: entity => (entity.kept ? { why: 'named', who: `The ${entity.name}`, text: entity.kept, hint: 'Leave it be.' } : null) });
    return { bot, attacked };
}
const mob = (id, name, x, { type = 'animal', kept = null } = {}) =>
    ({ id, name, type, kept, position: new Vec3(x, 64, 0), height: registry.entitiesByName[name]?.height ?? 1.8, metadata: [] });

test('attackNearest takes the nearest mob it may attack, past one that is left alone', async () => {
    const { bot, attacked } = botAmong([mob(1, 'cow', 2, { kept: 'it has a name tag' }), mob(2, 'cow', 5)]);
    assert.equal(await skills.attackNearest(bot, 'cow'), true);
    assert.deepEqual(attacked, [2]);
});

test('attackNearest with only mobs that are left alone says why, and attacks nothing', async () => {
    const { bot, attacked } = botAmong([mob(1, 'cow', 2, { kept: 'it is fenced in, so it is someone\'s' }), mob(2, 'pig', 3)]);
    assert.equal(await skills.attackNearest(bot, 'cow'), false);
    assert.deepEqual(attacked, []);
    assert.match(bot.output, /The cow is left alone: it is fenced in, so it is someone's\. Leave it be\./);
    assert.doesNotMatch(bot.output, /Could not find any cow/);
});

test('with only mobs that are left alone in view, attackNearest looks around for one it may attack', async t => {
    const { bot, attacked } = botAmong([mob(1, 'cow', 2, { kept: 'it has a name tag' })]);
    const asked = [];
    // Looking around as fair play does: told the nearest find, it turns and a wild cow comes into view.
    answer(bot, SEARCH_LOOK, async (_bot, nearest) => {
        asked.push(nearest);
        if (!nearest) bot.entities[2] = mob(2, 'cow', -4);
        return !nearest;
    });
    t.after(() => answer(bot, SEARCH_LOOK, null));
    assert.equal(await skills.attackNearest(bot, 'cow'), true);
    assert.deepEqual(asked, [null], 'a mob it may not attack is no find');
    assert.deepEqual(attacked, [2]);
});

test('and with none it may attack after that, it turns to where one was last heard, and takes that one', async () => {
    const { bot, attacked } = botAmong([mob(1, 'cow', 2, { kept: 'it has a name tag' })]);
    answer(bot, LAST_KNOWN, (_bot, kind, { fits, found }) => {
        assert.deepEqual([kind, found(), fits(mob(3, 'cow', 9)), fits(mob(4, 'pig', 9))], ['cow', false, true, false]);
        bot.entities[2] = mob(2, 'cow', -4);
        return Promise.resolve({ heard: true, msAgo: 1000, text: 'west, close' });
    });
    assert.equal(await skills.attackNearest(bot, 'cow'), true);
    assert.deepEqual(attacked, [2]);
    assert.doesNotMatch(bot.output, /Could not find|last cow/);
});

test('a mob that is left alone and out of view after the look around is still why nothing is attacked', async t => {
    const penned = mob(1, 'cow', 2, { kept: 'it is fenced in, so it is someone\'s' });
    const { bot, attacked } = botAmong([penned]);
    // The bot turns to look for a cow it may attack, finds none, and ends the turn facing away from the pen.
    answer(bot, SEARCH_LOOK, async () => { delete bot.entities[1]; return false; });
    t.after(() => answer(bot, SEARCH_LOOK, null));
    assert.equal(await skills.attackNearest(bot, 'cow'), false);
    assert.deepEqual(attacked, []);
    assert.match(bot.output, /The cow is left alone: it is fenced in, so it is someone's\. Leave it be\./);
    assert.doesNotMatch(bot.output, /Could not find any cow/);
});

test('a mob it may attack that is out of view after the look around is simply not found', async t => {
    const { bot, attacked } = botAmong([mob(1, 'cow', 2)]);
    // The bot turns to the wild cow, and by then it has wandered out of view.
    answer(bot, SEARCH_LOOK, async () => { delete bot.entities[1]; return false; });
    t.after(() => answer(bot, SEARCH_LOOK, null));
    assert.equal(await skills.attackNearest(bot, 'cow'), false);
    assert.deepEqual(attacked, []);
    assert.match(bot.output, /Could not find any cow to attack\./);
    assert.doesNotMatch(bot.output, /null/);
});

test('attackEntity refuses a mob that is left alone before it arms or moves', async () => {
    const kept = mob(1, 'wolf', 3, { kept: 'it is tame' });
    const { bot, attacked } = botAmong([kept]);
    let equipped = 0;
    bot.equip = async () => { equipped++; };
    for (const kill of [true, false]) {
        assert.equal(await skills.attackEntity(bot, kept, kill), false);
    }
    assert.deepEqual(attacked, []);
    assert.equal(equipped, 0);
    assert.match(bot.output, /The wolf is left alone: it is tame\./);
});

test('defendSelf fights the hostile mobs it may, and leaves a named one alone', async () => {
    const { bot, attacked } = botAmong([mob(1, 'zombie', 2, { type: 'hostile', kept: 'it has a name tag' }), mob(2, 'zombie', 4, { type: 'hostile' })]);
    assert.equal(await skills.defendSelf(bot, 8), true);
    assert.deepEqual(attacked, [2]);
});

test('with no rule installed every mob is fair game, as in stock Mindcraft', async () => {
    const { bot, attacked } = botAmong([mob(1, 'cow', 2, { kept: 'it has a name tag' })]);
    answer(bot, MOB_RULE, null);
    assert.equal(await skills.attackNearest(bot, 'cow'), true);
    assert.deepEqual(attacked, [1]);
});

// The modes of an agent over the bot, with only `name` on; `run` runs one round and waits out what it started.
function modesOf(bot, name) {
    const started = [];
    let execution = null;
    const agent = {
        bot, task: null, shut_up: true, isIdle: () => true,
        prompter: { getInitModes: () => null },
        actions: { currentActionLabel: '', runAction(label, action) {
            started.push(label);
            return execution = action().then(() => ({ message: '' }));
        } },
        self_prompter: { isActive: () => false },
    };
    initModes(agent);
    for (const mode of Object.keys(bot.modes.getJson())) bot.modes.setOn(mode, mode === name);
    return { started, async run() { await bot.modes.update(); await execution; } };
}

test('the hunting mode passes over an animal that is left alone', async () => {
    const { bot, attacked } = botAmong([mob(1, 'cow', 2, { kept: 'it is fenced in, so it is someone\'s' })]);
    const modes = modesOf(bot, 'hunting');
    await modes.run();
    assert.deepEqual(modes.started, [], 'no hunt is started for it');
    assert.deepEqual(attacked, []);

    const wild = botAmong([mob(1, 'cow', 2, { kept: 'it is fenced in, so it is someone\'s' }), mob(2, 'cow', 5)]);
    const wildModes = modesOf(wild.bot, 'hunting');
    await wildModes.run();
    assert.deepEqual(wildModes.started, ['mode:hunting']);
    assert.deepEqual(wild.attacked, [2], 'the wild one behind it is hunted');
});

test('stock self-defense does not hit a hostile mob that is left alone, in reach as it is', async () => {
    const { bot, attacked } = botAmong([mob(1, 'zombie', 2, { type: 'hostile', kept: 'it has a name tag' })]);
    bot.attack = entity => attacked.push(entity.id);
    bot.pathfinder.isBuilding = () => false;
    bot.lastDamageTime = 0;
    const modes = modesOf(bot, 'self_defense');
    await modes.run();
    assert.deepEqual(modes.started, []);
    assert.deepEqual(attacked, []);
});

test('stock self-defense hits the hostile mob in reach it may, past a nearer one it leaves alone', async () => {
    const { bot, attacked } = botAmong([mob(1, 'zombie', 2, { type: 'hostile', kept: 'it has a name tag' }), mob(2, 'zombie', 3, { type: 'hostile' })]);
    bot.attack = entity => attacked.push(entity.id);
    bot.pathfinder.isBuilding = () => false;
    bot.lastDamageTime = 0;
    const modes = modesOf(bot, 'self_defense');
    await modes.run();
    assert.deepEqual(attacked, [2], 'the wild zombie is struck');
});

test('the reflexes know which mobs around are left alone, of those in view', () => {
    const named = mob(1, 'zombie', 3, { type: 'hostile', kept: 'it has a name tag' });
    const gone = { ...mob(3, 'zombie', 6, { type: 'hostile', kept: 'it has a name tag' }), lastSeenAt: 5 };
    const { bot } = botAmong([named, mob(2, 'zombie', 5, { type: 'hostile' }), gone]);
    assert.deepEqual(mobsAround(bot).map(m => [m.id, m.spared]), [[1, true], [2, false], [3, false]],
        'nothing is read from a stand-in for a mob out of view');
});

test('a mob that is left alone is backed away from when it comes, and never fought', () => {
    const self = { position: { x: 0, y: 64, z: 0 }, health: 20, food: 20, armed: true, armor: 10, shielded: false };
    const coming = { id: 1, name: 'zombie', position: { x: 3, y: 64, z: 0 }, distance: 3, seenNow: true, aggressive: true, aiming: false, height: 1.95, spared: true };
    // With no standing orders at all, and under an order to fight zombies.
    const fightZombies = { orderFor: () => ({ stance: 'fight' }) };
    for (const orders of [null, fightZombies]) {
        const orderOf = ordersFor(orders, self);
        const decision = decideMobThreat([coming], self, { orderOf });
        assert.equal(decision.stance, 'retreat');
        assert.equal(decision.reason, 'spared');
        assert.deepEqual(decision.ids, [1]);
        assert.equal(chooseFight([coming], self, { orderOf }), null);
        assert.equal(joinsFight(coming, { orderOf }), false);
    }
    // A zombie like any other is still the bot's to fight.
    const wild = { ...coming, id: 2, spared: false };
    assert.equal(chooseFight([wild], self, { orderOf: ordersFor(null, self) })?.id, 2);
    assert.equal(ordersFor(fightZombies, self)(wild).stance, 'fight');
});
