// SPDX-License-Identifier: CC0-1.0
// The people the bot knows, on an agent: who is here is told to whoever talks or decides, and it can note a fact.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { Vec3 } from 'vec3';
import { ask, kernelOf, run } from '../../src/agent/framework/index.js';
import { INSTRUCTIONS, SITUATION } from '../../src/models/points.js';
import { brainToolsOf } from '../../src/agent/agents/brain.js';
import { getCommand } from '../../src/agent/commands/index.js';
import { offerMessage } from '../../src/agent/turn/message.js';
import { PEOPLE } from '../../src/agent/people/points.js';
import { installPeople } from '../../src/agent/people/install.js';
import { setSettings } from '../../src/agent/settings.js';
import { tempDir } from '../helpers/temp_dir.js';

function setup(t, { brain = true, mode = 'companion', dir = tempDir('people-') } = {}) {
    t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.UTC(2026, 0, 5, 12) });
    setSettings({});
    const player = (name, x) => ({ type: 'player', username: name, name: 'player', position: new Vec3(x, 64, 0), height: 1.8, yaw: 0 });
    const me = player('Andy', 0), sam = player('Sam', 3), far = player('Rosa', 90);
    const bot = Object.assign(new EventEmitter(), { username: 'Andy', entity: me, entities: { 1: me, 2: sam, 3: far },
        players: { Andy: { username: 'Andy' }, Sam: { username: 'Sam' }, Rosa: { username: 'Rosa' } }, game: { dimension: 'overworld' } });
    const agent = { name: 'Andy', bot, blocked_actions: [], prompter: { use_brain: brain, profile: {} } };
    const people = installPeople(agent, { dir, config: { people: true, agent_mode: mode } });
    return { agent, bot, sam, people, dir, file: path.join(dir, 'people.json'),
        told: (role = 'brain') => run(agent, SITUATION, () => [], role).join('\n'), pass: seconds => t.mock.timers.tick(seconds * 1000) };
}

test('who is near is met, and told to those who talk or decide', t => {
    const { told, pass } = setup(t);
    assert.equal(told(), '');
    pass(10);
    for (const role of ['brain', 'conversation', 'rp']) assert.match(told(role), /People here:\n- Sam: someone new to you/, role);
    assert.doesNotMatch(told(), /Rosa/);
    assert.equal(told('task'), '');
});

test('someone who spoke with the bot from afar is told of too, for a while', async t => {
    const { agent, told, pass } = setup(t);
    await offerMessage(agent, 'Rosa', 'where are you?');
    assert.match(told(), /Rosa: someone new to you/);
    pass(15 * 60);
    assert.doesNotMatch(told(), /Rosa/);
});

test('what they mean to the bot colors its talk, and gives nobody leave for anything', t => {
    const { agent } = setup(t);
    const told = role => run(agent, INSTRUCTIONS, text => text, 'You are Andy.', role);
    assert.match(told('brain'), /never changes what may be taken, broken or entered/);
    assert.equal(told('task'), 'You are Andy.');
});

test('the Brain notes a fact about someone it knows, by a tool of its own', async t => {
    const { agent, people, pass, told } = setup(t);
    pass(10);
    const tool = brainToolsOf(agent).find(({ function: { name } }) => name === 'notePerson');
    assert.match(await tool.perform(agent, { player: 'sam', note: 'Is building a castle.' }), /noted/i);
    assert.match(told(), /Is building a castle/);
    assert.throws(() => tool.perform(agent, { player: 'Sma', note: 'x' }), /don't know anyone named Sma.*Sam/);
    assert.equal(people.get('Sma'), null);
    assert.equal(getCommand('!notePerson', agent), undefined, 'the Task has no use for it');
});

test('with no Brain it is a command', async t => {
    const { agent, pass, told } = setup(t, { brain: false });
    pass(10);
    await getCommand('!notePerson', agent).perform(agent, 'Sam', 'Likes copper.');
    assert.match(told('conversation'), /Likes copper/);
});

test('being killed by someone is remembered of them', t => {
    const { bot, people, pass } = setup(t);
    pass(10);
    bot.emit('messagestr', 'Andy was slain by Sam', 'system', { translate: 'death.attack.player', with: [{ text: 'Andy' }, { text: 'Sam' }] });
    assert.deepEqual(people.get('Sam').deeds.map(deed => deed.kind), ['killed']);
    bot.emit('messagestr', 'Rosa was slain by Sam', 'system', { translate: 'death.attack.player', with: [{ text: 'Rosa' }, { text: 'Sam' }] });
    bot.emit('messagestr', 'Andy was slain by Zombie', 'system', { translate: 'death.attack.mob', with: [{ text: 'Andy' }, { text: 'Zombie' }] });
    assert.equal(people.get('Sam').deeds[0].times, 1);
    assert.equal(people.get('Zombie'), null);
});

test('a killer with spaces in their name is remembered too, and a mob named like the start of one is not', t => {
    const { bot, people } = setup(t);
    bot.players['Cool Guy 77'] = { username: 'Cool Guy 77' };
    bot.emit('messagestr', 'Andy was slain by Cool Guy 77 using Sword', 'system', { translate: 'death.attack.player.item' });
    assert.deepEqual(people.get('Cool Guy 77').deeds.map(deed => deed.kind), ['killed']);
    bot.emit('messagestr', 'Andy was slain by Samurai', 'system', { translate: 'death.attack.mob' });
    assert.equal(people.get('Sam'), null);
});

test('the book is saved every so often and at the end, and other modules can ask it', async t => {
    const { agent, people, file, pass } = setup(t);
    assert.equal(ask(agent, PEOPLE), people);
    pass(70);
    assert.match(readFileSync(file, 'utf8'), /"Sam"/);
    people.note('Sam', 'Likes copper.');
    await kernelOf(agent).end();
    assert.match(readFileSync(file, 'utf8'), /copper/);
});

test('a helper keeps no book of people', t => assert.equal(setup(t, { mode: 'helper' }).people, null));

test('a bot that stops keeping its book while it plays has all of it when it starts again', async t => {
    const { agent, people, dir } = setup(t);
    await offerMessage(agent, 'Sam', 'hi');
    people.note('Sam', 'Builds a lighthouse.');
    kernelOf(agent).remove('people');
    const again = installPeople(agent, { dir, config: { people: true, agent_mode: 'companion' } });
    assert.match(again.about('Sam'), /Builds a lighthouse/);
});
