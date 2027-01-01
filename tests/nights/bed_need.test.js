// SPDX-License-Identifier: CC0-1.0
// What a bot without a bed is told: what is missing, by color, and how pressing it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bedNeed, mostWool } from '../../src/agent/nights/bed_need.js';

const wool = (color, count) => ({ name: `${color}_wool`, count });
const tell = (items, more = {}) => bedNeed({ items, time: 1000, ...more });

test('wool is counted by color, over all its stacks', () => {
    assert.deepEqual(mostWool([wool('white', 1), wool('pink', 1), wool('white', 1)]), { name: 'white_wool', count: 2 });
    assert.equal(mostWool([{ name: 'dirt', count: 3 }]), null);
});

test('it says what is missing', () => {
    assert.match(tell([]), /It takes 3 wool of one color, and 3 planks\. A sheep drops one/);
    assert.match(tell([wool('white', 2), wool('pink', 2), { name: 'oak_log', count: 1 }]), /You have 2 white wool: 1 more of that color\. A sheep/);
    assert.match(tell([wool('white', 3)]), /You have the wool, and need 3 planks: craft the bed now/);
    assert.match(tell([wool('white', 3), { name: 'oak_planks', count: 3 }]), /You have the wool and the wood: craft the bed now/);
});

test('it presses as the day goes, and speaks for the others where there are some', () => {
    assert.match(tell([]), /^You have no bed\. Get one before you mine/);
    assert.match(tell([], { time: 7000 }), /^It is dark in about 5 min and you still have no bed\. Get one/);
    assert.doesNotMatch(tell([]), /everybody sleeps/);
    assert.match(tell([], { company: true }), /each of you needs a bed of their own/);
});

test('with a bed of its own too far off for a night, it says so in place of having none', () => {
    const text = tell([wool('white', 2)], { has: 'You have a bed 900 blocks north, at 0, 64, -900.' });
    assert.match(text, /^You have a bed 900 blocks north, at 0, 64, -900\. That is a long way to go for a night, and you carry none\. You have 2 white wool: 1 more/);
    assert.doesNotMatch(text, /no bed/);
});
