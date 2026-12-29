// SPDX-License-Identifier: CC0-1.0
// The replay provider (src/models/replay.js): replies in turn, and ones that wait for what they answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { Replay } from '../src/models/replay.js';
import { tempDir } from './helpers/temp_dir.js';

test('a reply with `when` waits for the request it fits, and one with `again` is given every time', async () => {
    const file = path.join(tempDir('replay-'), 'replies.json');
    writeFileSync(file, JSON.stringify([{ role: 'brain', when: 'open: #3', text: 'mine' }, { role: 'brain', when: 'hello', text: 'hi', again: true }, { role: 'brain', text: 'first' }, { role: 'brain', text: 'second' }]));
    const model = new Replay(file);
    const ask = async (...told) => (await model.sendToolRequest([{ role: 'user', content: 'open: #3' }, { role: 'assistant', content: 'ok' }, ...told.map(content => ({ role: 'user', content }))], '', [], null, { role: 'brain' }))[0];
    assert.equal(await ask('anything'), 'first', 'what came before its last reply is answered already');
    assert.equal(await ask('hello', 'how things stand'), 'hi');
    assert.equal(await ask('open: #3'), 'mine');
    assert.equal(await ask('hello'), 'hi');
    assert.equal(await ask('open: #3'), 'second', 'a reply is given once');
    await assert.rejects(async () => await ask('open: #3'), /exhausted/);
});
