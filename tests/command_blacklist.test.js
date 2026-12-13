// SPDX-License-Identifier: CC0-1.0
// A blacklisted command must be gone everywhere: from lookup, and from the docs shown to the model. That holds
// for a command a module adds after the block was set, too. And a command that takes another's name says so.
import test from 'node:test';
import assert from 'node:assert/strict';
import { blacklistCommands, commandExists, getCommand, getCommandDocs, getCommands, registerCommand } from '../src/agent/commands/index.js';

test('a blacklisted command is removed from the command docs as well as from lookup', () => {
    const agent = { blocked_actions: [] }; // nothing blocked per agent, so only the blacklist can hide it
    assert.match(getCommandDocs(agent), /!searchWiki/);
    blacklistCommands(['!searchWiki', '!stop']);
    assert.equal(getCommand('!searchWiki'), undefined);
    assert.doesNotMatch(getCommandDocs(agent), /!searchWiki/);
    assert.ok(getCommand('!stop'), '!stop can never be blacklisted');
});

test('a command added after its name was blocked is blocked too', () => {
    const agent = { blocked_actions: [] };
    blacklistCommands(['!lateCommand']);
    const late = { name: '!lateCommand', description: 'Added by a module once the agent has started.', perform: () => 'ran' };
    assert.equal(registerCommand(late), true, 'it is added, and stays out of reach');
    assert.equal(getCommand('!lateCommand'), undefined);
    assert.equal(commandExists('lateCommand'), false);
    assert.equal(getCommands().includes(late), false, 'so native tool calling never offers it');
    assert.doesNotMatch(getCommandDocs(agent), /!lateCommand/);
});

test('a command takes another\'s name only by saying so, and only one may', t => {
    t.mock.method(console, 'warn', () => {});
    const agent = { blocked_actions: [] };
    const first = { name: '!sharedName', description: 'The first to hold the name.', perform: () => 'first' };
    const second = { name: '!sharedName', description: 'Takes the name over.', perform: () => 'second' };
    const third = { name: '!sharedName', description: 'Comes too late.', perform: () => 'third' };
    assert.equal(registerCommand(first), true);
    assert.equal(registerCommand(second), false, 'a name that is held is not given away');
    assert.equal(getCommand('!sharedName'), first);
    assert.equal(registerCommand(second, { replace: true }), true);
    assert.equal(getCommand('!sharedName'), second);
    assert.equal(registerCommand(second, { replace: true }), false, 'the same command again changes nothing');
    assert.match(getCommandDocs(agent), /!sharedName: Takes the name over\./);
    assert.doesNotMatch(getCommandDocs(agent), /The first to hold the name/);
    assert.throws(() => registerCommand(third, { replace: true }), /!sharedName was taken over already/);
    assert.equal(getCommand('!sharedName'), second);
});
