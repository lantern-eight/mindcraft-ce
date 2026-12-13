// SPDX-License-Identifier: CC0-1.0
// The action layer: every action the agent's runner starts goes through the action pipeline, where modules add
// to its result or refuse it (src/agent/action/points.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { ActionManager } from '../../src/agent/action_manager.js';
import { ACTION } from '../../src/agent/action/points.js';
import { Refusal } from '../../src/agent/framework/index.js';
import { attach } from '../helpers/attach.js';

function agentWithRunner() {
    const bot = Object.assign(new EventEmitter(), { output: '', interrupt_code: false });
    const agent = { bot, clearBotLogs: () => { bot.output = ''; bot.interrupt_code = false; }, requestInterrupt: () => {}, self_prompter: null };
    agent.actions = new ActionManager(agent);
    return agent;
}
/** Adds `word` to the end of a result's message. */
const adding = word => async (next, ...args) => {
    const result = await next(...args);
    return { ...result, message: `${result.message} ${word}` };
};

test('with nothing standing in it, an action is the runner\'s own work', async () => {
    const agent = agentWithRunner();
    const result = await agent.actions.runAction('action:test', async () => { agent.bot.output += 'dug 3'; });
    assert.deepEqual([result.status, result.message, result.success], ['ok', 'dug 3', true]);
});

test('what modules add to a result is added from the inside out: the action\'s own notes, then the news', async () => {
    const agent = agentWithRunner();
    // Attached news first: the bands say where each stands, not the order they came in.
    attach(agent, ctx => ctx.intercept(ACTION, 'news', adding('+news')));
    attach(agent, ctx => ctx.intercept(ACTION, 'notes', adding('+notes')));
    const result = await agent.actions.runAction('action:test', async () => { agent.bot.output += 'done'; });
    assert.equal(result.message, 'done +notes +news');
});

test('a refused action is never started, answers a blocked result with the reason, and still gets the news', async () => {
    const agent = agentWithRunner();
    let broken = 'the bot is an operator';
    attach(agent, ctx => ctx.intercept(ACTION, 'notes', adding('+notes')));
    attach(agent, ctx => ctx.intercept(ACTION, 'guard', (next, ...args) => {
        if (broken) throw new Refusal(`Refused: ${broken}.`, { code: 'house_rule' });
        return next(...args);
    }));
    attach(agent, ctx => ctx.intercept(ACTION, 'news', adding('+news')));
    const started = [];
    agent.bot.on('action_start', ({ action }) => started.push(action));
    let ran = false;
    const refused = await agent.actions.runAction('action:test', async () => { ran = true; });
    assert.deepEqual(refused, { status: 'blocked', text: 'Refused: the bot is an operator.', code: 'house_rule', success: false,
        message: 'Refused: the bot is an operator. +news', interrupted: false, timedout: false });
    assert.equal(ran, false);
    assert.deepEqual(started, [], 'the runner never heard of it');

    broken = null;
    const allowed = await agent.actions.runAction('action:test', async () => { ran = true; });
    assert.equal(ran, true);
    assert.equal(allowed.message, ' +notes +news');
});

test('a mode\'s action and a resumed one go the same way as a command\'s', async () => {
    const agent = agentWithRunner();
    const seen = [];
    attach(agent, ctx => ctx.intercept(ACTION, 'guard', (next, label, ...rest) => { seen.push(label); return next(label, ...rest); }));
    await agent.actions.runAction('mode:torch_placing', async () => {});
    await agent.actions.runAction('action:followPlayer', async () => {}, { resume: true });
    await agent.actions.resumeAction();
    assert.deepEqual(seen, ['mode:torch_placing', 'action:followPlayer', 'action:followPlayer']);
});
