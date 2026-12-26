// SPDX-License-Identifier: CC0-1.0
// A usage limit is spoken of once: when it is nearly used up, when it is reached and when the bot can go on. What it cut
// short is taken up again then.
import test from 'node:test';
import assert from 'node:assert/strict';
import budget, { BudgetNotices } from '../../src/agent/budget/index.js';
import { runAlone } from '../../src/agent/framework/index.js';
import { UsageMeter } from '../../src/models/usage.js';
import { offerMessage } from '../../src/agent/turn/message.js';
import { agentOn, completion, openaiModel } from '../helpers/model_stub.js';
import { tempDir } from '../helpers/temp_dir.js';

const root = process.cwd();
test.before(() => process.chdir(tempDir('budget-notices-')));
test.after(() => process.chdir(root));
test.beforeEach(t => { t.mock.method(console, 'warn', () => {}); });

const MINUTE = 60000;
const spend = (meter, tokens, cost = null) => meter.record({ usage: { input_tokens: tokens, output_tokens: 0, ...(cost === null ? {} : { cost }) } });

test('the meter says how much of each limit is used, how things stand and when that is over', () => {
    let now = new Date(2026, 0, 5, 14, 0).getTime();
    const meter = new UsageMeter({ usd_per_day: 1, tokens_per_hour: 1000 }, { now: () => now });
    spend(meter, 500, 0.5);
    assert.deepEqual(meter.snapshot().limits, [{ name: 'usd_per_day', limit: 1, used: 0.5, share: 0.5 }, { name: 'tokens_per_hour', limit: 1000, used: 500, share: 0.5 }]);
    assert.deepEqual([meter.snapshot().state, meter.snapshot().resumes_at], ['ok', null]);
    now += 10 * MINUTE;
    spend(meter, 500, 0.1);
    assert.deepEqual([meter.snapshot().state, meter.snapshot().resumes_at], ['paused', now + 50 * MINUTE], 'the first half leaves the hour then');
    now += 45 * MINUTE;
    spend(meter, 10, 0.5);
    assert.deepEqual([meter.snapshot().state, meter.snapshot().resumes_at], ['paused', new Date(2026, 0, 6).getTime()], 'the day is used up as well');
    for (const key of ['calls', 'session_cost_usd', 'day_cost_usd', 'tokens_last_hour', 'unmetered_calls', 'unpriced_calls', 'estimated_calls', 'roles']) assert.ok(key in meter.snapshot(), key);
    const session = new UsageMeter({ usd_per_session: 1 });
    spend(session, 1, 1);
    assert.deepEqual([session.snapshot().state, session.snapshot().resumes_at], ['paused', null]);
    const uncounted = new UsageMeter({ tokens_per_hour: 100 }, { now: () => now });
    uncounted.record({});
    assert.deepEqual([uncounted.snapshot().state, uncounted.snapshot().resumes_at], ['unmeasured', now + 60 * MINUTE]);
    assert.deepEqual(new UsageMeter().snapshot().limits, []);
});

test('work nobody asked for waits for room below the limit, and only the limit that was reached holds it', () => {
    let now = new Date(2026, 0, 5, 14, 0).getTime();
    const meter = new UsageMeter({ usd_per_day: 1, tokens_per_hour: 1000 }, { now: () => now });
    spend(meter, 100, 0.9);
    now += MINUTE;
    spend(meter, 500, 0);
    now += MINUTE;
    spend(meter, 400, 0);
    assert.equal(meter.available(), false);
    now += 58 * MINUTE;
    assert.doesNotThrow(() => meter.assertAvailable(), 'a player\'s request goes out');
    assert.equal(meter.available(), false, 'at nine tenths it would stop again at once');
    now += MINUTE;
    assert.equal(meter.available(), true, 'the day\'s limit is nearly used up, and was never reached');
});

test('one line near a limit, one at it and one when it is over, however often it is looked at', () => {
    let now = new Date(2026, 0, 5, 14, 0).getTime();
    const meter = new UsageMeter({ tokens_per_hour: 1000 }, { now: () => now }), said = [];
    const notices = new BudgetNotices(meter, text => said.push(text), () => ['Player', 'ADMIN'], () => now);
    const look = () => { for (let i = 0; i < 3; i++) notices.check(); return said.splice(0); };
    spend(meter, 790);
    assert.deepEqual(look(), []);
    now += 20 * MINUTE;
    spend(meter, 30);
    assert.deepEqual(look(), ['I\'ve used 82% of my usage limit for this hour.']);
    spend(meter, 200);
    assert.deepEqual(look(), ['I\'ve reached my usage limit for this hour, so I\'m pausing for about 40 minutes.']);
    notices.spokenTo('Player');
    assert.deepEqual(said, [], 'they heard it');
    notices.spokenTo('Late');
    notices.spokenTo('Late');
    assert.deepEqual(said.splice(0), ['I\'ve reached my usage limit for this hour, so I\'m pausing for about 40 minutes.']);
    now += 41 * MINUTE;
    assert.deepEqual(look(), ['I\'m under my usage limit again, so I can go on.']);
    notices.spokenTo('Late');
    assert.deepEqual(said, []);
});

test('what can\'t be measured and what only a restart ends are said as they are', () => {
    const lines = (config, response) => {
        const meter = new UsageMeter(config), said = [];
        meter.record(response);
        new BudgetNotices(meter, text => said.push(text), () => []).check();
        return said;
    };
    assert.deepEqual(lines({ usd_per_session: 1 }, { usage: { input_tokens: 1, output_tokens: 1 } }), ['I can\'t tell how much my model uses, so I\'m pausing to keep to my usage limit.']);
    assert.deepEqual(lines({ usd_per_session: 1 }, { usage: { input_tokens: 1, output_tokens: 1, cost: 2 } }), ['I\'ve reached my usage limit for this session, so I\'m pausing until I am restarted or the limit is raised.']);
});

/** An agent with a limit of 100 tokens an hour, on a clock of its own; a reply costs 15. */
function limited(t, models, profile = {}) {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: new Date(2026, 0, 5, 14, 0).getTime() });
    const agent = agentOn(models, { profile: { usage_budget: { tokens_per_hour: 100 }, brain_check_in_seconds: 0, ...profile } });
    agent.handleMessage = (source, message) => agent.agentSystem.handleMessage(source, message);
    runAlone(budget, agent, { config: {} });
    agent.agentSystem.ready = true;
    t.after(() => agent.agentSystem.cancelTask());
    const settle = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
    const pass = async minutes => { t.mock.timers.tick(minutes * MINUTE); agent.agentSystem.tick(); await settle(); t.mock.timers.tick(300); await settle(); };
    return { agent, system: agent.agentSystem, pass, spend: tokens => spend(agent.prompter.usage, tokens), settle };
}

test('a job a limit cut short is no failure, and the Brain is told of it when the limit lifts, goal or no goal', async t => {
    const brain = openaiModel('b', [completion('', [['directTask', '{"objective":"Mine three diamonds"}']]), completion('', [['wait']])]);
    const task = openaiModel('t', [() => { spend(agent.prompter.usage, 90); return completion('', [['stats']]); }]);
    const { agent, system, pass, settle } = limited(t, { chat: brain, task }, { use_brain_agent: true });
    await system.handleMessage('Player', 'Get me diamonds');
    await system.activeTask;
    await settle();
    assert.deepEqual([system.lastDirective.outcome, task.sent.length], ['paused', 1]);
    assert.deepEqual([agent.said, agent.opened], [[], ['I\'ve reached my usage limit for this hour, so I\'m pausing for about 60 minutes.']]);
    assert.equal(system.snapshot().directive.objective, 'Mine three diamonds', 'a restart finds it too');
    await pass(30);
    assert.equal(brain.sent.length, 1);
    await system.handleMessage('Player', 'and?');
    assert.equal(agent.said.length + agent.opened.length, 1, 'it is not said again');
    await pass(31);
    assert.equal(brain.sent.length, 2);
    assert.match(brain.sent[1].messages.findLast(turn => /lifted/.test(turn.content)).content, /^Player: \[Supervision event\] The usage limit that paused you has lifted\. It cut this job short: Mine three diamonds/);
    await pass(5);
    assert.equal(brain.sent.length, 2, 'once');
});

test('a player\'s stop drops what was waiting for the limit', async t => {
    const brain = openaiModel('b', [completion('hi')]);
    const { system, pass, spend: use } = limited(t, { chat: brain }, { use_brain_agent: true });
    use(100);
    await system.handleMessage('Player', 'Get me diamonds');
    await system.handleMessage('Player', 'stop');
    await pass(61);
    assert.equal(brain.sent.length, 0);
});

test('a single agent goes on with what it was asked', async t => {
    const model = openaiModel('m', [completion('Here I am.')]);
    const { agent, system, pass, spend: use } = limited(t, { chat: model });
    use(100);
    await system.handleMessage('Player', 'come here');
    await pass(61);
    assert.equal(model.sent.length, 1);
    assert.match(agent.opened.join('\n'), /reached.*\n.*under my usage limit again/);
    assert.deepEqual(agent.said, ['Here I am.']);
});

test('someone who comes while it is paused is told when they speak to it, on text commands too', async t => {
    const { agent, spend: use } = limited(t, { chat: openaiModel('m') });
    use(100);
    const speak = async source => { await offerMessage(agent, source, 'hello'); };
    await speak('Player');
    await speak('Late');
    await speak('Late');
    assert.equal(agent.opened.length, 2);
});

test('without a limit nothing is said, and one that is set while the bot plays is spoken of', () => {
    const usage = new UsageMeter({}), said = [];
    const notices = new BudgetNotices(usage, text => said.push(text), () => []);
    usage.record({ usage: { cost: 0.9, prompt_tokens: 10 } });
    notices.check();
    assert.deepEqual(said, []);
    usage.setBudget({ usd_per_session: 1 });
    notices.check();
    assert.deepEqual(said, ["I've used 90% of my usage limit for this session."]);
});
