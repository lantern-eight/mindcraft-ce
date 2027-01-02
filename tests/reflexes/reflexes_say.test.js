// SPDX-License-Identifier: CC0-1.0
// What the threat reflexes say, they say as the modes do: no faster in chat than a server lets a client talk, every line
// in the behavior log, and each told to whoever listens to the modes (the training recorder, the page's log).
import test from 'node:test';
import assert from 'node:assert/strict';
import settings from '../../src/agent/settings.js';
import { readdirSync, readFileSync } from 'node:fs';
import { modeSayingsOf, say } from '../../src/agent/modes.js';

function agentSaying() {
    const said = [];
    return { said, agent: { shut_up: false, bot: { modes: { behavior_log: '' } }, openChat: message => said.push(message) } };
}

test('reflex lines reach chat at most once every two seconds, and the same line at most once in thirty', t => {
    const narrate = settings.narrate_behavior;
    settings.narrate_behavior = true;
    t.after(() => { settings.narrate_behavior = narrate; });
    let now = 1_000_000;
    t.mock.method(Date, 'now', () => now);
    const { agent, said } = agentSaying(), told = [];
    modeSayingsOf(agent.bot.modes).on('said', ({ message }) => told.push(message));

    say(agent, 'Fighting the zombie (east).');
    say(agent, 'Backing off from the skeleton (north).'); // too soon after the first
    now += 2500;
    say(agent, 'Fighting the zombie (east).'); // the same line again, too soon for a repeat
    say(agent, 'Backing off from the skeleton (north).');
    now += 31000;
    say(agent, 'Fighting the zombie (east).');

    assert.deepEqual(said, ['Fighting the zombie (east).', 'Backing off from the skeleton (north).', 'Fighting the zombie (east).']);
    assert.equal(agent.bot.modes.behavior_log.trim().split('\n').length, 5, 'the behavior log keeps every line');
    assert.equal(told.length, 5, 'and whoever listens is told every line');
});

test('no reflex has a way of its own to talk', () => {
    const dir = new URL('../../src/agent/reflexes/', import.meta.url);
    const own = readdirSync(dir).filter(file => file.endsWith('.js') && /behavior_log \+=|openChat\(/.test(readFileSync(new URL(file, dir), 'utf8')));
    assert.deepEqual(own, [], 'each says what it says through the modes\' say');
});

test('each agent has its own pace', t => {
    const narrate = settings.narrate_behavior;
    settings.narrate_behavior = true;
    t.after(() => { settings.narrate_behavior = narrate; });
    t.mock.method(Date, 'now', () => 5_000_000);
    const first = agentSaying(), second = agentSaying();
    say(first.agent, 'Fighting the spider (west).');
    say(second.agent, 'Fighting the spider (west).');
    assert.equal(first.said.length, 1);
    assert.equal(second.said.length, 1);
});
