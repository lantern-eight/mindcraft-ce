// SPDX-License-Identifier: CC0-1.0
// What the threat reflexes say goes to chat no faster than a server lets a client talk, as the modes' narration
// does; the behavior log keeps every line.
import test from 'node:test';
import assert from 'node:assert/strict';
import settings from '../../src/agent/settings.js';
import { say } from '../../src/agent/reflexes/mobs.js';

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
    const { agent, said } = agentSaying();

    say(agent, 'Fighting the zombie (east).');
    say(agent, 'Backing off from the skeleton (north).'); // too soon after the first
    now += 2500;
    say(agent, 'Fighting the zombie (east).'); // the same line again, too soon for a repeat
    say(agent, 'Backing off from the skeleton (north).');
    now += 31000;
    say(agent, 'Fighting the zombie (east).');

    assert.deepEqual(said, ['Fighting the zombie (east).', 'Backing off from the skeleton (north).', 'Fighting the zombie (east).']);
    assert.equal(agent.bot.modes.behavior_log.trim().split('\n').length, 5, 'the behavior log keeps every line');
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
