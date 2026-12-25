// SPDX-License-Identifier: CC0-1.0
// Good-neighbor rules: which players and mobs the bot may not attack, a player's leave to hunt, and where the
// rule is enforced on the bot. Plain objects stand in for mobs and for the bot. No server, no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createMobRule } from '../../src/agent/neighbor/mobs.js';
import { createHuntLeave, parseHuntLeave, takeHuntLeave } from '../../src/agent/neighbor/hunt_leave.js';
import { guardAttacks } from '../../src/agent/neighbor/enforce.js';
import { sparedBy } from '../../src/agent/library/mob_rule.js';
import { installGoodNeighbor } from '../../src/agent/neighbor/install.js';
import { getCommand } from '../../src/agent/commands/index.js';
import { originOf } from '../../src/agent/turn/origin.js';
import { attach } from '../helpers/attach.js';
import { fixtureWorld, stubBot } from '../helpers/fixture_world.js';
import minecraftData from 'minecraft-data';
import { GAME_VERSION } from '../helpers/game_version.js';
import { MOB_RULE } from '../../src/agent/library/points.js';
import { answer } from '../helpers/slots.js';
import { noteAggro } from '../../src/utils/mcdata.js';
import { handling } from '../helpers/turn.js';

const HOSTILE = new Set(['zombie', 'skeleton', 'creeper']);
const at = (x, y, z) => ({ x, y, z });
let nextId = 1;
/** A mob as the rule reads one: marks say what a player would see of it. */
const mob = (name, marks = {}) => ({ id: nextId++, name, type: HOSTILE.has(name) ? 'hostile' : 'animal', position: at(3.5, 64, -2.5), ...marks });
const player = username => ({ id: nextId++, name: 'player', type: 'player', username, position: at(0, 64, 0) });

/** A rule that reads what the test marks on each mob. */
function ruleFor({ players = true, animals = true, leave = null } = {}) {
    return createMobRule({
        rules: { players, animals },
        isHostile: entity => HOSTILE.has(entity.name),
        isBaby: entity => Boolean(entity.baby),
        isTamed: entity => Boolean(entity.tamed),
        nameTagOf: entity => entity.nameTag ?? null,
        onLead: entity => Boolean(entity.lead),
        penned: entity => Boolean(entity.pen),
        leave,
    });
}

test('a wild animal and a hostile mob may be attacked; a player may not', () => {
    const rule = ruleFor();
    assert.equal(rule.refusal(mob('cow')), null);
    assert.equal(rule.refusal(mob('zombie')), null);
    const steve = rule.refusal(player('Steve'));
    assert.equal(steve.why, 'player');
    assert.match(steve.text, /Steve is a player/);
    assert.equal(rule.refusal(null), null);
    assert.equal(rule.refusal({}), null, 'nothing known about it: nothing to protect');
});

test('an animal with a name tag, tamed, on a lead, young or fenced in is someone\'s', () => {
    const rule = ruleFor();
    const why = marks => rule.refusal(mob('cow', marks))?.why;
    assert.equal(why({ nameTag: 'Bessie' }), 'named');
    assert.match(rule.refusal(mob('cow', { nameTag: 'Bessie' })).text, /name tag \("Bessie"\)/);
    assert.equal(why({ tamed: true }), 'tamed');
    assert.equal(why({ lead: true }), 'lead');
    assert.equal(why({ baby: true }), 'baby');
    assert.equal(why({ pen: true }), 'penned');
    // The plainest sign of an owner is the one said.
    assert.equal(why({ pen: true, baby: true, nameTag: 'Bessie', tamed: true }), 'named');
    assert.equal(why({ pen: true, baby: true }), 'penned');
});

test('a hostile mob is spared for a name tag or a lead, never for being young or shut in', () => {
    const rule = ruleFor();
    assert.equal(rule.refusal(mob('zombie', { baby: true })), null, 'a baby zombie bites');
    assert.equal(rule.refusal(mob('zombie', { pen: true })), null, 'a zombie in a pit is no pet');
    assert.equal(rule.refusal(mob('zombie', { nameTag: 'Bob' }))?.why, 'named');
    assert.equal(rule.refusal(mob('skeleton', { lead: true }))?.why, 'lead');
});

test('each half of the rule has its own switch', () => {
    const noPlayers = ruleFor({ players: false });
    assert.equal(noPlayers.refusal(player('Steve')), null);
    assert.equal(noPlayers.refusal(mob('cow', { pen: true }))?.why, 'penned');
    const noAnimals = ruleFor({ animals: false });
    assert.equal(noAnimals.refusal(mob('cow', { pen: true, nameTag: 'Bessie' })), null);
    assert.equal(noAnimals.refusal(player('Steve'))?.why, 'player');
});

test('a refusal says what the model can do about it', () => {
    const rule = ruleFor();
    const penned = rule.refusal(mob('cow', { pen: true }));
    assert.match(penned.hint, /!allowHunt cow/, 'the owner\'s word lets it');
    assert.doesNotMatch(rule.refusal(mob('cow', { nameTag: 'Bessie' })).hint, /allowHunt/, 'nobody can let a pet go');
    assert.doesNotMatch(rule.refusal(player('Steve')).hint, /allowHunt/);
});

test('a player\'s leave to hunt is read from their own words', () => {
    assert.equal(parseHuntLeave('hello there'), null);
    assert.equal(parseHuntLeave('you may hunt the cows'), null, 'only the command itself');
    assert.deepEqual(parseHuntLeave('!allowHunt cow'), { kind: 'cow', count: 1 });
    assert.deepEqual(parseHuntLeave('!allowHunt cow 3'), { kind: 'cow', count: 3 });
    assert.deepEqual(parseHuntLeave('  !allowhunt("Mooshroom", 2) '), { kind: 'mooshroom', count: 2 });
    assert.deepEqual(parseHuntLeave('!allowHunt 2 chicken'), { kind: 'chicken', count: 2 });
    assert.match(parseHuntLeave('!allowHunt').error, /which animal/i);
    assert.match(parseHuntLeave('!allowHunt cow 500').error, /at most 16/);
    assert.match(parseHuntLeave('!allowHunt cow 0').error, /at least one/i);
});

test('leave to hunt is read for a kind the game has: plurals, two-word names and filler words', () => {
    const registry = minecraftData(GAME_VERSION);
    const read = message => parseHuntLeave(message, { registry });
    assert.deepEqual(read('!allowHunt cows 2'), { kind: 'cow', count: 2 });
    assert.deepEqual(read('!allowHunt the sheep'), { kind: 'sheep', count: 1 });
    assert.deepEqual(read('!allowHunt 3 of my chickens please'), { kind: 'chicken', count: 3 });
    assert.deepEqual(read('!allowHunt foxes'), { kind: 'fox', count: 1 });
    assert.deepEqual(read('!allowHunt wolves'), { kind: 'wolf', count: 1 });
    assert.deepEqual(read('!allowHunt polar bears 2'), { kind: 'polar_bear', count: 2 });
    assert.deepEqual(read('!allowHunt(glow_squid)'), { kind: 'glow_squid', count: 1 });
    assert.deepEqual(read('!allowHunt Mooshrooms'), { kind: 'mooshroom', count: 1 });
    assert.match(read('!allowHunt cowz').error, /no animal called "cowz"/i);
    assert.match(read('!allowHunt please').error, /which animal/i);
    assert.match(read('!allowHunt players').error, /no animal called/i, 'a player is no kind of animal');
});

test('a player\'s leave to hunt is read against the game the bot is in', async () => {
    const { agent, said } = chatAgent();
    agent.bot = Object.assign(new EventEmitter(), { registry: minecraftData(GAME_VERSION) });
    const leave = createHuntLeave();
    attach(agent, ctx => takeHuntLeave(ctx, { leave, say: text => said.push(text) }));
    await agent.handleMessage('Steve', '!allowHunt pigs 2');
    assert.equal(leave.left('pig'), 2);
    assert.match(said.at(-1), /I may hunt 2 fenced-in pigs in/);
    await agent.handleMessage('Steve', '!allowHunt piggies');
    assert.match(said.at(-1), /no animal called "piggies"/i);
    assert.equal(leave.left('piggies'), 0);
});

test('leave to hunt covers that many animals of the kind, each until it falls, for ten minutes', () => {
    let time = 0;
    const leave = createHuntLeave({ now: () => time });
    leave.give({ kind: 'cow', count: 2 }, 'Steve');
    assert.equal(leave.covers('cow', 11), true);
    assert.equal(leave.covers('sheep', 12), false);
    leave.took('cow', 11);
    leave.took('cow', 11);
    assert.equal(leave.left('cow'), 1, 'hit twice, one animal');
    leave.took('cow', 13);
    assert.equal(leave.left('cow'), 0);
    assert.equal(leave.covers('cow', 14), false, 'a third is not covered');
    assert.equal(leave.covers('cow', 13), true, 'the second still is, until it falls');
    time += 11 * 60 * 1000;
    assert.equal(leave.covers('cow', 13), false, 'and nothing once the leave has lapsed');
    leave.give({ kind: 'cow', count: 1 }, 'Steve');
    time += 60 * 1000;
    leave.give({ kind: 'cow', count: 2 }, 'Alice');
    assert.equal(leave.left('cow'), 3, 'two players\' leave adds up');
});

test('leave to hunt frees a fenced-in animal, and nothing else', () => {
    const leave = createHuntLeave();
    const rule = ruleFor({ leave });
    const cow = mob('cow', { pen: true }), pet = mob('cow', { pen: true, nameTag: 'Bessie' }), calf = mob('cow', { pen: true, baby: true });
    leave.give({ kind: 'cow', count: 1 }, 'Steve');
    assert.equal(rule.refusal(cow), null);
    assert.equal(rule.refusal(pet)?.why, 'named');
    assert.equal(rule.refusal(calf)?.why, 'baby', 'with leave for the pen, a calf is still a calf');
    assert.equal(rule.refusal(mob('sheep', { pen: true }))?.why, 'penned');
    assert.equal(rule.refusal(player('Steve'))?.why, 'player');
    // Asking uses nothing up; a hit does.
    assert.equal(leave.left('cow'), 1);
    rule.struck(cow);
    assert.equal(leave.left('cow'), 0);
    assert.equal(rule.refusal(cow), null, 'the one being hunted is hit until it falls');
    assert.equal(rule.refusal(mob('cow', { pen: true }))?.why, 'penned', 'the next one is not covered');
    rule.struck(mob('zombie'));
    assert.equal(leave.left('cow'), 0, 'a mob that needed no leave uses none');
});

/** The attack guard alone on a bot, until the returned function is called. */
const guard = (bot, rule) => attach(bot, ctx => { guardAttacks(ctx, rule); return ctx.stop; });

/** A stand-in bot, spawned, with an attack and the combat plugin's, each noting what it was asked to hit. */
function fighterBot() {
    const bot = new EventEmitter();
    bot.entity = {};
    bot.hits = [];
    bot.chased = [];
    bot.attack = entity => { bot.hits.push(entity.id); };
    bot.pvp = { attack: async entity => { bot.chased.push(entity.id); } };
    return bot;
}

test('an attack on a spared mob is refused with words the model can act on, and others go through', async () => {
    const bot = fighterBot();
    const leave = createHuntLeave();
    const unguard = guard(bot, ruleFor({ leave }));
    const cow = mob('cow'), penned = mob('cow', { pen: true });
    bot.attack(cow);
    assert.deepEqual(bot.hits, [cow.id]);
    assert.throws(() => bot.attack(penned), error => error.code === 'good_neighbor' && error.reason === 'penned'
        && /Attacking the cow at 3, 64, -3 refused: it is fenced in, so it is someone's\. .*!allowHunt cow/.test(error.message));
    assert.throws(() => bot.attack(player('Steve')), /Attacking Steve refused: Steve is a player/);
    assert.throws(() => bot.pvp.attack(penned), error => error.code === 'good_neighbor', 'the combat plugin is never set on one');
    await bot.pvp.attack(cow);
    assert.deepEqual(bot.chased, [cow.id]);
    assert.deepEqual(bot.hits, [cow.id]);
    // With leave, the hit goes through and uses the leave up.
    leave.give({ kind: 'cow', count: 1 }, 'Steve');
    bot.attack(penned);
    bot.attack(penned);
    assert.deepEqual(bot.hits, [cow.id, penned.id, penned.id]);
    assert.equal(leave.left('cow'), 0);
    unguard();
    bot.attack(mob('cow', { pen: true }));
    assert.equal(bot.hits.length, 4, 'and nothing is refused once the rule is taken off');
});

test('a bot guarded before it spawns has its attack guarded once it has', () => {
    const bot = new EventEmitter();
    const unguard = guard(bot, ruleFor());
    const hits = [];
    bot.dig = async () => {};
    bot.attack = entity => { hits.push(entity.id); };
    bot.pvp = { attack: async () => {} };
    bot.entity = {};
    bot.emit('spawn');
    assert.throws(() => bot.attack(player('Steve')), error => error.code === 'good_neighbor');
    assert.throws(() => bot.pvp.attack(player('Steve')), error => error.code === 'good_neighbor');
    assert.deepEqual(hits, []);
    unguard();
});

test('skills ask which mobs are spared through the library, and get no answer without the rule', () => {
    const bot = fighterBot();
    const penned = mob('cow', { pen: true });
    assert.equal(sparedBy(bot, penned), null, 'no rule installed: stock behavior');
    const rule = ruleFor();
    answer(bot, MOB_RULE, rule);
    assert.match(sparedBy(bot, penned), /^The cow at 3, 64, -3 is left alone: it is fenced in/);
    assert.equal(sparedBy(bot, mob('cow')), null);
    answer(bot, MOB_RULE, null);
    assert.equal(sparedBy(bot, penned), null);
});

test('a target the combat plugin is already on that turns out spared is dropped without a throw', () => {
    const bot = fighterBot();
    let stopped = 0;
    bot.pvp.forceStop = () => { stopped++; bot.pvp.target = undefined; };
    const cow = mob('cow');
    const unguard = guard(bot, ruleFor());
    bot.pvp.target = cow;
    bot.attack(cow);
    cow.pen = true; // it walked into a pen
    assert.doesNotThrow(() => bot.attack(cow), 'the plugin swings from the game tick, where nothing reads a refusal');
    assert.equal(stopped, 1);
    assert.deepEqual(bot.hits, [cow.id]);
    unguard();
});

/** An agent whose own handleMessage notes what reached it. */
function chatAgent() {
    const reached = [], said = [];
    const agent = { name: 'Bot', bot: new EventEmitter(), handleMessage: handling(async (source, message) => { reached.push([source, message]); return false; }), openChat: text => said.push(text) };
    return { agent, reached, said };
}

test('a player\'s leave to hunt in chat is taken and answered, and never reaches the model', async () => {
    const { agent, reached, said } = chatAgent();
    const leave = createHuntLeave();
    const listener = attach(agent, ctx => { takeHuntLeave(ctx, { leave, origin: source => (source === 'OtherBot' ? 'bot' : originOf(agent, source)), say: text => said.push(text) }); return ctx.stop; });
    assert.equal(await agent.handleMessage('Steve', '!allowHunt cow 2'), true);
    assert.equal(leave.left('cow'), 2);
    assert.deepEqual(reached, []);
    assert.deepEqual(said, ['Okay, Steve: I may hunt 2 fenced-in cows in the next 10 minutes. Named, tamed, tied and young ones I still leave alone.']);
    await agent.handleMessage('Steve', '!allowHunt sheep');
    assert.match(said.at(-1), /I may hunt 1 fenced-in sheep in/);
    await agent.handleMessage('Steve', '!allowHunt');
    assert.match(said.at(-1), /Which animal/);
    await agent.handleMessage('ADMIN', '!allowHunt cow');
    assert.match(said.at(-1), /^Okay: I may hunt 1 fenced-in cow in/, 'the MindServer page\'s user can give it as well');
    // The bot itself, the system and another bot can't give leave.
    for (const source of ['Bot', 'system', 'OtherBot']) await agent.handleMessage(source, '!allowHunt pig 5');
    assert.equal(leave.left('pig'), 0);
    assert.equal(reached.length, 3);
    await agent.handleMessage('Steve', 'go hunt a cow');
    assert.deepEqual(reached.at(-1), ['Steve', 'go hunt a cow'], 'anything else goes on as before');
    listener();
    await agent.handleMessage('Steve', '!allowHunt pig');
    assert.equal(leave.left('pig'), 0);
});

test('the model has no command to give leave to hunt with', () => {
    assert.equal(getCommand('!allowHunt'), undefined);
});

/** A bot on a grass field with a fenced pen from (0, 0) to (6, 6), as the installer reads the world with fair play off. */
function farmBot() {
    const world = fixtureWorld({ min: [-20, -4, -20], max: [20, 16, 20] });
    world.fill('grass_block', [-20, 0, -20], [20, 0, 20]);
    for (let i = 0; i <= 6; i++) for (const [x, z] of [[i, 0], [i, 6], [0, i], [6, i]]) world.set('oak_fence', x, 1, z);
    const bot = stubBot(world, { position: [10, 1, 10] });
    bot.dig = async () => {};
    bot.hits = [];
    bot.attack = entity => { bot.hits.push(entity.id); };
    bot.pvp = { attack: async () => {} };
    return bot;
}
const animal = (name, x, z, more = {}) => ({ id: nextId++, name, type: 'animal', position: { x, y: 1, z }, metadata: {}, ...more });

test('installed, the bot is refused a fenced-in animal, a calf, a named mob and a player, and takes a wild one', async () => {
    const bot = farmBot();
    const said = [];
    const agent = { bot, name: 'Bot', handleMessage: handling(async () => false), openChat: text => said.push(text) };
    assert.ok(getCommand('!attackPlayer', agent));
    const on = installGoodNeighbor(agent, { config: { fair_play: 'off', good_neighbor: { protect_builds: false } } });
    try {
        assert.equal(getCommand('!attackPlayer', agent), undefined, 'the model loses the command for attacking a player');
        const wild = animal('cow', 12.5, 12.5), penned = animal('cow', 3.5, 3.5);
        bot.attack(wild);
        assert.deepEqual(bot.hits, [wild.id]);
        assert.throws(() => bot.attack(penned), error => error.reason === 'penned');
        assert.throws(() => bot.attack(animal('cow', 12.5, 12.5, { metadata: { 16: true } })), error => error.reason === 'baby');
        const named = animal('cow', 12.5, 12.5, { getCustomName: () => ({ toString: () => 'Bessie' }) });
        assert.throws(() => bot.attack(named), /it has a name tag \("Bessie"\)/);
        assert.throws(() => bot.attack({ id: nextId++, name: 'player', type: 'player', username: 'Steve', position: { x: 12, y: 1, z: 12 } }), error => error.reason === 'player');
        assert.match(sparedBy(bot, penned), /fenced in/, 'and the skills can ask');
        // The owner says yes, in their own words.
        await agent.handleMessage('Steve', '!allowHunt cow');
        bot.attack(penned);
        assert.deepEqual(bot.hits, [wild.id, penned.id]);
        assert.throws(() => bot.attack(animal('cow', 2.5, 2.5)), error => error.reason === 'penned', 'one cow was let, not the herd');
    } finally { on.stop(); }
    bot.attack(animal('cow', 3.5, 3.5));
    assert.equal(bot.hits.length, 3, 'stopped, nothing is refused');
    assert.equal(sparedBy(bot, animal('cow', 3.5, 3.5)), null);
    assert.ok(getCommand('!attackPlayer', agent), 'and the command is back');
});

test('installed, a fenced-in animal the bot went for still uses up the leave: being struck makes it no enemy', async () => {
    const bot = farmBot();
    const agent = { bot, name: 'Bot', handleMessage: handling(async () => false), openChat: () => {} };
    const on = installGoodNeighbor(agent, { config: { fair_play: 'off', good_neighbor: { protect_builds: false } } });
    try {
        await agent.handleMessage('Steve', '!allowHunt llama');
        // A llama leaves a player alone until it is struck: Mindcraft-CE counts one it went for as hostile.
        const first = animal('llama', 3.5, 3.5), second = animal('llama', 2.5, 2.5);
        // As Mindcraft-CE's attack skills do: the mob attacked on purpose is remembered as provoked.
        noteAggro(first, 60000);
        bot.attack(first);
        bot.attack(first);
        assert.deepEqual(bot.hits, [first.id, first.id]);
        noteAggro(second, 60000);
        assert.throws(() => bot.attack(second), error => error.reason === 'penned', 'the leave went on the first llama');
    } finally { on.stop(); }
});

test('installed, each half of the rule follows its own setting', () => {
    const steve = () => ({ id: nextId++, name: 'player', type: 'player', username: 'Steve', position: { x: 12, y: 1, z: 12 } });
    const pets = farmBot(), petsAgent = { bot: pets, name: 'Bot' };
    const onlyAnimals = installGoodNeighbor(petsAgent, { config: { fair_play: 'off', good_neighbor: { protect_builds: false, protect_players: false } } });
    pets.attack(steve());
    assert.throws(() => pets.attack(animal('cow', 3.5, 3.5)), error => error.reason === 'penned');
    assert.ok(getCommand('!attackPlayer', petsAgent), 'attacking a player stays a command');
    onlyAnimals.stop();

    const duel = farmBot();
    const onlyPlayers = installGoodNeighbor({ bot: duel, name: 'Bot' }, { config: { fair_play: 'off', good_neighbor: { protect_builds: false, protect_animals: false } } });
    duel.attack(animal('cow', 3.5, 3.5));
    assert.throws(() => duel.attack(steve()), error => error.reason === 'player');
    onlyPlayers.stop();
});
