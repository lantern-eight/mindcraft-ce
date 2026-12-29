// SPDX-License-Identifier: CC0-1.0
// What a person says of the shared project list in chat: plain words give them a part, take it back or close it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBoard } from '../../src/mindcraft/projects/board.js';
import { heard, readWords } from '../../src/mindcraft/projects/people.js';

function setup() {
    const board = createBoard({ now: () => 1000 });
    board.present('Ada');
    board.add({ name: 'A house', asker: 'Sam', parts: [{ what: 'gather logs', item: 'oak_log', count: 20 }, { what: 'mine cobblestone', item: 'cobblestone', count: 64 }, { what: 'build the walls' }, { what: 'build the roof' }] }, 'Ada');
    return board;
}
const say = (board, text) => heard(board, 'Sam', text).map(({ does, part }) => `${does} ${part.id}`);

test('"I\'ll get the wood" gives a person that part, also from a bot that has it', () => {
    for (const line of ["I'll get the wood", 'ok ill get wood', "I'm going to chop the trees!", 'let me do the wood please', 'leave the wood to me', "sure, I'll go get the logs and you do the rest"]) {
        const board = setup();
        board.claim(1, 'Ada');
        assert.deepEqual(say(board, line), ['take 1'], line);
        assert.deepEqual([board.find(1).part.who, board.find(1).part.person], ['Sam', true], line);
    }
});

test('"I\'m done" closes theirs, "you do it" gives it back', () => {
    for (const [line, state] of [["I'm done", 'done'], ['done!', 'done'], ['ok finished', 'done'], ["I'm done with the wood", 'done'], ['the wood is done', 'done'], ['you do it', 'open'], ['can you do the wood?', 'open'], ["I can't get the wood", 'open']]) {
        const board = setup();
        say(board, "I'll get the wood");
        assert.equal(say(board, line).length, 1, line);
        assert.equal(board.find(1).part.state, state, line);
    }
});

test('what is not plain, or of nobody\'s part, changes nothing', () => {
    const board = setup();
    for (const line of ["I'm done", 'you do it', "I'll build it", "I'll build", "I'll get some food", 'did you get the wood?', 'the wood is nice', 'get the wood', "I'll get back to you", '', "I'm not done with the wood"])
        assert.deepEqual(say(board, line), [], line);
    say(board, "I'll get the wood"); say(board, "I'll build the roof");
    assert.deepEqual(say(board, "I'm done"), [], 'with two parts, which one is not said');
    assert.deepEqual(say(board, "I'm done with the roof"), ['done 4']);
    assert.equal(board.find(1).part.who, 'Sam');
});

test('a line is read clause by clause', () => {
    assert.deepEqual(readWords("I'm done with the wood, I'll get the stone and you do the roof").map(({ does }) => does), ['done', 'take', 'give']);
});
