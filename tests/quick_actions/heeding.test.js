// SPDX-License-Identifier: CC0-1.0
// A helper stops to listen: an order given while it works halts it at once, and its job waits for what the Brain makes
// of the order. When nothing comes of it, the job goes on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { AgentSystem } from '../../src/agent/agents/system.js';
import { carryOut } from '../../src/agent/commands/tool_call.js';
import { takeTurn } from '../../src/agent/turn/message.js';
import { soundsLikeAnOrder } from '../../src/agent/quick_actions/orders.js';
import { installQuickActions } from '../../src/agent/quick_actions/install.js';
import { setSettings } from '../../src/agent/settings.js';

test('an order is told by how it begins, whatever stands before it', () => {
    for (const text of ['come here', 'Andy, come here!', 'hey andy get me some wood', 'please stop digging', 'can you follow me?', 'ok now make a sword', 'i need you to dig a hole', "let's go home", 'andy could you please give me iron', 'nice\ngo to the mine'])
        assert.equal(soundsLikeAnOrder(text, 'Andy'), true, text);
    for (const text of ['nice work', 'how much iron do you have?', 'thanks andy', 'lol', "don't worry", 'I made a sword', 'what are you doing', 'andy', ''])
        assert.equal(soundsLikeAnOrder(text, 'Andy'), false, text);
});

const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };

function setup(t, { mode = 'helper', busy = true, job = {}, doing = 'action:collectBlocks' } = {}) {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
    setSettings({ agent_max_steps: 8 });
    const agent = { name: 'Andy', isIdle: () => false, blocked_actions: [], bot: Object.assign(new EventEmitter(), { inventory: { items: () => [] }, players: {} }), actions: { stopped: 0, currentActionLabel: doing, stop(why) { this.stopped++; this.why = why; return Promise.resolve(); }, cancelResume() {} },
        history: { add: () => Promise.resolve(), save: () => Promise.resolve() }, prompter: { use_brain: true, profile: {} } };
    const system = agent.agentSystem = new AgentSystem(agent);
    system.onSpawn();
    installQuickActions(agent, { config: { quick_actions: true, agent_mode: mode } });
    if (busy) system.setDirective({ id: 'dig', objective: 'Dig a tunnel', source: 'Sam', ...job });
    const made = [];
    let stopped = false;
    // The Task's next call, made while the Brain thinks.
    const nextCall = () => { const done = carryOut(agent, { id: '1', name: 'collectBlocks', arguments: {} }, { by: 'task', stopped: () => stopped, perform: call => { made.push(call.name); return Promise.resolve('ok'); } }); return done; };
    let answer;
    const say = (text, who = 'Sam') => takeTurn(agent, () => new Promise(resolve => { answer = () => { resolve(true); return settle(); }; }), who, text);
    return { agent, system, made, nextCall, say, answer: () => answer(), stop: () => { stopped = true; }, pass: async ms => { t.mock.timers.tick(ms); await settle(); } };
}

test('an order halts what the bot is at, and the Task\'s next call waits for the answer', async t => {
    const { agent, system, made, nextCall, say, answer, pass } = setup(t);
    const turn = say('come here');
    await settle();
    assert.equal(agent.actions.stopped, 1);
    assert.equal(agent.actions.why, 'Stopped: Sam spoke to you.', 'for the Task, whose job goes on');
    const call = nextCall();
    await pass(5000);
    assert.deepEqual(made, []);
    await answer();
    await turn; await call;
    assert.deepEqual(made, ['collectBlocks'], 'nothing came of it: the job goes on');
    assert.match(system.queue.drain().map(item => item.message).join(), /Sam spoke to you.*go on/i);
});

test('a job the answer replaced lets go of its call without a word, and the call is not made', async t => {
    const { system, made, nextCall, say, answer, stop, pass } = setup(t);
    const turn = say('come here'), call = nextCall();
    await settle();
    system.setDirective({ id: 'come', objective: 'Come' });
    stop();
    await pass(300);
    assert.equal((await call).status, 'cancelled');
    await answer();
    await turn;
    assert.deepEqual(system.queue.drain(), []);
    assert.deepEqual(made, []);
});

test('a job that is stopped just as the answer comes makes no call either', async t => {
    const { made, nextCall, say, answer, stop } = setup(t);
    const turn = say('come here'), call = nextCall();
    await settle();
    stop();
    await answer();
    await turn; await call;
    assert.deepEqual(made, []);
});

test('a job that is given while another order is being thought over does not begin before that is answered', async t => {
    const { agent, system, made, nextCall, say, answer, pass } = setup(t, { busy: false });
    const turn = say('no wait, come here');
    system.setDirective({ id: 'dig', objective: 'Dig a tunnel', source: 'Sam' }); // the answer to what was said before
    const call = nextCall();
    await pass(3000);
    assert.deepEqual(made, []);
    assert.equal(agent.actions.stopped, 0, 'nothing was under way to halt');
    await answer();
    await turn; await call;
    assert.deepEqual(made, ['collectBlocks']);
    assert.deepEqual(system.queue.drain(), [], 'and nothing was cut short to go on with');
});

test('neither a reflex nor a short order in hand is cut off by it', async t => {
    for (const how of [{ doing: 'mode:self_preservation' }, { job: { steps: [{ action: 'goToPlayer', args: {} }] } }]) {
        t.mock.timers.reset();
        const { agent, say, answer } = setup(t, how);
        const turn = say('look at this');
        await settle();
        assert.equal(agent.actions.stopped, 0, JSON.stringify(how));
        await answer(); await turn;
    }
});

test('small talk, a command, the bot\'s own prompting and an idle bot halt nothing', async t => {
    const { agent, say, answer } = setup(t);
    for (const [text, who] of [['nice weather'], ['!stats'], ['go on with it', 'system'], ['go on', 'Andy']]) { const turn = say(text, who); await answer(); await turn; }
    assert.equal(agent.actions.stopped, 0);
    t.mock.timers.reset();
    const idle = setup(t, { busy: false });
    const turn = idle.say('come here');
    await idle.answer(); await turn;
    assert.equal(idle.agent.actions.stopped, 0);
});

test('a companion goes on with its work while the Brain thinks', async t => {
    const { agent, made, nextCall, say, answer } = setup(t, { mode: 'companion' });
    const turn = say('come here');
    await nextCall();
    assert.equal(agent.actions.stopped, 0);
    assert.deepEqual(made, ['collectBlocks']);
    await answer(); await turn;
});
