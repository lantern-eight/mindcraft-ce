// SPDX-License-Identifier: CC0-1.0
// A shelter the bot has shut itself in: what gets in is fought behind closed walls, what has to be opened is not a night
// got through, and one it has left is not one it is in.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import { fixtureWorld } from '../helpers/fixture_world.js';
import { walkerBot } from '../helpers/walker_bot.js';
import { withModes } from '../helpers/modes.js';
import { loadGameData } from '../helpers/game_data.js';
import { ActionManager } from '../../src/agent/action_manager.js';
import { ask, defineModule, kernelOf, runAlone } from '../../src/agent/framework/index.js';
import { SHUT_AGAIN, SHUT_IN } from '../../src/agent/nights/points.js';
import { RESPAWN_BED } from '../../src/agent/death_recovery/points.js';
import { CLEAR_MORNING } from '../../src/agent/library/night.js';

await loadGameData();
const { installNights } = await import('../../src/agent/nights/install.js');
const { createOutside, HEARD_MS, SEEN_MS } = await import('../../src/agent/nights/outside.js');

const agents = [];
afterEach(() => { for (const agent of agents.splice(0)) kernelOf(agent)?.remove('nights'); });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const NIGHT = 18000, MORNING = 1000;

/** A bot at night in a hole two deep, with dirt to close it over its head. It digs and sets blocks at once. */
function inAHole({ build = () => {} } = {}) {
    const world = fixtureWorld();
    world.fill('dirt', [-8, -3, -8], [8, -1, 8]);
    world.fill('air', [0, -2, 0], [0, -1, 0]);
    world.fill('dirt', [1, 0, 0], [1, 0, 0]);
    build(world);
    const bot = walkerBot(world, { position: [0.5, -2, 0.5] });
    const dug = [];
    Object.assign(bot, {
        health: 20, food: 20, username: 'Bob', time: { timeOfDay: NIGHT }, output: '', entities: {},
        game: { ...bot.game, gameMode: 'survival', difficulty: 'normal', dimension: 'overworld', minY: -64 },
        nearestEntity: (match = () => true) => Object.values(bot.entities).find(match) ?? null,
        look: async () => {}, lookAt: async () => {}, equip: async () => {}, setControlState() {}, digTime: () => 1,
        placeBlock: async (block, side) => { const at = block.position.plus(side); world.set('dirt', at.x, at.y, at.z); },
        dig: async block => { dug.push(`${block.position.x},${block.position.y},${block.position.z}`); world.set('air', block.position.x, block.position.y, block.position.z); },
    });
    bot.inventory = { items: () => [{ name: 'dirt', count: 64 }], slots: [] };
    bot.pathfinder.goto = async () => {};
    const agent = {
        name: 'Bob', bot, blocked_actions: [], shut_up: true, prompter: { profile: {} },
        clearBotLogs() { bot.output = ''; bot.interrupt_code = false; }, requestInterrupt() { bot.interrupt_code = true; }, handleMessage: async () => {},
    };
    agent.actions = new ActionManager(agent);
    agent.isIdle = () => !agent.actions.executing;
    withModes(agent);
    agents.push(agent);
    return { agent, bot, world, dug, nights: installNights(agent, { config: { nights: true } }) };
}

const zombieBeside = bot => {
    const mob = { id: 7, type: 'hostile', name: 'zombie', isValid: true, height: 1.95, width: 0.6, position: new Vec3(0.6, -2, 0.6), metadata: [] };
    bot.entities[7] = mob;
    return mob;
};

test('a mob that got in is fought with the shelter left standing, though the fight walks after it', async () => {
    const { bot, dug, nights } = inAHole();
    assert.equal(await nights.shelter.make(), true);
    assert.equal(nights.shelter.holds, true);
    zombieBeside(bot);
    let fights = 0;
    bot.pvp = { attack() { fights++; bot.emit('goal_updated', {}, true); }, stop: async () => {} };
    setTimeout(() => { delete bot.entities[7]; }, 1200);
    setTimeout(() => { bot.time.timeOfDay = MORNING; }, 2400);
    const night = nights.shelter.stay();
    await wait(1000);
    assert.ok(fights > 0);
    assert.deepEqual(dug, []);
    assert.equal(nights.shelter.now?.closed, true);
    assert.equal(await night, true);
});

test('a shelter opened before morning is no night got through', async () => {
    const { bot, dug, nights } = inAHole();
    setTimeout(() => { bot.health = 12; }, 800);
    assert.equal(await nights.getThrough(), false);
    assert.equal(dug.length, 1, 'it opened it');
    assert.match(bot.output, /something hurt you in there/);
});

test('one it found closed and has left is not one it is shut in', async () => {
    const { agent, bot, nights } = inAHole({ build: world => world.set('dirt', 0, 0, 0) });
    await nights.shelter.make();
    assert.equal(ask(agent, SHUT_IN)(), true);
    bot.entity.position = new Vec3(5.5, 0, 5.5);
    assert.equal(ask(agent, SHUT_IN)(), false);
    assert.equal(nights.shelter.now, null);
});

test('nor is one it was stopped at part way', async () => {
    const { agent, bot, nights } = inAHole();
    let under = null;
    bot.placeBlock = async () => { under = nights.shelter.now; await agent.actions.stop(); };
    await agent.actions.runAction('action:shelter', () => nights.shelter.make());
    assert.equal(under?.closed, false, 'while it is at it, it is');
    await wait(200);
    assert.equal(nights.shelter.now, null);
});

test('of walls, one whole side is taken down to get out by', async () => {
    // Three sides stand already, one of them only at the feet: the last block set down closes that one.
    const { bot, world, dug, nights } = inAHole({ build: world => {
        world.fill('dirt', [-8, -3, -8], [8, -1, 8]);
        world.fill('bedrock', [-8, -1, -8], [8, -1, 8]); // no digging in
        world.set('air', 1, 0, 0);
        world.fill('bedrock', [0, 0, 1], [0, 1, 1]);
        world.set('bedrock', 0, 0, -1);
    } });
    bot.entity.position = new Vec3(0.5, 0, 0.5);
    assert.equal(await nights.shelter.make(), true);
    assert.equal(nights.shelter.now.kind, 'walls');
    await nights.shelter.open();
    assert.equal(dug.length, 2);
    const [head, feet] = dug.map(cell => cell.split(',').map(Number));
    assert.deepEqual([head[0], head[2]], [feet[0], feet[2]], 'both of one side');
    assert.deepEqual([head[1], feet[1]], [1, 0]);
    assert.equal(world.getStateId(...head), 0);
});

test('with a bed in its bag it does not walk to where that bed stood', async () => {
    const { agent, bot, nights } = inAHole();
    runAlone(defineModule({ name: 'a_bed_far_off', setup: ctx => ctx.provide(RESPAWN_BED, () => ({ x: 30, y: 0, z: 0 })) }), agent, { config: {} });
    const walks = [];
    bot.pathfinder.goto = async goal => { walks.push(goal.x); };
    bot.inventory = { items: () => [{ name: 'red_bed', count: 1 }, { name: 'dirt', count: 64 }], slots: [] };
    setTimeout(() => { bot.time.timeOfDay = MORNING; }, 1500);
    await nights.getThrough();
    assert.equal(walks.includes(30), false);
});

// ---- Coming out ----

/** Shut in at night, with day about to come. */
async function shutIn() {
    const at = inAHole();
    assert.equal(await at.nights.shelter.make(), true);
    return at;
}
const groan = (distance = 'close', text = 'east, close') => ({ subject: 'zombie', distance, text });

test('in the morning it stays in while it hears a zombie close by, and comes out once that is over', async () => {
    const { bot, dug, nights } = await shutIn();
    let heard = true;
    nights.outside.near = () => heard ? { name: 'zombie', how: 'heard' } : null;
    bot.time.timeOfDay = MORNING;
    const night = nights.shelter.stay();
    await wait(1000);
    assert.deepEqual(dug, []);
    assert.equal(nights.shelter.now.closed, true);
    heard = false;
    assert.equal(await night, true);
    assert.equal(dug.length, 1);
    assert.match(bot.output, /It is morning, and you are out again/);
});

test('called to bed by somebody else it comes out at night, once it hears no mob close by', async () => {
    const { nights, bot } = inAHole();
    assert.equal(await nights.shelter.make(), true);
    let called = false;
    nights.outside.heard({ subject: 'zombie', distance: 'close' });
    const night = nights.shelter.stay({ called: () => called });
    called = true;
    await wait(700);
    assert.equal(nights.shelter.holds, true);
    nights.outside.forget();
    assert.equal(await night, true);
    assert.equal(nights.shelter.now, null);
    assert.match(bot.output, /Somebody else lies in bed now, so you came out of your shelter to lie down as well\./);
});

test('with a mob in view through the first hole, it shuts that again', async () => {
    const { bot, world, dug, nights } = await shutIn();
    const lid = [0, 0, 0];
    bot.dig = block => {
        dug.push(block.position); world.set('air', block.position.x, block.position.y, block.position.z);
        bot.entities[7] = { id: 7, type: 'hostile', name: 'creeper', isValid: true, height: 1.7, width: 0.6, position: new Vec3(4.5, 0, 0.5), metadata: [] };
    };
    bot.time.timeOfDay = MORNING;
    assert.equal(await nights.shelter.leave(), false);
    assert.equal(dug.length, 1);
    assert.notEqual(world.getStateId(...lid), 0, 'the lid is back');
    assert.equal(nights.shelter.holds, true);
    assert.equal(nights.outside.near().name, 'creeper');
});

/** A mob at the rim, in view once the hole over the bot is open. */
const atTheRim = (bot, name = 'zombie') => { bot.entities[7] = { id: 7, type: 'hostile', name, isValid: true, height: 1.95, width: 0.6, position: new Vec3(1.5, 0, 0.5), metadata: [] }; };
/** The bot opens its lid on a mob in the morning, and a moment later a reflex means to run from it. What became of the two. */
async function opensOnAMob({ meanwhile = () => {} } = {}) {
    const at = await shutIn();
    const { agent, bot, world, nights } = at;
    let fled = null;
    bot.dig = block => {
        world.set('air', block.position.x, block.position.y, block.position.z);
        atTheRim(bot);
        meanwhile(bot);
        setTimeout(() => { fled = agent.actions.runAction('mode:mob_safety', async () => { await Promise.resolve(); }); }, 100);
    };
    bot.time.timeOfDay = MORNING;
    const coming = agent.actions.runAction('action:shelter', () => nights.shelter.stay());
    await wait(1500);
    return { ...at, coming, fled: await fled, lid: () => world.getStateId(0, 0, 0) };
}

test('while it looks out, a run or a fight waits, and the hole is shut again', async () => {
    const { agent, nights, fled, lid } = await opensOnAMob();
    assert.equal(fled.success, false);
    assert.match(fled.message, /the bot is looking out of its shelter/);
    assert.notEqual(lid(), 0, 'the lid is back');
    assert.equal(nights.shelter.now.closed, true);
    assert.equal(agent.actions.currentActionLabel, 'action:shelter', 'and it waits on in there');
    await agent.actions.stop();
});

test('hit as it looks out, the run is let through', async () => {
    const { fled } = await opensOnAMob({ meanwhile: bot => { bot.health -= 3; } });
    assert.equal(fled.success, true);
});

test('a reflex that gets through shuts the shelter again while the bot still stands in it', async () => {
    const { agent, bot, world, nights } = await shutIn();
    const shut = ask(agent, SHUT_AGAIN);
    assert.equal(await shut(), false, 'nothing is open');
    await nights.shelter.open();
    assert.equal(world.getStateId(0, 0, 0), 0);
    atTheRim(bot);
    assert.equal(await shut(), true);
    assert.notEqual(world.getStateId(0, 0, 0), 0, 'the lid is back');
    assert.equal(nights.shelter.holds, true, 'and it comes out of it as out of any');
    await nights.shelter.open();
    zombieBeside(bot);
    assert.equal(await shut(), false, 'not with one of them in there');
    delete bot.entities[7];
    bot.entity.position = new Vec3(0.5, 0, 0.5);
    assert.equal(await shut(), false, 'nor once it is out');
});

test('however often it has looked out, a hole it has open again is one hole to shut', async () => {
    const { agent, bot, world, nights } = await shutIn();
    const [x, y, z] = [0, 0, 0], dig = bot.dig;
    bot.dig = async block => { await dig(block); atTheRim(bot); };
    bot.time.timeOfDay = MORNING;
    for (let looks = 1; looks <= 3; looks++) {
        delete bot.entities[7];
        nights.outside.forget();
        assert.equal(await nights.shelter.leave(), false, `look ${looks}`);
        assert.notEqual(world.getStateId(x, y, z), 0, `the lid is back after look ${looks}`);
    }
    await nights.shelter.open();
    assert.equal(world.getStateId(x, y, z), 0);
    assert.equal(await ask(agent, SHUT_AGAIN)(), true);
    assert.notEqual(world.getStateId(x, y, z), 0);
});

test('after a night it stays in until the sun has done its work', async () => {
    const { bot, dug, nights } = await shutIn();
    bot.time.timeOfDay = 100;
    const night = nights.shelter.stay();
    await wait(800);
    assert.deepEqual(dug, []);
    bot.time.timeOfDay = CLEAR_MORNING;
    assert.equal(await night, true);
    assert.equal(dug.length, 1);
});

test('hurt by day, it stays in until it is better', async t => {
    const { bot, nights } = await shutIn();
    bot.time.timeOfDay = 3000;
    bot.health = 8;
    const real = Date.now;
    let ahead = 0;
    t.mock.method(Date, 'now', () => real() + ahead);
    const hiding = nights.shelter.stay({ hiding: true });
    await wait(400);
    ahead = 70_000;
    await wait(700);
    assert.equal(nights.shelter.now?.closed, true, 'over a minute, and its health is not back');
    bot.health = 16.3;
    assert.equal(await hiding, true);
    assert.match(bot.output, /You hid for 1 min, and you are out again\. Health 17/);
});

test('what is outside: seen or heard close by, for a while, and not what is far off, below or harmless', () => {
    let now = 0;
    const outside = createOutside({ now: () => now, hostile: name => name === 'zombie' || name === 'creeper' });
    outside.heard(groan('near', 'east, near'));
    outside.heard(groan('close', 'east, below, close'));
    outside.heard(groan('close', 'above, close'));
    outside.heard({ subject: 'cow', distance: 'close', text: 'east, close' });
    outside.saw([{ name: 'creeper', up: -9 }]);
    assert.equal(outside.near(), null);
    outside.heard(groan());
    assert.deepEqual([outside.near().name, outside.near().how], ['zombie', 'heard']);
    now = HEARD_MS;
    assert.equal(outside.near(), null);
    outside.saw([{ name: 'creeper', up: 0 }]);
    now += SEEN_MS - 1;
    assert.equal(outside.near().name, 'creeper');
    now += 1;
    assert.equal(outside.near(), null);
});

test('what stands on the lid is heard right over the bot, and counts', () => {
    const outside = createOutside({ hostile: name => name === 'witch' });
    outside.heard({ subject: 'witch', distance: 'very close', text: 'below, very close' });
    assert.equal(outside.near(), null, 'one in a cave under it does not');
    outside.heard({ subject: 'witch', distance: 'very close', text: 'above, very close' });
    assert.equal(outside.near().name, 'witch');
});
