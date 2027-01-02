// SPDX-License-Identifier: CC0-1.0
// Nights on an agent: its commands and its mode, what it does when, and that a shelter never holds the bot in.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import Vec3 from 'vec3';
import { fixtureWorld } from '../helpers/fixture_world.js';
import { walkerBot } from '../helpers/walker_bot.js';
import { withModes } from '../helpers/modes.js';
import { loadGameData } from '../helpers/game_data.js';
import { ActionManager } from '../../src/agent/action_manager.js';
import { wakesOf } from '../../src/agent/agents/wakes.js';
import { getCommand } from '../../src/agent/commands/index.js';
import convoManager from '../../src/agent/conversation.js';
import { ask, kernelOf, run } from '../../src/agent/framework/index.js';
import { SITUATION } from '../../src/models/points.js';
import { LOST_THINGS, RESPAWN_BED } from '../../src/agent/death_recovery/points.js';
import { BED_CHOICE, LAST_SEEN, WAITING_LOOK } from '../../src/agent/library/points.js';
import { WORLD_MEMORY } from '../../src/agent/memory/points.js';
import { PROTECTOR } from '../../src/agent/neighbor/points.js';
import { ASKER_RESTS, HAS_BED } from '../../src/agent/nights/points.js';
import { readJsonFile, scopeDir, writeJsonFile } from '../../src/agent/scope/files.js';
import { scopeOf } from '../../src/agent/scope/scope.js';
import { answer } from '../helpers/slots.js';
import { tempDir } from '../helpers/temp_dir.js';

await loadGameData();
const { installNights } = await import('../../src/agent/nights/install.js');

const agents = [];
const realNow = Date.now;
afterEach(() => { Date.now = realNow; for (const agent of agents.splice(0)) kernelOf(agent)?.remove('nights'); });

function agentIn({ dir = null, brain = false, goals = 1, held = false, mode = null, byItself = false, entities = [], build = () => {} } = {}) {
    const world = fixtureWorld();
    world.fill('grass_block', [-8, -1, -8], [8, -1, 8]);
    build(world);
    const bot = walkerBot(world, { position: [0.5, 0, 0.5], entities });
    Object.assign(bot, { health: 20, food: 20, username: 'Bob', time: { timeOfDay: 12100 }, game: { ...bot.game, gameMode: 'survival', difficulty: 'normal', dimension: 'overworld' }, output: '' });
    bot.pathfinder.goto = () => { bot.emit('walk'); return Promise.resolve(); };
    const woken = [];
    const agent = {
        name: 'Bob', bot, blocked_actions: [], shut_up: true, last_sender: null, prompter: { use_brain: brain, profile: {} },
        clearBotLogs() { bot.output = ''; bot.interrupt_code = false; }, requestInterrupt() { bot.interrupt_code = true; },
        handleMessage: async () => {}, memory_bank: { recallPlace: () => undefined },
        ...(brain ? { agentSystem: { events: new EventEmitter(), wake: (...args) => woken.push(args), held, brain: { goals: { active: () => new Array(goals).fill({}) } } } } : {}),
    };
    agent.actions = new ActionManager(agent);
    agent.isIdle = () => !agent.actions.executing;
    withModes(agent);
    agents.push(agent);
    const nights = installNights(agent, { config: { nights: true, sleep_by_itself: byItself, ...(mode && { agent_mode: mode }) }, dir: dir ?? tempDir('nights-') });
    return { agent, bot, world, nights, woken };
}

test('off by its setting', () => {
    const { agent } = agentIn();
    kernelOf(agent).remove('nights');
    assert.equal(installNights(agent, { config: {} }), null);
});

test('it adds !shelter, and !goToBed in place of the one there was', () => {
    const { agent } = agentIn();
    assert.match(getCommand('!shelter', agent).description, /Shut yourself in/);
    assert.match(getCommand('!goToBed', agent).description, /puts down the bed you carry/);
    assert.equal(agent.bot.modes.exists('nights'), true);
});

test('at nightfall in the open the Brain is told once, with the facts', () => {
    const { nights, woken } = agentIn({ brain: true });
    nights.mode.update();
    assert.equal(woken.length, 1);
    assert.equal(woken[0][0], 'system');
    assert.match(woken[0][1], /Night is falling.*You know of no bed\. Home: none that you know of/s);
    assert.deepEqual(woken[0][2], { kind: 'dusk' });
    assert.equal(nights.view().open, true);
});

test('with no job and no goal, or stopped by a player, no model is asked', () => {
    for (const options of [{ goals: 0 }, { held: true }]) {
        const { nights, woken } = agentIn({ brain: true, ...options });
        nights.mode.update();
        assert.equal(woken.length, 0);
    }
});

test('the Brain hears that a morning wakes it once it has had something to do, and a helper\'s does not', () => {
    for (const [mode, last, wakes] of [[null, null, []], [null, { id: 'a' }, ['another night is over']], ['helper', { id: 'a' }, []]]) {
        const { agent } = agentIn({ brain: true, mode });
        Object.assign(agent.agentSystem, { lastDirective: last });
        agent.agentSystem.brain.goals.listGoals = () => [];
        assert.deepEqual(wakesOf(agent), wakes);
    }
});

test('in the morning the Brain of a bot with nothing under way is told that the night is over', t => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    for (const answered of [false, true]) {
        const { agent, bot, woken } = agentIn({ brain: true });
        Object.assign(agent.agentSystem, { isFree: () => true, currentDirective: null, lastDirective: { id: 'a' }, nothingUnderWay: () => 'No job is under way.' });
        bot.time.timeOfDay = 15000;
        t.mock.timers.tick(5000);
        if (answered) agent.agentSystem.events.emit('brain_tool', { name: 'wait' });
        bot.time.timeOfDay = 700;
        t.mock.timers.tick(10000);
        const morning = woken.filter(([, , { kind }]) => kind === 'morning');
        assert.equal(morning.length, answered ? 0 : 1);
        if (!answered) assert.match(morning[0][1], /The night is over.*No job is under way/);
    }
});

test('by day, and by night in the ground, nothing is said', () => {
    const { bot, nights, woken } = agentIn({ brain: true });
    bot.time.timeOfDay = 6000;
    nights.mode.update();
    const under = agentIn({ brain: true, build: world => { world.fill('stone', [-2, 0, -2], [2, 4, 2]); world.fill('air', [-1, 0, -1], [1, 3, 1]); } });
    under.nights.mode.update();
    assert.equal(woken.length + under.woken.length, 0);
});

test('a job is left alone whoever gave it, a player or the MindServer page\'s user, and the bot\'s own idea is not', () => {
    const { agent, nights } = agentIn();
    agent.isIdle = () => false;
    const at = source => { agent.taskAgent = { is_running: true, source }; return nights.view().forPlayer; };
    assert.equal(at('Steve'), true);
    assert.equal(at('ADMIN'), true, 'who is no player in the game, and asked all the same');
    assert.equal(at('system'), false);
    agent.isIdle = () => true;
    assert.equal(at('Steve'), false, 'with nothing under way there is nothing to leave alone');
});

test('!shelter by day is turned down', async () => {
    const { agent, bot } = agentIn();
    bot.time.timeOfDay = 6000;
    assert.match(await getCommand('!shelter', agent).perform(agent), /It is day/);
});

test('a walk opens a shelter first, and only the bot\'s own', async () => {
    const walled = world => {
        for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) world.fill('stone', [x, 0, z], [x, 1, z]);
        world.set('dirt', 0, 2, 0);
    };
    const { bot, nights } = agentIn({ build: walled });
    const order = [];
    nights.shelter.open = () => { order.push('open'); return Promise.resolve(); };
    bot.on('walk', () => order.push('walk'));
    await bot.pathfinder.goto({});
    assert.deepEqual(order, ['walk'], 'a hole it did not close is not its to open');
    Object.defineProperty(nights.shelter, 'holds', { get: () => true });
    await bot.pathfinder.goto({});
    assert.deepEqual(order, ['walk', 'open', 'walk']);
});

test('left shut in by a fight that ended its wait, it gets out in the morning', async () => {
    const { bot, nights } = agentIn();
    let left = 0;
    nights.shelter.leave = () => { left++; return Promise.resolve(); };
    Object.defineProperty(nights.shelter, 'holds', { get: () => true });
    bot.time.timeOfDay = 1000;
    nights.mode.update();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(left, 1);
});

test('a request to a model says so while the bot is making itself safe, and nothing otherwise', () => {
    const { agent, bot, nights } = agentIn();
    const lines = () => run(agent, SITUATION, () => ['before'], 'brain');
    assert.deepEqual(lines(), ['before']);
    bot.time.timeOfDay = 18000;
    assert.deepEqual(lines(), ['before']);
    nights.mode.active = true;
    assert.match(lines()[1], /making yourself safe for the night\. It is morning in about 5 min/);
    bot.time.timeOfDay = 6000;
    assert.deepEqual(lines(), ['before']);
});

// ---- Shelter before dusk, and from a mob by day ----

test('!shelter is taken up two minutes before dusk, and by day with a hostile mob near', async () => {
    const { agent, bot, nights } = agentIn();
    const said = async () => { bot.output = ''; return await getCommand('!shelter', agent).perform(agent); };
    let made = 0;
    nights.shelter.make = () => { made++; return Promise.resolve(false); };
    bot.time.timeOfDay = 6000;
    assert.match(await said(), /no hostile mob is near and you are not badly hurt.*in 3 minutes/);
    assert.equal(made, 0);
    bot.time.timeOfDay = 9700;
    await said();
    assert.equal(made, 1);
    bot.time.timeOfDay = 6000;
    bot.entities[77] = { id: 77, name: 'zombie', type: 'hostile', position: bot.entity.position.offset(5, 0, 0), height: 1.95, width: 0.6, isValid: true, metadata: [] };
    await said();
    assert.equal(made, 2);
    delete bot.entities[77];
    bot.health = 10;
    await said();
    assert.equal(made, 3, 'and by day when it is badly hurt');
});

test('turned down just before the evening, it says how long to wait, and then it is taken up', async () => {
    const { agent, bot, nights } = agentIn();
    nights.shelter.make = () => Promise.resolve(false);
    bot.time.timeOfDay = 9100; // 2.4 minutes before dusk
    assert.match(await getCommand('!shelter', agent).perform(agent), /in 25 seconds/);
    bot.time.timeOfDay = 9600;
    bot.output = '';
    assert.doesNotMatch(await getCommand('!shelter', agent).perform(agent), /It is day/);
});

test('!goToBed by day says when night comes, and in the Nether that a bed blows up', async () => {
    const { agent, bot } = agentIn();
    bot.time.timeOfDay = 6000;
    assert.match(await getCommand('!goToBed', agent).perform(agent), /only at night.*In 3 minutes it is evening/);
    bot.time.timeOfDay = 12600;
    bot.game.dimension = 'the_nether';
    assert.match(await getCommand('!goToBed', agent).perform(agent), /blows up/);
});

const BED = [{ name: 'red_bed', count: 1, type: 1 }];
/** What `!goToBed` says in the evening, and how long it took: the night comes after 2 s at the earliest. */
async function toBed(options, prepare = () => {}, given = () => {}) {
    const made = agentIn(options), { agent, bot } = made, walks = [];
    bot.time.timeOfDay = 12000;
    bot.pathfinder.goto = goal => { walks.push(goal); return Promise.resolve(); };
    let looks = 0;
    answer(agent, WAITING_LOOK, () => { looks++; });
    prepare(bot);
    given(agent);
    const night = setTimeout(() => { bot.time.timeOfDay = 12600; }, 2000), started = Date.now();
    const said = await getCommand('!goToBed', agent).perform(agent);
    clearTimeout(night);
    return { ...made, said, walks, looks, waited: Date.now() - started };
}

test('in the evening it looks for a bed, and for room for the one it carries, before it waits for the night', async () => {
    const none = await toBed();
    assert.match(none.said, /Could not find a bed to sleep in: you know of none within 32 blocks, and carry none/);
    assert.ok(none.waited < 1500, `it waited ${none.waited} ms`);
    // A hole in rock, one body wide.
    const rock = world => { world.fill('stone', [-9, -4, -9], [9, 5, 9]); world.fill('air', [0, 0, 0], [0, 5, 0]); };
    const cramped = await toBed({ build: rock }, bot => { bot.inventory.items = () => BED; });
    assert.match(cramped.said, /no room within 8 blocks for the bed you carry/);
    assert.ok(cramped.waited < 1500, `it waited ${cramped.waited} ms`);
});

test('thunder without rain is no thunderstorm, and it waits for the night, looking about', async () => {
    for (const isRaining of [false, true]) {
        const { bot, said, looks, waited } = await toBed({ build: world => { world.set('red_bed', 2, 0, 0, { part: 'foot', facing: 'south' }); world.set('red_bed', 2, 0, 1, { part: 'head', facing: 'south' }); } },
            each => { Object.assign(each, { thunderState: 0.6, isRaining, isSleeping: false, sleep: () => Promise.reject(new Error('not tonight')) }); });
        assert.match(said, /You could not sleep: not tonight/);
        assert.equal(bot.time.timeOfDay, isRaining ? 12000 : 12600);
        assert.deepEqual([waited > 1900, looks >= 3], [!isRaining, !isRaining]);
    }
});

test('of the beds it knows, its own comes first and one beside a villager last', () => {
    const villager = { id: 7, name: 'villager', type: 'passive', position: new Vec3(-16.5, 0, 0.5), height: 1.95, width: 0.6, isValid: true };
    const { agent, bot } = agentIn({ entities: [villager], build: world => {
        for (const x of [-3, 2, 5, 25]) {
            world.set('red_bed', x, 0, 0, { part: 'foot', facing: 'south' });
            world.set('red_bed', x, 0, 1, { part: 'head', facing: 'south' });
        }
    } });
    const heads = [2, -3, 5, 25].map(x => bot.blockAt(new Vec3(x, 0, 1)));
    const first = () => ask(agent, BED_CHOICE)(heads).map(block => block.position.x);
    assert.deepEqual(first(), [2, 5, 25, -3], 'a villager lives by the second');
    answer(agent, RESPAWN_BED, () => ({ x: 5, y: 0, z: 0 }));
    assert.deepEqual(first(), [5, 2, 25, -3]);
    answer(agent, PROTECTOR, { whose: cell => (cell.x === 2 ? { own: true, owner: 'Steve' } : { own: cell.x === -3 }) });
    assert.deepEqual(first(), [5, -3, 25, 2], 'one it put down for a player is theirs');
});

// ---- No bed ----

const factsOf = (agent, role = 'brain') => run(agent, SITUATION, () => [], role);
const NO_BED = /You have no bed\. Without one a night is/;
const readsNoBed = (agent, role) => { const lines = factsOf(agent, role); assert.equal(lines.length, 1); assert.match(lines[0], NO_BED); return lines[0]; };

test('a Brain with goals of its own reads that it has no bed each time it chooses what comes next, until it has one', () => {
    const { agent, bot } = agentIn({ brain: true });
    Object.assign(bot.time, { timeOfDay: 3000, day: 4 });
    agent.agentSystem.currentDirective = { id: 'dig' };
    assert.deepEqual(factsOf(agent), [], 'not in the middle of a job');
    agent.agentSystem.currentDirective = null;
    assert.deepEqual(factsOf(agent, 'task'), []);
    readsNoBed(agent);
    readsNoBed(agent);
    const items = bot.inventory.items;
    bot.time.timeOfDay = 11000;
    assert.deepEqual(factsOf(agent), [], 'too late to go looking');
    bot.inventory.items = () => [{ name: 'white_wool', count: 3 }];
    assert.match(factsOf(agent)[0], /You have the wool/, 'but not to craft it');
    bot.time.timeOfDay = 100;
    bot.inventory.items = () => [{ name: 'white_bed', count: 1 }];
    assert.deepEqual(factsOf(agent), []);
    bot.inventory.items = items;
    readsNoBed(agent);
    answer(agent, RESPAWN_BED, () => ({ x: 20, y: 0, z: 0 }));
    assert.deepEqual(factsOf(agent), [], 'it stands by one');
    answer(agent, RESPAWN_BED, () => ({ x: 300, y: 0, z: 0 }));
    assert.deepEqual(factsOf(agent), ['The bed you slept in last is 300 blocks east, at 300, 0, 0.']);
    answer(agent, RESPAWN_BED, () => ({ x: 900, y: 0, z: 0 }));
    assert.match(factsOf(agent)[0], /^The bed you slept in last is 900 blocks east, at 900, 0, 0\. That is a long way to go for a night, and you carry none\. It takes 3 wool/);
});

// ---- The bed it has ----

/** World memory with beds in it, as the questions of its handle have them. */
const remembering = ({ own = [], villagers = [] }) => ({
    isOwn: ({ x }) => own.some(bed => bed.x === x), ownThings: () => own, herdsNear: (_from, { kind }) => (kind === 'villager' ? villagers : []),
});
const setBed = (world, x, z = 0, { taken = false } = {}) => { world.set('red_bed', x, 0, z, { part: 'foot', facing: 'south' }); world.set('red_bed', x, 0, z + 1, { part: 'head', facing: 'south', occupied: taken }); };
const FAR = { x: 75, y: 0, z: 0, also: { x: 75, y: 0, z: 1 } };

test('from when the night is near, whoever decides reads of the bed it has: in the bag, standing near, or a walk away', () => {
    const { agent, bot } = agentIn({ goals: 0 });
    const read = (time, role = 'task') => { bot.time.timeOfDay = time; return factsOf(agent, role); };
    answer(agent, WORLD_MEMORY, remembering({ own: [FAR] }));
    assert.deepEqual(read(8000), []);
    for (const role of ['brain', 'task', 'conversation']) assert.deepEqual(read(9000, role), ['You have a bed 75 blocks east, at 75, 0, 0.'], role);
    assert.deepEqual(read(9000, 'coding'), []);
    assert.deepEqual(read(15000), ['You have a bed 75 blocks east, at 75, 0, 0.'], 'and by night');
    assert.deepEqual(read(23500), []);
    const items = bot.inventory.items;
    bot.inventory.items = () => BED;
    assert.deepEqual(read(9000), ['You carry a bed.']);
    bot.inventory.items = items;
    answer(agent, WORLD_MEMORY, remembering({}));
    assert.deepEqual(read(9000), [], 'with none it knows of');
});

test('a bed near by that is no one\'s it knows of is named before its own far off, and a villager\'s after it', () => {
    const { agent, bot } = agentIn({ build: world => setBed(world, 4) });
    bot.time.timeOfDay = 9000;
    answer(agent, WORLD_MEMORY, remembering({ own: [FAR] }));
    assert.match(factsOf(agent)[0], /^There is a bed 4 blocks \S+, at 4, 0, \d\.$/);
    answer(agent, WORLD_MEMORY, remembering({ own: [FAR], villagers: [{ kind: 'villager', x: 8, y: 0, z: 0 }] }));
    assert.deepEqual(factsOf(agent), ['You have a bed 75 blocks east, at 75, 0, 0.']);
    answer(agent, WORLD_MEMORY, remembering({ villagers: [{ kind: 'villager', x: 8, y: 0, z: 0 }] }));
    assert.match(factsOf(agent)[0], /^There is a bed .*: a villager's, most likely\.$/);
});

test('a bed somebody was seen to lie down in is theirs', () => {
    const tess = { id: 9, name: 'player', type: 'player', username: 'Tess', position: new Vec3(4.5, 0.2, 1.5), height: 0.2, width: 0.2, isValid: true, metadata: [] };
    const { agent, bot } = agentIn({ entities: [tess], build: world => setBed(world, 4) });
    bot.players = { Bob: {}, Tess: { username: 'Tess', entity: tess } };
    bot.emit('entitySleep', tess);
    bot.time.timeOfDay = 9000;
    assert.match(factsOf(agent)[0], /^There is a bed .*: Tess's, who slept in it\.$/);
});

test('with a bed of its own out of sight by day, it reads where that is in place of having none', () => {
    const { agent, bot, nights, woken } = agentIn({ brain: true });
    answer(agent, WORLD_MEMORY, remembering({ own: [FAR] }));
    bot.time.timeOfDay = 3000;
    assert.deepEqual(factsOf(agent), ['You have a bed 75 blocks east, at 75, 0, 0.']);
    agent.agentSystem.currentDirective = { id: 'dig' };
    bot.time.timeOfDay = 7100;
    nights.mode.update();
    assert.equal(woken.length, 0, 'and it is not told in the afternoon that it has none');
});

test('others can ask whether it has a bed for the night: one it carries, or its own within reach', () => {
    const { agent, bot } = agentIn();
    answer(agent, WORLD_MEMORY, remembering({}));
    assert.equal(ask(agent, HAS_BED)(), false);
    answer(agent, WORLD_MEMORY, remembering({ own: [FAR] }));
    assert.equal(ask(agent, HAS_BED)(), true);
    answer(agent, WORLD_MEMORY, remembering({ own: [{ x: 900, y: 0, z: 0 }] }));
    assert.equal(ask(agent, HAS_BED)(), false);
    bot.inventory.items = () => BED;
    assert.equal(ask(agent, HAS_BED)(), true);
});

test('!goToBed walks to a bed of its own a minute away, and of one farther it says where it is', async () => {
    const near = await toBed({ build: world => setBed(world, 75) }, () => {}, agent => answer(agent, WORLD_MEMORY, remembering({ own: [FAR] })));
    assert.ok(near.walks.some(goal => Math.abs(goal.x - 75) < 2), near.said);
    const asked = [];
    const far = await toBed({}, () => {}, agent => {
        answer(agent, WORLD_MEMORY, remembering({ own: [{ ...FAR, x: 180, also: null }] }));
        answer(agent, LAST_SEEN, (what, options) => { asked.push([what, options.first({ x: 180, y: 0, z: 0 }), options.note({ x: 180, y: 0, z: 0 })]); return 'You remember one.'; });
    });
    assert.equal(far.walks.length, 0);
    assert.match(far.said, /you know of none within 32 blocks, and carry none\. You remember one\./);
    assert.deepEqual(asked, [[{ thing: 'bed' }, true, 'your own']]);
    assert.ok(far.waited < 1500, `it waited ${far.waited} ms`);
});

// ---- A bed with somebody in it ----

/** What `!goToBed` says at night, and the beds it tries to lie down in, by their x. `lies`: what comes of lying down in one. */
async function atNight(build, { prepare = () => {}, lies = () => Promise.resolve() } = {}) {
    const beds = [], { said } = await toBed({ build }, bot => {
        Object.assign(bot, { isSleeping: false, sleep: block => { beds.push(block.position.x); return lies(block.position.x); } });
        bot.pathfinder.goto = goal => { bot.entity.position.set(goal.x + 0.5, 0, goal.z + 1.5); return Promise.resolve(); };
        bot.time.timeOfDay = 13000;
        prepare(bot);
    });
    return { said, beds };
}

test('with somebody in the one bed near by, !goToBed puts down the bed it carries', async () => {
    const { said, beds } = await atNight(world => setBed(world, 2, 0, { taken: true }), { prepare: bot => { Object.assign(bot.inventory, { items: () => BED, findInventoryItem: () => null }); } });
    assert.doesNotMatch(said, /Could not find a bed/);
    assert.match(said, /Don't have any red_bed to place/, 'it gets as far as putting its own down');
    assert.deepEqual(beds, []);
});

test('with somebody in the one bed it knows, and none in its bag, it says that there is none to be had', async () => {
    const { said, beds } = await atNight(world => setBed(world, 2, 0, { taken: true }));
    assert.match(said, /Could not find a bed to sleep in: you know of none that is free within 32 blocks, and carry none/);
    assert.deepEqual(beds, []);
});

test('a bed that turns it down for somebody in it is left for the next, and a word about the night is the end of it', async () => {
    const two = world => { setBed(world, 2); setBed(world, 5); };
    const taken = await atNight(two, { lies: x => (x === 2 ? Promise.reject(new Error('This bed is occupied')) : Promise.resolve()) });
    assert.deepEqual(taken.beds, [2, 5]);
    assert.match(taken.said, /This bed is occupied.*You have woken up/s);
    const unsafe = await atNight(two, { lies: () => Promise.reject(new Error('You may not rest now; there are monsters nearby')) });
    assert.deepEqual(unsafe.beds, [2]);
});

// ---- To bed by itself ----

/** A bot with the setting on and a bed two blocks off that turns it down each time, and a look at the night at a time of day, `seconds` after the last one. */
function bedtimeOf(options = {}) {
    let ahead = 0, tries = 0, acts = 0;
    Date.now = () => realNow() + ahead;
    const made = agentIn({ brain: true, byItself: true, build: world => setBed(world, 2), ...options }), { agent, bot, nights } = made;
    Object.assign(bot, { isSleeping: false, sleep: () => { tries++; return Promise.reject(new Error('not tonight')); } });
    return {
        ...made, tries: () => tries, acts: () => acts, reads: () => factsOf(agent, 'task').join(' '),
        async look(time, seconds = 2) {
            ahead += seconds * 1000;
            bot.time.timeOfDay = time;
            nights.mode.update();
            if (nights.mode.active) acts++;
            while (nights.mode.active) await new Promise(resolve => setTimeout(resolve, 20));
            return tries;
        },
    };
}

test('with a bed near by it lies down by itself as the night falls, and the Brain hears of the night only when that fails, with why', async () => {
    const { look, woken, reads } = bedtimeOf();
    assert.equal(await look(12100), 0);
    assert.match(reads(), /^There is a bed 2 blocks .* You lie down in it by yourself as the night falls\.$/);
    assert.equal(woken.length, 0, 'there is nothing to decide');
    assert.equal(await look(12550), 1);
    assert.match(reads(), /^There is a bed 2 blocks .*\. You could not sleep: not tonight\.$/);
    assert.equal(await look(12700, 60), 1, 'once a night');
    assert.equal(woken.length, 1);
    assert.match(woken[0][1], /There is a bed .*You could not sleep: not tonight\. Home:/);
});

test('with the setting off the Brain is told of the night, and decides', async () => {
    const { look, woken, reads } = bedtimeOf({ byItself: false });
    assert.equal(await look(12100), 0);
    assert.equal(woken.length, 1);
    assert.match(reads(), /^There is a bed 2 blocks \S+, at 2, 0, \d\.$/);
    assert.equal(await look(12550), 0);
});

test('it leaves what a player asked for only when that is done, and its own work at once', async () => {
    const { agent, look, reads } = bedtimeOf();
    agent.isIdle = () => false;
    agent.taskAgent = { is_running: true, source: 'Steve' };
    assert.equal(await look(12600), 0);
    assert.doesNotMatch(reads(), /by yourself/);
    agent.taskAgent.source = 'system';
    assert.equal(await look(12700), 1);
});

test('whoever asked for the work in hand and has gone to rest is no reason to stay up', async () => {
    const { agent, look, reads } = bedtimeOf();
    agent.isIdle = () => false;
    agent.taskAgent = { is_running: true, source: 'Tess' };
    let resting = null;
    answer(agent, ASKER_RESTS, by => by === resting);
    assert.equal(await look(12600), 0);
    resting = 'Steve';
    assert.equal(await look(12650), 0);
    resting = 'Tess';
    assert.match(reads(), /by yourself/);
    assert.equal(await look(12700), 1);
});

test('a job given is a decision about the night, and one that ended or was taken up again by itself is none', async () => {
    const given = { id: 'dig', source: 'system' }, again = { id: 'on', source: 'Tess', steps: [{ action: 'followPlayer' }], own: true };
    for (const [told, decided] of [[{ current: given }, true], [{ current: again }, false], [{ current: null, last: given }, false]]) {
        const { agent, look, acts } = bedtimeOf({ byItself: false, build: () => {} });
        await look(12100);
        agent.agentSystem.events.emit('directive', told);
        await look(13100, 40);
        assert.equal(acts(), decided ? 0 : 1, JSON.stringify(told));
    }
});

/** Puts Tess in the bot's world and view: up, or lying at `bed`. */
function joinedByTess(bot, bed = null) {
    const tess = { id: 9, name: 'player', type: 'player', username: 'Tess', position: bed ?? new Vec3(-5.5, 0, 0.5), height: bed ? 0.2 : 1.8, width: bed ? 0.2 : 0.6, isValid: true, metadata: [] };
    bot.entities[9] = tess;
    bot.players = { Bob: {}, Tess: { username: 'Tess', entity: tess } };
    return tess;
}

test('with a player in the world it goes first by itself on a night it knows nothing of', async () => {
    const { bot, look, reads } = bedtimeOf();
    joinedByTess(bot);
    assert.match(reads(), /You lie down in it by yourself as the night falls/);
    assert.equal(await look(12600), 1);
});

test('out in the open beside a player it digs in only when told to, and beside another bot by itself', t => {
    t.after(() => convoManager.updateAgents([]));
    const { bot, nights } = agentIn();
    joinedByTess(bot);
    assert.deepEqual([nights.view().open, nights.view().company], [true, true]);
    convoManager.updateAgents([{ name: 'Bob', in_game: true }, { name: 'Tess', in_game: true }]);
    assert.equal(nights.view().company, false);
});

test('what a night showed is kept per world, for the next start', async () => {
    const dir = tempDir('nights-'), first = bedtimeOf({ dir }), file = path.join(scopeDir(dir, scopeOf(first.bot, {})), 'company.json');
    joinedByTess(first.bot);
    for (const time of [12600, 0]) { first.bot.time.timeOfDay = time; first.bot.emit('time'); }
    assert.deepEqual(readJsonFile(file), { withoutAll: true, nightsOff: 0 });
    writeJsonFile(file, () => ({ withoutAll: false, nightsOff: 2 }));
    const { bot, look, reads } = bedtimeOf({ dir });
    const tess = joinedByTess(bot);
    assert.equal(await look(12600), 0);
    assert.match(reads(), /The last time you lay down with others in the world the night was not skipped, so you lie down by yourself once one of them does\. goToBed is for going first\./);
    bot.emit('entitySleep', tess);
    assert.match(reads(), /You lie down in it by yourself as soon as you can/);
    assert.equal(await look(12700), 1);
});

test('nor does it take the bed it saw a player in', async () => {
    const { bot, look } = bedtimeOf();
    bot.emit('entitySleep', joinedByTess(bot, new Vec3(2.5, 0.2, 1.5)));
    assert.equal(await look(12600), 0);
});

test('with somebody in its own bed it lies down in no player\'s beside it', async () => {
    const { agent, bot, look, reads } = bedtimeOf({ build: world => { setBed(world, 2, 0, { taken: true }); setBed(world, 5); } });
    answer(agent, PROTECTOR, { whose: ({ x }) => ({ own: x === 2 }) });
    bot.emit('entitySleep', joinedByTess(bot, new Vec3(5.5, 0.2, 1.5)));
    assert.equal(await look(12600), 0);
    assert.doesNotMatch(reads(), /by yourself/);
});

test('by itself it takes the bed in its bag before one that isn\'t its own, and none that a player put there', async () => {
    const { agent, bot, look, reads } = bedtimeOf();
    const items = bot.inventory.items;
    bot.inventory.items = () => BED;
    assert.match(reads(), /^You carry a bed\. You lie down in it by yourself/);
    answer(agent, PROTECTOR, { whose: () => ({ own: true }) });
    await look(12000, 6);
    assert.match(reads(), /^You have a bed 2 blocks .* You lie down in it by yourself/);
    answer(agent, PROTECTOR, { whose: () => ({}) });
    answer(agent, WORLD_MEMORY, { tagOf: () => 'built' });
    bot.inventory.items = items;
    assert.equal(await look(12600, 6), 0);
    assert.match(reads(), /^There is a bed .*: somebody else put it there\.$/);
});

test('a mob close by is waited out for a while, and then the Brain is told of it', async () => {
    const { bot, look, woken, reads } = bedtimeOf();
    bot.entities[77] = { id: 77, name: 'zombie_villager', type: 'hostile', position: bot.entity.position.offset(-7, 0, 0), height: 1.95, width: 0.6, isValid: true, metadata: [] };
    await look(12550);
    await look(12600, 10);
    assert.equal(woken.length, 0);
    assert.equal(await look(12800, 12), 0);
    assert.match(reads(), /You could not go to sleep with a zombie villager 7 blocks away\.$/);
    assert.equal(woken.length, 1);
    delete bot.entities[77];
    assert.equal(await look(12900), 1, 'and to bed after all, once it is gone');
});

/** A bot that lies down by itself, and lies there until `wakes`. `begins`: sets it going, `doing`: what an action under way is called. */
function asleepByItself(options = {}) {
    const made = bedtimeOf(options), { agent, bot, nights } = made;
    bot.sleep = () => { bot.isSleeping = true; return Promise.resolve(); };
    bot.wake = () => { bot.isSleeping = false; return Promise.resolve(); };
    return {
        ...made, wakes: () => { bot.isSleeping = false; },
        async begins() {
            bot.time.timeOfDay = 12600;
            nights.mode.update();
            for (let n = 0; n < 100 && !bot.isSleeping; n++) await new Promise(resolve => setTimeout(resolve, 20));
            assert.equal(bot.isSleeping, true);
        },
        doing: () => agent.actions.currentActionLabel,
    };
}
const after = ms => new Promise(resolve => setTimeout(resolve, ms));

test('what a model starts waits while the bot is in bed by itself, and the job that was cut short says why', async () => {
    const { agent, begins, wakes, doing, reads } = asleepByItself();
    agent.taskAgent = { is_running: true, source: 'system' };
    const cut = agent.actions.runAction('action:collectBlocks', () => new Promise(() => {}));
    await after(20);
    await begins();
    assert.match((await cut).message, /^Stopped by nights: .*you go to bed/);
    let began = false;
    const next = agent.actions.runAction('action:collectBlocks', () => { began = true; return Promise.resolve(true); });
    await after(700);
    assert.deepEqual([began, doing()], [false, 'mode:nights']);
    assert.match(reads(), /You lie in bed.*What you start waits until you are up again/);
    wakes();
    assert.equal((await next).success, true);
});

test('what a player asks for takes it out of bed at once, and a call that waits does not cut in on that', async () => {
    const { agent, begins, doing } = asleepByItself();
    agent.taskAgent = { is_running: true, source: 'system' };
    await begins();
    let waited = null;
    void agent.actions.runAction('action:collectBlocks', () => Promise.resolve(true)).then(result => { waited = result; });
    await after(100);
    assert.equal(waited, null);
    agent.taskAgent = { is_running: true, source: 'Steve' };
    const come = agent.actions.runAction('action:goToPlayer', () => after(300));
    await after(150);
    assert.equal(doing(), 'action:goToPlayer');
    assert.match(waited.message, /collectBlocks was not started: something else came first/);
    assert.equal((await come).success, true);
});

test('a bot with no Brain hears in bed what a player says: what it was about to do is turned down for it', async () => {
    const { agent, begins } = asleepByItself();
    agent.prompter.use_brain = false;
    agent.taskAgent = { is_running: true, source: 'system' };
    await begins();
    const waits = agent.actions.runAction('action:collectBlocks', () => Promise.resolve(true));
    await after(50);
    agent.agentSystem = { hearing: { personUnread: true } };
    const refused = await waits;
    assert.equal(refused.success, false);
    assert.match(refused.message, /collectBlocks was not started: the bot is on its way to bed by itself, or in it/);
    agent.agentSystem.hearing.personUnread = false;
    assert.equal((await agent.actions.runAction('action:goToPlayer', () => Promise.resolve(true))).success, true, 'and what it starts after that is for them');
});

test('once it has lain there for nothing for a while, a model\'s call waits no longer, and it goes to bed no more that night', async () => {
    const { agent, bot, begins, doing, look } = asleepByItself();
    joinedByTess(bot);
    agent.taskAgent = { is_running: true, source: 'system' };
    await begins();
    const next = agent.actions.runAction('action:collectBlocks', () => Promise.resolve(true));
    await after(1200);
    assert.equal(doing(), 'mode:nights');
    const now = Date.now;
    Date.now = () => now() + 46_000;
    assert.equal((await next).success, true);
    bot.isSleeping = false;
    await look(13600);
    assert.equal(bot.isSleeping, false);
});

test('a bed it left standing is picked up once it goes to none any more, and in the morning from farther off too', async () => {
    const fetched = async (x, time) => {
        const { bot, nights, look } = bedtimeOf({ build: world => { setBed(world, 2); setBed(world, x); } }), walks = [];
        assert.equal(await look(12600), 1);
        bot.pathfinder.goto = goal => { walks.push(goal.x); return Promise.resolve(); };
        nights.bedLeft({ x, y: 0, z: 0 });
        await look(time);
        return walks.includes(x);
    };
    assert.deepEqual([await fetched(12, 12900), await fetched(30, 12900), await fetched(30, 1000)], [true, false, true]);
});

test('a player\'s stop on the way to bed holds for the night', async () => {
    const { agent, bot, begins, look } = asleepByItself();
    await begins();
    agent.agentSystem.held = true;
    await agent.actions.stop();
    await look(12700);
    assert.equal(bot.isSleeping, false);
    agent.agentSystem.held = false;
    const now = Date.now;
    Date.now = () => now() + 2000;
    await begins();
});

test('a death ends what was known of the night', async () => {
    const { bot, look, reads } = bedtimeOf();
    await look(12600);
    assert.match(reads(), /You could not sleep: not tonight/);
    bot.emit('death');
    assert.doesNotMatch(reads(), /not tonight/);
    assert.equal(await look(12700), 2, 'and it goes to bed from where it comes back');
});

test('the setting read each time does not set nights up afresh, which would forget a shelter', () => {
    const { agent, nights } = agentIn();
    assert.deepEqual(kernelOf(agent).affectedBy(['sleep_by_itself', 'agent_mode']), []);
    assert.ok(nights);
});

test('asked for a shelter in the evening with a bed to be had, it names the bed first, once, and digs in when asked again', async () => {
    const { agent, bot, nights } = agentIn();
    let made = 0;
    nights.shelter.make = () => { made++; return Promise.resolve(false); };
    const said = async () => { bot.output = ''; return await getCommand('!shelter', agent).perform(agent); };
    bot.time.timeOfDay = 9700;
    bot.inventory.items = () => BED;
    assert.match(await said(), /^.*You carry a bed\. With goToBed you wait by it until dark.*use shelter again/s);
    assert.equal(made, 0);
    await said();
    assert.equal(made, 1);
    bot.time.timeOfDay = 1000;
    nights.mode.update();
    bot.time.timeOfDay = 9700;
    bot.health = 9;
    await said();
    assert.equal(made, 2, 'not while it is badly hurt');
});

test('it reads where sheep are: one in view, or where it last saw some', () => {
    const { agent, bot } = agentIn({ brain: true });
    bot.time.timeOfDay = 3000;
    assert.match(readsNoBed(agent), /You know of no sheep/);
    answer(agent, WORLD_MEMORY, { herdsNear: (_from, { kind }) => (kind === 'sheep' ? [{ kind, x: 30, y: 0, z: 0 }] : []) });
    assert.match(readsNoBed(agent), /Sheep you know of: last seen near 30, 0, 0, 30 blocks east/);
    answer(agent, WORLD_MEMORY, { herdsNear: () => [{ kind: 'sheep', x: 900, y: 0, z: 0 }] });
    assert.match(readsNoBed(agent), /You know of no sheep/, 'too far to be worth the walk');
});

test('in the afternoon it is told once in the middle of a job of its own', () => {
    const { agent, bot, nights, woken } = agentIn({ brain: true });
    agent.agentSystem.currentDirective = { id: 'dig' };
    const look = time => { bot.time.timeOfDay = time; const now = Date.now; Date.now = () => now() + (looks += 60_000); try { nights.mode.update(); } finally { Date.now = now; } };
    let looks = 0;
    look(3000);
    assert.equal(woken.length, 0);
    look(7100);
    look(7200);
    assert.equal(woken.length, 1);
    assert.match(woken[0][1], /It is dark in about 5 min and you still have no bed/);
    assert.deepEqual(woken[0][2], { kind: 'bed' });
});

test('on its way back to what it lost in a death it is not told, and is once that is over', () => {
    const { agent, bot, nights, woken } = agentIn({ brain: true });
    let going = true, looks = 0;
    answer(agent, LOST_THINGS, () => ({ going }));
    const look = time => { bot.time.timeOfDay = time; const now = Date.now; Date.now = () => now() + (looks += 60_000); try { nights.mode.update(); } finally { Date.now = now; } };
    bot.time.timeOfDay = 7000;
    assert.deepEqual(factsOf(agent), []);
    agent.agentSystem.currentDirective = { id: 'fetch' };
    look(7100);
    assert.equal(woken.length, 0);
    going = false;
    look(7200);
    assert.equal(woken.length, 1);
    assert.match(woken[0][1], /you still have no bed/);
});

test('a bot that only does what players ask never reads it', async () => {
    const idle = agentIn({ brain: true, goals: 0 });
    idle.bot.time.timeOfDay = 3000;
    assert.deepEqual(factsOf(idle.agent), []);
    const alone = agentIn();
    alone.bot.time.timeOfDay = 3000;
    assert.deepEqual(factsOf(alone.agent, 'conversation'), []);
    const { takeTurn } = await import('../../src/agent/turn/message.js');
    await takeTurn(alone.agent, () => Promise.resolve(assert.deepEqual(factsOf(alone.agent, 'conversation'), [])), 'Steve', 'hi');
    await takeTurn(alone.agent, () => Promise.resolve(assert.equal(factsOf(alone.agent, 'conversation').length, 1)), 'system', 'go on');
});

test('a helper reads that it has no bed where others play, and is not told to get one', () => {
    const helper = agentIn({ brain: true, goals: 0, mode: 'helper' });
    helper.bot.time.timeOfDay = 3000;
    helper.bot.players = { Bob: {} };
    assert.deepEqual(factsOf(helper.agent), [], 'with nobody else in the world');
    helper.bot.players.Steve = {};
    assert.deepEqual(factsOf(helper.agent), ['You have no bed. With others in the world a night is skipped only when everybody lies in one.']);
    assert.deepEqual(factsOf(helper.agent, 'task'), []);
    helper.bot.time.timeOfDay = 11000;
    assert.equal(factsOf(helper.agent).length, 1, 'in the evening too');
    helper.agent.agentSystem.currentDirective = { id: 'dig' };
    helper.nights.mode.update();
    assert.equal(helper.woken.length, 0, 'and it is no reason to ask a model');
    helper.bot.inventory.items = () => BED;
    assert.deepEqual(factsOf(helper.agent), ['You carry a bed.']);
    helper.bot.time.timeOfDay = 3000;
    assert.deepEqual(factsOf(helper.agent), []);
});

test('by day it hides from what it hears only where that is a hostile mob', async () => {
    for (const subject of ['villager', 'cow', 'bat', 'door (opened)', 'footsteps']) {
        const { agent, bot, nights } = agentIn();
        bot.time.timeOfDay = 6000;
        nights.outside.heard({ subject, distance: 'close' });
        assert.equal(nights.outside.near(), null, subject);
        assert.match(await getCommand('!shelter', agent).perform(agent), /no hostile mob is near/, subject);
    }
    const { nights } = agentIn();
    for (const subject of ['zombie', 'slime', 'creeper (hissing)']) {
        nights.outside.forget();
        nights.outside.heard({ subject, distance: 'close' });
        assert.ok(nights.outside.near(), subject);
    }
});
