// SPDX-License-Identifier: CC0-1.0
// Registries: a list the agent keeps that modules add entries to, while they are set up; and the two there are,
// the commands (src/agent/commands/points.js) and the modes (src/agent/tick/points.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createKernel, defineRegistry } from '../../src/agent/framework/index.js';
import { COMMANDS } from '../../src/agent/commands/points.js';
import { MODES } from '../../src/agent/tick/points.js';
import { commandExists, getCommand, getCommandDocs, getCommands, isAction, parseCommandMessage } from '../../src/agent/commands/index.js';
import { initModes, modeNamed } from '../../src/agent/modes.js';

/** A registry over a plain list, which refuses a name twice. */
function shelf() {
    const held = [];
    const registry = defineRegistry({
        name: 'shelf', about: 'Things on a shelf',
        put({ by }, entry, { front = false } = {}) {
            if (held.some(other => other.name === entry.name)) throw new Error(`${entry.name} is on the shelf already`);
            const placed = { ...entry, by };
            if (front) held.unshift(placed); else held.push(placed);
            return () => held.splice(held.indexOf(placed), 1);
        },
    });
    return { registry, names: () => held.map(entry => `${entry.name} (${entry.by})`) };
}

test('a registry is checked when it is defined', () => {
    assert.throws(() => defineRegistry({ name: 'Shelf', about: 'x', put() {} }), /a registry's name is lower case/);
    assert.throws(() => defineRegistry({ name: 'shelf', put() {} }), /registry "shelf" needs a line that says what it holds/);
    assert.throws(() => defineRegistry({ name: 'shelf', about: 'x' }), /registry "shelf" needs put/);
    assert.throws(() => defineRegistry({ name: 'shelf', about: 'x', put() {}, add() {} }), /registry "shelf" has "add", which no registry has/);
    assert.ok(Object.isFrozen(shelf().registry));
});

test('what a module adds in its setup is in the list, with the options it gave, until the module is taken off', () => {
    const { registry, names } = shelf();
    const kernel = createKernel();
    kernel.load([
        { name: 'storage', setup: ctx => { ctx.register(registry, { name: 'jar' }); ctx.register(registry, { name: 'tin' }); } },
        { name: 'farming', setup: ctx => ctx.register(registry, { name: 'seeds' }, { front: true }) },
    ]);
    assert.deepEqual(names(), ['seeds (farming)', 'jar (storage)', 'tin (storage)']);
    assert.match(kernel.describe(), /# Registries, by name: what each module added, in the order added\nshelf {2}storage: jar, tin; farming: seeds\n$/);
    kernel.remove('storage');
    assert.deepEqual(names(), ['seeds (farming)']);
    kernel.dispose();
    assert.deepEqual(names(), []);
    assert.doesNotMatch(kernel.describe(), /# Registries/, 'a list nothing was added to is not listed');
});

test('an entry the list refuses stops the module\'s setup, with its name and the reason, and what it had added is taken out', () => {
    const { registry, names } = shelf();
    const kernel = createKernel();
    kernel.add({ name: 'storage', setup: ctx => ctx.register(registry, { name: 'jar' }) });
    assert.throws(() => kernel.add({ name: 'farming', setup: ctx => { ctx.register(registry, { name: 'seeds' }); ctx.register(registry, { name: 'jar' }); } }),
        /Module "farming" failed to set up: jar is on the shelf already/);
    assert.deepEqual(names(), ['jar (storage)']);
});

test('the lists are settled when setup is over: nothing is added at a lifetime, or later', () => {
    const { registry, names } = shelf();
    const kernel = createKernel();
    let later = null;
    kernel.add({ name: 'storage', setup: ctx => {
        later = () => ctx.register(registry, { name: 'late' });
        ctx.at('spawn', life => life.register(registry, { name: 'jar' }));
    } });
    assert.throws(() => kernel.enter('spawn'), /Module "storage" failed at "spawn": "storage" cannot add to "shelf" now/);
    assert.throws(later, /"storage" cannot add to "shelf" now: a registry takes a module's entries while the module is set up/);
    assert.deepEqual(names(), []);
    // A lifetime that has come already is handled at once, in the middle of setup: no entry is added there either.
    assert.throws(() => kernel.add({ name: 'farming', setup: ctx => ctx.at('spawn', life => life.register(registry, { name: 'seeds' })) }),
        /cannot add to "shelf" now/);
});

test('a host adds an entry from outside any module, at any time, and takes it out again', () => {
    const { registry, names } = shelf();
    const kernel = createKernel();
    const undo = kernel.register(registry, { name: 'jar' }, {}, 'test');
    assert.deepEqual(names(), ['jar (test)']);
    undo();
    assert.deepEqual(names(), []);
});

// ---- The commands and the modes ----

const command = (name, answer) => ({ name, description: 'For this test.', perform: () => answer });

test('a module\'s command is its agent\'s while the module is on the agent', () => {
    const agent = {};
    const kernel = createKernel({ agent });
    kernel.add({ name: 'storage', setup: ctx => {
        ctx.register(COMMANDS, command('!testTidy', 'tidied'), { action: true });
        ctx.register(COMMANDS, command('!testShelves', 'three shelves'));
    } });
    assert.equal(getCommand('!testTidy', agent).perform(), 'tidied');
    assert.deepEqual([isAction('!testTidy', agent), isAction('!testShelves', agent)], [true, false]);
    assert.equal(getCommand('!testTidy'), undefined, 'not another agent\'s');
    assert.match(kernel.describe(), /commands {2}storage: !testTidy, !testShelves/);
    kernel.dispose();
    assert.equal(getCommand('!testTidy', agent), undefined);
    assert.equal(getCommand('!testShelves', agent), undefined);
});

test('a command\'s name is another\'s only when the module says it takes it over, and is given back when the module goes', () => {
    const agent = {};
    const kernel = createKernel({ agent });
    kernel.add({ name: 'fair', setup: ctx => ctx.register(COMMANDS, command('!testRecall', 'what was seen')) });
    assert.throws(() => kernel.add({ name: 'careless', setup: ctx => ctx.register(COMMANDS, command('!testRecall', 'mine')) }),
        /Module "careless" failed to set up: the command !testRecall is another's already \(to take its place, register with replace: true\)/);
    kernel.add({ name: 'memory', setup: ctx => ctx.register(COMMANDS, command('!testRecall', 'what is remembered'), { replace: true }) });
    assert.equal(getCommand('!testRecall', agent).perform(), 'what is remembered');
    assert.throws(() => kernel.add({ name: 'third', setup: ctx => ctx.register(COMMANDS, command('!testRecall', 'mine'), { replace: true }) }),
        /!testRecall was taken over already/);
    kernel.remove('memory');
    assert.equal(getCommand('!testRecall', agent).perform(), 'what was seen', 'the command it took the place of is back');
    kernel.dispose();
    assert.equal(getCommand('!testRecall', agent), undefined);
});

test('any number of modules may withhold a command, and while one does, nothing added over it brings it back', () => {
    const agent = {};
    const kernel = createKernel({ agent });
    assert.ok(getCommand('!attackPlayer', agent), 'a stock command');
    const withhold = name => ({ name, setup: ctx => ctx.register(COMMANDS, { name: '!attackPlayer' }, { withhold: true }) });
    kernel.add(withhold('neighbor'));
    kernel.add(withhold('arena'));
    assert.equal(getCommand('!attackPlayer', agent), undefined);
    kernel.add({ name: 'duel', setup: ctx => ctx.register(COMMANDS, command('!attackPlayer', 'a duel'), { replace: true, action: true }) });
    assert.equal(getCommand('!attackPlayer', agent), undefined, 'still withheld');
    assert.equal(isAction('!attackPlayer', agent), false);
    assert.ok(!getCommands(agent).some(each => each.name === '!attackPlayer'));
    kernel.remove('neighbor');
    assert.equal(getCommand('!attackPlayer', agent), undefined, 'the other module still withholds it');
    kernel.remove('arena');
    assert.equal(getCommand('!attackPlayer', agent).perform(), 'a duel', 'withheld by none, the command over it has it');
    kernel.remove('duel');
    assert.equal(getCommand('!attackPlayer', agent).name, '!attackPlayer');
    assert.notEqual(getCommand('!attackPlayer', agent).perform, undefined);
    assert.equal(getCommand('!attackPlayer', agent), getCommand('!attackPlayer'), 'the stock command is back');
    kernel.dispose();
});

test('two agents of the process each have their own module\'s command, under the same name', () => {
    const one = {}, two = {};
    const first = createKernel({ agent: one }), second = createKernel({ agent: two });
    const storage = answer => ({ name: 'storage', setup: ctx => ctx.register(COMMANDS, command('!testSort', answer)) });
    first.add(storage('the first agent\'s'));
    second.add(storage('the second agent\'s'));
    assert.equal(getCommand('!testSort', one).perform(), 'the first agent\'s');
    assert.equal(getCommand('!testSort', two).perform(), 'the second agent\'s');
    second.dispose();
    assert.equal(getCommand('!testSort', one).perform(), 'the first agent\'s');
    assert.equal(getCommand('!testSort', two), undefined);
    first.dispose();
    assert.equal(getCommand('!testSort', one), undefined);
});

test('a module\'s mode goes where it is put, takes a stock mode\'s name only by saying so, and gives it back', async () => {
    const agent = { task: null, isIdle: () => true, actions: { currentActionLabel: '' }, prompter: { getInitModes: () => ({ test_reflex: false }) }, bot: {} };
    initModes(agent);
    const names = () => Object.keys(agent.bot.modes.getJson());
    const stock = names();
    const mode = (name, more = {}) => ({ name, description: 'For this test.', interrupts: [], on: true, update() {}, ...more });
    const kernel = createKernel({ agent });

    kernel.add({ name: 'reflexes', setup: ctx => ctx.register(MODES, mode('test_reflex'), { before: 'self_preservation' }) });
    assert.deepEqual(names(), ['test_reflex', ...stock]);
    assert.equal(agent.bot.modes.isOn('test_reflex'), false, 'the profile named it, and turned it off');
    assert.match(kernel.describe(), /modes {2}reflexes: test_reflex/);

    assert.throws(() => kernel.add({ name: 'careless', setup: ctx => ctx.register(MODES, mode('idle_staring')) }),
        /the mode idle_staring is another's already \(to take its place, register with replace: true\)/);
    assert.throws(() => kernel.add({ name: 'shapeless', setup: ctx => ctx.register(MODES, { name: 'no_update' }) }), /a mode needs a name and an update function/);
    const look = mode('idle_staring', { description: 'Looks about, for this test.' });
    kernel.add({ name: 'fair', setup: ctx => ctx.register(MODES, look, { replace: true }) });
    assert.deepEqual(names(), ['test_reflex', ...stock], 'in the stock mode\'s place');
    assert.match(agent.bot.modes.getDocs(), /idle_staring\(ON\): Looks about, for this test\./);

    // Another agent of the process has modes of its own: the module set up there leaves this agent's alone.
    const other = { task: null, isIdle: () => true, actions: { currentActionLabel: '' }, prompter: { getInitModes: () => ({}) }, bot: {} };
    initModes(other);
    const again = createKernel({ agent: other });
    again.add({ name: 'reflexes', setup: ctx => ctx.register(MODES, mode('test_reflex'), { after: 'self_preservation' }) });
    assert.deepEqual(Object.keys(other.bot.modes.getJson()), [stock[0], 'test_reflex', ...stock.slice(1)]);
    assert.deepEqual(names(), ['test_reflex', ...stock], 'this agent\'s are as they were');
    assert.doesNotMatch(other.bot.modes.getDocs(), /Looks about, for this test/, 'and the other has the stock idle look');
    again.dispose();

    kernel.dispose();
    assert.deepEqual(names(), stock);
    assert.doesNotMatch(agent.bot.modes.getDocs(), /for this test/, 'the stock idle look is back');
});

test('modules taken off in any order leave the list as it was: a command that was replaced does not come back', () => {
    const agent = {};
    const kernel = createKernel({ agent });
    kernel.add({ name: 'fair', setup: ctx => ctx.register(COMMANDS, command('!testLook', 'what was seen')) });
    kernel.add({ name: 'memory', setup: ctx => ctx.register(COMMANDS, command('!testLook', 'what is remembered'), { replace: true }) });
    kernel.remove('fair');
    assert.equal(getCommand('!testLook', agent).perform(), 'what is remembered');
    kernel.remove('memory');
    assert.equal(getCommand('!testLook', agent), undefined);
});

test('a second agent of the process sets up a module whose command another module has replaced for the first', () => {
    const modules = [
        { name: 'fair', setup: ctx => ctx.register(COMMANDS, command('!testAsk', 'fair')) },
        { name: 'memory', setup: ctx => ctx.register(COMMANDS, command('!testAsk', 'memory'), { replace: true }) },
    ];
    const one = {}, two = {};
    const first = createKernel({ agent: one }), second = createKernel({ agent: two });
    first.load(modules);
    second.load(modules);
    assert.equal(getCommand('!testAsk', one).perform(), 'memory');
    assert.equal(getCommand('!testAsk', two).perform(), 'memory');
    second.dispose();
    assert.equal(getCommand('!testAsk', one).perform(), 'memory');
    first.dispose();
    assert.equal(getCommand('!testAsk', one), undefined);
});

test('modes replaced one over another and taken off oldest first leave the stock mode in its place', () => {
    const agent = { task: null, isIdle: () => true, actions: { currentActionLabel: '' }, prompter: { getInitModes: () => ({}) }, bot: {} };
    initModes(agent);
    const names = () => Object.keys(agent.bot.modes.getJson());
    const stock = names();
    const staring = modeNamed(agent.bot.modes, 'idle_staring');
    const mode = more => ({ name: 'idle_staring', description: 'For this test.', interrupts: [], on: true, update() {}, ...more });
    const kernel = createKernel({ agent });
    kernel.add({ name: 'fair', setup: ctx => ctx.register(MODES, mode({ who: 'fair' }), { replace: true }) });
    kernel.add({ name: 'calm', setup: ctx => ctx.register(MODES, mode({ who: 'calm' }), { replace: true }) });
    assert.equal(modeNamed(agent.bot.modes, 'idle_staring').who, 'calm');
    kernel.remove('fair');
    assert.equal(modeNamed(agent.bot.modes, 'idle_staring').who, 'calm');
    kernel.remove('calm');
    assert.equal(modeNamed(agent.bot.modes, 'idle_staring'), staring, 'the stock mode is back, not the one taken off first');
    assert.deepEqual(names(), stock);
});

test('two agents of the process each have their own stock modes: switching one\'s leaves the other\'s as it was', () => {
    const make = profileModes => {
        const agent = { task: null, isIdle: () => true, actions: { currentActionLabel: '' }, prompter: { getInitModes: () => profileModes }, bot: {} };
        initModes(agent);
        return agent;
    };
    const one = make({ hunting: false }), two = make({});
    assert.equal(one.bot.modes.isOn('hunting'), false, 'the first one\'s profile turned it off');
    assert.equal(two.bot.modes.isOn('hunting'), true, 'the second one\'s did not');
    two.bot.modes.setOn('cowardice', false);
    two.bot.modes.pause('self_defense');
    assert.equal(one.bot.modes.isOn('cowardice'), true);
    assert.notEqual(modeNamed(one.bot.modes, 'self_defense'), modeNamed(two.bot.modes, 'self_defense'), 'a copy each');
    assert.ok(!modeNamed(one.bot.modes, 'self_defense').paused, 'and only the second one\'s is paused');
    assert.equal(modeNamed(two.bot.modes, 'self_defense').paused, true);
    assert.throws(() => modeNamed({}, 'hunting'), /not an agent's modes/);
});

test('a command the agent has blocked is left out wherever its commands are read, a module\'s too', () => {
    const agent = { blocked_actions: ['!testTidy', '!collectBlocks', '!stats'] };
    const kernel = createKernel({ agent });
    // The module comes after the agent's list was made: the list still holds for its command.
    kernel.add({ name: 'storage', setup: ctx => ctx.register(COMMANDS, command('!testTidy', 'tidied'), { action: true }) });
    for (const name of ['!testTidy', '!collectBlocks']) {
        assert.equal(getCommand(name, agent), undefined, name);
        assert.equal(commandExists(name, agent), false, name);
        assert.equal(parseCommandMessage(name === '!testTidy' ? name : '!collectBlocks("oak_log", 1)', agent), `${name} is not a command.`);
        assert.ok(!getCommands(agent).some(each => each.name === name), name);
    }
    assert.ok(getCommand('!stats', agent), 'a command that cannot be blocked stays');
    const docs = getCommandDocs(agent);
    assert.match(docs, /^!stats: /m, 'and the model is told of it');
    assert.doesNotMatch(docs, /^!(testTidy|collectBlocks): /m);
    // Another agent in the same process has its own list.
    assert.ok(getCommand('!collectBlocks', { blocked_actions: [] }));
    assert.ok(getCommand('!collectBlocks'), 'and asked with no agent, the commands are Mindcraft-CE\'s, all of them');
    agent.blocked_actions = [];
    assert.equal(getCommand('!testTidy', agent).perform(), 'tidied', 'the command was left out, not taken away');
    kernel.dispose();
});
