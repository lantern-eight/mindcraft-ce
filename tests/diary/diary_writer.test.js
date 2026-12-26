// SPDX-License-Identifier: CC0-1.0
// Writing a day up: what the model is given, and what is taken of its answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WRITING, dayText, readAnswer } from '../../src/agent/diary/writer.js';

const day = { facts: [{ text: 'You reached your goal: armor', times: 1, place: { name: 'the mine' } }, { text: 'You finished: get wood', times: 3 }],
    deeds: [{ name: 'Sam', kind: 'gift', times: 1, items: { bread: 3 } }],
    talk: [{ speaker: 'Sam', text: 'I killed the dragon today' }, { speaker: 'You', text: 'Well done.' }] };

test('the model is given what happened, what was said and by whom, and what is in the diary already', () => {
    const text = dayText({ day, met: ['Rosa'], latest: [{ text: 'I built a hut.' }] });
    assert.match(text, /- You reached your goal: armor, at the mine/);
    assert.match(text, /- You finished: get wood \(3 times\)/);
    assert.match(text, /- Sam: Gave you 3 bread/);
    assert.match(text, /- You met Rosa for the first time/);
    assert.match(text, /Sam: "I killed the dragon today"/);
    assert.match(text, /I built a hut\./);
    assert.match(WRITING, /what others say they did is theirs/i);
});

test('its answer is taken, within bounds, for people who were there', () => {
    const answer = readAnswer('```json\n{"entry":" Made armor\\n with Sam. ","salience":9,"people":[{"name":"sam","treated":5,"note":"Killed the dragon."},{"name":"Herobrine","treated":-2,"note":"Is watching."}],"idea":"Build a stand."}\n```', ['Sam', 'Rosa']);
    assert.deepEqual(answer, { text: 'Made armor with Sam.', salience: 5, idea: 'Build a stand.', people: [{ name: 'Sam', treated: 2, note: 'Killed the dragon.' }] });
});

test('what is missing or odd is left out, and an answer with no entry is none', () => {
    assert.deepEqual(readAnswer('Here you go: {"entry":"A day.","salience":"high","people":"Sam","idea":null} Enjoy!', ['Sam']), { text: 'A day.', salience: 3, idea: null, people: [] });
    assert.deepEqual(readAnswer('{"entry":"A day.","people":[{"name":"Sam","treated":0,"note":""}]}', ['Sam']).people, []);
    for (const text of ['', 'Dear diary', '{"entry":""}', '{"entry":7}', null]) assert.equal(readAnswer(text, []), null);
    assert.ok(readAnswer(JSON.stringify({ entry: 'x'.repeat(2000) }), []).text.length <= 500);
});
