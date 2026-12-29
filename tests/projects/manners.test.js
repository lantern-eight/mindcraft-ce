// SPDX-License-Identifier: CC0-1.0
// What bots leave unsaid about a part a person has.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withoutAsking } from '../../src/agent/projects/manners.js';

const logs = { id: 3, text: 'chop oak logs', item: 'oak_log', count: 16 }, cellar = { id: 4, text: 'dig the cellar', item: null };
const rest = (line, parts = [logs]) => withoutAsking(line, parts)?.rest ?? 'as it is';

test('a question or an offer about a person\'s part is cut off, and what came before it stays', () => {
    assert.equal(rest('Sam, the oak logs are at 2 of 16 so far. I can start chopping more now if you want. Just say the word.'), '');
    assert.equal(rest('Sam, the 9 white wool is with you now. Ben already sent the 24 cobblestone. That leaves the oak logs, 2 of 16 so far. I can go chop some if you want. Tell me where the trees are.'),
        'Sam, the 9 white wool is with you now. Ben already sent the 24 cobblestone.');
    assert.equal(rest('Sam, wool and cobblestone are covered. That leaves the oak logs, 2 of 16 so far. I can go chop trees too. Where are they?'), 'Sam, wool and cobblestone are covered.');
    assert.equal(rest('How is the wood coming along?'), '');
    assert.equal(rest('Sam, shall I dig the cellar for you?', [logs, cellar]), '');
});

test('anything else goes as it is', () => {
    for (const line of ['Done, Sam. I gave you 24 cobblestone. I kept a wooden pickaxe in case you need more stone. Ada has about 5 of the 9 wool, and you have the oak logs.',
        'Where do you want the wool, Sam?', 'I need oak planks for the door, do you have any?', 'Creeper behind you!']) assert.equal(rest(line), 'as it is', line);
    assert.equal(rest('Want me to dig for stone?', [cellar]), 'as it is');
    assert.equal(rest('How is the wood coming along?', []), 'as it is');
});
