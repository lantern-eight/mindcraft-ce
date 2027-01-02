// SPDX-License-Identifier: CC0-1.0
// Goals with steps and notes, goals that wait for something and come back by themselves, and goals closed once
// the bot has what they ask for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { call, goalsAtWork } from '../helpers/goals_at_work.js';

test('a goal is given steps, which are ticked off, and notes, and reads back with them', async t => {
    const { goals, update } = goalsAtWork(t);
    goals.addGoal('armor', 'a set of diamond armor');
    await update({ name: 'armor', steps: ['find diamonds', 'mine 24', 'craft'] });
    const text = await update({ name: 'armor', done: ['find diamonds'], note: 'Lava at the bottom of the east cave.' });
    assert.match(text, /\[x\] find diamonds/);
    assert.match(text, /\[ \] mine 24/);
    assert.match(text, /Lava at the bottom/);
    await update({ name: 'armor', steps: ['find diamonds', 'mine 24', 'craft', 'enchant'] });
    assert.deepEqual(goals.getGoal('armor').check_list.map(step => step.completed), [true, false, false, false], 'a new plan keeps what is done');
    await assert.rejects(update({ name: 'armor', done: ['fly'] }), /no step "fly".*find diamonds/);
    await assert.rejects(update({ name: 'boat', note: 'x' }), /Unknown goal: boat\. Your open goals: "armor"/);
    await assert.rejects(update({ name: 'mine 24 diamonds', note: 'x' }), /It is a step of the goal "armor"/);
});

test('notes are kept to the latest few', async t => {
    const { goals, update } = goalsAtWork(t);
    goals.addGoal('armor');
    for (let i = 1; i <= 15; i++) await update({ name: 'armor', note: `note ${i}` });
    assert.deepEqual(goals.getGoal('armor').log.length, 10);
    assert.match(goals.listFormattedGoals(), /note 15/);
    assert.doesNotMatch(goals.listFormattedGoals(), /note 5\b/);
});

test('a goal that waits for a player is left alone until they join, then the Brain is told', async t => {
    const { bot, goals, asked, update, pass } = goalsAtWork(t);
    goals.addGoal('gift', 'Give Sam the sword');
    await update({ name: 'gift', wait_for: 'player Sam' });
    assert.equal(goals.active().length, 0);
    await pass(300);
    assert.equal(asked.length, 0, 'waiting costs no request');
    bot.players.sam = { username: 'Sam' };
    await pass(8);
    assert.equal(asked.length, 1);
    assert.match(asked[0], /gift/);
    assert.match(asked[0], /Sam/);
    assert.equal(goals.active().length, 1);
    assert.equal(goals.getGoal('gift').log[0].text, 'Waited for "player Sam": Sam is on the server.');
});

test('it can wait for something in the bag, for day or night, for some minutes, or to be asked', async t => {
    const { bot, goals, asked, update, pass } = goalsAtWork(t);
    goals.addGoal('bread');
    await update({ name: 'bread', wait_for: 'item wheat 3' });
    bot.bag = [{ name: 'wheat', count: 2 }];
    await pass(10);
    assert.equal(asked.length, 0);
    bot.bag = [{ name: 'wheat', count: 1 }, { name: 'wheat', count: 2 }];
    await pass(8);
    assert.equal(asked.length, 1);

    await update({ name: 'bread', wait_for: 'night' });
    await pass(10);
    assert.equal(asked.length, 1);
    bot.time.timeOfDay = 14000;
    await pass(8);
    assert.equal(asked.length, 2);
    await update({ name: 'bread', wait_for: 'day' });
    bot.time.timeOfDay = 23500;
    await pass(8);
    assert.equal(asked.length, 3);

    await update({ name: 'bread', wait_for: '5 minutes' });
    await pass(290);
    assert.equal(asked.length, 3);
    await pass(20);
    assert.equal(asked.length, 4);

    await assert.rejects(update({ name: 'bread', wait_for: 'the moon' }), /player <name>/);
});

/** A player says something, and the Brain answers with this. */
const answered = async ({ system, replies }, words, ...calls) => { replies.push(['', [...calls, call('wait')]]); await system.handleMessage('Sam', words); };

test('a goal a player puts off waits to be asked for, however long, and is the same goal when it is', async t => {
    const replies = [], play = { ...goalsAtWork(t, { replies }), replies };
    play.goals.addGoal('bread');
    await answered(play, 'not now, I will tell you when', call('updateGoal', { name: 'bread', wait_for: 'asked' }));
    const before = play.asked.length;
    await play.pass(8000);
    assert.equal(play.asked.length, before);
    await play.update({ name: 'bread', note: 'two loaves are enough' });
    await answered(play, 'now the bread please', call('addGoal', { name: 'bread' }));
    const [bread] = play.goals.active();
    assert.equal(bread.waiting_for, undefined);
    assert.match(bread.log.at(-1).text, /two loaves/, 'the same goal, taken up again');
});

test('a goal no player has to do with does not wait to be asked for: nobody would', async t => {
    const { goals, update } = goalsAtWork(t);
    goals.addGoal('diamonds');
    await assert.rejects(update({ name: 'diamonds', wait_for: 'asked' }), /nobody would ask.*"day"/is);
    assert.equal(goals.getGoal('diamonds').status, 'active');
});

test('a player\'s goal that the bot sets aside by itself until asked comes back after an hour', async t => {
    const replies = [], play = { ...goalsAtWork(t, { replies }), replies };
    await answered(play, 'get me diamonds', call('addGoal', { name: 'diamonds' }));
    await play.update({ name: 'diamonds', wait_for: 'asked' });
    const before = play.asked.length;
    await play.pass(3500);
    assert.equal(play.asked.length, before);
    await play.pass(120);
    assert.match(play.asked[before], /"diamonds" was waiting, and nobody asked for it within an hour/);
});

test('what never comes is given up on after an hour, and the Brain is told so', async t => {
    const { goals, asked, update, pass } = goalsAtWork(t);
    goals.addGoal('gift');
    await update({ name: 'gift', wait_for: 'player Sam' });
    await pass(3500);
    assert.equal(asked.length, 0);
    await pass(120);
    assert.match(asked[0], /did not/);
});

test('a goal whose items are in the bag is closed without being asked about, once no job is under way', async t => {
    const { bot, system, goals, asked, pass } = goalsAtWork(t);
    const told = [];
    system.events.on('goal', fact => told.push(fact.op));
    goals.addGoal('logs', '', 1, [], { item: 'oak_log', count: 3 });
    system.currentDirective = { id: '1', objective: 'Chop' };
    bot.bag = [{ name: 'oak_log', count: 3 }];
    await pass(10);
    assert.equal(goals.getGoal('logs').status, 'active', 'the job may still need them');
    system.setDirective(null);
    assert.equal(goals.getGoal('logs').status, 'completed');
    assert.ok(told.includes('complete'));
    await pass(400);
    assert.equal(asked.length, 0);
});

test('armor that is worn counts as had', t => {
    const { bot, goals } = goalsAtWork(t);
    goals.addGoal('helmet', '', 1, [], { item: 'iron_helmet', count: 1 });
    bot.inventory.slots[5] = { name: 'iron_helmet', count: 1 };
    assert.equal(goals.complete('helmet', bot).status, 'completed');
});

test('steps, notes and waiting are there again after a restart', async t => {
    const { goals, update } = goalsAtWork(t);
    goals.addGoal('gift');
    await update({ name: 'gift', steps: ['a'], done: ['a'], note: 'n', wait_for: 'player Sam' });
    const saved = JSON.parse(JSON.stringify(goals.toJSON()));
    goals.restore(saved);
    const goal = goals.getGoal('gift');
    assert.equal(goal.status, 'waiting');
    assert.equal(goal.waiting_for, 'player Sam');
    assert.deepEqual(goal.log.map(entry => entry.text), ['n']);
    assert.equal(goal.check_list[0].completed, true);
    goals.restore([{ name: 'odd', status: 'waiting', log: 'x' }, { name: 'old', status: 'active' }]);
    assert.deepEqual(goals.listGoals().map(each => [each.status, each.log]), [['active', []], ['active', []]]);
});

test('a goal set again under the name of a finished one is the one that is meant', async t => {
    const { goals, bot, update } = goalsAtWork(t);
    goals.addGoal('iron', 'the first time');
    goals.complete('iron', bot);
    goals.addGoal('iron', 'once more');
    const [first, second] = goals.listGoals();
    await update({ name: 'iron', steps: ['dig'], note: 'try the cave', wait_for: 'player Sam' });
    assert.deepEqual([first.status, second.status, second.check_list.length, second.log.length], ['completed', 'waiting', 1, 1]);
    assert.equal(goals.complete('iron', bot), second);
    assert.equal(goals.active().length + goals.waiting().length, 0);
    assert.equal(goals.getGoal('iron'), second, 'with none open, the latest');
    assert.equal(goals.getGoal(first.id), first);
});

test('old finished goals are not read out for ever', t => {
    const { goals, bot } = goalsAtWork(t);
    for (let i = 1; i <= 8; i++) { goals.addGoal(`goal${i}`); goals.complete(`goal${i}`, bot); }
    goals.addGoal('now');
    const text = goals.listFormattedGoals();
    assert.match(text, /now/);
    assert.match(text, /goal8/);
    assert.doesNotMatch(text, /goal1\b/);
});
