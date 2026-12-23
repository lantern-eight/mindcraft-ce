// SPDX-License-Identifier: CC0-1.0
// What travel asks before it plans a walk. With no module answering it must do nothing at all, so that travel
// without world memory is exactly what it was.
import test from 'node:test';
import assert from 'node:assert/strict';
import { followKnownWay, keepToWay } from '../../src/agent/library/travel_guide.js';
import { LONG_WALK, TRAVEL_GUIDE } from '../../src/agent/library/points.js';
import { answer } from '../helpers/slots.js';

test('travel does nothing first until a guide answers, and hands it the trip when one does', async () => {
    const calls = [];
    const bot = { name: 'bot' };
    await followKnownWay(bot, { x: 1 }, () => {});
    answer(bot, TRAVEL_GUIDE, async (b, goal) => { calls.push([b.name, goal.x]); });
    await followKnownWay(bot, { x: 1 }, () => {});
    assert.deepEqual(calls, [['bot', 1]]);
    await followKnownWay({ name: 'another' }, { x: 2 }, () => {});
    assert.deepEqual(calls, [['bot', 1]], 'the guide is that bot\'s alone');
});

test('an error from the guide reaches the caller, so an interrupted walk really stops', async () => {
    const bot = {};
    answer(bot, TRAVEL_GUIDE, async () => { throw new Error('Travel interrupted'); });
    await assert.rejects(followKnownWay(bot, {}, () => {}), /interrupted/);
});

test('what the guide found comes back, and a way blocked by someone\'s build makes the rest of the trip dig nothing', async () => {
    const bot = {};
    answer(bot, TRAVEL_GUIDE, async () => ({ followed: true, noDigging: true }));
    const way = await followKnownWay(bot, {}, () => {});
    assert.equal(way.noDigging, true);
    const careful = { canDig: true }, any = { canDig: true };
    keepToWay(way, careful, any);
    assert.deepEqual([careful.canDig, any.canDig], [false, false]);
    const open = { canDig: true };
    keepToWay({ followed: true, noDigging: false }, open);
    keepToWay(null, open);
    assert.equal(open.canDig, true, 'otherwise left as they are');
    answer(bot, TRAVEL_GUIDE, null);
    assert.equal(await followKnownWay(bot, {}, () => {}), null, 'no guide: nothing found');
});

test('a long walk that hands the trip back says so, with what the guide found', async () => {
    const bot = {};
    answer(bot, TRAVEL_GUIDE, async () => ({ followed: true }));
    answer(bot, LONG_WALK, async () => ({ handBack: 'Stopped the walk with 300 blocks to go: night has fallen.' }));
    const way = await followKnownWay(bot, {}, () => {});
    assert.equal(way.followed, true);
    assert.match(way.handBack, /night has fallen/);
    answer(bot, LONG_WALK, async () => null);
    assert.equal((await followKnownWay(bot, {}, () => {})).handBack, undefined, 'a walk that went on hands nothing back');
});
