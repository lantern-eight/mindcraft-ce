// SPDX-License-Identifier: CC0-1.0
// The result the model reads: what modules add to a result in passing is added where the result is handed to
// the model, and nowhere else (src/agent/turn/points.js, src/agent/turn/result.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { ActionManager } from '../../src/agent/action_manager.js';
import { RESULT } from '../../src/agent/turn/points.js';
import { readByModel, withLines } from '../../src/agent/turn/result.js';
import { withReadyNotes } from '../../src/agent/smelting/commands.js';
import { attach } from '../helpers/attach.js';

/** Adds `word` to the end of the words. */
const adding = word => (next, text) => `${next(text)} ${word}`;

function agentWithRunner() {
    const bot = Object.assign(new EventEmitter(), { output: '', interrupt_code: false });
    const agent = { bot, clearBotLogs: () => { bot.output = ''; bot.interrupt_code = false; }, requestInterrupt: () => {}, self_prompter: null };
    agent.actions = new ActionManager(agent);
    return agent;
}
/** A module with something to tell the model once: `note(words)` leaves it for the next result that is read. */
function tellingOnce(agent) {
    const waiting = [];
    attach(agent, ctx => ctx.intercept(RESULT, 'notes', (next, text) => [next(text), ...waiting.splice(0)].join('\n')));
    return words => waiting.push(words);
}

test('with no module standing in it, a result is read as it is', () => {
    const agent = { bot: new EventEmitter() };
    assert.equal(readByModel(agent, 'Collected 3 oak_log.'), 'Collected 3 oak_log.');
    const result = { status: 'ok', text: 'done', message: 'done' };
    assert.equal(readByModel(agent, result), result);
});

test('what modules add is added from the inside out: the hint, then the notes, then the news', () => {
    const agent = { bot: new EventEmitter() };
    // Attached news first: the bands say where each stands, not the order they came in.
    attach(agent, ctx => ctx.intercept(RESULT, 'news', adding('+news')));
    attach(agent, ctx => ctx.intercept(RESULT, 'hint', adding('+hint')));
    attach(agent, ctx => ctx.intercept(RESULT, 'notes', adding('+notes')));
    assert.equal(readByModel(agent, 'done'), 'done +hint +notes +news');
});

test('a tool\'s result keeps its shape, with its words added to', () => {
    const agent = { bot: new EventEmitter() };
    attach(agent, ctx => ctx.intercept(RESULT, 'notes', adding('+notes')));
    const result = { status: 'failed', code: 'not_found', text: 'No sand.', message: 'No sand.', success: false };
    assert.deepEqual(readByModel(agent, result), { ...result, text: 'No sand. +notes', message: 'No sand. +notes' });
    assert.equal(result.text, 'No sand.', 'the result given is not changed');
    // A message that says something else than the text is the caller's own, and is left as it is.
    assert.deepEqual(readByModel(agent, { text: 'No sand.', message: 'Action output:\nNo sand.' }),
        { text: 'No sand. +notes', message: 'Action output:\nNo sand.' });
    for (const other of [null, undefined, 3, { status: 'ok' }, ['a']])
        assert.equal(readByModel(agent, other), other, 'anything without words comes back as it is');
});

test('a note told once is not used up by an action whose result nobody reads', async () => {
    const agent = agentWithRunner();
    const note = tellingOnce(agent);
    note('The chest at 3, 64, 0 is gone.');
    // A mode acts between the model's commands, and its result is thrown away.
    const unread = await agent.actions.runAction('mode:torch_placing', async () => { agent.bot.output += 'Placed a torch.'; });
    assert.equal(unread.message, 'Placed a torch.', 'an action\'s result is its own words');
    // So is the result of an action that was cut short: the model is told of the interruption instead.
    const cut = agent.actions.runAction('action:goToPlayer', async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    agent.bot.interrupt_code = true;
    assert.doesNotMatch((await cut).message, /chest/);

    const command = await agent.actions.runAction('action:collectBlocks', async () => { agent.bot.output += 'Collected 3 oak_log.'; });
    assert.equal(readByModel(agent, command.message), 'Collected 3 oak_log.\nThe chest at 3, 64, 0 is gone.');
    assert.equal(readByModel(agent, 'Collected 1 sand.'), 'Collected 1 sand.', 'told once');
});

test('lines go under a result\'s words, and a result with no words becomes the lines: a note is never dropped with it', () => {
    assert.equal(withLines('Collected 3 oak_log.', ['The glass should be done.']), 'Collected 3 oak_log.\nThe glass should be done.');
    assert.equal(withLines('', ['The glass should be done.', 'So should the iron.']), 'The glass should be done.\nSo should the iron.');
    assert.equal(withLines('', []), '');
    // The furnace note is marked told as it is read, so a result with nothing to say must still carry it.
    assert.equal(withReadyNotes('', ['The glass should be done.']), 'The glass should be done.');
    assert.equal(withReadyNotes('Done.', []), 'Done.');
});
