// SPDX-License-Identifier: CC0-1.0
// The run log on an agent: its samples, what it keeps of a death, and its alarms, as they land in the run's trace.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import Vec3 from 'vec3';
import { defineModule, kernelOf, run, runAlone } from '../../src/agent/framework/index.js';
import { LOG_LINE } from '../../src/agent/live_log/points.js';
import { installRunLog } from '../../src/agent/run_log/index.js';
import { RUN_RECORD } from '../../src/agent/training/points.js';
import { MODEL_CALL } from '../../src/models/points.js';

const item = (name, count = 1) => ({ name, count });
/** The slots of a player: what it wears from 5, its bag from 9. */
const slots = (items, worn = []) => [...Array(5).fill(null), ...worn, ...Array(4 - worn.length).fill(null), ...items];

/** An agent with a bot in the world, a trace that keeps what it is told, and the run log on it, on a clock of the test's own. */
function make(t, { recorded = true } = {}) {
    let at = 1_000_000;
    const events = [], lines = [];
    const bot = Object.assign(new EventEmitter(), {
        entity: { id: 1, position: new Vec3(0, 64, 0), velocity: { y: 0 }, onGround: true }, entities: {}, health: 20, food: 18, isAlive: true,
        game: { dimension: 'overworld' }, time: { timeOfDay: 1000, day: 2 }, world: { getBiome: () => -1 },
        inventory: { slots: slots([item('oak_log', 4)]), items: () => [] }, heldItem: null, players: {},
    });
    const agent = { name: 'Bot', bot, actions: { executing: false, currentActionLabel: '' }, prompter: { usage: { sessionCost: 0.25, standing: () => ({ state: 'ok' }) } } };
    runAlone(defineModule({ name: 'recorder', setup(ctx) {
        if (recorded) ctx.provide(RUN_RECORD, (type, fields) => events.push({ type, ...structuredClone(fields) }));
        ctx.provide(LOG_LINE, (type, fields) => lines.push([type, fields.status]));
    } }), agent, { config: {} });
    t.mock.method(console, 'warn', () => {});
    const log = installRunLog(agent, { config: { run_log: true }, now: () => at });
    t.after(() => kernelOf(agent).dispose());
    return {
        agent, bot, events, lines, log, of: type => events.filter(event => event.type === type),
        pass(seconds, each = () => {}) { for (let i = 0; i < seconds; i++) { at += 1000; each(i); log.look(); } },
        act(label) { Object.assign(agent.actions, { executing: Boolean(label), currentActionLabel: label ?? '' }); },
    };
}

test('it is off unless its setting is on', () => {
    assert.equal(installRunLog({ name: 'Bot', bot: new EventEmitter() }, { config: {} }), null);
});

test('a sample every ten seconds says how the bot stands and what the time went on', t => {
    const { bot, pass, of, act } = make(t);
    pass(1);
    act('action:goToCoordinates');
    pass(6, () => { bot.entity.position = bot.entity.position.offset(4, 0, 0); });
    act(null);
    bot.inventory.slots = slots([item('oak_log', 4), item('oak_log', 2)], [item('iron_helmet')]);
    pass(4);
    const samples = of('sample');
    assert.equal(samples.length, 2, 'the first look, and ten seconds later');
    assert.deepEqual(samples[1].time, { walking: 6000, idle: 4000 });
    assert.deepEqual(samples[1].bag, { iron_helmet: 1, oak_log: 6 });
    assert.deepEqual(samples[1].worn, ['iron_helmet']);
    assert.deepEqual(samples[1].pos, [24, 64, 0]);
    assert.equal(samples[1].usd, 0.25);
    assert.equal(samples[1].day, 2);
});

test('a walk is stuck once it has got nowhere for ten seconds, however long the bot stood before it', t => {
    const { bot, pass, of, act, log } = make(t);
    let moving = false;
    bot.pathfinder = { isMoving: () => moving };
    act('action:craftRecipe');
    pass(15);
    moving = true;
    pass(5);
    log.finish();
    assert.equal(of('sample').some(sample => sample.time.stuck), false);
    pass(10, i => { moving = i % 3 > 0; }); // it looks for another way now and then
    pass(6, () => { moving = true; });
    log.finish();
    assert.ok(of('sample').some(sample => sample.time.stuck));
});

test('all of the time is in the samples, a slow look\'s too', t => {
    const { pass, of, log } = make(t);
    pass(37);
    log.finish();
    assert.equal(of('sample').flatMap(sample => Object.values(sample.time)).reduce((sum, ms) => sum + ms, 0), 36_000);
});

test('a death leaves the half minute before it, second by second, and what it took', async t => {
    const { bot, pass, of } = make(t);
    bot.entities = { 1: bot.entity, 2: { id: 2, name: 'zombie', position: new Vec3(3, 64, 0) }, 3: { id: 3, name: 'item', position: new Vec3(1, 64, 0) } };
    pass(40, i => { bot.health = 20 - Math.floor(i / 2) / 2; });
    bot.inventory.slots = slots([]); // the server empties the bag just before it says so
    bot.health = 0;
    bot.isAlive = false;
    bot.emit('death');
    assert.equal(of('black_box').length, 0, 'what it took is known once it has its bag again');
    bot.isAlive = true;
    bot.health = 20;
    bot.emit('spawn');
    await new Promise(resolve => setTimeout(resolve, 1100));
    const [box] = of('black_box');
    assert.equal(box.seconds.length, 30);
    assert.deepEqual([box.seconds[0].t, box.seconds.at(-1).t], [-29, 0]);
    assert.equal(box.seconds.at(-1).health, 10.5);
    assert.deepEqual(box.seconds[0].near, [['zombie', 3]]);
    assert.deepEqual(box.lost, { oak_log: 4 });
    pass(3);
    bot.emit('death');
    bot.emit('death');
    assert.ok(of('black_box')[1].seconds.length < 10, 'the next life starts a new one');
});

test('a world that keeps the bag took nothing', async t => {
    const { bot, pass, of } = make(t);
    pass(2);
    bot.emit('death');
    bot.emit('spawn');
    await new Promise(resolve => setTimeout(resolve, 1100));
    assert.deepEqual(of('black_box')[0].lost, {});
});

test('what a death took is not known of a bot that did not come back, unless its bag was seen to empty', t => {
    const { bot, pass, of, log } = make(t);
    pass(2);
    bot.emit('death');
    log.finish();
    assert.equal(of('black_box')[0].lost, null);
    pass(2);
    bot.inventory.slots = slots([]);
    bot.emit('death');
    log.finish();
    assert.deepEqual(of('black_box')[1].lost, { oak_log: 4 });
});

test('an alarm goes to the trace, the live log and the console', t => {
    const { bot, of, lines } = make(t);
    for (let i = 0; i < 3; i++) bot.emit('death');
    assert.deepEqual(of('alarm').map(({ kind, state }) => [kind, state]), [['death_loop', 'raised']]);
    assert.deepEqual(lines, [['alarm', 'raised']]);
    assert.match(console.warn.mock.calls[0].arguments[0], /^\[alarm\] Bot: death loop\. It died 3 times in 10 min\.$/);
});

test('a request that is out makes the time thinking, and how it ended reaches the alarms', async t => {
    const { agent, pass, of, log } = make(t);
    const ask = send => run(agent, MODEL_CALL, (request, go) => go(), { role: 'brain' }, send);
    let answer;
    const asked = ask(() => new Promise(resolve => { answer = resolve; }));
    pass(1);
    pass(5);
    answer('Hello.');
    assert.equal(await asked, 'Hello.');
    pass(5);
    assert.deepEqual(of('sample')[1].time, { thinking: 5000, idle: 5000 });
    assert.deepEqual(of('sample')[0].asking, ['brain']);
    await assert.rejects(ask(() => Promise.reject(new Error('Request cancelled'))));
    await assert.rejects(ask(() => Promise.reject(Object.assign(new Error('Model usage budget reached'), { code: 'budget_exhausted' }))));
    assert.equal(log.alarms.failing.size, 0, 'neither says anything of the model');
    await assert.rejects(ask(() => Promise.reject(new Error('500'))), /500/);
    assert.equal(log.alarms.failing.get('brain').times, 1);
});

test('with no run recorded it still raises its alarms', t => {
    const { bot, lines, pass } = make(t, { recorded: false });
    pass(12);
    for (let i = 0; i < 3; i++) bot.emit('death');
    assert.deepEqual(lines, [['alarm', 'raised']]);
});
