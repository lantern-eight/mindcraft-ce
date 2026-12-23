// SPDX-License-Identifier: CC0-1.0
// A module of one's own, start to finish: one made-up house rule that stands at every kind of point there is,
// on the agent's real pieces (its action runner, its modes, its commands), with no file of the agent's edited
// for it (docs/framework.md, "The Loops, and Where a Module Stands in Them").
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { ActionManager } from '../../src/agent/action_manager.js';
import { initModes } from '../../src/agent/modes.js';
import { getCommand } from '../../src/agent/commands/index.js';
import { createKernel, followBot, defineModule, defineSlot, ask, Refusal } from '../../src/agent/framework/index.js';
import { MESSAGE, RESULT } from '../../src/agent/turn/points.js';
import { originOf } from '../../src/agent/turn/origin.js';
import { readByModel } from '../../src/agent/turn/result.js';
import { ACTION } from '../../src/agent/action/points.js';
import { COMMANDS } from '../../src/agent/commands/points.js';
import { MODES } from '../../src/agent/tick/points.js';
import { CHAT } from '../../src/agent/body/points.js';
import { handling } from '../helpers/turn.js';

// ---- The module: a curfew. At night the bot goes home and does nothing else, unless a player says otherwise ----

/** A slot of the module's own: what another module would ask, without importing this one. */
const CURFEW = defineSlot({ name: 'curfew', about: 'Whether the bot is kept in for the night', fallback: () => false });

const NIGHTFALL = 13000;

const curfew = defineModule({
    name: 'curfew',
    about: 'Keeps the bot in at night, unless a player lifts it',
    enabled: config => config.curfew === true,
    setup(ctx) {
        const { agent, bot } = ctx;
        let lifted = false, told = false, home = false;
        const night = () => bot.time.timeOfDay >= NIGHTFALL;
        const inForce = () => night() && !lifted;

        // A slot: one answer to a question.
        ctx.provide(CURFEW, inForce);

        // The turn. A player lifts the curfew in chat: the module answers, and the model is not asked.
        ctx.intercept(MESSAGE, 'answer', (next, source, message, ...rest) => {
            if (message !== 'stay out tonight' || originOf(agent, source) !== 'player') return next(source, message, ...rest);
            lifted = true;
            bot.chat('All right, I will stay out.');
            return true;
        });
        // A command the model has.
        ctx.register(COMMANDS, { name: '!testCurfew', description: 'Says whether the curfew is in force.',
            perform: () => inForce() ? 'The curfew is in force.' : 'There is no curfew now.' });
        // Every action, whoever starts it: refused under the curfew, the walk home aside.
        ctx.intercept(ACTION, 'guard', (next, label, ...rest) => {
            if (inForce() && label !== 'mode:test_curfew') throw new Refusal('It is night, and the house rule is to stay in.', { code: 'curfew' });
            return next(label, ...rest);
        });
        // The result the model reads: it is told once that night fell.
        ctx.intercept(RESULT, 'news', (next, text) => {
            if (!inForce() || told) return next(text);
            told = true;
            return `${next(text)}\nNight has fallen: the curfew is in force.`;
        });
        // The body: nothing is said in chat under the curfew.
        ctx.intercept(CHAT, 'filter', (next, message) => {
            if (inForce()) throw new Refusal('quiet at night');
            return next(message);
        });
        // The tick: a mode that takes the bot home.
        ctx.register(MODES, { name: 'test_curfew', description: 'Goes home at night.', interrupts: ['all'], on: true,
            async update(agent) {
                if (inForce() && !home) await agent.actions.runAction('mode:test_curfew', async () => { home = true; });
            } }, { before: 'self_preservation' });
        // The life: at every spawn the bot watches the clock, and a new day starts the rule over.
        ctx.at('spawn', life => life.listen(bot, 'time', () => { if (!night()) lifted = told = home = false; }));

        return { home: () => home };
    },
});

// ---- An agent for it: the real action runner, modes and command list, on a bot with no world ----

function agentOnABot() {
    const said = [], reached = [];
    const bot = Object.assign(new EventEmitter(), {
        output: '', interrupt_code: false, game: { dimension: 'overworld' }, time: { timeOfDay: 1000 }, chat(message) { said.push(message); },
    });
    const agent = {
        name: 'Bot', bot, task: null, prompter: { getInitModes: () => ({}) },
        clearBotLogs() { bot.output = ''; bot.interrupt_code = false; }, requestInterrupt() {},
        isIdle: () => !agent.actions.executing,
        handleMessage: handling(async (source, message) => { reached.push(message); return 'model'; }),
    };
    agent.actions = new ActionManager(agent);
    initModes(agent);
    // The stock modes are off: this bot has no world for them to look at.
    for (const name of Object.keys(bot.modes.getJson())) bot.modes.setOn(name, false);
    return { agent, bot, said, reached };
}

/** Starts the agent's modules as a real start does, and brings the bot into the world. */
function start(agent, manifests, config) {
    const kernel = createKernel({ agent, config });
    kernel.bind(agent.bot);
    kernel.load(manifests);
    followBot(kernel, agent.bot, { scope: () => 'overworld' });
    agent.bot.emit('inject_allowed');
    agent.bot.emit('spawn');
    return kernel;
}

const act = (agent, done) => agent.actions.runAction('action:test', async () => { done.push('acted'); });

test('one module stands in the turn, the tick, the body and the bot\'s life, through points alone', async t => {
    const { agent, bot, said, reached } = agentOnABot();
    const done = [];
    const kernel = start(agent, [curfew], { curfew: true });
    // The commands and the modes are lists of the process: the module's leave them with it.
    t.after(() => kernel.dispose());
    const listing = kernel.describe();
    for (const line of [/^curfew +on$/m, /^spawn +curfew$/m, /^curfew +curfew$/m, /^message +answer: curfew$/m, /^action +guard: curfew$/m,
        /^result +news: curfew$/m, /^chat +filter: curfew$/m, /^commands +curfew: !testCurfew$/m, /^modes +curfew: test_curfew$/m])
        assert.match(listing, line, 'the kernel\'s listing says where the module stands');

    // By day the module is in nobody's way.
    assert.equal(ask(agent, CURFEW)(), false);
    assert.equal(await agent.handleMessage('Steve', 'hello'), 'model');
    assert.equal((await act(agent, done)).status, 'ok');
    assert.equal(readByModel(agent, 'Collected 3 oak_log.'), 'Collected 3 oak_log.');
    bot.chat('Good morning!');
    await bot.modes.update();
    assert.deepEqual([done, said, kernel.module('curfew').handle.home()], [['acted'], ['Good morning!'], false]);

    // Night falls.
    bot.time.timeOfDay = NIGHTFALL + 500;
    assert.equal(ask(agent, CURFEW)(), true);
    assert.equal(getCommand('!testCurfew', agent).perform(agent), 'The curfew is in force.');
    const refused = await act(agent, done);
    assert.deepEqual([refused.status, refused.code, refused.text], ['blocked', 'curfew', 'It is night, and the house rule is to stay in.']);
    assert.equal(readByModel(agent, refused).text, 'It is night, and the house rule is to stay in.\nNight has fallen: the curfew is in force.');
    assert.equal(readByModel(agent, 'Nothing to do.'), 'Nothing to do.', 'told once');
    bot.chat('Anyone about?');
    await bot.modes.update();
    assert.deepEqual([done, said, kernel.module('curfew').handle.home()], [['acted'], ['Good morning!'], true], 'only the mode\'s walk home was let through');

    // A player lifts it, in chat. The model never sees the message.
    assert.equal(await agent.handleMessage('Steve', 'stay out tonight'), true);
    assert.deepEqual(reached, ['hello']);
    assert.equal((await act(agent, done)).status, 'ok');
    assert.deepEqual(said, ['Good morning!', 'All right, I will stay out.']);

    // A new day starts the rule over: the next night it holds again.
    bot.time.timeOfDay = 1000;
    bot.emit('time');
    bot.time.timeOfDay = NIGHTFALL + 500;
    assert.equal((await act(agent, done)).status, 'blocked');
});

test('with its setting off the module attaches nothing, and taken off the agent it leaves nothing behind', async () => {
    const { agent, bot } = agentOnABot();
    const untouched = { chat: bot.chat, modes: Object.keys(bot.modes.getJson()) };
    const now = () => ({ chat: bot.chat, modes: Object.keys(bot.modes.getJson()) });

    const off = start(agent, [curfew], {});
    assert.match(off.describe(), /^curfew +off$/m);
    assert.deepEqual(now(), untouched);
    assert.equal(getCommand('!testCurfew', agent), undefined);
    assert.equal(await agent.handleMessage('Steve', 'stay out tonight'), 'model', 'no module takes a message');
    off.dispose();

    const on = start(agent, [curfew], { curfew: true });
    assert.notEqual(bot.chat, untouched.chat);
    assert.deepEqual(Object.keys(bot.modes.getJson()), ['test_curfew', ...untouched.modes]);
    assert.equal(await agent.handleMessage('Steve', 'stay out tonight'), true);
    on.dispose();
    assert.deepEqual(now(), untouched);
    assert.equal(await agent.handleMessage('Steve', 'stay out tonight'), 'model', 'taken off, it takes no message');
    assert.equal(getCommand('!testCurfew', agent), undefined);
    assert.equal(ask(agent, CURFEW)(), false, 'the slot is back to its stock answer');
    bot.time.timeOfDay = NIGHTFALL + 500;
    assert.equal((await act(agent, [])).status, 'ok');
});
