// SPDX-License-Identifier: CC0-1.0
// A command the agent's `blocked_actions` names must be gone everywhere for that agent: from lookup, and from the
// docs shown to the model. That holds for a command a module adds, too. And a command that takes another's name
// says so.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createKernel } from '../src/agent/framework/index.js';
import { addCommand, commandExists, getCommand, getCommandDocs, getCommands } from '../src/agent/commands/index.js';

test('a blocked command is gone from the agent\'s lookup and docs, and from no one else\'s', () => {
    const agent = { blocked_actions: ['!searchWiki', '!stop'] };
    const other = { blocked_actions: [] };
    assert.equal(getCommand('!searchWiki', agent), undefined);
    assert.equal(commandExists('searchWiki', agent), false);
    assert.doesNotMatch(getCommandDocs(agent), /!searchWiki/);
    assert.ok(getCommand('!searchWiki', other), 'another agent has it');
    assert.match(getCommandDocs(other), /!searchWiki/);
    assert.ok(getCommand('!stop', agent), '!stop can never be blocked');
});

test('a module\'s command that the agent blocks is blocked too', t => {
    const agent = { blocked_actions: ['!lateCommand'] };
    const kernel = createKernel({ agent });
    t.after(() => kernel.dispose());
    const late = { name: '!lateCommand', description: 'Added by a module once the agent has started.', perform: () => 'ran' };
    addCommand(kernel, late);
    assert.equal(getCommand('!lateCommand', agent), undefined);
    assert.equal(commandExists('lateCommand', agent), false);
    assert.equal(getCommands(agent).includes(late), false, 'so native tool calling never offers it');
    assert.doesNotMatch(getCommandDocs(agent), /!lateCommand/);
    agent.blocked_actions = [];
    assert.equal(getCommand('!lateCommand', agent), late, 'the block is read when the commands are');
});

test('a command takes another\'s name only by saying so, and only one may', t => {
    const agent = { blocked_actions: [] };
    const kernel = createKernel({ agent });
    t.after(() => kernel.dispose());
    const first = { name: '!sharedName', description: 'The first to hold the name.', perform: () => 'first' };
    const second = { name: '!sharedName', description: 'Takes the name over.', perform: () => 'second' };
    const third = { name: '!sharedName', description: 'Comes too late.', perform: () => 'third' };
    addCommand(kernel, first);
    assert.throws(() => addCommand(kernel, second), /!sharedName is another's already/, 'a name that is held is not given away');
    assert.equal(getCommand('!sharedName', agent), first);
    const giveBack = addCommand(kernel, second, { replace: true });
    assert.equal(getCommand('!sharedName', agent), second);
    assert.match(getCommandDocs(agent), /!sharedName: Takes the name over\./);
    assert.doesNotMatch(getCommandDocs(agent), /The first to hold the name/);
    assert.throws(() => addCommand(kernel, third, { replace: true }), /!sharedName was taken over already/);
    assert.equal(getCommand('!sharedName', agent), second);
    giveBack();
    assert.equal(getCommand('!sharedName', agent), first, 'taken out, it gives the name back');
});
