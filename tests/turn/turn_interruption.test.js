// SPDX-License-Identifier: CC0-1.0
// When a mode or a reflex cuts the model's action short: whether the model is told, and in what words
// (src/agent/turn/interruption.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import convoManager from '../../src/agent/conversation.js';
import { tellOfInterruption } from '../../src/agent/turn/interruption.js';
import { SELF_PROMPTER } from '../../src/agent/self_prompting/points.js';
import { answer } from '../helpers/slots.js';

function agentWith({ log = 'Backed away.\n', resume = null, prompting = false, waiting = false } = {}) {
    const messages = [];
    const agent = {
        name: 'Bot', last_sender: 'Steve', messages,
        actions: { resume_func: resume, waitingToStart: waiting },
        bot: { modes: { log, flushBehaviorLog() { const held = this.log; this.log = ''; return held; } } },
        handleMessage: (source, message) => { messages.push([source, message]); },
    };
    if (prompting) answer(agent, SELF_PROMPTER, { isActive: () => true });
    return agent;
}

test('the model is told what was interrupted, by what and why, with the behavior log', () => {
    const agent = agentWith();
    assert.equal(tellOfInterruption(agent, { action: 'action:collectBlocks', by: 'mob_safety', why: 'A zombie is coming at me; backing away.',
        result: { interrupted: false } }), true);
    assert.deepEqual(agent.messages, [['system', '(AUTO MESSAGE)Your previous action \'action:collectBlocks\' was interrupted by mob_safety: '
        + 'A zombie is coming at me; backing away.\nYour behavior log: Backed away.\n\nRespond accordingly.']]);
    assert.equal(agent.bot.modes.log, '', 'the log went with the message');
});

test('with nothing more to say of it, the mode is named and that is all', () => {
    const agent = agentWith({ log: '' });
    tellOfInterruption(agent, { action: 'action:goToCoordinates', by: 'unstuck' });
    assert.equal(agent.messages[0][1], '(AUTO MESSAGE)Your previous action \'action:goToCoordinates\' was interrupted by unstuck.'
        + '\nYour behavior log: \nRespond accordingly.');
});

test('it is not told when there is nothing for it to respond to, and the log is left as it was', () => {
    const quiet = [
        [agentWith(), { action: null, by: 'unstuck' }, 'the bot was idle'],
        [agentWith({ resume: () => {} }), { action: 'action:followPlayer', by: 'unstuck' }, 'the action resumes by itself'],
        [agentWith({ prompting: true }), { action: 'action:collectBlocks', by: 'unstuck' }, 'the bot is prompting itself'],
        [agentWith({ waiting: true }), { action: 'action:collectBlocks', by: 'self_preservation', result: { interrupted: false } },
            'a command is waiting to take over: the model has chosen what comes next already'],
        [agentWith(), { action: 'action:collectBlocks', by: 'unstuck', result: { interrupted: true, timedout: false } },
            'the mode was cut short by something else, which tells of it'],
    ];
    for (const [agent, what, why] of quiet) {
        assert.equal(tellOfInterruption(agent, what), false, why);
        assert.deepEqual(agent.messages, [], why);
        assert.equal(agent.bot.modes.log, 'Backed away.\n', why);
    }
});

test('a mode that ran out of its own time still has the model told: nothing else is coming', () => {
    const agent = agentWith();
    assert.equal(tellOfInterruption(agent, { action: 'action:goToCoordinates', by: 'lava_escape', why: 'I fell in lava and could not climb out.',
        result: { interrupted: true, timedout: true } }), true);
    assert.equal(agent.messages.length, 1);
});

test('in a conversation where the other bot has yet to speak, the model is told by the system', t => {
    t.mock.method(convoManager, 'inConversation', () => true);
    const agent = agentWith();
    agent.last_sender = null;
    assert.equal(tellOfInterruption(agent, { action: 'action:collectBlocks', by: 'freezing_safety' }), true);
    assert.equal(agent.messages[0][0], 'system');
});
