// SPDX-License-Identifier: CC0-1.0
// Death recovery on a bot: what it notes of a death, and what it answers once the bot is back.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import { ask, kernelOf, run } from '../../src/agent/framework/index.js';
import { AFTER_DEATH } from '../../src/agent/agents/points.js';
import { installDeathRecovery } from '../../src/agent/death_recovery/install.js';
import { LOST_THINGS, RECENT_DEATHS, RESPAWN_BED } from '../../src/agent/death_recovery/points.js';
import { SITUATION } from '../../src/models/points.js';
import { answer } from '../helpers/slots.js';
import { WORLD_QUERIES } from '../../src/agent/library/points.js';
import { tempDir } from '../helpers/temp_dir.js';

const made = [];
afterEach(() => { for (const bot of made.splice(0)) kernelOf(bot)?.remove('death_recovery'); });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function standIn({ dir = tempDir('death-recovery-'), beds = [] } = {}) {
    const bot = new EventEmitter();
    const clock = { t: 50_000_000 };
    const slots = new Array(46).fill(null);
    Object.assign(bot, {
        username: 'Bob', health: 20, food: 20, isAlive: true,
        game: { dimension: 'overworld' }, time: { timeOfDay: 6000 }, worldIdentity: '42',
        registry: { entitiesByName: { zombie: { type: 'hostile' }, player: { type: 'player' } }, blocksByName: {} },
        entity: { position: new Vec3(0.5, 64, 0.5) },
        inventory: { slots, items: () => slots.filter(Boolean) },
    });
    const agent = { name: 'Bob', bot };
    made.push(bot);
    const carry = items => { slots.fill(null); Object.entries(items).forEach(([name, count], i) => { slots[9 + i] = { name, count }; }); };
    const module = installDeathRecovery(agent, { config: { death_recovery: true, world_id: 'test' }, dir, now: () => clock.t });
    answer(bot, WORLD_QUERIES, { findBlocks: () => beds, blockAt: (_bot, at) => ({ name: 'red_bed', position: at }) });
    bot.emit('spawn');
    const die = (message = 'Bob drowned', { emptiedFirst = false } = {}) => {
        if (emptiedFirst) carry({});
        bot.health = 0; bot.isAlive = false;
        bot.emit('death');
        bot.emit('messagestr', message, 'system', { translate: 'death.attack.mob' });
    };
    const back = (at = new Vec3(0.5, 64, 0.5), items = {}) => {
        carry(items);
        bot.health = 20; bot.isAlive = true;
        bot.entity.position = at;
        bot.emit('spawn');
    };
    return { bot, agent, module, clock, carry, die, back, dir, told: () => ask(bot, AFTER_DEATH)?.({ notes: [], times: 1, cut: null }) };
}

test('off by its setting, and quiet when nobody died', () => {
    assert.equal(installDeathRecovery({ name: 'Bob', bot: new EventEmitter() }, { config: {} }), null);
    const { told } = standIn();
    assert.equal(told(), null);
});

test('a death by day: what was lost, where, and that there is time to fetch it', async () => {
    const { bot, carry, die, back, told, clock } = standIn();
    carry({ iron_pickaxe: 1, dirt: 20 });
    bot.entity.position = new Vec3(40.5, 60, 0.5);
    await wait(300);
    die('Bob was slain by Zombie', { emptiedFirst: true });
    back();
    bot.health = 0.4;
    clock.t += 5000;
    const text = told();
    assert.match(text, /Health 1, food 20\./, 'something was waiting for it, and it lives');
    assert.match(text, /What you lost: 1 iron_pickaxe, 20 dirt\. It was dropped at 40, 60, 0 \(overworld\)/);
    assert.match(text, /so there is time\./);
    assert.match(text, /You have nothing on you/);
    assert.equal(told(), null, 'told once');

    // It dies again on the way.
    bot.entity.position = new Vec3(20.5, 64, 0.5);
    carry({ stick: 1 });
    die();
    back();
    assert.match(told(), /more\. You died there on your way back to what you had lost before\./);
});

test('a bot that went off elsewhere and dies there has not died on its way back', () => {
    const { bot, carry, die, back, told } = standIn();
    carry({ bread: 20 });
    bot.entity.position = new Vec3(20.5, 64, 0.5);
    die();
    back();
    assert.match(told(), /so there is time\./);
    bot.entity.position = new Vec3(-30.5, 64, 0.5);
    carry({ iron_axe: 1 });
    die();
    back();
    assert.match(told(), /What you lost: 1 iron_axe.*\n.*so there is time\./);
});

test('a bot that got back to its drops and dies later is not taken for one on its way', async () => {
    const { bot, carry, die, back, told, clock } = standIn();
    carry({ bread: 20 });
    bot.entity.position = new Vec3(40.5, 60, 0.5);
    die();
    back();
    assert.match(told(), /so there is time\./);
    bot.entity.position = new Vec3(38.5, 60, 0.5);
    await wait(1100);
    clock.t += 60_000;
    bot.entity.position = new Vec3(90.5, 60, 0.5);
    carry({ bread: 20 });
    die();
    back();
    assert.match(told(), /so there is time\./);
});

test('on the other side of a portal it is not at its things, nor does it die on the way to them', async () => {
    const { bot, carry, die, back, told } = standIn();
    const facts = () => run(bot, SITUATION, () => [], 'task');
    const goes = (dimension, x) => { bot.game.dimension = dimension; bot.entity.position = new Vec3(x, 64, 0.5); };
    carry({ iron_pickaxe: 1 });
    goes('overworld', 40.5);
    die();
    back();
    told();
    goes('the_nether', 40.5);
    await wait(1100);
    assert.deepEqual(facts(), []);
    goes('overworld', 10.5);
    assert.match(facts()[0], /^The things you lost lie 30 blocks east/);
    goes('the_nether', 20.5);
    carry({ iron_axe: 1 });
    die();
    back(new Vec3(20.5, 64, 0.5));
    assert.match(told(), /so there is time\./);
});

test('each request says how far its things are and how long they lie there, until it is there', async () => {
    const { bot, carry, die, back, told, clock } = standIn();
    const facts = (role = 'task') => run(bot, SITUATION, () => [], role), things = () => ask(bot, LOST_THINGS)();
    carry({ iron_pickaxe: 1, white_bed: 1 });
    bot.entity.position = new Vec3(0.5, 64, -99.5);
    die();
    back();
    assert.deepEqual([facts(), things()], [[], null], 'not before it was told');
    told();
    clock.t += 20_000;
    bot.entity.position = new Vec3(0.5, 64, -51.5);
    await wait(1100);
    assert.deepEqual(facts(), ['The things you lost lie 48 blocks north, at 0, 64, -100, your bed among them: about 30 s on foot, and they lie there for 4 min 40 s more.']);
    assert.deepEqual(facts('rp'), []);
    assert.equal(things().going, true);
    bot.entity.position = new Vec3(0.5, 64, -93.5);
    await wait(1100);
    assert.deepEqual(facts(), [], 'there');
    assert.equal(things().going, true, 'and picking them up');
});

test('of a pile not worth the way nothing more is said', () => {
    const { bot, carry, die, back, told } = standIn();
    carry({ dirt: 20 });
    bot.entity.position = new Vec3(40.5, 64, 0.5);
    die();
    back();
    assert.match(told(), /so there is time\. Nothing in it is hard to get again\./);
    assert.deepEqual(run(bot, SITUATION, () => [], 'task'), []);
    assert.equal(ask(bot, LOST_THINGS)(), null);
});

test('at night a mob\'s kill is not gone back to, and of a run of deaths the one that took something is told', () => {
    const { bot, carry, die, back, told } = standIn();
    bot.time.timeOfDay = 18000;
    carry({ iron_sword: 1 });
    bot.entity.position = new Vec3(40.5, 60, 0.5);
    die('Bob was slain by Zombie');
    back();
    die('Bob was slain by Zombie');
    back();
    const text = told();
    assert.match(text, /What you lost: 1 iron_sword/);
    assert.match(text, /more\. It is night, you died there to a mob \(zombie\), and you carry nothing to fight with\./);
    assert.match(text, /It is night for 4 min 33 s more/);
});

test('what killed another player whose name begins like the bot\'s killed only them', () => {
    const { bot, carry, die, back, told } = standIn();
    bot.time.timeOfDay = 18000;
    carry({ iron_sword: 1 });
    die('Bob drowned');
    bot.emit('messagestr', 'Bob2 was slain by Zombie', 'system', { translate: 'death.attack.mob' });
    back();
    assert.doesNotMatch(told(), /zombie/i);
});

test('a world that keeps the bag: nothing was dropped', () => {
    const { carry, die, back, told } = standIn();
    carry({ dirt: 20 });
    die();
    back(undefined, { dirt: 20 });
    assert.match(told(), /^Nothing was dropped/);
});

test('the bed it slept in is remembered over a restart, until a respawn misses it', async () => {
    const dir = tempDir('death-recovery-');
    const first = standIn({ dir, beds: [new Vec3(3, 64, 0)] });
    assert.equal(ask(first.bot, RESPAWN_BED)(), null);
    first.bot.emit('sleep');
    assert.deepEqual(ask(first.bot, RESPAWN_BED)(), { x: 3, y: 64, z: 0 });

    const { bot, die, back, told } = standIn({ dir });
    assert.deepEqual(ask(bot, RESPAWN_BED)(), { x: 3, y: 64, z: 0 }, 'read back');
    die();
    back(new Vec3(4.5, 64, 1.5));
    await wait(1100);
    assert.doesNotMatch(told(), /bed/, 'it came back beside it');
    die();
    back(new Vec3(100.5, 70, 1.5));
    await wait(1100);
    assert.match(told(), /You did not come back at your bed at 3, 64, 0, but at 100, 70, 1/);
    assert.equal(ask(bot, RESPAWN_BED)(), null);
});

test('the last deaths are there to ask for, with where, when and what killed it, whichever the server says first', () => {
    const { bot, die, back, clock } = standIn();
    assert.deepEqual(ask(bot, RECENT_DEATHS)(), []);
    bot.entity.position = new Vec3(40.5, 60, 0.5);
    die('Bob was slain by Zombie');
    const at = clock.t;
    back();
    clock.t += 60_000;
    bot.emit('messagestr', 'Bob was slain by Zombie', 'system', { translate: 'death.attack.mob' });
    bot.emit('death');
    back();
    clock.t += 60_000;
    die('Bob drowned');
    assert.deepEqual(ask(bot, RECENT_DEATHS)(), [
        { at, spot: { x: 40.5, y: 60, z: 0.5 }, dimension: 'overworld', mob: 'zombie' },
        { at: at + 60_000, spot: { x: 0.5, y: 64, z: 0.5 }, dimension: 'overworld', mob: 'zombie' },
        { at: at + 120_000, spot: { x: 0.5, y: 64, z: 0.5 }, dimension: 'overworld', mob: null },
    ]);
});
