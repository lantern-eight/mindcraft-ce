// SPDX-License-Identifier: CC0-1.0
// The hand's record (src/agent/hand.js) is kept where the hand is used: the bands and the watch of the body's
// pipelines over the item methods (src/agent/body/points.js), stood in by Mindcraft-CE's tick reflexes. A use
// refused outside the hand's band is never noted; a let-go is noted however it ends; a meal holds the hand to its
// end; and a meal passed up holds nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import { Refusal } from '../../src/agent/framework/index.js';
import { ACTIVATE_ITEM, DEACTIVATE_ITEM, EAT } from '../../src/agent/body/points.js';
import { itemInUse, takeHand } from '../../src/agent/hand.js';
import { startTickPhase } from '../../src/utils/tick.js';
import { attach } from '../helpers/attach.js';
import { installReflexes } from '../helpers/tick_reflexes.js';

function handBot() {
    const bot = new EventEmitter();
    const me = { id: 0, name: 'player', type: 'player', position: new Vec3(0, 64, 0), height: 1.8, yaw: 0, pitch: 0, onGround: true, velocity: new Vec3(0, 0, 0) };
    let finish = null;
    Object.assign(bot, {
        username: 'Bot', health: 20, entity: me, entities: { 0: me }, game: { gameMode: 'survival' },
        inventory: { slots: { 45: null }, items: () => [] },
        sent: [], usingHeldItem: false,
        setControlState() {}, getControlState: () => false, look: () => Promise.resolve(), lookAt: () => Promise.resolve(),
        blockAt: () => ({ name: 'air', boundingBox: 'empty' }),
        activateItem(offHand) { this.sent.push(['activate', !!offHand]); },
        deactivateItem() { this.sent.push(['deactivate']); },
        consume() { this.sent.push(['consume']); return new Promise(resolve => { finish = resolve; }); },
        autoEat: { eat: () => { bot.sent.push(['eat']); return new Promise(resolve => { finish = resolve; }); } },
    });
    startTickPhase(bot, 'early');
    startTickPhase(bot, 'late');
    const agent = installReflexes(bot);
    return { bot, agent, finish: () => finish?.(true) };
}

test('a use of the hand refused outside its band is never noted; one that goes out is', () => {
    const { bot } = handBot();
    attach(bot, ctx => ctx.intercept(ACTIVATE_ITEM, 'protect', (next, offHand) => {
        if (!offHand) throw new Refusal('not that', { code: 'test' });
        return next(offHand);
    }));
    assert.throws(() => bot.activateItem(false), error => error.code === 'test');
    assert.equal(itemInUse(bot), null, 'the refused use is not in the hand');
    assert.deepEqual(bot.sent, []);
    bot.activateItem(true);
    assert.equal(itemInUse(bot), 'shield', 'the off hand in use: a shield');
    assert.deepEqual(bot.sent, [['activate', true]]);
});

test('a bow drawn with the shield up lowers the shield first, through the let-go\'s own pipeline', () => {
    const { bot } = handBot();
    const let_go = [];
    attach(bot, ctx => ctx.observe(DEACTIVATE_ITEM, ({ outcome }) => let_go.push(outcome)));
    bot.activateItem(true);
    bot.activateItem(false);
    assert.deepEqual(bot.sent, [['activate', true], ['deactivate'], ['activate', false]]);
    assert.deepEqual(let_go, ['done'], 'the shield coming down is a let-go like any other');
    assert.equal(itemInUse(bot), 'use', 'the main hand in use now');
});

test('an item let go of is out of the hand however the let-go ended, refused included', () => {
    const { bot } = handBot();
    attach(bot, ctx => ctx.intercept(DEACTIVATE_ITEM, 'protect', () => { throw new Refusal('held', { code: 'test' }); }));
    bot.activateItem(true);
    assert.equal(itemInUse(bot), 'shield');
    assert.throws(() => bot.deactivateItem(), error => error.code === 'test');
    assert.equal(itemInUse(bot), null);
});

test('consume lowers a raised shield, and holds the hand to the end of the meal', async () => {
    const { bot, finish } = handBot();
    bot.activateItem(true);
    const meal = bot.consume();
    assert.deepEqual(bot.sent, [['activate', true], ['deactivate'], ['consume']]);
    assert.equal(itemInUse(bot), 'eat');
    finish();
    assert.equal(await meal, true);
    assert.equal(itemInUse(bot), null);
});

test('a meal of the eating plugin holds the hand to its end; one passed up by `share` holds nothing', async () => {
    const { bot, finish } = handBot();
    let pass = true;
    attach(bot, ctx => ctx.intercept(EAT, 'share', (next, ...args) => (pass ? false : next(...args))));
    const shield = takeHand(bot, 'shield');
    assert.equal(await bot.autoEat.eat(), false);
    assert.equal(itemInUse(bot), 'shield', 'the meal passed up took nothing and let go of nothing');
    shield();
    pass = false;
    const meal = bot.autoEat.eat();
    assert.equal(itemInUse(bot), 'eat');
    finish();
    await meal;
    assert.equal(itemInUse(bot), null);
    assert.deepEqual(bot.sent, [['eat']]);
});

test('a meal waits for a fight, a hostile in reach and an attack to be over, but a starving bot eats', async () => {
    const { bot, agent, finish } = handBot();
    bot.food = 14;
    bot.in_combat = true;
    assert.equal(await bot.autoEat.eat(), false, 'no meal in a fight');
    bot.in_combat = false;
    bot.entities[1] = { id: 1, name: 'zombie', type: 'hostile', metadata: {}, position: new Vec3(1, 64, 0) };
    assert.equal(await bot.autoEat.eat(), false, 'no meal with a hostile in reach');
    delete bot.entities[1];
    agent.actions = { currentActionLabel: 'action:attack' };
    assert.equal(await bot.autoEat.eat(), false, 'no meal during an attack');
    assert.deepEqual(bot.sent, [], 'none was started');
    assert.equal(itemInUse(bot), null, 'and none held the hand');
    bot.food = 5;
    bot.in_combat = true;
    const meal = bot.autoEat.eat();
    assert.equal(itemInUse(bot), 'eat', 'a starving bot eats all the same');
    finish();
    assert.equal(await meal, true);
    bot.in_combat = false;
    agent.actions.currentActionLabel = '';
    bot.food = 14;
    const next = bot.autoEat.eat();
    finish();
    assert.equal(await next, true);
    assert.deepEqual(bot.sent, [['eat'], ['eat']]);
});
