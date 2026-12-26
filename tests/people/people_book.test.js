// SPDX-License-Identifier: CC0-1.0
// Whom the bot knows, and what it makes of them: from what they did and for how long it has known them.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { createPeople } from '../../src/agent/people/book.js';
import { standingOf } from '../../src/agent/people/standing.js';
import { tempDir } from '../helpers/temp_dir.js';

const DAY = 86_400_000;
function book(options = {}) {
    let now = Date.UTC(2026, 0, 5, 12);
    const people = createPeople({ now: () => now, ...options });
    return { people, later: days => { now += days * DAY; }, standing: name => standingOf(people.get(name), now) };
}

test('someone is new at first, known after some days, and a friend after more', () => {
    const { people, later, standing } = book();
    people.met('Sam');
    assert.equal(standing('sam'), 'someone new to you', 'a name in any case');
    later(1); people.met('Sam'); people.met('Sam');
    assert.equal(standing('Sam'), 'someone you know');
    for (let i = 0; i < 9; i++) { later(1); people.met('Sam'); }
    assert.equal(standing('Sam'), 'a friend');
    assert.equal(people.get('Sam').days, 11, 'a day counts once');
});

test('gifts bring someone closer, but a pile of them in one day no more than one', () => {
    const { people, later, standing } = book();
    for (let i = 0; i < 30; i++) people.did('Sam', 'gift', { what: 'cobblestone' });
    assert.equal(standing('Sam'), 'someone you know');
    assert.deepEqual(people.get('Sam').deeds.map(({ kind, items }) => [kind, items]), [['gift', { cobblestone: 30 }]]);
    for (let i = 0; i < 4; i++) { later(1); people.did('Sam', 'gift', { what: 'bread', count: 3 }); }
    assert.equal(standing('Sam'), 'a friend');
});

test('hits put it off, and are forgiven in some days; being killed takes longer', () => {
    const { people, later, standing } = book();
    for (let i = 0; i < 6; i++) people.did('Rob', 'hit');
    assert.equal(standing('Rob'), 'someone you are wary of');
    people.did('Rob', 'killed');
    assert.equal(standing('Rob'), 'someone who treats you badly');
    later(7);
    assert.equal(standing('Rob'), 'someone you are wary of');
    later(40);
    assert.equal(standing('Rob'), 'someone you know');
});

test('how someone treats the bot counts once for each day, the last word on it', () => {
    const { people, standing } = book();
    people.treated('Sam', -2); people.treated('Sam', -2); people.treated('Sam', 2);
    assert.equal(people.get('Sam').deeds.length, 1);
    assert.equal(standing('Sam'), 'someone you know');
    people.treated('Sam', 99);
    assert.equal(people.get('Sam').deeds[0].value, 2);
});

test('it is told in a line: who they are to the bot, since when, what they did lately and what it noted', () => {
    const { people, later } = book();
    people.met('Sam');
    later(12);
    people.met('Sam');
    people.did('Sam', 'gift', { what: 'bread', count: 3 }); people.did('Sam', 'gift', { what: 'iron_pickaxe' });
    people.note('Sam', 'Is building a castle by the river.');
    assert.equal(people.about('Sam'), 'Sam: someone you know. You met 12 days ago. Gave you 3 bread and an iron pickaxe today. You noted: Is building a castle by the river.');
    later(1);
    assert.match(people.about('Sam'), /iron pickaxe yesterday/);
    later(30);
    assert.doesNotMatch(people.about('Sam'), /pickaxe/, 'what is long past is not told each time');
    assert.equal(people.about('Nobody'), null);
});

test('notes are kept to the latest, and none twice', () => {
    const { people } = book();
    for (let i = 1; i <= 20; i++) people.note('Sam', `Fact ${i}.`);
    people.note('Sam', 'fact 20');
    assert.equal(people.get('Sam').notes.length, 12);
    assert.match(people.about('Sam'), /fact 20\./i);
    assert.doesNotMatch(people.about('Sam'), /Fact 9\./);
});

test('of two notes that say the same the fuller one is kept, as the latest', () => {
    const { people } = book(), notes = () => people.get('Sam').notes.map(note => note.text);
    people.note('Sam', 'Building a castle by the river.');
    people.note('Sam', 'Is scared of the dark.');
    people.note('Sam', 'Building a castle by the river, with copper roofs.');
    assert.deepEqual(notes(), ['Is scared of the dark.', 'Building a castle by the river, with copper roofs.']);
    people.note('Sam', 'Likes cats.');
    people.note('Sam', 'Building a castle.');
    assert.deepEqual(notes(), ['Is scared of the dark.', 'Likes cats.', 'Building a castle by the river, with copper roofs.'], 'a shorter one says nothing new');
    people.note('Sam', 'Loves copper roofs on castles.');
    assert.equal(notes().length, 4, 'something more about the same is a fact of its own');
});

test('a note that denies another does not say the same', () => {
    const { people } = book(), notes = () => people.get('Sam').notes.map(note => note.text);
    people.note('Sam', 'Likes fishing with me at the lake.');
    people.note('Sam', 'No longer likes fishing with me at the lake.');
    assert.equal(notes().length, 2);
});

test('what someone did is told to whoever listens', () => {
    const { people } = book(), told = [];
    people.events.on('deed', deed => told.push(deed));
    people.did('Sam', 'gift', { what: 'bread', count: 3 });
    people.did('sam', 'hit');
    people.treated('Sam', 1);
    assert.deepEqual(told, [{ name: 'Sam', kind: 'gift', what: { what: 'bread', count: 3 } }, { name: 'Sam', kind: 'hit', what: {} }]);
});

test('it is all there again after a restart, and a damaged file starts an empty book', () => {
    const dir = tempDir('people-'), file = path.join(dir, 'people.json');
    const { people } = book({ file });
    people.met('Sam'); people.note('Sam', 'Likes copper.');
    assert.equal(people.save(), true);
    assert.equal(people.save(), false, 'nothing new to write');
    assert.match(book({ file }).people.about('Sam'), /Likes copper/);
    writeFileSync(file, '{ broken');
    assert.deepEqual(book({ file, warn() {} }).people.known(), []);
});
