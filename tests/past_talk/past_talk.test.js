// SPDX-License-Identifier: CC0-1.0
// Looking up old talk: which turns a few words find, and how the answer reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { tempDir } from '../helpers/temp_dir.js';
import { find, indexOf, words } from '../../src/agent/past_talk/search.js';
import { talkReader, wordsSaid } from '../../src/agent/past_talk/talk.js';
import { pastTalk, short } from '../../src/agent/past_talk/commands.js';

const HOUR = 3600e3, NOW = Date.UTC(2026, 11, 20, 12);
const found = (texts, question, most) => find(indexOf(texts), question, most);

test('words are matched whatever their case, a plural as its singular, and numbers whole', () => {
    assert.deepEqual(words('Diamonds at X 120, glass!'), ['diamond', 'at', '120', 'glass']);
    assert.deepEqual(words('Ada\'s bases'), ['ada', 'base']);
    assert.deepEqual(words('钻石在家'), ['钻石', '石在', '在家'], 'two letters at a time where no spaces are written');
});

test('the turn that is about it comes first, by its rare words', () => {
    const texts = ['Steve: can you build a wall by the farm?', 'Steve: my birthday is on friday', 'You did well by the farm.', 'Alex: the farm needs water'];
    assert.deepEqual(found(texts, 'when is Steve\'s birthday?'), [1]);
    assert.equal(found(texts, 'farm wall')[0], 0);
    assert.deepEqual(found(texts, 'ocean monument'), []);
});

test('a longer question needs two of its words, and never only what everyone says', () => {
    const texts = ['Alex: nether bricks look nice', 'Alex: the nether portal is behind the church', 'hello'];
    assert.deepEqual(found(texts, 'where is the portal behind the church'), [1]);
    assert.deepEqual(found(texts, 'nether fortress blaze'), [], 'one word of three is not enough');
    const chatter = Array.from({ length: 30 }, (_, i) => `Steve: oak log number ${i}`);
    assert.deepEqual(found([...chatter, 'Steve: the red key'], 'Steve'), [], 'most turns have it');
    assert.deepEqual(found([...chatter, 'Steve: the red key'], 'Steve key'), [30]);
});

test('of two as good the newer is first, and what is much worse than the best is left out', () => {
    assert.deepEqual(found(['Ada: meet at the bridge', 'Ada: meet at the bridge'], 'bridge'), [1, 0]);
    const texts = ['Ada: the ruby door code is 4711', `Ada: ${'and then we walked on and on '.repeat(12)} door`];
    assert.deepEqual(found(texts, 'ruby door'), [0]);
});

/** A bot's histories: { file name: turns }. */
function histories(files) {
    const folder = path.join(tempDir('past-talk-'), 'histories');
    mkdirSync(folder, { recursive: true });
    for (const [name, turns] of Object.entries(files)) writeFileSync(path.join(folder, name), typeof turns === 'string' ? turns : JSON.stringify(turns));
    return folder;
}
const said = (role, content, time) => ({ role, content, time });

test('what the bot called is not what it said, but for a sentence within a call', () => {
    assert.equal(wordsSaid('Tool call goToBed: {}\nTool call placeHere: {"type":"white_bed"}'), '');
    assert.equal(wordsSaid('The bed goes here.\nTool call placeHere: {"type":"white_bed"}'), 'The bed goes here.');
    assert.equal(wordsSaid('Tool call taskDone: {"summary":"Slept in the bed by the door.","ok":true}'), 'Slept in the bed by the door.');
    assert.equal(wordsSaid('Tool call newAction: {"code":"const a = 1 + 2 + 3;\\nawait dig(a);"}'), '');
    assert.equal(wordsSaid('On my way! !goToPlayer("Steve", 3)'), 'On my way!');
    assert.equal(wordsSaid('Sleeping now. !goToBed'), 'Sleeping now.');
    assert.equal(wordsSaid('!startConversation("Ada", "the cellar is (nearly) full of iron")'), 'the cellar is (nearly) full of iron');
    assert.equal(wordsSaid('Tool call searchSkills: {"query":"place a bed at coordinates"}'), '');
    assert.equal(wordsSaid('Tool call broken: {"a":'), '');
});

test('a long turn is cut to where it is about what was asked', () => {
    const long = `${'one two three '.repeat(40)}the Portal is here ${'and so on '.repeat(40)}`;
    assert.match(short(long, ['portal']), /^\.\.\.\w.*the Portal is here.*\.\.\.$/);
    assert.ok(short(long, ['portal']).length <= 306);
    assert.match(short(long, ['bed']), /^one two three.*\.\.\.$/);
    assert.equal(short('Hello  there\nSteve'), 'Hello there Steve');
    // Words with no space between them, and a space that comes only after the match.
    assert.match(short(`${'\u6728'.repeat(400)}\u50b3\u9001\u9580${'\u77f3'.repeat(400)}`, ['\u50b3\u9001\u9580']), /^\.\.\..*\u50b3\u9001\u9580.*\.\.\.$/);
    assert.match(short(`${'a'.repeat(400)}portal ${'b '.repeat(200)}`, ['portal']), /portal/);
});

test('an answer has the turn found with what was said around it, and when', () => {
    const at = NOW - 50 * HOUR;
    const folder = histories({ '2026-12-18T10-00-00-000Z.json': [
        said('user', 'Steve: hi', at), said('assistant', 'Hello Steve!', at), said('user', 'Steve: keep my emeralds safe', at + 1000),
        said('system', 'Code output: put 5 emeralds in the chest', at + 1500), said('assistant', 'I will. They go in the cellar.', at + 2000), said('user', 'Steve: thanks', at + 3000)] });
    const answer = pastTalk(talkReader(folder))('emeralds', NOW);
    assert.equal(answer, 'From earlier talk, the best match first. Things may have changed since.\n[2 days ago]\nYou: Hello Steve!\nSteve: keep my emeralds safe\nYou: I will. They go in the cellar.');
});

test('talk is read across files, a file\'s name dates what has no time, and what can\'t be read is passed over', () => {
    const folder = histories({
        '2026-12-20T09-00-00-000Z.json': [{ role: 'user', content: 'Alex: the boat is at the pier' }],
        '2026-12-20T11-00-00-000Z.json': [said('user', 'Alex: the pier burned down', NOW - HOUR), { role: 'user', content: [{ type: 'image' }] }, null],
        '2026-12-20T11-30-00-000Z.json': '[{"role":"us', 'notes.txt': 'pier' });
    symlinkSync(path.join(folder, 'notes.txt'), path.join(folder, 'linked.json'));
    const answer = pastTalk(talkReader(folder))('pier', NOW);
    assert.match(answer, /\[3 hours ago\]\nAlex: the boat is at the pier/);
    assert.match(answer, /\[an hour ago\]\nAlex: the pier burned down/);
});

test('what is said later is found too', () => {
    const file = '2026-12-20T09-00-00-000Z.json', folder = histories({ [file]: [said('user', 'Alex: hello', NOW)] });
    const ask = pastTalk(talkReader(folder));
    assert.match(ask('compass', NOW), /No earlier talk about "compass"/);
    writeFileSync(path.join(folder, file), JSON.stringify([said('user', 'Alex: hello', NOW), said('user', 'Alex: I lost my compass', NOW)]));
    assert.match(ask('compass', NOW), /Alex: I lost my compass/);
});

test('a long turn is cut and a long answer ends', () => {
    const long = i => `Alex: castle plan ${i} ${'stone '.repeat(100)}`;
    const folder = histories(Object.fromEntries(Array.from({ length: 12 }, (_, i) =>
        [`2026-12-${String(i + 1).padStart(2, '0')}T09-00-00-000Z.json`, [said('assistant', `castle ${i}? ${'yes '.repeat(100)}`, NOW), said('user', long(i), NOW), said('assistant', `castle ${i}. ${'no '.repeat(120)}`, NOW)]])));
    const answer = pastTalk(talkReader(folder))('castle plan', NOW);
    assert.ok(answer.length < 2700, `${answer.length} characters`);
    assert.ok(answer.split('\n').every(line => line.length <= 310));
});

test('a bot that has said nothing yet says so', () => {
    assert.match(pastTalk(talkReader('/no/such/folder'))('anything'), /Nothing was said before/);
});
