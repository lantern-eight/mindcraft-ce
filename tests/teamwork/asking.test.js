// SPDX-License-Identifier: CC0-1.0
// A helper with nothing to do asks its lead for work, ever more rarely, and wakes nobody with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAsking } from '../../src/agent/teamwork/asking.js';
import { calls, team } from '../helpers/team.js';

for (const method of ['log', 'warn']) console[method] = () => {};
const MINUTE = 60_000;

/** The minutes at which it asks, of `minutes` with nothing to do but what `busy` says. */
function asksIn(minutes, each = () => {}) {
    let clock = 0;
    const asking = createAsking({ now: () => clock }), at = [];
    for (let i = 0; i <= minutes * 12; i++) {
        clock = i * 5000;
        const free = each(asking, clock / MINUTE) !== 'busy';
        if (asking.due(free)) at.push(Math.round(clock / MINUTE));
    }
    return at;
}

test('it asks after three minutes, and then ever more rarely, up to once an hour', () => {
    assert.deepEqual(asksIn(60), [3, 9, 21, 45]);
    const day = asksIn(24 * 60);
    assert.ok(day.length <= 28, `${day.length} times in a day`);
    for (let i = 2; i < day.length; i++) assert.ok(day[i] - day[i - 1] >= day[i - 1] - day[i - 2], `${day}`);
    assert.equal(day.at(-1) - day.at(-2), 60);
});

test('work given to it starts that over, and work of its own doesn\'t', () => {
    assert.deepEqual(asksIn(60, (asking, minute) => { if (minute === 20) asking.given(); }), [3, 9, 23, 29, 41]);
    assert.deepEqual(asksIn(60, (_asking, minute) => (minute >= 10 && minute < 15 ? 'busy' : 'free')), [3, 9, 27, 51]);
    assert.deepEqual(asksIn(60, (asking, minute) => { if (minute === 20) asking.spokenTo(); }), [3, 9, 32, 56]);
});

test('what it asks is a note to its lead and wakes nobody', async t => {
    const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy' } });
    await pass(60 * 60);
    assert.deepEqual(Andy.noted(), Array(4).fill('Tess told you: "I have nothing to do."'));
    assert.deepEqual([Andy.asked(), Tess.asked(), Tess.said], [[], [], []]);
});

test('it doesn\'t ask with work under way or still to come, told to stop, or with its lead out of the game', async t => {
    for (const [what, until] of [
        ['a goal that waits', ({ Tess }) => { Tess.goals.addGoal('build a wall', 'With the others.', 2); Tess.goals.wait('build a wall', 'the morning'); }],
        ['a stop', ({ Tess }) => Tess.hears('stop')],
        ['its lead gone', ({ Andy }) => Andy.leave()],
        ['it lies in bed', ({ Tess }) => { Tess.bot.isSleeping = true; }],
        ['it is dead', ({ Tess }) => { Tess.bot.health = 0; }],
    ]) {
        const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy' } });
        await until({ Andy, Tess });
        await pass(3600);
        assert.deepEqual(Andy.noted().filter(note => note.includes('nothing to do')), [], what);
        t.mock.timers.reset();
    }
});

test('an answer that gives it nothing to do leaves the wait as it is', async t => {
    const { Andy, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy' } });
    await pass(10 * 60);
    assert.equal(Andy.noted().length, 2);
    await Andy.use('tell', { to: 'Tess', message: 'nothing just now', order: false });
    await pass(11 * 60);
    assert.equal(Andy.noted().length, 2);
    await pass(2 * 60);
    assert.equal(Andy.noted().length, 3);
});

test('with its order done it asks again after three minutes', async t => {
    const { Andy, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy', replies: { brain: [calls(['completeGoal', { name: 'get 3 wool' }])] } } });
    await pass(50 * 60);
    const before = Andy.noted().length;
    await Andy.use('tell', { to: 'Tess', message: 'get 3 wool', order: true });
    await pass(4 * 60);
    assert.deepEqual(Andy.noted().slice(before), ['Tess told you: "Done: get 3 wool"', 'Tess told you: "I have nothing to do."']);
});
