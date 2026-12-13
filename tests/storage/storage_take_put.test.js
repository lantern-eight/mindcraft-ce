// SPDX-License-Identifier: CC0-1.0
// Which chests putting away and fetching may use, and why the others are left alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createChestBook } from '../../src/agent/storage/chest_book.js';
import { ANY, putInto, takeFrom, useOne } from '../../src/agent/storage/take_put.js';

const chest = x => ({ id: `${x},64,0`, x, y: 64, z: 0, also: null, name: 'chest' });

/** Chests of Alice's (0), Bob's (2), a shared one (4), the bot's own (6) and one nobody claimed (8). */
function room() {
    const chests = [0, 2, 4, 6, 8].map(chest);
    const book = createChestBook({ scope: 'test' });
    book.mark(chests[0], { owner: 'Alice' });
    book.mark(chests[1], { owner: 'Bob' });
    book.mark(chests[2], { owner: 'shared' });
    book.mark(chests[3], { owner: 'me' });
    return { chests, book };
}
const used = result => result.usable.map(({ chest: c, rank }) => `${c.x}:${rank}`);
const why = result => Object.fromEntries(result.left.map(({ chest: c, why: reason }) => [c.x, reason]));

test('taking, when a player asks: own and shared first, then the asker\'s, then other players\'; never an unknown chest', () => {
    const { chests, book } = room();
    const result = takeFrom(chests, book, { asked: true, by: 'alice' });
    assert.deepEqual(used(result), ['0:1', '2:3', '4:0', '6:0']);
    assert.deepEqual(why(result), { 8: 'unknown' });
});

test('taking on the bot\'s own idea: only its own and the shared chests', () => {
    const { chests, book } = room();
    const result = takeFrom(chests, book, { asked: false });
    assert.deepEqual(used(result), ['4:0', '6:0']);
    assert.deepEqual(why(result), { 0: 'not_asked', 2: 'not_asked', 8: 'unknown' });
});

test('taking when nobody can tell who asked: a player is never refused on a guess', () => {
    const { chests, book } = room();
    assert.deepEqual(used(takeFrom(chests, book, {})), ['0:3', '2:3', '4:0', '6:0']);
});

test('putting away by default fills the bot\'s own chests, then the shared ones, and nobody else\'s', () => {
    const { chests, book } = room();
    const result = putInto(chests, book, { whose: ANY, asked: true });
    assert.deepEqual(used(result), ['4:1', '6:0']);
    assert.deepEqual(why(result), { 0: 'other', 2: 'other', 8: 'unknown' });
});

test('putting into one player\'s chests needs a player to ask, and names only theirs', () => {
    const { chests, book } = room();
    assert.deepEqual(used(putInto(chests, book, { whose: 'ALICE', asked: true })), ['0:2']);
    const unasked = putInto(chests, book, { whose: 'Alice', asked: false });
    assert.deepEqual(unasked.usable, []);
    assert.equal(why(unasked)[0], 'not_asked');
});

test('putting into the shared chests alone, or the bot\'s own alone', () => {
    const { chests, book } = room();
    assert.deepEqual(used(putInto(chests, book, { whose: 'shared', asked: false })), ['4:1']);
    assert.deepEqual(used(putInto(chests, book, { whose: 'me', asked: false })), ['6:0']);
});

test('a loot chest is taken from freely, whoever is behind it, after the asker\'s own and before other players\'', () => {
    const { chests, book } = room();
    book.mark(chests[4], { owner: 'loot' });
    assert.deepEqual(used(takeFrom(chests, book, { asked: true, by: 'alice' })), ['0:1', '2:3', '4:0', '6:0', '8:2']);
    assert.deepEqual(used(takeFrom(chests, book, { asked: false })), ['4:0', '6:0', '8:2'], 'the bot on its own idea too');
    assert.deepEqual(used(takeFrom(chests, book, {})), ['0:3', '2:3', '4:0', '6:0', '8:2']);
});

test('a loot chest is never filled by putting away, whatever is asked for', () => {
    const { chests, book } = room();
    book.mark(chests[4], { owner: 'loot' });
    for (const whose of [ANY, 'loot', 'shared', 'me', 'Alice']) for (const asked of [true, false, null]) {
        const result = putInto(chests, book, { whose, asked });
        assert.ok(!result.usable.some(({ chest: c }) => c.x === 8), `${whose}, asked ${asked}`);
    }
    assert.equal(why(putInto(chests, book, { whose: ANY, asked: true }))[8], 'loot');
    assert.equal(why(putInto(chests, book, { whose: 'loot', asked: true }))[8], 'loot');
});

test('one chest a player names: allowed, with a note when it is another player\'s or nobody has said whose', () => {
    for (const asked of [true, null]) for (const way of ['take', 'put']) {
        assert.deepEqual(useOne('me', { asked }, way), { ok: true, note: null });
        assert.deepEqual(useOne('shared', { asked }, way), { ok: true, note: null });
        assert.deepEqual(useOne('loot', { asked }, way), { ok: true, note: null }, 'putting in too: the player named it');
        assert.deepEqual(useOne('Alice', { asked }, way), { ok: true, note: 'players' });
        assert.deepEqual(useOne(null, { asked }, way), { ok: true, note: 'unclaimed' }, 'the player named this chest');
    }
});

test('one chest on the bot\'s own idea: its own, shared, and loot to take from; never a player\'s or an unclaimed one', () => {
    for (const way of ['take', 'put']) {
        assert.deepEqual(useOne('me', { asked: false }, way), { ok: true, note: null });
        assert.deepEqual(useOne('shared', { asked: false }, way), { ok: true, note: null });
        assert.deepEqual(useOne('Alice', { asked: false }, way), { ok: false, why: 'not_asked' });
        assert.deepEqual(useOne(null, { asked: false }, way), { ok: false, why: 'unknown' });
    }
    assert.deepEqual(useOne('loot', { asked: false }, 'take'), { ok: true, note: null });
    assert.deepEqual(useOne('loot', { asked: false }, 'put'), { ok: false, why: 'loot' });
    assert.deepEqual(useOne('Alice'), { ok: true, note: 'players' }, 'with nothing said of who asked, a player is not refused on a guess');
});
