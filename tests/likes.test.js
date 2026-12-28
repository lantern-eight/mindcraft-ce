// SPDX-License-Identifier: CC0-1.0
// What a profile's `likes` are read as, and which things to do they fit; and when two short texts are about the same.
import test from 'node:test';
import assert from 'node:assert/strict';
import { likedBy, readLikes } from '../src/utils/likes.js';
import { alike, sharedWords } from '../src/utils/telling_words.js';

test('likes are a list of texts, and none is none', () => {
    assert.deepEqual(readLikes(undefined), []);
    assert.deepEqual(readLikes([' Scouting ', 'cooking']), ['scouting', 'cooking']);
    for (const wrong of ['animals', [1], ['']]) assert.throws(() => readLikes(wrong), /list of texts/);
});

test('a like fits what is of its kind, or has its words in it', () => {
    assert.equal(likedBy(['animals'], 'gather wool white_wool'), 1);
    assert.equal(likedBy(['mine', 'building'], 'build the walls'), 1);
    assert.equal(likedBy(['cooking'], 'mine cobblestone'), 0);
    assert.equal(likedBy(['redstone doors', 'purple things'], 'put purple carpets down'), 1);
    assert.equal(likedBy([], 'anything'), 0);
});

test('texts about the same are told from texts that only share filler', () => {
    assert.ok(alike('Beds for everyone', 'make beds for all of us') >= 0.5);
    assert.ok(alike('build the walls', 'build the roof') < 0.6);
    assert.equal(sharedWords('the wood', '24 oak logs'), 1);
    assert.equal(alike('', ''), 1);
});
