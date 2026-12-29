// SPDX-License-Identifier: CC0-1.0
// The rules of the shared project list: one request makes one project, one bot has a part, what can be counted is
// counted, and a part nobody is at any more comes open again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBoard, LIMITS } from '../../src/mindcraft/projects/board.js';

function setup({ bots = ['Ada', 'Ben'], saved = null } = {}) {
    const clock = { at: 1_000_000, pass(ms) { this.at += ms; } };
    const board = createBoard({ now: () => clock.at, saved });
    for (const name of bots) board.present(name);
    return { board, clock };
}
const beds = { name: 'Beds for everyone', why: 'so we can sleep', asker: 'Sam', request: 'Can you two make beds for all of us?',
    parts: [{ what: 'gather wool', item: 'white_wool', count: 9 }, { what: 'chop wood for planks', item: 'oak_log', count: 5 }, { what: 'craft the beds' }] };
const partsOf = board => board.projects.flatMap(project => project.parts);
const kinds = events => events.map(({ kind, to, part }) => `${kind} ${to} ${part ? `#${part.id}` : ''}`.trim());

test('a request two bots heard makes one project: the second is told it is there', () => {
    const { board, clock } = setup();
    const first = board.add(beds, 'Ada');
    clock.pass(3000);
    const second = board.add({ ...beds, name: 'Sleeping places', parts: [{ what: 'get 9 wool' }] }, 'Ben');
    assert.equal(first.already, false);
    assert.deepEqual([second.already, second.project.id, board.projects.length], [true, first.project.id, 1]);
    assert.equal(partsOf(board).length, 3);
});

test('one bot may write several projects from one request, and a later request is a new one', () => {
    const { board, clock } = setup();
    board.add(beds, 'Ada');
    assert.equal(board.add({ ...beds, name: 'A wall round the base' }, 'Ada').already, false);
    clock.pass(LIMITS.sameRequest + 1);
    assert.equal(board.add({ ...beds, name: 'Carpets', request: beds.request }, 'Ben').already, false);
    assert.equal(board.add({ name: 'beds for all', parts: [{ what: 'x' }] }, 'Ben').already, true, 'the same name is the same project');
});

test('a part that is taken is refused to the next bot, which reads what is open', () => {
    const { board } = setup();
    board.add(beds, 'Ada');
    board.claim(1, 'Ada');
    assert.throws(() => board.claim(1, 'Ben'), /Ada has #1.*Open: #2/);
    assert.equal(board.claim(1, 'Ada').taken, false, 'its own again changes nothing');
    board.claim(2, 'Ben');
    assert.deepEqual(partsOf(board).map(part => part.who), ['Ada', 'Ben', null]);
});

test('the count is what the team carries and what the chests they told of hold, each chest once and as last seen', () => {
    const { board, clock } = setup({ bots: ['Ada', 'Ben', 'Cal'] });
    board.add(beds, 'Ada');
    board.claim(1, 'Ada'); board.claim(2, 'Ben');
    board.told('Ada', { bag: { white_wool: 2 }, chests: [{ key: 'chest', at: 10, items: { white_wool: 5 } }] });
    board.told('Ben', { bag: { white_wool: 1 }, chests: [{ key: 'chest', at: 20, items: { white_wool: 3 } }] });
    board.told('Cal', { bag: { white_wool: 4 } }); // Cal has no part in it
    board.sweep();
    assert.equal(board.find(1).part.had, 6);
    board.told('Ada', { bag: { white_wool: 5 }, chests: [] });
    clock.pass(1000);
    board.sweep();
    assert.deepEqual([board.projects[0].parts[0].state, board.projects[0].parts[0].had, board.projects[0].parts[0].who], ['done', 9, 'Ada']);
    board.told('Ada', { bag: {}, chests: [] });
    board.sweep();
    assert.equal(board.projects[0].parts[0].state, 'done', 'what is used afterwards takes nothing back');
});

test('what is there counts for one part alone, first for whoever carries it', () => {
    const { board } = setup();
    const stone = count => ({ what: `mine ${count} stone`, item: 'cobblestone', count });
    board.add({ name: 'Tower', parts: [stone(100), stone(100), { what: 'build it' }] }, 'Ada');
    board.claim(1, 'Ada'); board.claim(2, 'Ben');
    const had = () => partsOf(board).slice(0, 2).map(part => part.had), states = () => partsOf(board).slice(0, 2).map(part => part.state);
    const carry = (ada, ben, chest = 0) => { board.told('Ada', { bag: { cobblestone: ada }, chests: chest ? [{ key: 'chest', at: 1, items: { cobblestone: chest } }] : [] }); board.told('Ben', { bag: { cobblestone: ben } }); board.sweep(); };
    carry(30, 60);
    assert.deepEqual(had(), [30, 60]);
    carry(120, 60);
    assert.deepEqual([had(), states()], [[100, 80], ['done', 'taken']], 'what one has over helps the other');
    carry(20, 60, 100);
    assert.deepEqual(had()[1], 80, 'put in a chest, the finished part still has its own');
    board.told('Ada', { bag: { cobblestone: 0 }, chests: [{ key: 'chest', at: 2, items: { cobblestone: 0 } }] });
    board.sweep();
    carry(0, 90);
    assert.deepEqual(had()[1], 90, 'built with, it stands in nobody\'s way');
    carry(0, 100);
    assert.deepEqual(states(), ['done', 'done']);
});

test('two projects that need the same thing do not count it twice', () => {
    const { board } = setup();
    for (const [name, by] of [['House', 'Ada'], ['Boats', 'Ben']]) board.add({ name, parts: [{ what: `wood for ${name}`, item: 'oak_log', count: 10 }] }, by);
    board.claim(1, 'Ada'); board.claim(2, 'Ada');
    board.told('Ada', { bag: { oak_log: 12 } });
    board.sweep();
    assert.deepEqual([board.projects[0].closedAt !== null, board.find(2).part.had], [true, 2]);
    board.sweep();
    assert.equal(board.find(2).part.had, 2);
});

test('a bot can not call a counted part done while the count is short, unless it says where the items went', () => {
    const { board } = setup();
    board.add(beds, 'Ada');
    board.claim(1, 'Ada');
    assert.throws(() => board.done(1, 'Ada'), /0 of 9 counted/);
    assert.throws(() => board.done(1, 'Ben'), /Ada has #1/);
    assert.equal(board.done(1, 'Ada', { how: 'gave them to Sam' }).last, false);
    board.done(2, 'Sam', { trusted: true });
    assert.equal(board.done(3, 'Ben').last, true);
    assert.ok(board.projects[0].closedAt);
});

test('a part comes open again when its bot stays away, dies and does nothing more, or gets nowhere; the others read it once', () => {
    for (const [why, then, limit] of [['left', board => board.present('Ada', { inGame: false }), LIMITS.away], ['died', board => board.died('Ada'), LIMITS.dead], ['nowhere', () => {}, LIMITS.quiet]]) {
        const { board, clock } = setup();
        board.add(beds, 'Ada'); board.claim(3, 'Ada');
        then(board);
        clock.pass(limit - 1); board.sweep();
        assert.equal(board.find(3).part.state, 'taken', why);
        clock.pass(1); board.sweep(); board.sweep();
        assert.equal(board.find(3).part.state, 'open', why);
        assert.equal(board.changes.filter(({ text }) => /open again/.test(text) && text.includes(why)).length, 1, why);
    }
});

test('a bot that is back in time, takes its work up again or gets on keeps its part', () => {
    const { board, clock } = setup();
    board.add(beds, 'Ada'); board.claim(3, 'Ada');
    board.present('Ada', { inGame: false }); clock.pass(LIMITS.away - 1000); board.present('Ada'); clock.pass(LIMITS.away); board.sweep();
    board.died('Ada'); clock.pass(1000); board.working('Ada'); clock.pass(LIMITS.dead); board.sweep();
    board.moved(3, 'Ada'); clock.pass(LIMITS.quiet - 1); board.sweep();
    assert.equal(board.find(3).part.who, 'Ada');
});

test('time in which no bot is there, as when the server is away, counts against nobody', () => {
    const { board, clock } = setup();
    board.add(beds, 'Ada'); board.claim(3, 'Ada'); board.claim(1, 'Ben');
    for (const name of ['Ada', 'Ben']) board.present(name, { inGame: false });
    for (let n = 0; n < 50; n++) { clock.pass(60_000); assert.deepEqual(board.sweep(), []); }
    board.present('Ben'); board.sweep();
    assert.deepEqual([board.find(3).part.who, board.find(1).part.who], ['Ada', 'Ben']);
    clock.pass(LIMITS.away - 1); board.sweep();
    assert.equal(board.find(3).part.state, 'taken');
    clock.pass(1); board.sweep();
    assert.equal(board.find(3).part.state, 'open', 'the one that did not come back gives it up');
});

test('an open part is offered to one free bot at a time, once each, and not to who gave it up', () => {
    const { board, clock } = setup({ bots: ['Ada', 'Ben', 'Cal'] });
    board.add({ ...beds, parts: beds.parts.slice(2) }, 'Ada');
    for (const name of ['Ada', 'Ben', 'Cal']) board.told(name, { free: true });
    assert.deepEqual(kinds(board.sweep()), [], 'who heard the request is given a moment');
    clock.pass(LIMITS.settle);
    assert.deepEqual(kinds(board.sweep()), ['offer Ada #1']);
    assert.deepEqual(kinds(board.sweep()), []);
    clock.pass(LIMITS.offer);
    assert.deepEqual(kinds(board.sweep()), ['offer Ben #1']);
    board.claim(1, 'Ben');
    board.release(1, 'Ben', { stuck: true, why: 'no way over the river' });
    assert.equal(board.find(1).part.note, 'no way over the river');
    clock.pass(LIMITS.settle);
    assert.deepEqual(kinds(board.sweep()), ['offer Ada #1']);
    clock.pass(LIMITS.offer);
    assert.deepEqual(kinds(board.sweep()), ['offer Cal #1']);
    clock.pass(LIMITS.offer);
    assert.deepEqual(kinds(board.sweep()), []);
});

test('an offer goes to whoever likes it best, then to who has least; a helper only gets what a person asked for', () => {
    const { board, clock } = setup();
    board.present('Ben', { likes: ['animals'] });
    board.add({ name: 'Own idea', parts: beds.parts }, 'Ada');
    board.present('Ada', { helper: true });
    for (const name of ['Ada', 'Ben']) board.told(name, { free: true });
    clock.pass(LIMITS.settle);
    assert.deepEqual(kinds(board.sweep()), ['offer Ben #1']);
    const other = setup();
    other.board.present('Ben', { likes: ['animals'] });
    other.board.add(beds, 'Ada');
    for (const name of ['Ada', 'Ben']) other.board.told(name, { free: true });
    other.clock.pass(LIMITS.settle);
    assert.deepEqual(kinds(other.board.sweep()), ['offer Ben #1', 'offer Ada #2']);
});

test('a person\'s part is left alone and never runs out: one bot is to ask once', () => {
    const { board, clock } = setup();
    board.add(beds, 'Ada');
    board.claim(2, 'Ben');
    board.claim(2, 'Sam', { person: true });
    assert.throws(() => board.claim(2, 'Ben'), /Sam has #2/);
    for (const name of ['Ada', 'Ben']) board.told(name, { free: true });
    clock.pass(LIMITS.quiet);
    const events = board.sweep();
    assert.ok(kinds(events).includes('ask Ada #2'));
    board.unmade(events.find(({ kind }) => kind === 'ask'));
    assert.ok(kinds(board.sweep()).includes('ask Ada #2'), 'one that did not come across is made again');
    clock.pass(LIMITS.quiet * 5);
    assert.ok(!kinds(board.sweep()).some(line => line.startsWith('ask')));
    assert.equal(board.find(2).part.who, 'Sam');
});

test('the last counted part closes the project, and one bot is to tell the person', () => {
    const { board } = setup();
    board.add({ ...beds, parts: beds.parts.slice(0, 1) }, 'Ada');
    board.claim(1, 'Ben');
    board.told('Ben', { bag: { white_wool: 9 } });
    assert.deepEqual(kinds(board.sweep()), ['finished Ben #1']);
    assert.deepEqual(kinds(board.sweep()), []);
});

test('the page may edit, give, free and close what it likes', () => {
    const { board } = setup();
    board.add(beds, 'Ada');
    board.claim(1, 'Ada');
    board.claim(1, 'Ben', { given: true, force: true, by: 'the page' });
    assert.equal(board.find(1).part.who, 'Ben');
    board.edit({ part: 1, count: 12, place: 'the sheep pen' }, 'the page');
    assert.deepEqual([board.find(1).part.count, board.find(1).part.place, board.find(1).part.text], [12, 'the sheep pen', 'gather wool']);
    board.release(1, 'the page', { trusted: true, why: 'freed on the page' });
    board.drop({ part: 1 }, 'the page');
    assert.throws(() => board.find(1), /no part #1/);
    board.edit({ project: 1, name: 'Beds' }, 'the page');
    board.drop({ project: 1 }, 'the page');
    assert.equal(board.projects.length, 0);
});

test('parts are added to a project that is there, but not twice in the same words', () => {
    const { board } = setup();
    board.add(beds, 'Ada');
    const { added } = board.extend('Beds for everyone', [{ what: 'craft the beds' }, { what: 'dye them red' }], 'Ben');
    assert.deepEqual(added.map(part => part.text), ['dye them red']);
});

test('nonsense is refused with a reason, and changes nothing', () => {
    const { board } = setup();
    assert.throws(() => board.add({ name: '', parts: beds.parts }, 'Ada'), /needs a name/);
    assert.throws(() => board.add({ name: 'x', parts: [] }, 'Ada'), /at least one part/);
    assert.throws(() => board.add({ name: 'x', parts: [{ what: 'fine' }, { what: 'wool', count: 3 }] }, 'Ada'), /needs the item/);
    assert.equal(board.projects.length, 0);
    assert.equal(board.add(beds, 'Ada').project.parts[0].id, 1);
});

test('what is saved comes back, with the time it was away for not counted against anyone', () => {
    const { board, clock } = setup();
    board.add(beds, 'Ada'); board.claim(1, 'Ada');
    const later = clock.at + 86_400_000;
    const again = createBoard({ now: () => later, saved: JSON.parse(JSON.stringify(board)) });
    again.present('Ada');
    again.sweep();
    assert.equal(again.find(1).part.who, 'Ada');
    assert.equal(again.extend(1, [{ what: 'dye them' }], 'Ada').added[0].id, 4);
    assert.ok(!('request' in again.view().projects[0]), 'the words of the request stay with the list');
});
