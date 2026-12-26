// SPDX-License-Identifier: CC0-1.0
// Who the bot is, a companion or a helper, and how it talks: told to whoever speaks for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../../src/agent/framework/index.js';
import { INSTRUCTIONS } from '../../src/models/points.js';
import { installCharacter } from '../../src/agent/character/install.js';
import { modeOf, talksLittle } from '../../src/agent/character/mode.js';

function promptOf(profile = {}, config = {}, role = 'brain') {
    const agent = { name: 'Andy', bot: {}, prompter: { profile } };
    const handle = installCharacter(agent, { config });
    return { handle, text: run(agent, INSTRUCTIONS, text => text, 'You are Andy.', role) };
}
const companion = { agent_mode: 'companion' }, helper = { agent_mode: 'helper' };

test('its personality and how it talks are told to those who speak for it, and not to those who only act', () => {
    const profile = { personality: 'A gruff miner who loves copper.', speech_examples: ['Hrm. Copper again.', 'Mind the lava.'] };
    for (const role of ['brain', 'rp', 'conversation']) {
        const { text } = promptOf(profile, companion, role);
        assert.match(text, /^You are Andy\.\n/, role);
        assert.match(text, /gruff miner/, role);
        assert.match(text, /"Mind the lava\."/, role);
    }
    for (const role of ['task', 'coding']) assert.equal(promptOf(profile, companion, role).text, 'You are Andy.', role);
});

test('a companion has a life of its own, and a character even when the profile gives none', () => {
    const { text } = promptOf({}, companion);
    assert.match(text, /life of your own/);
    assert.match(text, /Who you are:/);
    assert.doesNotMatch(promptOf({ personality: 'A gruff miner.' }, companion).text, /easygoing/, 'the profile\'s own replaces it');
});

test('a helper does what it is asked, briefly, and starts nothing by itself', () => {
    const { text } = promptOf({}, helper);
    assert.match(text, /start nothing of your own/);
    assert.match(text, /Speak only when/, 'and talks little');
    assert.doesNotMatch(text, /life of your own|Who you are:/);
    assert.doesNotMatch(promptOf({ chattiness: 'chatty' }, helper).text, /Speak only when/, 'unless its profile says otherwise');
    assert.match(promptOf({ personality: 'A gruff miner.' }, helper).text, /gruff miner/);
});

test('one bot can be a helper among companions', () => {
    assert.equal(modeOf(companion, { agent_mode: 'helper' }), 'helper');
    assert.equal(modeOf(helper, {}), 'helper');
    assert.equal(modeOf({}, {}), null);
    assert.equal(modeOf(companion, { agent_mode: false }), null);
    assert.equal(talksLittle(helper, {}), true);
    assert.equal(talksLittle(companion, {}), false);
    assert.equal(talksLittle(companion, { chattiness: 'quiet' }), true);
});

test('how much it talks is a rule of its own', () => {
    assert.match(promptOf({ chattiness: 'quiet' }).text, /only when/i);
    assert.match(promptOf({ chattiness: 'chatty' }).text, /small talk/i);
});

test('with no mode and nothing in the profile the module is off', () => {
    assert.equal(promptOf({}).handle, null);
    assert.equal(promptOf({ personality: '  ' }).text, 'You are Andy.');
});

test('a mistake in the settings or the profile is said at the start', () => {
    assert.throws(() => promptOf({}, { agent_mode: 'friend' }), /agent_mode.*companion.*helper/);
    assert.throws(() => promptOf({ chattiness: 'loud' }), /chattiness.*quiet, normal, chatty/);
    assert.throws(() => promptOf({ personality: 'x', speech_examples: 'hi' }), /speech_examples/);
    assert.throws(() => promptOf({ personality: 7 }, companion), /personality/);
});
