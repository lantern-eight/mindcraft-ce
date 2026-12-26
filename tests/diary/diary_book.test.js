// SPDX-License-Identifier: CC0-1.0
// The diary itself: a day's facts gathered as they come, the entries made of them, and finding the ones that matter now.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { createDiary } from '../../src/agent/diary/book.js';
import { tempDir } from '../helpers/temp_dir.js';

const DAY = 86_400_000, MINUTE = 60_000;
function book(options = {}) {
    let now = Date.UTC(2026, 0, 5, 12);
    return { diary: createDiary({ world: 'world:1', now: () => now, ...options }), later: ms => { now += ms; } };
}
const goal = { text: 'You reached your goal: armor', weight: 3 }, job = { text: 'You finished: get wood', weight: 1 };

test('a day is written up once the next one dawns, when enough has happened in it', () => {
    const { diary } = book();
    diary.add(job, { gameDay: 7 });
    assert.equal(diary.isDue({ gameDay: 7 }), false);
    assert.equal(diary.isDue({ gameDay: 8 }), false, 'one small job makes no entry');
    diary.add(goal, { gameDay: 8 });
    assert.equal(diary.isDue({ gameDay: 8 }), true, 'and goes with the day after it');
});

test('a day of much talk and little else is worth an entry too, with those who talked in it', () => {
    const { diary } = book();
    for (let i = 0; i < 14; i++) diary.hear(i % 2 ? 'You' : 'Sam', `line ${i}`, { gameDay: 1 });
    assert.equal(diary.isDue({ gameDay: 2 }), false);
    diary.hear('Sam', 'one more');
    assert.equal(diary.isDue({ gameDay: 2 }), true);
    assert.deepEqual(diary.write({ text: 'Sam and I talked all day.' }).people, ['Sam']);
});

test('where the clock stands still, some time does for a day', () => {
    const { diary, later } = book();
    diary.add(goal, { gameDay: 0 });
    later(39 * MINUTE);
    assert.equal(diary.isDue({ gameDay: 0 }), false);
    later(2 * MINUTE);
    assert.equal(diary.isDue({ gameDay: 0 }), true);
});

test('the same fact again is counted, and a long day keeps what weighs most', () => {
    const { diary } = book();
    for (let i = 0; i < 3; i++) diary.add(job, { gameDay: 1 });
    assert.deepEqual(diary.today().map(fact => [fact.text, fact.times]), [['You finished: get wood', 3]]);
    diary.add(goal, { gameDay: 1 });
    for (let i = 0; i < 80; i++) diary.add({ text: `You finished: job ${i}`, weight: 1 }, { gameDay: 1 });
    assert.equal(diary.today().length, 40);
    assert.ok(diary.today().some(fact => fact.text === goal.text));
});

test('an entry closes the day, and keeps when, who and where', () => {
    const { diary } = book();
    diary.add({ ...job, people: ['Sam'] }, { gameDay: 1 });
    diary.add({ ...goal, place: { x: 120.4, y: 12, z: -40, dimension: 'overworld', name: 'Sam\'s mine' }, people: ['Sam'] }, { gameDay: 1 });
    diary.hear('Sam', 'nice armor');
    assert.deepEqual(diary.talk(), [{ speaker: 'Sam', text: 'nice armor' }]);
    const entry = diary.write({ text: 'Sam and I made armor.', salience: 4, idea: 'Build a stand for it.' });
    assert.deepEqual(entry.people, ['Sam']);
    assert.deepEqual(entry.place, { x: 120, y: 12, z: -40, dimension: 'overworld', name: 'Sam\'s mine' });
    assert.deepEqual([diary.today(), diary.talk()], [[], []]);
    assert.deepEqual(diary.ideas(), ['Build a stand for it.']);
});

test('what comes in while a day is being written up belongs to the next', () => {
    const { diary } = book();
    diary.add(goal, { gameDay: 1 });
    const day = diary.close();
    diary.add(job, { gameDay: 2 });
    diary.write({ text: 'I made armor.' }, day);
    assert.deepEqual(diary.today().map(fact => fact.text), [job.text]);
    const again = diary.close();
    diary.reopen(again);
    assert.equal(diary.today().length, 1, 'a day that could not be written up is kept');
});

test('entries are found by words, people and places, the weightiest first', () => {
    const { diary, later } = book();
    const write = (text, more = {}, facts = {}) => { diary.add({ ...goal, ...facts }, { gameDay: 1 }); diary.write({ text, ...more }); later(DAY); };
    write('Found a cave with diamonds.', { salience: 5 }, { place: { x: 10, y: 5, z: 10, dimension: 'overworld' } });
    write('Rosa taught me to fish.', { salience: 2 }, { people: ['Rosa'] });
    write('A quiet day in the cave.', { salience: 1 });
    const texts = query => diary.search(query).map(entry => entry.text);
    assert.deepEqual(texts('cave'), ['Found a cave with diamonds.', 'A quiet day in the cave.']);
    assert.deepEqual(texts('rosa'), ['Rosa taught me to fish.']);
    assert.deepEqual(texts('dragon'), []);
    assert.equal(texts('')[0], 'A quiet day in the cave.', 'nothing asked for: the latest first');
    assert.deepEqual(diary.reminders({ people: ['Rosa'] }).map(entry => entry.text), ['Rosa taught me to fish.']);
    assert.deepEqual(diary.reminders({ at: { x: 14, y: 6, z: 9 }, dimension: 'overworld' }).map(entry => entry.text), ['Found a cave with diamonds.']);
    assert.deepEqual(diary.reminders({ at: { x: 14, y: 6, z: 9 }, dimension: 'the_nether' }), []);
});

test('a full diary lets go of old days that weighed little', () => {
    const { diary } = book({ most: 20 });
    for (let i = 0; i < 40; i++) { diary.add(goal, { gameDay: i }); diary.write({ text: `Day ${i}.`, salience: i === 3 ? 5 : 2 }); }
    const kept = diary.search('', 100).map(entry => entry.text);
    assert.equal(kept.length, 20);
    assert.ok(kept.includes('Day 3.') && kept.includes('Day 39.'));
    assert.ok(!kept.includes('Day 4.'));
});

test('an idea is kept until it is taken up, and only a few at a time', () => {
    const { diary } = book();
    for (let i = 0; i < 8; i++) { diary.add(goal, { gameDay: i }); diary.write({ text: 'x', idea: `Idea ${i}` }); }
    assert.deepEqual(diary.ideas(), ['Idea 7', 'Idea 6', 'Idea 5', 'Idea 4', 'Idea 3']);
    diary.dropIdea('Idea 6');
    assert.equal(diary.ideas().includes('Idea 6'), false);
});

test('all of it is there after a restart, the day under way too, with a copy a person can read', () => {
    const dir = tempDir('diary-');
    const { diary } = book({ dir });
    diary.add({ ...goal, people: ['Sam'] }, { gameDay: 1 });
    diary.write({ text: 'Sam and I made armor.', idea: 'Build a stand.' });
    diary.add(job, { gameDay: 2 });
    diary.save();
    const again = book({ dir }).diary;
    assert.equal(again.search('armor')[0].text, 'Sam and I made armor.');
    assert.deepEqual(again.today().map(fact => fact.text), [job.text]);
    assert.deepEqual(again.ideas(), ['Build a stand.']);
    assert.match(readFileSync(path.join(dir, 'diary.md'), 'utf8'), /## 2026-01-05\n\nSam and I made armor\./);
});
