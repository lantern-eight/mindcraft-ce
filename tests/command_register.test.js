// SPDX-License-Identifier: CC0-1.0
// A module can add a command of its own without editing the built-in lists, and can say whether the
// command is an action (it makes the bot do something) or a question (it only answers). The command is its
// agent's: another agent of the same process does not have it.
//
// The difference between an action and a question matters to the agent: when a player's message leads to an
// action, the bot stops prompting itself, so the two do not fight over what the bot does next.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createKernel } from '../src/agent/framework/index.js';
import { addCommand, commandExists, getCommand, getCommands, isAction } from '../src/agent/commands/index.js';

const question = { name: '!testRegisteredQuestion', description: 'For this test.', perform: () => 'answer' };

test('an added command is found like a built-in one, by its agent alone', t => {
    const agent = { blocked_actions: [] }, other = { blocked_actions: [] };
    const kernel = createKernel({ agent }), otherKernel = createKernel({ agent: other });
    t.after(() => { kernel.dispose(); otherKernel.dispose(); });
    const takeOut = addCommand(kernel, question);
    assert.equal(getCommand('!testRegisteredQuestion', agent), question);
    assert.ok(getCommands(agent).includes(question));
    assert.equal(commandExists('!testRegisteredQuestion', agent), true);
    assert.equal(getCommand('!testRegisteredQuestion', other), undefined, 'another agent of the process');
    assert.equal(getCommand('!testRegisteredQuestion'), undefined, 'asked with no agent: Mindcraft-CE\'s alone');
    assert.ok(getCommands(agent).includes(getCommand('!stats')), 'and it has the built-in ones too');
    takeOut();
    assert.equal(getCommand('!testRegisteredQuestion', agent), undefined);
    assert.throws(() => addCommand(kernel, { name: 'noBang', perform: () => {} }), /name starting with "!"/);
    assert.throws(() => addCommand(kernel, { name: '!noPerform' }), /perform function/);
    assert.throws(() => addCommand(null, question), /through the agent's kernel/);
});

test('a built-in command taken over is taken over for that agent alone, and given back', t => {
    const agent = { blocked_actions: [] };
    const kernel = createKernel({ agent });
    t.after(() => kernel.dispose());
    const stats = getCommand('!stats');
    const ours = { name: '!stats', description: 'Our stats.', perform: () => 'ours' };
    assert.throws(() => addCommand(kernel, ours), /!stats is another's already/);
    const giveBack = addCommand(kernel, ours, { replace: true });
    assert.equal(getCommand('!stats', agent), ours);
    assert.equal(getCommands(agent).filter(command => command.name === '!stats').length, 1, 'one !stats, not two');
    assert.equal(getCommand('!stats'), stats, 'no other agent\'s changes');
    giveBack();
    assert.equal(getCommand('!stats', agent), stats);
});

test('a command is an action only when it is added as one', t => {
    const agent = { blocked_actions: [] };
    const kernel = createKernel({ agent });
    t.after(() => kernel.dispose());
    addCommand(kernel, question);
    addCommand(kernel, { name: '!testRegisteredAction', description: 'For this test.', perform: () => 'done' }, { action: true });
    assert.equal(isAction('!testRegisteredQuestion', agent), false);
    assert.equal(isAction('!testRegisteredAction', agent), true);
    assert.equal(isAction('!testRegisteredAction'), false, 'with no agent, no such command');
    // The built-in ones are as they were.
    assert.equal(isAction('!goToCoordinates'), true);
    assert.equal(isAction('!inventory'), false);
    assert.equal(isAction('!goToCoordinates', agent), true);
});
