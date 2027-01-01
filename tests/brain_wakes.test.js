// SPDX-License-Identifier: CC0-1.0
// What wakes the Brain when nobody speaks to it: a goal that no job is working on, a usage limit that lifts, and what this
// fork adds to a death (brain_after_death.test.js has the rest).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Agent } from '../src/agent/agent.js';
import { AgentSystem } from '../src/agent/agents/system.js';
import { setSettings } from '../src/agent/settings.js';

const call = (name, args = {}) => ({ id: `${name}-call`, name, arguments: args });
const wait = ['', [call('wait')]];
const never = () => new Promise(() => {});

/**
 * An agent in Brain mode that is in the world, on a clock of its own. The Brain answers every request with `wait`
 * unless `brain` has something else in line; the Task never finishes a request.
 */
function setup(t, { brain = [], useBrain = true, config = {}, task = never } = {}) {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    setSettings({ agent_max_steps: 8, agent_max_tool_calls: 10, max_messages: 100, tool_narration: 'none', language: 'en', only_chat_with: [], ...config });
    const asked = [], said = [], turns = [];
    const agent = new Agent();
    Object.assign(agent, {
        name: 'Andy',
        bot: Object.assign(new EventEmitter(), {
            entity: { position: { x: 1, y: 64, z: -3 } }, game: { dimension: 'overworld' }, inventory: { items: () => [] },
            clearControlStates() {}, pathfinder: { stop() {} }, modes: { unPauseAll() {}, flushBehaviorLog: () => '', async update() {} },
        }),
        blocked_actions: [],
        actions: { cancelResume() {}, resumeAction() {}, stop: async () => {}, currentActionLabel: '' },
        memory_bank: { rememberPlace() {} },
        history: { add: (name, content) => { turns.push({ role: name === 'system' ? 'system' : 'user', content }); return Promise.resolve(); }, save: async () => {}, getHistory: () => [...turns] },
        routeResponse: (_to, text) => { said.push(text); return Promise.resolve(); },
        prompter: { use_brain: useBrain, profile: { use_rp_agent: false, tool_narration: 'none' }, replaceStrings: text => Promise.resolve(text),
            handleRequest: (_role, messages) => { asked.push(messages.at(-1).content); return Promise.resolve(brain.shift() ?? wait); },
            requestTools: task, promptTools: task, selectTaskModel: () => null },
    });
    agent.agentSystem = new AgentSystem(agent);
    agent.agentSystem.onSpawn();
    agent.startEvents();
    const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
    const pass = async seconds => { for (let i = 0; i < seconds; i++) { t.mock.timers.tick(1000); await settle(); } };
    const die = async (words = 'was slain by Zombie') => {
        agent.bot.emit('death');
        await agent.bot.listeners('messagestr')[0](`Andy ${words}`, 'system', { translate: 'death.attack.mob' });
        await settle();
    };
    const respawn = async () => { agent.bot.emit('spawn'); await settle(); };
    return { agent, system: agent.agentSystem, asked, said, turns, die, respawn, pass, settle };
}

test('of two jobs that deaths close together cut short, the one given last is told', async t => {
    let cancel;
    const task = () => new Promise((_resolve, reject) => { cancel = () => reject(Object.assign(new Error('Request cancelled'), { code: 'cancelled' })); });
    const { agent, system, asked, die, respawn, pass } = setup(t, { task });
    agent.prompter.cancelPending = () => cancel?.();
    await system.startDirective({ objective: 'Mine three diamonds' }, 'Player');
    await die();
    await respawn();
    await pass(2);
    await system.startDirective({ objective: 'Build a hut' }, 'Player');
    await die();
    await respawn();
    await pass(10);
    assert.equal(asked.length, 1);
    assert.match(asked[0], /Build a hut/);
    assert.doesNotMatch(asked[0], /Mine three diamonds/);
});

test('the job a player stopped is not brought up again by a death, and nobody is asked', async t => {
    const { system, asked, turns, die, respawn, pass } = setup(t);
    system.brain.goals.addGoal('armor', 'a set of diamond armor');
    await system.startDirective({ objective: 'Mine three diamonds' }, 'Player');
    await system.handleMessage('Player', 'stop');
    await die();
    await respawn();
    await pass(600);
    assert.equal(asked.length, 0);
    assert.ok(turns.some(turn => /slain by Zombie/.test(turn.content)), 'it is in the history for when the player speaks');
    await system.handleMessage('Player', 'go on then');
    assert.equal(asked.length, 1);
    await die();
    await respawn();
    await pass(10);
    assert.equal(asked.length, 2, 'a new request ends the hold');
});

test('a single agent whose answer a death cut short is asked to go on, and one that was idle is left alone', async t => {
    const heard = [];
    const { agent, system, turns, die, respawn, pass } = setup(t, { useBrain: false });
    agent.handleMessage = (source, text) => { heard.push([source, text]); return Promise.resolve(true); };
    await die();
    await respawn();
    await pass(10);
    assert.deepEqual(heard, []);
    void system.handleMessage('Player', 'build a hut');
    await pass(1);
    await die();
    await respawn();
    await pass(10);
    assert.equal(heard.length, 1);
    assert.equal(heard[0][0], 'system');
    assert.match(heard[0][1], /^You died, and are back/);
    assert.ok(turns.some(turn => /slain by Zombie/.test(turn.content)), 'what of is in the conversation');
});

test('Bedrock\'s name for what killed the bot is told in plain words', async t => {
    const { turns, die } = setup(t);
    await die('was blown up by %entity.creeper.name');
    assert.ok(turns.some(turn => /blown up by creeper/.test(turn.content)));
});

test('a goal that no job works on wakes the Brain, less and less often while nothing comes of it', async t => {
    const { system, asked, pass } = setup(t);
    await pass(120);
    assert.equal(asked.length, 0, 'an idle bot with no goal asks nothing');
    system.brain.goals.addGoal('armor', 'a set of diamond armor');
    await pass(32);
    assert.equal(asked.length, 1);
    assert.match(asked[0], /no job/i);
    assert.match(asked[0], /armor/);
    await pass(62);
    assert.equal(asked.length, 2);
    await pass(1800);
    assert.ok(asked.length >= 8 && asked.length <= 11, `${asked.length} requests in half an hour`);
});

test('a job, a player\'s word or a new job starts the waiting over; a finished or stopped goal wakes nobody', async t => {
    const { system, asked, pass } = setup(t);
    system.brain.goals.addGoal('armor', 'a set of diamond armor');
    await pass(400);
    const before = asked.length;
    await system.handleMessage('Player', 'how is it going?');
    await pass(32);
    assert.equal(asked.length, before + 2, 'asked by the player, then again after half a minute');
    system.brain.goals.complete('armor', system.agent.bot);
    await pass(600);
    assert.equal(asked.length, before + 2);
    system.brain.goals.addGoal('house', '');
    await system.handleMessage('Player', 'stop');
    await pass(600);
    assert.equal(asked.length, before + 2);
});

test('goals are left alone with timed checks off, while the bot is dead and while a usage limit holds', async t => {
    const off = setup(t, { config: { brain_check_in_seconds: 0 } });
    off.system.brain.goals.addGoal('armor', '');
    await off.pass(600);
    assert.equal(off.asked.length, 0);
    t.mock.timers.reset();

    const { agent, system, asked, die, respawn, pass } = setup(t);
    let limited = true;
    agent.prompter.usage = { available: () => !limited };
    system.brain.goals.addGoal('armor', '');
    await pass(300);
    assert.equal(asked.length, 0);
    limited = false;
    await pass(32);
    assert.equal(asked.length, 1, 'it goes on by itself once the limit lifts');
    await die();
    await pass(300);
    assert.equal(asked.length, 1);
    await respawn();
    await pass(10);
    assert.equal(asked.length, 2);
});

test('work a player stopped stays stopped over a restart', async t => {
    const { system, asked, pass } = setup(t);
    system.brain.goals.addGoal('armor', '');
    await system.handleMessage('Player', 'stop');
    const saved = system.snapshot();
    system.held = false;
    system.restore(saved);
    system.onSpawn();
    await pass(600);
    assert.equal(asked.length, 0);
});

test('a server that tells nobody of a death still has the Brain woken, and its goals taken up again', async t => {
    const { agent, system, asked, respawn, pass } = setup(t);
    system.brain.goals.addGoal('armor', '');
    agent.bot.emit('death');
    await respawn();
    await pass(10);
    assert.equal(asked.length, 1);
    assert.match(asked[0], /You died, and are back\./);
    await pass(40);
    assert.equal(asked.length, 2, 'the goal is watched again');
});

test('what a player has the bot do by command is theirs until it ends, and no goal takes its place', async t => {
    const { agent, system, asked, pass } = setup(t);
    system.brain.goals.addGoal('armor', '');
    await pass(20);
    Object.assign(agent.actions, { executing: true, currentActionLabel: 'action:stay' });
    await pass(600);
    assert.equal(asked.length, 0, 'while it runs');
    Object.assign(agent.actions, { executing: false, currentActionLabel: '', resume_func: () => {} });
    await pass(600);
    assert.equal(asked.length, 0, 'while it waits to be gone on with, as a follow does after a fight');
    agent.actions.resume_func = null;
    await pass(20);
    assert.equal(asked.length, 0, 'the wait begins once it has ended');
    await pass(12);
    assert.equal(asked.length, 1);
});

test('what the bot does by itself puts a goal off no longer than it takes', async t => {
    const { agent, system, asked, pass } = setup(t);
    system.brain.goals.addGoal('armor', '');
    for (let i = 0; i < 3; i++) {
        await pass(8);
        Object.assign(agent.actions, { executing: true, currentActionLabel: 'mode:torch_placing' });
        await pass(2);
        assert.equal(asked.length, 0, 'not in the middle of it');
        Object.assign(agent.actions, { executing: false, currentActionLabel: '' });
    }
    await pass(2);
    assert.equal(asked.length, 1);
});

test('work a usage limit cut short is not taken up over what a player has the bot do by command', async t => {
    const { agent, system, asked, pass } = setup(t);
    system.limited = { directive: { objective: 'Mine three diamonds' }, source: 'Player' };
    agent.actions.resume_func = () => {};
    await pass(60);
    assert.equal(asked.length, 0);
    agent.actions.resume_func = null;
    await pass(2);
    assert.equal(asked.length, 1);
    assert.match(asked[0], /Mine three diamonds/);
});

test('a note that a job a usage limit cut short had not read is given back with the job, once the limit lifts', async t => {
    let fail;
    const { system, asked, pass, settle } = setup(t);
    t.mock.method(console, 'warn', () => {});
    system.task.performTask = () => new Promise((_resolve, reject) => { fail = reject; });
    await system.startDirective({ objective: 'Mine three diamonds' }, 'Player');
    system.queue.enqueue({ source: 'Player', message: 'Leave the gold', type: 'context' });
    fail(Object.assign(new Error('Model usage budget reached'), { code: 'budget_exhausted' }));
    await settle();
    await pass(3);
    assert.equal(asked.length, 1);
    assert.match(asked[0], /usage limit.*Mine three diamonds.*before it read this from you: Leave the gold/s);
});

test('a restart or a cleared chat ends the work in hand and leaves the goals to be taken up; a stop holds them, over a restart too', async t => {
    for (const command of ['!restart', '!clearChat']) {
        let answer;
        const { agent, system, asked, pass } = setup(t, { task: () => new Promise(resolve => { answer = resolve; }) });
        system.brain.goals.addGoal('armor', '');
        await system.startDirective({ objective: 'Mine three diamonds' }, 'Player');
        await pass(1);
        await agent.runUserCommand('Player', command, async () => {});
        answer(['', []]); // the request under way comes back to stopped work
        assert.equal(system.currentDirective, null, command);
        await pass(35);
        assert.equal(asked.length, 1, command);
        await agent.runUserCommand('Player', '!stop', async () => {});
        await agent.runUserCommand('Player', command, async () => {});
        assert.equal(system.held, true, command);
        await pass(600);
        assert.equal(asked.length, 1, command);
        t.mock.timers.reset();
    }
});

test('a job a death ended is told as that, not as stopped', async t => {
    for (const [outcome, end] of [['died', ({ die }) => die()], ['stopped', ({ system }) => system.handleMessage('Player', 'stop')]]) {
        const work = setup(t), told = [];
        work.system.events.on('directive', ({ previous, last }) => { if (previous) told.push(last.outcome); });
        await work.system.startDirective({ objective: 'Mine three diamonds' }, 'Player');
        await end(work);
        assert.deepEqual(told, [outcome]);
        assert.equal(work.system.lastDirective.outcome, outcome);
        t.mock.timers.reset();
    }
});

test('news of a player\'s job stays theirs when an event of the bot\'s own comes with it, so an answer that went nowhere is told', async t => {
    for (const order of [['Sam', 'system'], ['system', 'Sam']]) {
        t.mock.timers.reset();
        const { system, turns, asked, pass } = setup(t, { brain: [['The bridge is done, Sam.', [call('wait')]]] });
        for (const source of order) system.wake(source, source === 'Sam' ? 'Task done: the bridge' : 'Night is falling.', { kind: source });
        await pass(2);
        assert.match(asked[0], /the bridge[^]*Night|Night[^]*the bridge/);
        const results = [...turns, ...system.brain.message_history].map(turn => turn.content).join('\n');
        assert.match(results, /What you wrote was not sent to the player/, order.join());
    }
});

test('a note that comes while the Brain\'s calls are carried out never parts a call from its result', async t => {
    const { agent, system, turns, settle } = setup(t, { brain: [['', [call('stopTask'), call('wait')]]] });
    let halted;
    agent.actions.stop = () => new Promise(resolve => { halted = resolve; });
    const turn = system.handleMessage('Player', 'What now?');
    await settle();
    await system.recordWorldEvent('You died.');
    await system.recordWorldEvent('It is raining.');
    halted();
    await turn;
    const history = system.brain.message_history;
    const asked = history.findIndex(each => each.tool_calls);
    assert.deepEqual(history.slice(asked + 1, asked + 3).map(each => [each.role, each.name]), [['tool', 'stopTask'], ['tool', 'wait']], 'a provider refuses anything in between, at every request from then on');
    const notes = history.filter(each => each.role === 'system').map(each => each.content);
    assert.deepEqual(notes, ['You died.', 'It is raining.'], 'both are told, in order');
    assert.equal(turns.filter(each => each.role === 'system').length >= 2, true);
    await system.recordWorldEvent('It is day.');
    assert.equal(history.at(-1).content, 'It is day.', 'with no call open a note goes at the end');
});
