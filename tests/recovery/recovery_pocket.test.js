// SPDX-License-Identifier: CC0-1.0
// A bot held in on every side by what others placed: which spots count, which blocks may be opened, and the walk that
// opens them once nothing else led out.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { fixtureWorld } from '../helpers/fixture_world.js';
import { walkerBot } from '../helpers/walker_bot.js';
import { loadGameData } from '../helpers/game_data.js';
import { ask, defineModule, kernelOf, runAlone } from '../../src/agent/framework/index.js';
import { LAST_RESORTS } from '../../src/agent/library/points.js';
import { PROTECTOR } from '../../src/agent/neighbor/points.js';
import { heldInBy, pocketOf } from '../../src/agent/recovery/pocket.js';
import convoManager from '../../src/agent/conversation.js';

await loadGameData();
const { installStuckRecovery } = await import('../../src/agent/recovery/install.js');
for (const method of ['log', 'warn']) console[method] = () => {};

const agents = [];
afterEach(() => { for (const agent of agents.splice(0)) kernelOf(agent)?.dispose(); convoManager.updateAgents([]); });

const FEET = { x: 0, y: 1, z: 0 };
const openIn = bot => (x, y, z) => { const block = bot.blockAt({ x, y, z }); return !block || block.boundingBox !== 'block'; };

/** A hut of planks on a wide field: five by five inside and three high, its walls and roof one block thick. */
function hut(change = () => {}) {
    const world = fixtureWorld();
    world.fill('air', [-20, 1, -20], [20, 12, 20]);
    world.fill('dirt', [-20, -3, -20], [20, 0, 20]);
    world.fill('oak_planks', [-3, 1, -3], [3, 4, 3]);
    world.fill('air', [-2, 1, -2], [2, 3, 2]);
    change(world);
    return Object.assign(walkerBot(world, { position: [0.5, 1, 0.5] }), { output: '' });
}
const madeBy = owner => block => (block.name === 'oak_planks' ? { why: 'kept', owner, text: 'someone built it' } : null);
const holding = (bot, refusal = madeBy(null), anyones = true) => heldInBy({ feet: FEET, blockAt: (x, y, z) => bot.blockAt({ x, y, z }), refusal, anyones, isBot: name => name === 'Juno' });

test('a closed hut holds a bot in; one with a door, or a hole a body fits through, does not', () => {
    assert.equal(pocketOf(FEET, openIn(hut())).length, 25);
    assert.ok(holding(hut()).size > 0);
    assert.equal(holding(hut(world => { world.set('oak_door', 3, 1, 0); world.set('oak_door', 3, 2, 0); })), null);
    assert.equal(holding(hut(world => world.fill('air', [3, 1, 0], [3, 2, 0]))), null);
    assert.ok(holding(hut(world => world.set('air', 3, 2, 0))), 'a window lets nobody out');
});

test('a bot out in the open is not held in, whatever stands about it', () => {
    const bot = hut();
    assert.equal(pocketOf({ x: 8, y: 1, z: 0 }, openIn(bot)), null);
});

test('a pit too deep to climb out of holds a bot in, and one it can step out of does not', () => {
    const pit = steps => hut(world => { world.fill('air', [-3, 1, -3], [3, 4, 3]); world.fill('air', [0, -2, 0], [0, 0, 0]); steps(world); });
    assert.equal(pocketOf({ x: 0, y: -2, z: 0 }, openIn(pit(() => {}))).length, 1);
    assert.equal(pocketOf({ x: 0, y: -2, z: 0 }, openIn(pit(world => { world.fill('air', [1, -1, 0], [1, 0, 0]); world.set('air', 2, 0, 0); }))), null);
});

test('what may be opened: anyone\'s build, or with that off only a bot\'s, and never a protected area or what holds things', () => {
    for (const owner of ['Juno', 'Steve', null]) assert.ok(holding(hut(), madeBy(owner)), `built for ${owner}`);
    assert.ok(holding(hut(), madeBy('Juno'), false));
    assert.equal(holding(hut(), madeBy('Steve'), false), null);
    assert.equal(holding(hut(), madeBy(null), false), null, 'nobody it can name may be a player');
    assert.equal(holding(hut(), block => (block.name === 'oak_planks' ? { why: 'area', text: 'protected' } : null)), null);
    const mixed = block => (block.name === 'oak_planks' ? { why: 'kept', owner: block.position.y === 4 ? 'Steve' : 'Juno' } : null);
    assert.equal(holding(hut(), mixed, false), null, 'nor the wall beside what a player had built');
    const chest = holding(hut(world => world.set('chest', 3, 1, 0)), block => (/planks|chest/.test(block.name) ? { why: 'built' } : null));
    assert.ok(chest.has('3,1,1') && !chest.has('3,1,0'));
    assert.equal(holding(hut(), () => null), null, 'ground nobody placed is the walk\'s to dig already');
});

/** A walk that never finds a way, in the hut, under a stand-in for the rules. What each of its tries might have dug. */
async function walkInHut({ owner = null, tries = 3, change, breaksOut = true } = {}) {
    const bot = hut(change), says = new Set(), seen = [], said = [];
    const events = new EventEmitter();
    for (const name of ['on', 'off', 'once', 'emit', 'removeListener']) bot[name] = (...args) => events[name](...args);
    Object.assign(bot, { digTime: () => 1, pathfinder: { goal: null } });
    const cellOf = block => ({ ...block.position, name: block.name, own: owner ? 'kept' : null, owner });
    const refusal = block => {
        const cell = cellOf(block);
        if (block.name !== 'oak_planks') return null;
        return [...says].some(say => say(cell)?.ok) ? null : { why: owner ? 'kept' : 'built', owner };
    };
    const agent = { name: 'Bob', bot };
    agents.push(agent);
    runAlone(defineModule({ name: 'rules', setup: ctx => ctx.provide(PROTECTOR, { whose: () => ({ own: owner ? 'kept' : null, owner }), refusal, breaksOut: () => breaksOut, permit: say => { says.add(say); return () => says.delete(say); } }) }), agent, { config: {} });
    installStuckRecovery(agent, { config: { stuck_recovery: true } });
    kernelOf(agent)?.reach?.('plugins');
    const goal = { x: 30, y: 1, z: 0 };
    const wall = () => bot.blockAt({ x: 3, y: 1, z: 0 });
    const go = async () => {
        bot.pathfinder.goal = goal;
        await Promise.resolve();
        try {
            seen.push(refusal(wall()) === null);
            if (seen.length < tries) throw Object.assign(new Error('No path to the goal!'), { name: 'NoPath' });
            events.emit('diggingCompleted', wall());
        } finally { bot.pathfinder.goal = null; }
    };
    const end = await ask(bot, LAST_RESORTS).walk(bot, goal, (b, text) => said.push(text), go).then(() => null, error => error);
    return { seen, said: said.join('\n'), end, after: refusal(wall()) };
}

test('a walk opens what others placed only once nothing else led out, says what it broke, and leaves it alone after', async () => {
    convoManager.updateAgents([{ name: 'Juno' }]);
    for (const owner of ['Juno', 'Steve', null]) {
        const { seen, said, end, after } = await walkInHut({ owner });
        assert.equal(end, null);
        assert.deepEqual(seen, [false, false, true], `of ${owner}`);
        assert.match(said, /Still shut in on every side/);
        assert.match(said, /I broke what someone else had placed: oak_planks at 3, 1, 0\. Put it back/);
        assert.ok(after, 'the next walk may not');
    }
});

test('with that off, what stands at a player\'s asking stays, and the walk says it is shut in', async () => {
    const { seen, end } = await walkInHut({ owner: 'Steve', tries: 9, breaksOut: false });
    assert.deepEqual(seen, [false, false]);
    assert.match(end.message, /shut in at/);
});

test('a bot that can walk about opens nothing on the way to a place it can\'t reach', async () => {
    const { seen, end } = await walkInHut({ tries: 9, change: world => world.fill('air', [-3, 1, 0], [-3, 2, 0]) });
    assert.deepEqual(seen, [false, false]);
    assert.match(end.message, /shut in at/);
});
