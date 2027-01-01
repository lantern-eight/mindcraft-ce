// SPDX-License-Identifier: CC0-1.0
// What the Brain reads of its goals as time goes by: a finished one only while it still says how things are, an open one
// with its age, and one of the bot's own that nothing comes of as a question, once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Goals } from '../../src/agent/goals/goals.js';
import { goalsAtWork } from '../helpers/goals_at_work.js';

const MINUTE = 60, HOUR = 60 * MINUTE;

test('a finished goal is read out for a day of the game, and then no more', async t => {
    const { goals, pass } = goalsAtWork(t);
    goals.addGoal('wood tools');
    goals.addGoal('diamonds', 'Find three');
    goals.complete('wood tools');
    await pass(19 * MINUTE);
    assert.match(goals.listFormattedGoals(), /wood tools \(completed/);
    await pass(2 * MINUTE);
    assert.doesNotMatch(goals.listFormattedGoals(), /wood tools/);
    assert.match(goals.listFormattedGoals(), /diamonds \(active/);
    assert.equal(goals.listGoals().length, 2, 'it is kept for whoever wants to see them all');
});

test('a death ends what a finished goal says, and no open goal', async t => {
    const { bot, goals, update } = goalsAtWork(t);
    for (const name of ['wood tools', 'diamonds', 'gift']) goals.addGoal(name);
    goals.complete('wood tools');
    await update({ name: 'gift', wait_for: 'player Sam' });
    bot.emit('death');
    const text = goals.listFormattedGoals();
    assert.doesNotMatch(text, /wood tools/);
    assert.match(text, /diamonds \(active/);
    assert.match(text, /gift \(waiting for: player Sam/);
    goals.complete('diamonds');
    assert.match(goals.listFormattedGoals(), /diamonds \(completed/, 'what is done after it counts again');
});

test('an open goal says how old it is and how long nothing came of it, and its notes say how old they are', async t => {
    const { bot, goals, update, pass } = goalsAtWork(t);
    goals.addGoal('diamonds', 'Find three', 2, [], { item: 'diamond', count: 3 });
    assert.equal(goals.listFormattedGoal('diamonds'), 'diamonds (active, priority 2): Find three', 'a new one has nothing to say of it');
    await update({ name: 'diamonds', steps: ['dig down', 'mine'], note: 'Lava in the east cave.' });
    await pass(3 * HOUR);
    await update({ name: 'diamonds', done: ['dig down'] });
    await pass(6 * HOUR);
    assert.match(goals.listFormattedGoal('diamonds'), /^diamonds \(active, priority 2, set 9 hours ago, nothing new for 6 hours\): Find three\n/);
    assert.match(goals.listFormattedGoal('diamonds'), /- Lava in the east cave\. \(9 hours ago\)/);
    bot.bag = [{ name: 'diamond', count: 1 }];
    await pass(10);
    assert.match(goals.listFormattedGoal('diamonds'), /set 9 hours ago\)/, 'a diamond more is something new');
    await update({ name: 'diamonds', done: ['dig down'] });
    await pass(HOUR);
    await update({ name: 'diamonds', done: ['dig down'] });
    assert.match(goals.listFormattedGoal('diamonds'), /nothing new for an hour/, 'a step ticked twice is nothing new');
});

test('goals saved before they had a time still load, and say only what is known of them', () => {
    const goals = new Goals();
    goals.restore([{ name: 'old one', status: 'completed' }, { name: 'diamonds', goal_description: 'Find three', log: [{ at: Date.now() - 3 * 3600000, text: 'None at y 40.' }, { text: 'Without a time.' }] }, { name: 'iron', goal_description: 'Ten' }]);
    assert.equal(goals.listFormattedGoals(), 'diamonds (active, priority 1, nothing new for 3 hours): Find three\n- None at y 40. (3 hours ago)\n- Without a time.\niron (active, priority 1): Ten');
    const again = new Goals();
    goals.addGoal('fish');
    again.restore(JSON.parse(JSON.stringify(goals)));
    assert.equal(again.getGoal('fish').set_at, goals.getGoal('fish').set_at);
});

test('a goal of the bot\'s own that nothing comes of is asked about once, and again only after as long', async t => {
    const { bot, goals, asked, update, pass } = goalsAtWork(t, { job: true });
    const about = () => asked.filter(text => /nothing new/i.test(text.split('\nGoals:')[0])).length;
    goals.addGoal('diamonds', 'Find three', 1, [], { item: 'diamond', count: 3 });
    await pass(59 * MINUTE);
    assert.equal(about(), 0);
    await pass(2 * MINUTE);
    assert.equal(about(), 1);
    assert.match(asked.at(-1), /"diamonds"[^]*removeGoal/);
    await pass(57 * MINUTE);
    assert.equal(about(), 1, 'once');
    await pass(4 * MINUTE);
    assert.equal(about(), 2);
    // Anything that comes of it starts the time anew.
    await pass(50 * MINUTE);
    await update({ name: 'diamonds', note: 'None at y 40.' });
    await pass(50 * MINUTE);
    bot.bag = [{ name: 'diamond', count: 1 }];
    await pass(50 * MINUTE);
    assert.equal(about(), 2);
});

test('a goal a player asked for, one that waits and a part of a shared project are not asked about', async t => {
    const { goals, asked, update, pass } = goalsAtWork(t, { job: true });
    goals.addGoal('castle').asker = 'Sam';
    goals.addGoal('wool').part = 'crew/2';
    goals.addGoal('gift');
    await update({ name: 'gift', wait_for: 'asked' });
    await pass(5 * HOUR);
    assert.equal(asked.filter(text => /gift|castle|wool/.test(text.split('\nGoals:')[0])).length, 0);
});

test('what a player stopped is not asked about, and the time it stands still does not count', async t => {
    const { system, goals, asked, pass } = goalsAtWork(t);
    goals.addGoal('diamonds');
    await pass(10);
    system.hold();
    await pass(3 * HOUR);
    assert.equal(asked.length, 0);
});
