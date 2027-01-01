// SPDX-License-Identifier: CC0-1.0
// Simple things the Brain does itself: a job of a few fixed commands, with no Task model, that ends its turn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { AgentSystem } from '../../src/agent/agents/system.js';
import { brainToolsOf } from '../../src/agent/agents/brain.js';
import { COMMANDS } from '../../src/agent/commands/points.js';
import { NEWS } from '../../src/agent/turn/points.js';
import { askerOf } from '../../src/agent/turn/asker.js';
import { installQuickActions } from '../../src/agent/quick_actions/install.js';
import { toolResult } from '../../src/agent/tool_result.js';
import { setSettings } from '../../src/agent/settings.js';
import { attach } from '../helpers/attach.js';

const call = (name, args = {}) => ({ id: `${name}-${Math.random()}`, name, arguments: args });
const settle = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
const quick = (...steps) => call('quickAction', { steps: steps.map(([action, args]) => ({ action, args })) });

/** A Brain with these replies, and commands that are recorded in place of what they do. */
function setup(t, { replies = [], results = {}, config = {}, blocked = [] } = {}) {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
    t.mock.method(console, 'warn', () => {});
    setSettings({ agent_max_steps: 8, agent_max_tool_calls: 10, max_messages: 100, tool_narration: 'none' });
    const asked = [], ran = [], said = [];
    const agent = { name: 'Andy', blocked_actions: blocked, bot: Object.assign(new EventEmitter(), { inventory: { items: () => [] } }),
        actions: { stopped: 0, stop() { this.stopped++; return Promise.resolve(); }, cancelResume() { this.resume_func = null; } }, isIdle: () => true,
        history: { add: () => Promise.resolve(), save: () => Promise.resolve() }, routeResponse: (_to, text) => { said.push(text); return Promise.resolve(); },
        prompter: { use_brain: true, profile: { use_rp_agent: false }, selectTaskModel: () => null,
            // The Task's model never answers, until its request is cancelled.
            requestTools: () => new Promise((_, reject) => { agent.prompter.cancelPending = () => reject(new Error('Request cancelled')); }),
            handleRequest: (_role, messages) => { asked.push(messages.at(-1).content); return Promise.resolve(['', replies.shift() ?? [call('wait')]]); } } };
    // The real commands, with what they do replaced: goToPlayer and the like walk a real bot.
    const stand = (name, params) => attach(agent, ctx => ctx.register(COMMANDS, { name: `!${name}`, description: `Does ${name}. And more.`, params,
        perform: async (_agent, ...args) => { ran.push([name, ...args, askerOf(agent).behind().by]); return await (results[name]?.(...args) ?? toolResult('ok', `${name} done.`)); } }, { action: true, replace: true }));
    stand('goToPlayer', { player_name: { type: 'string', description: 'Who.' }, closeness: { type: 'float', description: 'How close.', domain: [0, Infinity] } });
    stand('givePlayer', { player_name: { type: 'string', description: 'Who.' }, item_name: { type: 'string', description: 'What.' }, num: { type: 'int', description: 'How many.' } });
    stand('followPlayer', { player_name: { type: 'string', description: 'Who.' }, follow_dist: { type: 'float', description: 'How far.', optional: true }, seconds: { type: 'int', description: 'How long.', optional: true } });
    stand('stay', { type: { type: 'int', description: 'How long.' } });
    stand('shelter', {}); // another module's, there when that one is on
    const system = agent.agentSystem = new AgentSystem(agent);
    system.onSpawn();
    installQuickActions(agent, { config: { quick_actions: true, ...config } });
    return { agent, system, asked, ran, said, pass: async ms => { for (let gone = 0; gone < ms; gone += 250) { t.mock.timers.tick(250); await settle(); } } };
}

test('a simple order takes one request: it is done with no Task, and the Brain is not asked again', async t => {
    const { system, asked, ran, said, pass } = setup(t, { replies: [[call('say', { message: 'Coming.' }), quick(['goToPlayer', { player_name: 'Sam' }], ['givePlayer', { player_name: 'Sam', item_name: 'bread', num: 2 }])]] });
    await system.handleMessage('Sam', 'come here and give me 2 bread');
    await pass(1000);
    assert.deepEqual(ran, [['goToPlayer', 'Sam', 3, 'Sam'], ['givePlayer', 'Sam', 'bread', 2, 'Sam']], 'in order, for Sam');
    assert.deepEqual(said, ['Coming.']);
    assert.equal(asked.length, 1);
    assert.equal(system.currentDirective, null);
    assert.equal(system.lastDirective.outcome, 'done');
});

test('what the Brain can do itself, and how, is in the tool\'s words', t => {
    const { agent } = setup(t, { blocked: ['!goToBed'] });
    const { description, parameters } = brainToolsOf(agent).find(tool => tool.function.name === 'quickAction').function;
    assert.match(description, /goToPlayer\(player_name, closeness\?\): Does goToPlayer\.\n/);
    assert.match(description, /shelter\(\): Does shelter\./);
    assert.doesNotMatch(description, /goToBed|collectBlocks|And more/);
    assert.match(description, /stop following or staying[^.]*stopTask/);
    assert.match(description, /told if it fails or cut a job short, and when it was your own idea, once nothing is left to do\./);
    assert.deepEqual(parameters.required, ['steps']);
});

test('one that fails ends the rest, and the Brain is told why', async t => {
    const { system, asked, ran, pass } = setup(t, { replies: [[quick(['goToPlayer', { player_name: 'Sam' }], ['givePlayer', { player_name: 'Sam', item_name: 'bread', num: 2 }])]],
        results: { goToPlayer: () => toolResult('failed', 'Could not find Sam.', 'no_player') } });
    await system.handleMessage('Sam', 'come here');
    await pass(1000);
    assert.equal(ran.length, 1);
    assert.equal(asked.length, 2);
    assert.match(asked[1], /blocked[^]*Could not find Sam/);
});

test('a mistake in the steps is told at once, and the job under way goes on', async t => {
    const { system, ran } = setup(t);
    await system.startDirective({ objective: 'Dig a tunnel' }, 'Sam');
    const apply = (...steps) => system.apply(quick(...steps), 'Sam');
    await assert.rejects(apply(['collectBlocks', { type: 'dirt' }]), /can't do collectBlocks yourself.*directTask/);
    await assert.rejects(apply(['goToPlayer', {}]), /player_name/);
    await assert.rejects(apply(['goToPlayer', { player_name: 'Sam', speed: 3 }]), /speed/);
    await assert.rejects(apply(), /one to four/);
    await assert.rejects(apply(...Array(5).fill(['goToPlayer', { player_name: 'Sam' }])), /one to four/);
    assert.equal(system.currentDirective.objective, 'Dig a tunnel');
    assert.deepEqual(ran, []);
});

test('it takes the place of a job under way, which the Brain hears of when it is done', async t => {
    const { agent, system, asked, ran, pass } = setup(t);
    await system.startDirective({ objective: 'Dig a tunnel' }, 'Sam');
    const told = await system.apply(quick(['goToPlayer', { player_name: 'Sam' }]), 'Sam');
    assert.match(told, /stopped.*Dig a tunnel/);
    assert.ok(agent.actions.stopped >= 1);
    await pass(1000);
    assert.equal(ran.length, 1);
    assert.equal(asked.length, 1);
    assert.match(asked[0], /Task done[^]*cut short: Dig a tunnel/);
});

test('a player\'s stop ends it, and what it was to do next is not done', async t => {
    let arrive;
    const { system, asked, ran, pass } = setup(t, { results: { goToPlayer: () => new Promise(resolve => { arrive = () => resolve(toolResult('ok', 'There.')); }) } });
    await system.apply(quick(['goToPlayer', { player_name: 'Sam' }], ['givePlayer', { player_name: 'Sam', item_name: 'bread', num: 2 }]), 'Sam');
    await settle();
    await system.handleMessage('Sam', 'stop');
    arrive();
    await pass(1000);
    assert.deepEqual(ran.map(([name]) => name), ['goToPlayer']);
    assert.equal(system.lastDirective.outcome, 'stopped');
    assert.equal(asked.length, 0);
});

test('a stay it gives no time for ends by itself, so the bot does not stand there for good', async t => {
    const { system, ran, pass } = setup(t);
    await system.apply(quick(['stay', {}]), 'Sam');
    await pass(500);
    await system.apply(quick(['stay', { type: -1 }]), 'Sam');
    await pass(500);
    assert.deepEqual(ran.map(([name, seconds]) => [name, seconds]), [['stay', 300], ['stay', -1]]);
});

test('a stop while the job before it winds down is not walked over', async t => {
    const { agent, system, ran, said, pass } = setup(t);
    await system.startDirective({ objective: 'Dig a tunnel' }, 'Sam');
    let halted;
    agent.actions.stop = () => new Promise(resolve => { halted = resolve; });
    const generation = system.generation;
    const applied = system.apply(quick(['goToPlayer', { player_name: 'Sam' }]), 'Sam', () => generation !== system.generation);
    await settle();
    const stopping = halted;
    agent.actions.stop = () => Promise.resolve();
    await system.handleMessage('Sam', 'stop');
    stopping();
    assert.match(await applied, /not begun/);
    await pass(1000);
    assert.deepEqual(ran, []);
    assert.equal(system.currentDirective, null);
    assert.ok(said.includes('Stopped.'));
});

test('a job cut short is not forgotten when one short order follows another', async t => {
    // A walk that lasts until it is stopped.
    const { agent, system, asked, pass } = setup(t, { results: { goToPlayer: () => new Promise(resolve => {
        agent.actions.stop = () => { resolve(toolResult('cancelled', 'Action cancelled', 'interrupted')); return Promise.resolve(); };
    }) } });
    await system.startDirective({ objective: 'Dig a tunnel' }, 'Sam');
    await system.apply(quick(['goToPlayer', { player_name: 'Sam' }]), 'Sam');
    assert.match(await system.apply(quick(['givePlayer', { player_name: 'Bob', item_name: 'bread', num: 1 }]), 'Sam'), /Dig a tunnel/);
    await pass(1000);
    assert.match(asked[0], /cut short: Dig a tunnel/);
    await system.apply(quick(['goToPlayer', { player_name: 'Sam' }]), 'Sam');
    await system.startDirective({ objective: 'Chop wood', replace: true }, 'Sam');
    assert.deepEqual(system.currentDirective.cut, [], 'nothing was cut short this time');
});

test('what each step came to is told to those who listen, and read by the Brain at its next turn', async t => {
    const { agent, system, asked, pass } = setup(t, { replies: [[quick(['givePlayer', { num: 2, item_name: 'bread', player_name: 'Sam' }])]] });
    const told = [], news = [];
    system.events.on('tool_end', ({ call, result, ms }) => told.push([call.name, call.arguments, result.status, typeof ms]));
    attach(agent, ctx => ctx.register(NEWS, { name: 'test', fresh: () => news.splice(0) }));
    await system.handleMessage('Sam', 'give me 2 bread');
    news.push('The chest here is gone.');
    assert.equal(system.currentDirective.objective, 'givePlayer(Sam, bread, 2)', 'in the command\'s own order');
    await pass(1000);
    assert.deepEqual(told, [['givePlayer', { player_name: 'Sam', item_name: 'bread', num: 2 }, 'ok', 'number']]);
    assert.equal(asked.length, 1);
    await system.handleMessage('Sam', 'thanks');
    assert.match(asked[1], /The chest here is gone/);
});

test('a job given while a short order is under way begins once that is done', async t => {
    for (const ends of ['ok', 'failed', 'stopped']) {
        t.mock.timers.reset();
        let arrive;
        const { agent, system, asked, pass } = setup(t, { results: { goToPlayer: () => new Promise(resolve => { arrive = () => resolve(toolResult(ends === 'failed' ? 'failed' : 'ok', 'Sam is gone.')); }) } });
        await system.startDirective({ objective: 'Dig a tunnel' }, 'Sam');
        await system.apply(quick(['goToPlayer', { player_name: 'Sam' }]), 'Sam');
        await settle();
        const halts = agent.actions.stopped;
        assert.match(await system.apply(call('directTask', { objective: 'Find sheep', briefing: 'They are east.' }), 'Sam'), /once this is done: goToPlayer\(Sam/);
        assert.match(system.currentDirective.objective, /^goToPlayer/);
        if (ends === 'stopped') await system.handleMessage('Sam', 'stop');
        arrive();
        await pass(1000);
        if (ends === 'stopped') { assert.equal(system.currentDirective, null); continue; }
        assert.equal(agent.actions.stopped, halts, 'the walk was left to end');
        assert.equal(system.currentDirective.objective, 'Find sheep');
        assert.equal(system.currentDirective.briefing, 'They are east.');
        assert.deepEqual(system.currentDirective.cut.map(({ objective }) => objective), ['Dig a tunnel'], 'the job that waits is brought up after this one');
        assert.equal(asked.length, ends === 'ok' ? 0 : 1);
        if (ends === 'failed') { assert.match(asked[0], /blocked[^]*Sam is gone/); assert.doesNotMatch(asked[0], /cut short/); }
    }
});

/** A walk to someone that ends when it is told to, or stopped. */
function walk(agent, { status = 'ok', text = 'Here.' } = {}) {
    const at = { arrive: null };
    at.go = () => new Promise(resolve => {
        at.arrive = () => resolve(toolResult(status, text));
        agent().actions.stop = () => { resolve(toolResult('cancelled', 'Action cancelled', 'interrupted')); return Promise.resolve(); };
    });
    return at;
}

test('of two jobs given while a short order is under way the later one comes, and the Brain reads which it replaces', async t => {
    let at = null;
    const { agent, system, pass } = setup(t, { results: { goToPlayer: () => at.go() } });
    at = walk(() => agent);
    await system.apply(quick(['goToPlayer', { player_name: 'Sam' }]), 'Sam');
    await settle();
    assert.doesNotMatch(await system.apply(call('directTask', { objective: 'Find sheep' }), 'Sam'), /replaces/);
    assert.match(await system.apply(call('directTask', { objective: 'Light the cave' }), 'Sam'), /once this is done: goToPlayer[^]*replaces[^]*: Find sheep/);
    at.arrive();
    await pass(1000);
    assert.equal(system.currentDirective.objective, 'Light the cave');
});

test('a short order that fails with a job behind it says that this one begins, and leaves for its end what is told when nothing is under way', async t => {
    for (const broken of [false, true]) {
        t.mock.timers.reset();
        const { system, asked, pass } = setup(t, { replies: [[quick(['goToPlayer', { player_name: 'Sam' }]), call('directTask', { objective: 'Find sheep' })]],
            results: { goToPlayer: () => toolResult('failed', 'Sam is gone.') } });
        if (broken) system.task.performSteps = () => Promise.reject(new Error('Sam is gone.'));
        await system.handleMessage('Sam', 'come here, and then get me some wool');
        await settle();
        await pass(1000);
        assert.equal(asked.length, 2);
        assert.match(asked[1], /Sam is gone[^]*Under way now: Find sheep/);
        assert.doesNotMatch(asked[1], /No job is under way|asked for this/);
        assert.equal(system.currentDirective?.objective, 'Find sheep');
        assert.match(system.nothingUnderWay(), /get me some wool/);
    }
});

test('a short order that ends early names the job it had cut short, and the one that was to come after it', async t => {
    for (const ends of ['death', 'restart', 'another', 'stopped']) {
        t.mock.timers.reset();
        let at = null;
        const first = setup(t, { results: { goToPlayer: () => at.go() } }), { agent, system } = first;
        at = walk(() => agent);
        await system.startDirective({ objective: 'Dig a tunnel' }, 'Sam');
        await system.apply(quick(['goToPlayer', { player_name: 'Sam' }]), 'Sam');
        await settle();
        await system.apply(call('directTask', { objective: 'Find sheep' }), 'Sam');
        const told = {
            stopped: () => system.apply(call('stopTask'), 'Sam'),
            another: () => system.apply(quick(['givePlayer', { player_name: 'Sam', item_name: 'bread', num: 1 }]), 'Sam'),
            async death() {
                system.died();
                await agent.actions.stop();
                await settle();
                system.respawned();
                await first.pass(8000);
                return first.asked[0];
            },
            async restart() {
                const saved = JSON.parse(JSON.stringify(system.snapshot()));
                t.mock.timers.reset();
                const second = setup(t);
                second.system.restore(saved);
                second.system.onSpawn();
                await second.pass(1000);
                return second.asked[0];
            },
        };
        assert.match(`${ends}: ${await told[ends]()}`, /Find sheep; Dig a tunnel/);
    }
});

test('more for the work under way waits for a short order that lasts, which no model is at to read it', async t => {
    const { system, pass } = setup(t, { results: { shelter: () => new Promise(() => {}) } });
    await system.apply(quick(['shelter', {}]), 'Sam');
    await settle();
    assert.match(await system.apply(call('directTask', { objective: 'Smelt the iron', replace: false }), 'Sam'), /once this is done: shelter/);
    await pass(1000);
    assert.match(system.currentDirective.objective, /^shelter/);
    assert.equal(system.currentDirective.next.args.objective, 'Smelt the iron');
});

test('a job does not wait for a short order that lasts all night', async t => {
    const { agent, system, pass } = setup(t, { results: { shelter: () => new Promise(resolve => {
        agent.actions.stop = () => { resolve(toolResult('cancelled', 'Action cancelled', 'interrupted')); return Promise.resolve(); };
    }) } });
    await system.apply(quick(['shelter', {}]), 'Sam');
    assert.match(await system.apply(call('directTask', { objective: 'Get away from the creeper' }), 'Sam'), /replaces[^]*shelter/);
    await pass(1000);
    assert.equal(system.currentDirective.objective, 'Get away from the creeper');
});

test('how long a job waits for a follow or a stay goes by the time it was given', async t => {
    for (const [action, args, begins] of [['followPlayer', { player_name: 'Sam', seconds: 300 }, 'at once'], ['followPlayer', { player_name: 'Sam', seconds: 10 }, 'after it'], ['stay', { type: 10 }, 'after it'], ['stay', {}, 'at once'], ['stay', { type: -1 }, 'at once']]) {
        t.mock.timers.reset();
        const { agent, system } = setup(t, { results: { [action]: () => new Promise(resolve => {
            agent.actions.stop = () => { resolve(toolResult('cancelled', 'Action cancelled', 'interrupted')); return Promise.resolve(); };
        }) } });
        await system.apply(quick([action, args]), 'Sam');
        await settle();
        assert.match(await system.apply(call('directTask', { objective: 'Get wood' }), 'Sam'), begins === 'at once' ? /^Task assigned/ : /^It begins once this is done/, `${action} ${JSON.stringify(args)}`);
    }
});

test('a follow that never finds its person, or loses them later, is told to the Brain', async t => {
    const { agent, system, asked, pass } = setup(t, { results: { followPlayer: () => { Object.assign(agent.actions, { resume_name: 'action:followPlayer', resume_func: () => {} }); return new Promise(() => {}); } } });
    const ends = (id, status, text) => { agent.bot.emit('action_start', { action: 'action:followPlayer', id }); agent.bot.emit('action_complete', { id, result: { status, text } }); };
    await system.startDirective({ objective: 'Dig a tunnel' }, 'Sam');
    await system.apply(quick(['followPlayer', { player_name: 'Sam' }]), 'Sam');
    await pass(1000);
    assert.equal(asked.length, 0, 'while it follows, the job it cut short is not brought up');
    ends(1, 'cancelled', 'interrupted');
    await pass(1000);
    assert.equal(asked.length, 0, 'a reflex cut in, and the follow takes itself up again');
    ends(2, 'failed', 'Lost sight of player Sam 20 seconds ago.');
    await pass(1000);
    assert.equal(asked.length, 1);
    assert.match(asked[0], /Lost sight of player Sam[^]*cut short: Dig a tunnel/);
    assert.equal(system.lastDirective.outcome, 'blocked');
    ends(3, 'failed', 'x');
    await pass(1000);
    assert.equal(asked.length, 1, 'a follow a player typed is no business of the Brain\'s');
});

test('a follow that is lost after something was done beside it is told as the follow', async t => {
    for (const beside of [null, ['givePlayer', { player_name: 'Sam', item_name: 'bread', num: 1 }]]) {
        t.mock.timers.reset();
        const { agent, system, asked, pass } = setup(t, { results: { followPlayer: () => { Object.assign(agent.actions, { resume_name: 'action:followPlayer', resume_func: () => {} }); return new Promise(() => {}); } } });
        await system.apply(quick(['followPlayer', { player_name: 'Sam' }]), 'Sam');
        await pass(1000);
        if (beside) await system.apply(quick(beside), 'Sam');
        await pass(1000);
        agent.bot.emit('action_start', { action: 'action:followPlayer', id: 1 });
        agent.bot.emit('action_complete', { id: 1, result: { status: 'failed', text: 'Lost sight of player Sam.' } });
        await pass(1000);
        assert.match(asked[0], beside ? /Task blocked: followPlayer: Lost sight/ : /Task blocked: followPlayer\(Sam\): Lost sight/);
        assert.doesNotMatch(asked[0], /givePlayer/);
        assert.match(system.lastDirective.objective, /^followPlayer/);
    }
});

test('ending a follow says which job it had cut short', async t => {
    const { agent, system, pass } = setup(t, { results: { followPlayer: () => { Object.assign(agent.actions, { resume_name: 'action:followPlayer', resume_func: () => {} }); return new Promise(() => {}); } } });
    await system.startDirective({ objective: 'Dig a tunnel' }, 'Sam');
    await system.apply(quick(['followPlayer', { player_name: 'Sam' }]), 'Sam');
    await pass(1000);
    assert.match(await system.apply(call('stopTask'), 'Sam'), /cut short: Dig a tunnel/);
    assert.equal(await system.apply(call('stopTask'), 'Sam'), 'Task stopped.');
});

test('following someone goes on by itself: the job is done once it has begun, and nothing is asked meanwhile', async t => {
    const { agent, system, asked, pass } = setup(t, { replies: [[quick(['followPlayer', { player_name: 'Sam' }])]],
        results: { followPlayer: () => { Object.assign(agent.actions, { resume_name: 'action:followPlayer', resume_func: () => {} }); return new Promise(() => {}); } } });
    system.brain.goals.addGoal('armor');
    await system.handleMessage('Sam', 'follow me');
    for (let i = 0; i < 300; i++) { await pass(1000); system.tick(); }
    assert.equal(system.lastDirective.outcome, 'done');
    assert.equal(asked.length, 1, 'neither a check nor the goal comes between while it follows');
    agent.actions.cancelResume();
    for (let i = 0; i < 40; i++) { await pass(1000); system.tick(); }
    assert.equal(asked.length, 2, 'the goal is taken up once it no longer does');
});

test('while it follows someone, handing them a thing leaves the follow on, and going elsewhere or a job ends it', async t => {
    let give;
    const { agent, system, ran, pass } = setup(t, { results: {
        followPlayer: () => { Object.assign(agent.actions, { resume_name: 'action:followPlayer', resume_func: () => {} }); return new Promise(() => {}); },
        givePlayer: () => new Promise(resolve => { give = () => resolve(toolResult('ok', 'Given.')); }) } });
    const follow = async () => { await system.apply(quick(['followPlayer', { player_name: 'Sam' }]), 'Sam'); await pass(1000); assert.ok(agent.actions.resume_func); };
    await follow();
    await system.apply(quick(['givePlayer', { player_name: 'Sam', item_name: 'bread', num: 1 }]), 'Sam');
    await pass(3000);
    assert.ok(system.currentDirective, 'it is still being given: the follow says nothing of that');
    give();
    await pass(1000);
    assert.equal(system.currentDirective, null);
    assert.ok(agent.actions.resume_func, 'and the bot goes on following');
    await system.apply(quick(['goToPlayer', { player_name: 'Rosa' }]), 'Sam');
    assert.equal(agent.actions.resume_func, null);
    await pass(1000);
    await follow();
    await system.startDirective({ objective: 'Dig a tunnel' }, 'Sam');
    assert.equal(agent.actions.resume_func, null);
    assert.equal(ran.length, 4);
});

test('a follow a player types after the Brain\'s own has ended is not taken for it', async t => {
    const { agent, system, asked, pass } = setup(t, { results: { followPlayer: () => { Object.assign(agent.actions, { resume_name: 'action:followPlayer', resume_func: () => {} }); return new Promise(() => {}); } } });
    await system.startDirective({ objective: 'Dig a tunnel' }, 'Sam');
    await system.apply(quick(['followPlayer', { player_name: 'Sam' }]), 'Sam');
    await pass(1000);
    agent.actions.cancelResume(); // !stop
    Object.assign(agent.actions, { resume_name: 'action:followPlayer', resume_func: () => {} }); // !followPlayer
    agent.bot.emit('action_start', { action: 'action:followPlayer', id: 7 });
    assert.equal(system.goingOn(), null);
    agent.actions.cancelResume();
    agent.bot.emit('action_complete', { id: 7, result: { status: 'failed', text: 'Lost sight of player Sam.' } });
    await pass(1000);
    assert.equal(asked.length, 0);
    assert.doesNotMatch(await system.apply(quick(['goToPlayer', { player_name: 'Sam' }]), 'Sam'), /Dig a tunnel/);
});

test('a follow with a hand-over after it goes on, and is known to: the next job ends it', async t => {
    const { agent, system, asked, pass } = setup(t, { results: {
        followPlayer: () => { Object.assign(agent.actions, { resume_name: 'action:followPlayer', resume_func: () => {} }); return new Promise(() => {}); },
        givePlayer: () => toolResult('failed', 'You have no bread.') } });
    await system.startDirective({ objective: 'Dig a tunnel' }, 'Sam');
    const steps = [['followPlayer', { player_name: 'Sam' }], ['givePlayer', { player_name: 'Sam', item_name: 'bread', num: 1 }]];
    await system.apply(quick(...steps), 'Sam');
    await pass(1000);
    assert.ok(agent.actions.resume_func);
    assert.equal(system.goingOn(), 'followPlayer');
    assert.equal(asked.length, 1);
    assert.match(asked[0], /You have no bread/);
    assert.doesNotMatch(asked[0], /Dig a tunnel/, 'which waits on while the bot follows');
    assert.match(await system.apply(quick(['goToPlayer', { player_name: 'Rosa' }]), 'Sam'), /Dig a tunnel/);
    assert.equal(agent.actions.resume_func, null);
});

test('a second thing asked for before the first is handed over leaves the follow on, and the job that waits', async t => {
    for (const together of [false, true]) {
        t.mock.timers.reset();
        const give = [];
        const { agent, system, asked, pass } = setup(t, { results: {
            followPlayer: () => { Object.assign(agent.actions, { resume_name: 'action:followPlayer', resume_func: () => {} }); return new Promise(() => {}); },
            givePlayer: () => new Promise(resolve => { give.push(() => resolve(toolResult('ok', 'Given.'))); }) } });
        agent.actions.stop = () => { give.at(-1)?.(); return Promise.resolve(); };
        await system.startDirective({ objective: 'Dig a tunnel' }, 'Sam');
        const follow = ['followPlayer', { player_name: 'Sam' }], hand = item => ['givePlayer', { player_name: 'Sam', item_name: item, num: 1 }];
        if (together) await system.apply(quick(follow, hand('bread')), 'Sam');
        else {
            await system.apply(quick(follow), 'Sam');
            await pass(1000);
            await system.apply(quick(hand('bread')), 'Sam');
        }
        await pass(1000);
        assert.equal(give.length, 1);
        assert.match(await system.apply(quick(hand('torch')), 'Sam'), /Dig a tunnel/);
        await pass(500);
        give.at(-1)();
        await pass(1000);
        assert.ok(agent.actions.resume_func, 'it still follows');
        assert.equal(system.goingOn(), 'followPlayer');
        assert.equal(asked.length, 0);
        assert.match(await system.apply(call('stopTask'), 'Sam'), /cut short: Dig a tunnel/);
    }
});

test('a follow ends before a step that takes the bot elsewhere', async t => {
    let following;
    const { agent, system, ran, pass } = setup(t, { results: {
        followPlayer: () => { Object.assign(agent.actions, { resume_name: 'action:followPlayer', resume_func: () => {} }); return new Promise(() => {}); },
        shelter: () => { following = agent.actions.resume_func; return toolResult('ok', 'Shut in.'); } } });
    await system.apply(quick(['followPlayer', { player_name: 'Sam' }], ['shelter']), 'Sam');
    await pass(1000);
    assert.deepEqual(ran.map(([name]) => name), ['followPlayer', 'shelter']);
    assert.equal(following, null);
    assert.equal(system.goingOn(), null);
});

test('turned off, or with no Brain, there is no such tool', t => {
    const { agent } = setup(t, { config: { quick_actions: false } });
    assert.equal(brainToolsOf(agent).some(tool => tool.function.name === 'quickAction'), false);
});

test('a death in a short order, or in the follow it began, brings up the job that waited behind it too', async t => {
    const { agent, system, asked, pass } = setup(t, { results: {
        goToPlayer: () => new Promise(resolve => { agent.actions.stop = () => { resolve(toolResult('cancelled', 'Action cancelled', 'interrupted')); return Promise.resolve(); }; }),
        followPlayer: () => { Object.assign(agent.actions, { resume_name: 'action:followPlayer', resume_func: () => {} }); return new Promise(() => {}); },
    } });
    const dieAndReturn = async () => { system.died(); agent.actions.cancelResume(); await agent.actions.stop(); await settle(); system.respawned(); await pass(8000); };
    await system.startDirective({ objective: 'Dig a tunnel' }, 'Sam');
    await system.apply(quick(['goToPlayer', { player_name: 'Sam' }]), 'Sam');
    await settle();
    await dieAndReturn();
    assert.equal(asked.length, 1);
    assert.match(asked[0], /You died[^]*job it cut short: goToPlayer\(Sam[^]*Dig a tunnel/);
    await system.startDirective({ objective: 'Chop wood' }, 'Sam');
    await system.apply(quick(['followPlayer', { player_name: 'Sam' }]), 'Sam');
    await pass(1000);
    assert.equal(asked.length, 1);
    await dieAndReturn();
    assert.equal(asked.length, 2);
    assert.match(asked[1], /You died[^]*job it cut short: followPlayer\(Sam[^]*Chop wood/);
    assert.doesNotMatch(asked[1], /Dig a tunnel/);
});

test('a restart in a short order, or in the follow it began, brings up the job that waited behind it', async t => {
    for (const [step, told] of [[['goToPlayer', { player_name: 'Sam' }], /saved objective[^]*goToPlayer\(Sam[^]*cut short: Dig a tunnel/], [['followPlayer', { player_name: 'Sam' }], /ended this: followPlayer\(Sam[^]*cut short: Dig a tunnel/]]) {
        t.mock.timers.reset();
        const goesOn = agent => { Object.assign(agent.actions, { resume_name: 'action:followPlayer', resume_func: () => {} }); return new Promise(() => {}); };
        const before = setup(t, { results: { goToPlayer: () => new Promise(() => {}), followPlayer: () => goesOn(before.agent) } });
        await before.system.startDirective({ objective: 'Dig a tunnel' }, 'Sam');
        await before.system.apply(quick(step), 'Sam');
        await before.pass(1000);
        const saved = JSON.parse(JSON.stringify(before.system.snapshot()));
        before.system.held = true;
        assert.deepEqual(before.system.snapshot().cut, [], 'what a player stopped is not brought up');
        t.mock.timers.reset();
        const { system, asked, pass } = setup(t);
        system.restore(saved);
        system.onSpawn();
        await pass(1000);
        assert.equal(asked.length, 1);
        assert.match(asked[0], told);
    }
});

test('it can do what the bot has the commands for now, not only those there when it started', async t => {
    const { agent, system, ran, pass } = setup(t, { blocked: ['!shelter'], replies: [[quick(['shelter'])]] });
    const words = () => brainToolsOf(agent).find(tool => tool.function.name === 'quickAction').function.description;
    assert.doesNotMatch(words(), /shelter\(/);
    agent.blocked_actions = [];
    assert.match(words(), /shelter\(\): Does shelter\./);
    await system.handleMessage('Sam', 'take shelter');
    await pass(1000);
    assert.deepEqual(ran.map(([name]) => name), ['shelter']);
});

test('a Brain that calls one of its simple actions as a tool is told of quickAction', async t => {
    const { system } = setup(t);
    await assert.rejects(system.apply(call('goToPlayer', { player_name: 'Sam' }), 'Sam'), /Unknown Brain tool 'goToPlayer'\. quickAction does it\./);
    await assert.rejects(system.apply(call('collectBlocks', {}), 'Sam'), /It is for a job: give one with directTask\./);
});
