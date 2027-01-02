// SPDX-License-Identifier: CC0-1.0
// A helper that loses sight of its lead while it follows goes on following once its lead is near again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ActionManager } from '../../src/agent/action_manager.js';
import { COMMANDS } from '../../src/agent/commands/points.js';
import { installQuickActions } from '../../src/agent/quick_actions/install.js';
import { attach } from '../helpers/attach.js';
import { calls, team } from '../helpers/team.js';

for (const method of ['log', 'warn', 'error']) console[method] = () => {};
const quick = (action, args = {}) => ['quickAction', { steps: [{ action, args }] }];
const follow = quick('followPlayer', { player_name: 'Andy', follow_dist: 3 });
const order = message => ({ to: 'Tess', message, order: true });

/**
 * Andy, and Tess whom it has told to follow it. Her actions run as the agent's own do, and her walks are stand-ins that know
 * only whether Andy is in view: `walks` are those begun, and `sees(yes)` has Andy come into view or go out of it.
 */
async function following(t, { brain = [], config = {} } = {}) {
    const walks = [];
    let inView = true, tess = null;
    const walksAs = ({ agent, config: settings, name }) => {
        installQuickActions(agent, { config: settings });
        if (name !== 'Tess') return;
        tess = agent;
        agent.actions = new ActionManager(agent);
        agent.isIdle = () => !agent.taskAgent?.is_running && !agent.actions.executing && !agent.actions.waitingToStart;
        agent.bot.on('idle', () => { setTimeout(() => agent.isIdle() && agent.actions.resumeAction(), 1000); }); // as agent.js has it
        const command = (name, walk, resume) => async (_agent, ...args) => {
            walks.push([name, ...args]);
            return await agent.actions.runAction(`action:${name}`, () => walk(...args), { timeout: -1, resume });
        };
        const second = () => new Promise(resolve => setTimeout(resolve, 1000));
        const stand = (name, params, walk, resume = false) => attach(agent, ctx => ctx.register(COMMANDS, { name: `!${name}`, description: `Does ${name}.`, params, perform: command(name, walk, resume) }, { action: true, replace: true }));
        stand('followPlayer', { player_name: { type: 'string' }, follow_dist: { type: 'float', optional: true, default: 4 }, seconds: { type: 'int', optional: true, default: -1 } }, async whom => {
            for (let waited = 0; !inView && waited < 3; waited++) await second();
            while (inView && !agent.bot.interrupt_code) await second();
            if (agent.bot.interrupt_code) return undefined;
            agent.bot.output = `Lost sight of player ${whom}.`;
            return false;
        }, true);
        stand('goToCoordinates', { x: { type: 'float' }, y: { type: 'float' }, z: { type: 'float' }, closeness: { type: 'float' } }, second);
        stand('consume', { item_name: { type: 'string' } }, second);
        stand('stay', { type: { type: 'int', optional: true, default: 300 } }, second);
    };
    const game = await team(t, { Andy: {}, Tess: { lead: 'Andy', replies: { brain: [calls(follow), ...brain] } } }, { config: { quick_actions: true, ...config }, also: walksAs });
    const sees = yes => {
        inView = yes;
        tess.bot.entities = yes ? { 7: { id: 7, type: 'player', username: 'Andy', position: tess.bot.entity.position.offset(3, 0, 0), isValid: true } } : {};
    };
    sees(true);
    await game.Andy.use('tell', order('follow me'));
    await game.pass(60);
    return { ...game, walks, sees };
}

test('a lost follow goes on once the lead is in view again, and not before', async t => {
    const { Andy, Tess, pass, walks, sees } = await following(t);
    assert.deepEqual(walks, [['followPlayer', 'Andy', 3, -1]]);
    assert.match(Andy.told(), /Tess, your helper: following you for \d+ (?:s|min), right here/);
    Andy.stands(0, 64, 400);
    sees(false);
    await pass(300);
    assert.equal(walks.length, 1, 'it is too far off to go after');
    assert.match(Andy.told(), /Tess, your helper: lost sight of you 5 min ago, 400 blocks north/);
    assert.match(Tess.told(), /You lost sight of Andy 5 min ago while you followed\. You follow again once Andy is near; stopTask ends that\./);
    sees(true);
    await pass(30);
    assert.deepEqual(walks.slice(1), [['followPlayer', 'Andy', 3, -1]]);
    assert.match(Andy.told(), /Tess, your helper: following you/);
    assert.doesNotMatch(Tess.told(), /lost sight/);
});

test('something done on the way leaves it following its lead', async t => {
    const { Andy, pass, walks, sees } = await following(t, { brain: [calls(quick('consume', { item_name: 'bread' }))] });
    await Andy.use('tell', { to: 'Tess', message: 'you look hungry', order: false });
    await pass(20);
    assert.equal(walks[1][0], 'consume');
    await pass(20);
    assert.match(Andy.told(), /Tess, your helper: following you/);
    Andy.stands(0, 64, 400);
    sees(false);
    await pass(60);
    assert.match(Andy.told(), /Tess, your helper: lost sight of you/);
});

test('to a lead that says it is not far off it walks, and goes on following from there', async t => {
    const { Andy, pass, walks, sees } = await following(t);
    Andy.stands(0, 64, 92);
    sees(false);
    await pass(25);
    assert.equal(walks.length, 1, 'its Brain has the first word');
    await pass(20);
    assert.deepEqual(walks[1], ['goToCoordinates', 0, 64, 92, 3]);
    sees(true);
    await pass(20);
    assert.deepEqual(walks.slice(2), [['followPlayer', 'Andy', 3, -1]]);
});

test('a lead it can\'t get to is tried for ever more rarely', async t => {
    const { Andy, Tess, pass, walks, sees } = await following(t);
    Andy.stands(0, 64, 92);
    sees(false);
    await pass(3600);
    const tries = walks.filter(([name]) => name === 'goToCoordinates').length;
    assert.ok(tries >= 5 && tries <= 10, `${tries} tries in an hour`);
    assert.ok(Tess.asked().length <= tries + 3, `${Tess.asked().length} requests`);
});

test('the order to follow is no goal to be asked about while the follow goes on or waits, and nobody is told it is done', async t => {
    const { Andy, Tess, pass, sees } = await following(t);
    assert.deepEqual(Tess.goals.active(), []);
    assert.deepEqual(Andy.noted(), []);
    assert.match(Andy.told(), /Last order: "follow me", begun \d+ (?:s|min) ago\./);
    Andy.stands(0, 64, 400);
    sees(false);
    await pass(1200);
    assert.equal(Tess.asked().length, 2, 'the order, and that the follow ended');
    assert.equal(Andy.noted().at(-1), 'Tess told you: "I lost sight of you, and have nothing to do."');
});

test('a stop, and a job at someone\'s word, end a follow that is lost', async t => {
    const stays = quick('stay', { type: 5 });
    for (const [what, answer, end] of [
        ['a stop of its lead\'s', ['wait'], ({ Andy }) => Andy.use('tell', order('stop'))],
        ['stopTask', ['stopTask'], ({ Andy }) => Andy.use('tell', { to: 'Tess', message: 'no need to come after me', order: false })],
        ['an order of its lead\'s', stays, ({ Andy }) => Andy.use('tell', order('stay there'))],
        ['a word of a player\'s', stays, ({ Tess }) => Tess.hears('wait here please')],
    ]) {
        const { Andy, Tess, pass, walks, sees } = await following(t, { brain: [calls(['wait']), calls(answer)] });
        Andy.stands(0, 64, 400);
        sees(false);
        await pass(60);
        assert.match(Tess.told(), /lost sight of Andy/, what);
        await end({ Andy, Tess });
        await pass(30);
        assert.doesNotMatch(Tess.told(), /lost sight of Andy/, what);
        sees(true);
        await pass(300);
        assert.equal(walks.filter(([name]) => name === 'followPlayer').length, 1, what);
        t.mock.timers.reset();
    }
});

test('a job of its own idea leaves the follow for later', async t => {
    const { Andy, Tess, pass, walks, sees } = await following(t, { brain: [calls(quick('stay', { type: 5 }))] });
    Andy.stands(0, 64, 400);
    sees(false);
    await pass(60);
    assert.deepEqual(walks.map(([name]) => name), ['followPlayer', 'stay'], 'what its Brain did when it was told');
    assert.match(Tess.told(), /lost sight of Andy/);
    sees(true);
    await pass(30);
    assert.equal(walks.at(-1)[0], 'followPlayer');
});

test('a follow for a time is not taken up again, nor one of somebody else', async t => {
    const { Andy, pass, walks, sees, Tess } = await following(t, { brain: [calls(quick('followPlayer', { player_name: 'Andy', follow_dist: 3, seconds: 600 })), calls(['wait']), calls(quick('followPlayer', { player_name: 'Sam' }))] });
    for (const message of ['follow me for ten minutes', 'follow Sam']) {
        await Andy.use('tell', order(message));
        await pass(60);
        Andy.stands(0, 64, 400);
        sees(false);
        await pass(60);
        assert.doesNotMatch(Tess.told(), /lost sight of Andy/, message);
        const begun = walks.length;
        sees(true);
        await pass(300);
        assert.equal(walks.length, begun, message);
    }
});
