// SPDX-License-Identifier: CC0-1.0
// Farming against a small hand-built world: what the field search is told under fair play (a crop's
// ripeness only when it is in view), the field commands and what they say, and the `farming` setting.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Vec3 from 'vec3';
import settings from '../../settings.js';
import { getCommand, getCommands, parseCommandMessage } from '../../src/agent/commands/index.js';
import { createPerception } from '../../src/agent/perception/perception.js';
import { fairQueries, registerFairPlay, unregisterFairPlay } from '../../src/agent/fairplay/fair_queries.js';
import { resolvePolicy } from '../../src/agent/fairplay/policy.js';
import { WORLD_QUERIES } from '../../src/agent/library/world_queries.js';
import { answer } from '../helpers/slots.js';
import { markField, nearestField, readOwner, readTending } from '../../src/agent/farming/commands.js';
import { findField } from '../../src/agent/farming/field.js';
import { ME, SHARED, createFieldBook } from '../../src/agent/farming/field_book.js';
import { installFarming } from '../../src/agent/farming/install.js';
import { blockReader, fieldMovements, holdJump, noJumping, ownerText } from '../../src/agent/farming/tend.js';
import { attach } from '../helpers/attach.js';
import { climbOut, fieldWaterAt } from '../../src/agent/farming/water_exit.js';
import { fixtureWorld, stubBot, NO_BUDGETS } from '../helpers/fixture_world.js';
import { withModes } from '../helpers/modes.js';

const STRICT = resolvePolicy({ fair_play: 'strict' });

// Flat grass at y 0. A field of farmland from x 2 to 6, z -2 to 2, with water in the middle; ripe wheat
// on the near half, young wheat on the far half. A wall of stone stands at x 8 (three high), and farmland
// with ripe carrots lies behind it, which the bot at the origin cannot see.
function farm() {
    const w = fixtureWorld({ min: [-16, -4, -16], max: [16, 8, 16] });
    w.fill('dirt', [-16, -3, -16], [16, -1, 16]);
    w.fill('grass_block', [-16, 0, -16], [16, 0, 16]);
    w.fill('farmland', [2, 0, -2], [6, 0, 2]);
    w.set('water', 4, 0, 0);
    for (let x = 2; x <= 6; x++) {
        for (let z = -2; z <= 2; z++) {
            if (x === 4 && z === 0) continue;
            w.set('wheat', x, 1, z, { age: x <= 3 ? 7 : 2 });
        }
    }
    w.fill('stone', [8, 1, -4], [8, 3, 4]);
    w.fill('farmland', [9, 0, -2], [10, 0, 2]);
    for (let z = -2; z <= 2; z++) w.set('carrots', 9, 1, z, { age: 7 });
    return w;
}

function fair(w, options = {}) {
    const bot = stubBot(w, { position: [0.5, 1, 0.5], yaw: -Math.PI / 2, pitch: -0.4, ...options });
    const perception = createPerception({ bot, rules: STRICT, getStateId: w.getStateId, ...NO_BUDGETS });
    registerFairPlay(bot, { perception, policy: STRICT });
    answer(bot, WORLD_QUERIES, fairQueries);
    return { bot, done: () => unregisterFairPlay(bot) };
}

test('under fair play the field is what the bot sees, and a crop is ripe or not only when seen', () => {
    const w = farm();
    const { bot, done } = fair(w);
    try {
        const read = blockReader(bot);
        assert.deepEqual({ name: read(2, 1, 0).name, ripe: read(2, 1, 0).ripe }, { name: 'wheat', ripe: true });
        assert.equal(read(5, 1, 0).ripe, false);
        assert.equal(read(9, 1, 0), null, 'the carrots behind the wall are unknown, not "not there"');
        const field = findField(read, { x: 2, y: 0, z: 0 });
        assert.equal(field.cells.length, 24);
        assert.ok(!field.cells.some(c => c.x >= 8), 'the farmland behind the wall is not part of what the bot knows');
        assert.equal(field.cells.filter(c => c.ripe === true).length, 10);
        assert.equal(nearestField(bot).cells.length, 24);
    } finally { done(); }
});

test('the field\'s walking rules forbid landing on its farmland and stepping into its water', () => {
    const w = farm();
    const { bot, done } = fair(w);
    try {
        bot.pathfinder = { bestHarvestTool: () => null };
        const field = findField(blockReader(bot), { x: 2, y: 0, z: 0 });
        const m = fieldMovements(bot, field);
        assert.equal(m.canDig, false);
        assert.equal(m.allowParkour, false);
        assert.deepEqual(m.scafoldingBlocks, []);
        assert.equal(m.exclusionStep({ position: { x: 3, y: 3, z: 0 } }), 100, 'a jump from the farmland');
        assert.equal(m.exclusionStep({ position: { x: 4, y: 0, z: 0 } }), 100, 'the water');
        assert.equal(m.exclusionStep({ position: { x: 3, y: 1, z: 0 } }), 0, 'walking among the wheat');
    } finally { done(); }
});

test('a bot in the field\'s water sinks, presses against the farmland, creeps up to the first kick, lets go, and steps out', async () => {
    // The game's part is played by hand here: where the bot is, how it moves, what it touches, tick by tick.
    const keys = {}, looks = [];
    const bot = new EventEmitter();
    bot.entity = { position: new Vec3(6.7, 0.5, 0.5), velocity: new Vec3(0, -0.05, 0), onGround: false, isInWater: true, isCollidedHorizontally: false };
    bot.setControlState = (key, on) => { keys[key] = on; };
    bot.look = yaw => { looks.push(yaw); return Promise.resolve(); };
    const cells = [];
    for (let x = 5; x <= 7; x++) for (let z = -1; z <= 1; z++) if (x !== 6 || z !== 0) cells.push({ x, y: 0, z });
    const field = { cells, between: [{ x: 6, y: 0, z: 0, name: 'water' }] };
    const tick = (change = {}) => { Object.assign(bot.entity, change); bot.emit('physicsTick'); };
    const at = (y, vy) => ({ position: new Vec3(bot.entity.position.x, y, 0.5), velocity: new Vec3(0, vy, 0) });

    const climbing = climbOut(bot, field);
    tick();
    assert.deepEqual(keys, {}, 'sinking, it presses nothing');
    tick({ ...at(0, 0), onGround: true });
    tick();
    assert.equal(keys.forward, true, 'on the bottom, it walks up to the rim');
    assert.ok(!keys.jump, 'without swimming up yet');
    assert.ok(Math.abs(looks.at(-1) + Math.PI / 2) < 1e-9, 'toward the farmland nearest it, to the east');
    tick({ isCollidedHorizontally: true });
    tick();
    assert.equal(keys.jump, true, 'pressed against the rim, it swims up');
    tick({ ...at(0.2, 0.04), onGround: false });
    assert.equal(keys.jump, true, 'all the way to just under where the kick can come');
    tick(at(0.26, 0.04));
    assert.equal(keys.jump, false, 'from there it creeps: no push while the feet still rise');
    assert.equal(keys.forward, true);
    tick(at(0.29, 0.005));
    assert.equal(keys.jump, true, 'and one more once they have nearly stopped');
    tick(at(0.36, 0.3));
    assert.deepEqual(keys, { forward: false, jump: false }, 'at the kick it lets go, so that no second kick follows');
    tick({ ...at(0.98, 0.1), isInWater: false, isCollidedHorizontally: false });
    assert.equal(keys.forward, true, 'over the rim, it steps on');
    assert.equal(keys.jump, false);
    bot.entity.position.x = 7.1;
    tick({ ...at(0.9375, 0), onGround: true });
    assert.equal(await climbing, true, 'and stands on the farmland');
    assert.deepEqual(keys, { forward: false, jump: false }, 'with the keys let go');
    assert.equal(bot.listenerCount('physicsTick'), 0);
});

test('a bot lifted out of the field\'s water without a kick of its own lets go of the keys in the air', async () => {
    // Bedrock's server lifts the swimmer: the bot is put over the rim, and its own speed never showed a kick.
    const keys = {};
    const bot = new EventEmitter();
    bot.entity = { position: new Vec3(6.7, 0, 0.5), velocity: new Vec3(0, 0, 0), onGround: true, isInWater: true, isCollidedHorizontally: true };
    bot.setControlState = (key, on) => { keys[key] = on; };
    bot.look = () => Promise.resolve();
    const field = { cells: [{ x: 7, y: 0, z: 0 }], between: [{ x: 6, y: 0, z: 0, name: 'water' }] };
    const tick = (change = {}) => { Object.assign(bot.entity, change); bot.emit('physicsTick'); };
    const at = (y, vy) => ({ position: new Vec3(bot.entity.position.x, y, 0.5), velocity: new Vec3(0, vy, 0) });

    const climbing = climbOut(bot, field);
    tick(); tick(); tick();
    tick({ ...at(0.35, 0.005), onGround: false });
    assert.deepEqual(keys, { forward: true, jump: true }, 'creeping up against the rim');
    tick({ ...at(1.28, 0.13), isInWater: false, isCollidedHorizontally: false });
    assert.deepEqual(keys, { forward: false, jump: false }, 'lifted out, it holds nothing: no jump for the landing');
    tick(at(1.41, 0.05));
    assert.deepEqual(keys, { forward: true, jump: false }, 'over the rim, it steps on');
    bot.entity.position.x = 7.1;
    tick({ ...at(0.9375, 0), onGround: true });
    assert.equal(await climbing, true);
});

test('a bot that isn\'t in the field\'s water has nothing to climb out of', async () => {
    const bot = new EventEmitter();
    bot.entity = { position: new Vec3(7.5, 0.9375, 0.5), velocity: new Vec3(0, 0, 0), onGround: true, isInWater: false };
    bot.setControlState = () => { throw new Error('no key is pressed'); };
    const field = { cells: [{ x: 7, y: 0, z: 0 }], between: [{ x: 6, y: 0, z: 0, name: 'water' }] };
    assert.equal(fieldWaterAt(bot, field), null);
    assert.equal(await climbOut(bot, field), true);
});

test('owners and permissions are read as the model gives them, without guessing who "me" is', () => {
    assert.deepEqual(readOwner('Andy', { name: 'Andy' }), { owner: ME });
    assert.deepEqual(readOwner('"shared"', { name: 'Andy' }), { owner: SHARED });
    assert.deepEqual(readOwner('alice', { players: ['Alice'] }), { owner: 'Alice' }, 'spelled as the player list has it');
    assert.deepEqual(readOwner('unknown'), { owner: null });
    assert.match(readOwner('mine', { name: 'Andy' }).error, /could be you or the player/);
    assert.deepEqual(readTending('always'), { tending: 'always' });
    assert.deepEqual(readTending('when asked'), { tending: 'asked' });
    assert.deepEqual(readTending('same'), { same: true });
    assert.match(readTending('never').error, /"always" or "asked"/);
    assert.equal(ownerText(null, 'Andy'), 'nobody has said whose it is');
    assert.equal(ownerText('andy', 'Andy'), 'it is yours');
    assert.equal(ownerText('Alice', 'Andy'), 'it is Alice\'s');
});

test('!markField says whose the field in view is, and the book keeps it for every cell of it', () => {
    const w = farm();
    const { bot, done } = fair(w);
    try {
        const book = createFieldBook({ scope: 's' });
        const said = markField(bot, 'Alice', 'always', { book, name: 'Andy', players: ['Alice'] });
        assert.equal(said.status, 'ok');
        assert.equal(said.text, 'The field of 24 farmland at 2, 0, -2: it is Alice\'s; you may tend it whenever you like.');
        const field = nearestField(bot);
        assert.deepEqual(book.whose(field.cells), { owner: 'Alice', tending: 'always', known: 24, mixed: false });
        assert.match(markField(bot, 'Zed', 'same', { book, name: 'Andy', players: ['Alice'] }).text, /Zed's; you tend it only when a player asks\. \(Zed is not a player you have met/);
        assert.equal(markField(bot, 'same', 'same', { book }).status, 'failed');
        assert.equal(markField(bot, 'unknown', 'always', { book }).status, 'failed', 'no owner, no permission');
    } finally { done(); }
    const empty = fixtureWorld({ min: [-4, -4, -4], max: [4, 4, 4] });
    empty.fill('stone', [-4, -2, -4], [4, 0, 4]);
    const lone = fair(empty);
    try {
        assert.match(markField(lone.bot, 'Alice', 'same', { book: createFieldBook({ scope: 's' }) }).text, /no farmland within 32 blocks/);
    } finally { lone.done(); }
});

test('the setting adds the field commands, and MindServer knows it with the same default', () => {
    const spec = JSON.parse(readFileSync('src/mindcraft/public/settings_spec.json', 'utf8'));
    assert.equal(spec.farming.default, settings.farming);
    assert.equal(settings.farming, true);

    const bot = stubBot(farm());
    const agent = withModes({ name: 'Andy', bot, handleMessage: async () => {} });
    assert.equal(installFarming(agent, { config: { farming: false } }), null);
    assert.equal(installFarming(agent, { config: {} }), null, 'a config that leaves the key out gets nothing new');
    const bookDir = mkdtempSync(path.join(tmpdir(), 'farming-install-'));
    const installed = installFarming(agent, { config: { farming: true, world_id: 'test' }, bookDir });
    assert.deepEqual(installed.commands, ['!tendField', '!sowField', '!compost', '!boneMealField', '!markField']);
    for (const name of installed.commands) assert.ok(getCommands(agent).includes(getCommand(name, agent)), name);
    assert.deepEqual(parseCommandMessage('!tendField("wheat_seeds")', agent), { commandName: '!tendField', args: ['wheat_seeds'] });
    assert.deepEqual(parseCommandMessage('!markField("Alice", "always")', agent), { commandName: '!markField', args: ['Alice', 'always'] });
    // What the bot is told is kept between runs, in its world's own book.
    const book = installed.book();
    book.mark([{ x: 2, y: 0, z: 0 }], { owner: 'Alice' });
    installed.save();
    installed.stop();
    const again = installFarming({ name: 'Andy', bot, handleMessage: async () => {} }, { config: { farming: true, world_id: 'test' }, bookDir });
    assert.equal(again.book().whose([{ x: 2, y: 0, z: 0 }]).owner, 'Alice');
});

test('a walk among the crops holds jump off: a press of it goes on as a release, until every such walk is done', () => {
    const keys = {};
    const bot = { setControlState: (key, on) => { keys[key] = on; } };
    attach(bot, holdJump);
    bot.setControlState('jump', true);
    assert.equal(keys.jump, true, 'nothing holds it yet');
    const first = noJumping(bot);
    assert.equal(keys.jump, false, 'let go as the hold begins');
    bot.setControlState('jump', true);
    bot.setControlState('forward', true);
    assert.deepEqual(keys, { jump: false, forward: true }, 'only jump is held');
    const second = noJumping(bot);
    first();
    first();
    bot.setControlState('jump', true);
    assert.equal(keys.jump, false, 'the other walk still holds it, and ending one twice ends it once');
    second();
    bot.setControlState('jump', true);
    assert.equal(keys.jump, true);
});
