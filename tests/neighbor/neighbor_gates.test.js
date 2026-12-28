// SPDX-License-Identifier: CC0-1.0
// Gates, doors and trapdoors left as found: one the bot opens on a walk is shut behind it, from a block past it,
// one a skill opened is shut once the bot is through it, and one it found open is left open.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createGateCloser, isHandGate } from '../../src/agent/neighbor/gates.js';
import { guardGates } from '../../src/agent/neighbor/enforce.js';
import { ACTIVATE_BLOCK } from '../../src/agent/body/points.js';
import { attach } from '../helpers/attach.js';
import { gateCloser } from '../../src/agent/neighbor/install.js';
import minecraftData from 'minecraft-data';
import Vec3 from 'vec3';
import { GAME_VERSION } from '../helpers/game_version.js';
import { fixtureWorld, stubBot } from '../helpers/fixture_world.js';
import { withModes } from '../helpers/modes.js';
import { modeNamed } from '../../src/agent/modes.js';
import { installGoodNeighbor } from '../../src/agent/neighbor/install.js';

// A row of cells along x at y 64, with a fence gate at x 2.
const GATE = { x: 2, y: 64, z: 0 };
const node = (x, toPlace = []) => ({ x: x + 0.5, y: 64, z: 0.5, toBreak: [], toPlace });
const opens = () => ({ ...GATE, dx: 0, dy: 0, dz: 0, useOne: true });
const sameCell = (a, b) => Math.floor(a.x) === b.x && Math.floor(a.y) === b.y && Math.floor(a.z) === b.z;

function gateWorld({ open = false, name = 'oak_fence_gate' } = {}) {
    const state = { open, occupied: false, now: 0 };
    const read = position => (sameCell(position, GATE) ? { name, open: state.open } : { name: 'grass_block', open: null });
    // The block as a click is handed it carries what it was before the click.
    const closer = createGateCloser({ read, readBlock: block => block.was, occupied: () => state.occupied, now: () => state.now });
    // A click as the bot makes one, from where it stands: asked first, then the gate turns, then told.
    const click = (position, at = { x: 1.5, y: 64, z: 0.5 }) => {
        if (!closer.beforeClick(position)) return false;
        const block = { position, was: read(position) };
        if (sameCell(position, GATE)) state.open = !state.open;
        closer.noteClick(block, at);
        return true;
    };
    return { state, closer, click };
}

const closingOf = path => path.flatMap((n, i) => (n.toPlace ?? []).filter(step => step.closing).map(() => i));

test('fence gates, doors and trapdoors a hand opens are gates; iron ones and other blocks are not', () => {
    for (const name of ['oak_fence_gate', 'fence_gate', 'spruce_door', 'wooden_door', 'copper_door', 'oak_trapdoor', 'trapdoor', 'copper_trapdoor'])
        assert.equal(isHandGate(name), true, name);
    for (const name of ['iron_door', 'iron_trapdoor', 'oak_fence', 'stone']) assert.equal(isHandGate(name), false, name);
});

test('a gate the route opens is shut from the node after the one a block past it', () => {
    const { state, closer, click } = gateWorld();
    const path = [node(1), node(2, [opens()]), node(3), node(4), node(5)];
    assert.equal(closer.addClosingSteps(path, { x: 0.5, y: 64, z: 0.5 }), 1);
    assert.deepEqual(closingOf(path), [3], 'clicked when the bot stands at x 3, making for x 4');
    assert.equal(path[3].toPlace[0].useOne, true, 'a click, as the pathfinder makes the one that opens it');
    assert.equal(click(GATE), true, 'opened on the way in');
    assert.equal(state.open, true);
    assert.deepEqual(closer.pending(), [GATE]);
    assert.equal(click(GATE), true, 'and shut from past it');
    assert.equal(state.open, false);
    assert.deepEqual(closer.pending(), []);
});

test('a route planned again once the gate is open, before the bot is through it, still shuts it', () => {
    const { state, closer, click } = gateWorld();
    closer.addClosingSteps([node(1), node(2, [opens()]), node(3), node(4), node(5)], { x: 0.5, y: 64, z: 0.5 });
    click(GATE);
    // The pathfinder plans no click through an open gate, so the new route has none on it.
    const path = [node(2), node(3), node(4), node(5)];
    assert.equal(closer.addClosingSteps(path, { x: 1.5, y: 64, z: 0.5 }), 1);
    assert.deepEqual(closingOf(path), [2], 'clicked when the bot stands at x 3, making for x 4');
    assert.equal(click(GATE), true);
    assert.equal(state.open, false);
    assert.deepEqual(closer.pending(), []);
    // One that turns back from it shuts it on its way.
    closer.addClosingSteps([node(1), node(2, [opens()]), node(3), node(4)], { x: 0.5, y: 64, z: 0.5 });
    click(GATE);
    const back = [node(0), node(-1)];
    assert.equal(closer.addClosingSteps(back, { x: 1.5, y: 64, z: 0.5 }), 1);
    assert.deepEqual(closingOf(back), [0]);
});

test('a route that ends a block past the gate gets a last node where the bot stands, to shut it from', () => {
    const { closer } = gateWorld();
    const path = [node(1), node(2, [opens()]), node(3)];
    closer.addClosingSteps(path, { x: 0.5, y: 64, z: 0.5 });
    assert.equal(path.length, 4);
    assert.deepEqual([path[3].x, path[3].y, path[3].z], [path[2].x, path[2].y, path[2].z]);
    assert.deepEqual(path[3].toBreak, []);
    assert.deepEqual(closingOf(path), [3]);
    const endsInIt = [node(1), node(2, [opens()])];
    assert.equal(closer.addClosingSteps(endsInIt, { x: 0.5, y: 64, z: 0.5 }), 0, 'the bot would shut it on itself');
});

test('a route that walks back through the gate leaves it open', () => {
    const { closer } = gateWorld();
    const path = [node(1), node(2, [opens()]), node(3), node(2), node(1)];
    assert.equal(closer.addClosingSteps(path, { x: 0.5, y: 64, z: 0.5 }), 0);
});

test('a gate the bot found open is left open', () => {
    const { closer, click } = gateWorld({ open: true });
    // The pathfinder plans no click through an open gate, so nothing is added to shut.
    assert.equal(closer.addClosingSteps([node(1), node(2), node(3), node(4)], { x: 0.5, y: 64, z: 0.5 }), 0);
    // A skill's own click on it (a door used and shut) is no gate of the bot's to shut later.
    click(GATE);
    assert.deepEqual(closer.pending(), []);
});

test('a gate someone else opened before the bot got to it is left open behind it', () => {
    const { state, closer, click } = gateWorld();
    closer.addClosingSteps([node(1), node(2, [opens()]), node(3), node(4)], { x: 0.5, y: 64, z: 0.5 });
    state.open = true;            // a player opens it: the pathfinder makes no click to open it any more
    assert.equal(click(GATE), false, 'the route\'s click from past it is passed over');
    assert.equal(state.open, true);
    assert.deepEqual(closer.pending(), []);
    // On a later walk the bot finds it shut and opens it itself: that one is the bot's to shut.
    state.open = false;
    closer.addClosingSteps([node(1), node(2, [opens()]), node(3), node(4)], { x: 0.5, y: 64, z: 0.5 });
    assert.equal(click(GATE), true);
    assert.equal(click(GATE), true);
    assert.equal(state.open, false);
});

test('the click that shuts it is passed over when it is shut already, or someone stands in it', () => {
    const { state, closer, click } = gateWorld();
    let path = [node(1), node(2, [opens()]), node(3), node(4)];
    closer.addClosingSteps(path, { x: 0.5, y: 64, z: 0.5 });
    click(GATE);                  // opened
    state.open = false;           // someone else shut it
    assert.equal(click(GATE), false, 'not clicked open again');
    assert.equal(state.open, false);
    assert.deepEqual(closer.pending(), []);

    path = [node(1), node(2, [opens()]), node(3), node(4)];
    closer.addClosingSteps(path, { x: 0.5, y: 64, z: 0.5 });
    click(GATE);                  // opened again
    state.occupied = true;        // a cow follows the bot through
    assert.equal(click(GATE), false, 'not shut on it');
    assert.equal(state.open, true);
    assert.deepEqual(closer.pending(), [GATE], 'still the bot\'s to shut');
    // The next walk, from a block past it, gets no click while the cow is still there: the bot would stop for it
    // and pass it over, on every route the pathfinder hands over while it searches.
    path = [node(3), node(4), node(5)];
    assert.equal(closer.addClosingSteps(path, { x: 3.5, y: 64, z: 0.5 }), 0);
    assert.deepEqual(closingOf(path), []);
    assert.deepEqual(closer.pending(), [GATE]);
    // Once it is clear, a route shuts it first.
    state.occupied = false;
    path = [node(3), node(4), node(5)];
    assert.equal(closer.addClosingSteps(path, { x: 3.5, y: 64, z: 0.5 }), 1);
    assert.deepEqual(closingOf(path), [0]);
    assert.equal(click(GATE), true);
    assert.equal(state.open, false);
});

test('a gate out of reach gets no click, and stays the bot\'s to shut until it is forgotten', () => {
    const { state, closer, click } = gateWorld();
    closer.addClosingSteps([node(1), node(2, [opens()]), node(3), node(4)], { x: 0.5, y: 64, z: 0.5 });
    click(GATE);
    assert.equal(closer.addClosingSteps([node(12), node(13)], { x: 11.5, y: 64, z: 0.5 }), 0);
    assert.deepEqual(closer.pending(), [GATE]);
    // Two blocks to the side but six down, in a cellar: close along the ground, out of reach of the eyes.
    const below = [{ x: 4.5, y: 58, z: 0.5, toBreak: [], toPlace: [] }, { x: 5.5, y: 58, z: 0.5, toBreak: [], toPlace: [] }];
    assert.equal(closer.addClosingSteps(below, { x: 4.5, y: 58, z: 0.5 }), 0);
    assert.deepEqual(closer.pending(), [GATE]);
    // Back up beside it, a route shuts it.
    const path = [node(4), node(5)];
    assert.equal(closer.addClosingSteps(path, { x: 4.5, y: 64, z: 0.5 }), 1);
    assert.deepEqual(closingOf(path), [0]);
    // A gate left longer than a couple of minutes is let go.
    state.now += 121_000;
    assert.equal(closer.addClosingSteps([node(4), node(5)], { x: 4.5, y: 64, z: 0.5 }), 0);
    assert.deepEqual(closer.pending(), []);
});

test('once the walk is done with, a click on its gate is a plain click', () => {
    const { state, closer, click } = gateWorld();
    closer.addClosingSteps([node(1), node(2, [opens()]), node(3), node(4)], { x: 0.5, y: 64, z: 0.5 });
    click(GATE);                  // opened on the way in
    closer.endWalk();             // stopped before the click that shuts it
    state.open = false;           // a player shuts it
    assert.equal(click(GATE), true, 'a skill asked to open it opens it');
    assert.equal(state.open, true);
    assert.deepEqual(closer.pending(), [GATE], 'and it is the bot\'s to shut again');
});

test('a bot still in the gate shuts it from the first node out of it', () => {
    const { closer, click } = gateWorld();
    closer.addClosingSteps([node(1), node(2, [opens()]), node(3)], { x: 0.5, y: 64, z: 0.5 });
    click(GATE);
    const path = [node(2), node(3), node(4)];
    closer.addClosingSteps(path, { x: 2.5, y: 64, z: 0.5 });
    assert.deepEqual(closingOf(path), [2]);
});

test('guarded, each route is handed over before it is walked, and the bot\'s clicks go through the closer', async () => {
    const { state, closer } = gateWorld();
    const clicked = [];
    const bot = Object.assign(new EventEmitter(), {
        entity: { position: { x: 0.5, y: 64, z: 0.5 } },
        // As mineflayer's: it turns the head first, so the gate turns after the call has returned.
        activateBlock: async block => { await null; clicked.push(block.position); if (sameCell(block.position, GATE)) state.open = !state.open; },
    });
    const stop = attach(bot, ctx => { guardGates(ctx, closer); return ctx.stop; });
    const gate = () => ({ position: { ...GATE }, was: { name: 'oak_fence_gate', open: state.open } });
    const results = { path: [node(1), node(2, [opens()]), node(3), node(4)] };
    bot.emit('path_update', results);
    assert.deepEqual(closingOf(results.path), [3]);
    await bot.activateBlock(gate());
    assert.equal(state.open, true);
    assert.deepEqual(closer.pending(), [GATE], 'noted by watching the click that went out');
    state.open = false; // shut by someone else before the bot got past
    await bot.activateBlock(gate());
    assert.equal(clicked.length, 1, 'the shutting click was passed over');

    // A walk stopped between its two clicks leaves no click waiting: a skill's click on the gate later goes out.
    bot.emit('path_update', { path: [node(1), node(2, [opens()]), node(3), node(4)] });
    await bot.activateBlock(gate());
    assert.equal(state.open, true);
    for (const event of ['path_stop', 'goal_reached', 'path_reset', 'goal_updated', 'death']) {
        bot.emit('path_update', { path: [node(1), node(2, [opens()]), node(3), node(4)] });
        await bot.activateBlock(gate()); // opened (it was shut below)
        bot.emit(event);
        state.open = false; // a player shuts it
        const before = clicked.length;
        await bot.activateBlock(gate());
        assert.equal(clicked.length, before + 1, `after ${event}, the click went out`);
        state.open = false;
    }
    stop();
    for (const event of ['path_update', 'path_stop', 'goal_reached', 'path_reset', 'goal_updated', 'death']) assert.equal(bot.listenerCount(event), 0, event);
});

test('on a bot, only a player or a mob in the gate holds it open: not an item, an orb or an arrow lying there', () => {
    const state = { open: false };
    const at = (x, y, z) => new Vec3(x, y, z);
    const bot = { registry: minecraftData(GAME_VERSION), entity: { id: 0, position: at(3.5, 64, 0.5) }, entities: {} };
    bot.entities[0] = bot.entity;
    // A block keeps the state it had when it was read.
    const blockAt = (x, y, z) => {
        const props = sameCell({ x, y, z }, GATE) ? { open: state.open } : null;
        return { name: props ? 'oak_fence_gate' : 'grass_block', getProperties: () => props ?? {} };
    };
    const closer = gateCloser(bot, { blockAt, javaName: name => name, edition: () => ({ builderProps: block => block.getProperties() }) });
    const click = position => {
        if (!closer.beforeClick(position)) return false;
        const block = blockAt(position.x, position.y, position.z);
        block.position = position;
        state.open = !state.open;
        closer.noteClick(block, bot.entity.position);
        return true;
    };
    const lying = [['item', 1], ['experience_orb', 2], ['arrow', 3]];
    for (const [name, id] of lying) bot.entities[id] = { id, name, type: 'other', position: at(2.5, 64, 0.5) };
    closer.addClosingSteps([node(1), node(2, [opens()]), node(3), node(4)], { x: 0.5, y: 64, z: 0.5 });
    assert.equal(click(GATE), true, 'opened');
    assert.equal(click(GATE), true, 'and shut over the egg, the orb and the arrow');
    assert.equal(state.open, false);

    bot.entities[4] = { id: 4, name: 'cow', type: 'other', position: at(2.5, 64, 0.5) };
    closer.addClosingSteps([node(1), node(2, [opens()]), node(3), node(4)], { x: 0.5, y: 64, z: 0.5 });
    assert.equal(click(GATE), true, 'opened');
    assert.equal(click(GATE), false, 'not shut on the cow');
    assert.equal(state.open, true);
});

test('a gate a skill opened is shut once the bot is through it and out of the way, from within reach', () => {
    const { state, closer, click } = gateWorld({ name: 'oak_door' });
    click(GATE, { x: 0.5, y: 64, z: 0.5 });            // opened from the west, with no walk
    assert.deepEqual(closer.pending(), [GATE]);
    assert.deepEqual(closer.toShut({ x: 1.5, y: 64, z: 0.5 }), [], 'not gone through yet: left open for it');
    assert.deepEqual(closer.toShut({ x: 2.5, y: 64, z: 0.5 }), [], 'not on the bot in the doorway');
    assert.deepEqual(closer.toShut({ x: 3.2, y: 64, z: 0.5 }), [], 'not with the bot beside the door, in its swing');
    state.occupied = true;
    assert.deepEqual(closer.toShut({ x: 4.5, y: 64, z: 0.5 }), [], 'not on someone following it through');
    state.occupied = false;
    assert.deepEqual(closer.toShut({ x: 9.5, y: 64, z: 0.5 }), [], 'not from out of reach');
    assert.deepEqual(closer.toShut({ x: 4.5, y: 64, z: 0.5 }), [GATE], 'through and clear of it: shut');
    assert.deepEqual(closer.toShut({ x: 4.5, y: 64, z: 0.5 }), [], 'one click, not again at once');
    state.now += 700;
    assert.deepEqual(closer.toShut({ x: 4.5, y: 64, z: 0.5 }), [GATE], 'again a little later, while it reads open');
    assert.equal(click(GATE, { x: 4.5, y: 64, z: 0.5 }), true);
    assert.equal(state.open, false);
    assert.deepEqual(closer.pending(), [], 'a click that shut it means it is no longer waiting');
});

test('a gate the bot opened and never went through is shut after a while; one shut by someone else is let go', () => {
    const { state, closer, click } = gateWorld();
    click(GATE, { x: 0.5, y: 64, z: 0.5 });
    assert.deepEqual(closer.toShut({ x: 0.5, y: 64, z: 1.5 }), []);
    state.now += 8_100;
    assert.deepEqual(closer.toShut({ x: 0.5, y: 64, z: 1.5 }), [GATE]);
    // Clicks that don't land are given up after three; a later walk near it may still shut it.
    state.now += 700; closer.toShut({ x: 0.5, y: 64, z: 1.5 });
    state.now += 700; closer.toShut({ x: 0.5, y: 64, z: 1.5 });
    state.now += 700;
    assert.deepEqual(closer.toShut({ x: 0.5, y: 64, z: 1.5 }), []);
    assert.deepEqual(closer.pending(), [GATE]);
    state.open = false;
    closer.toShut({ x: 0.5, y: 64, z: 1.5 });
    assert.deepEqual(closer.pending(), [], 'shut by someone: nothing left to do');
});

test('a gate a walk opened is the walk\'s to shut while it lasts, or to walk back through', () => {
    const { closer, click } = gateWorld();
    const back = [node(1), node(2, [opens()]), node(3), node(4), node(3), node(2), node(1)];
    assert.equal(closer.addClosingSteps(back, { x: 0.5, y: 64, z: 0.5 }), 0);
    click(GATE);
    assert.deepEqual(closer.toShut({ x: 4.5, y: 64, z: 0.5 }), [], 'the walk comes back through it');
    closer.endWalk();
    assert.deepEqual(closer.toShut({ x: 4.5, y: 64, z: 0.5 }), [GATE], 'once the walk is done, it is shut');
});

test('a trapdoor is gone through up or down, and a door\'s upper half stands for the door', () => {
    // A trapdoor overhead at y 64, opened from below and climbed through.
    const { closer, click } = gateWorld({ name: 'oak_trapdoor' });
    click(GATE, { x: 2.5, y: 62, z: 0.5 });
    assert.deepEqual(closer.toShut({ x: 2.5, y: 63.5, z: 0.5 }), [], 'the head in it, on the ladder');
    assert.deepEqual(closer.toShut({ x: 2.5, y: 64.2, z: 0.5 }), [], 'climbing out: through, but still in its cell');
    assert.deepEqual(closer.toShut({ x: 2.5, y: 65, z: 0.5 }), [GATE], 'up and out of its cell: shut under it');

    const upper = { x: 2, y: 65, z: 0 };
    const doors = createGateCloser({
        read: position => (sameCell(position, GATE) ? { name: 'oak_door', open: true, half: 'lower' } : null),
        readBlock: block => block.was,
    });
    doors.noteClick({ position: upper, was: { name: 'oak_door', open: false, half: 'upper' } }, { x: 0.5, y: 64, z: 0.5 });
    assert.deepEqual(doors.pending(), [GATE]);
});

test('watched on a bot: a click that went out opens the gate, one refused or passed over does not', async () => {
    const { state, closer } = gateWorld();
    let refuse = false;
    const bot = Object.assign(new EventEmitter(), {
        entity: { position: { x: 0.5, y: 64, z: 0.5 } },
        activateBlock: async block => { await null; if (sameCell(block.position, GATE)) state.open = !state.open; },
    });
    const stop = attach(bot, ctx => {
        guardGates(ctx, closer);
        // Stands in for fair play's reach, which answers a click out of reach with a rejected promise, and for its
        // look first, which waits before it passes the click on.
        ctx.intercept(ACTIVATE_BLOCK, 'reach', async (next, ...args) => {
            await null;
            if (refuse) throw Object.assign(new Error('out of reach'), { code: 'reach' });
            return next(...args);
        });
        return ctx.stop;
    });
    const gate = () => ({ position: { ...GATE }, was: { name: 'oak_fence_gate', open: state.open } });
    refuse = true;
    await assert.rejects(bot.activateBlock(gate()));
    assert.deepEqual(closer.pending(), [], 'refused: not opened');
    refuse = false;
    await bot.activateBlock(gate());
    assert.deepEqual(closer.pending(), [GATE], 'noted from the gate as it was before the click, once the click is made');
    // A walk's click that would shut it, with someone in it, is passed over, and the gate is still the bot's.
    bot.emit('path_update', { path: [node(3), node(4)] });
    state.occupied = true;
    await bot.activateBlock(gate());
    assert.equal(state.open, true);
    assert.deepEqual(closer.pending(), [GATE]);
    stop();
});

/** A fenced yard with an oak door at x 2 in the wall, a bot west of it, and good-neighbor rules for gates alone. */
function doorYard({ modes = null } = {}) {
    const world = fixtureWorld({ min: [-4, 0, -4], max: [8, 6, 4] });
    world.fill('stone', [-4, 0, -4], [8, 0, 4]);
    const door = open => {
        world.set('oak_door', 2, 1, 0, { half: 'lower', open, facing: 'east' });
        world.set('oak_door', 2, 2, 0, { half: 'upper', open, facing: 'east' });
    };
    door(false);
    const bot = stubBot(world, { position: [0.5, 1, 0.5] });
    const clicks = [];
    bot.activateBlock = async block => {
        await null;
        clicks.push(block.position.toString());
        if (block.name === 'oak_door') door(!block.getProperties().open);
    };
    const agent = withModes({ bot, name: 'Fairy' }, modes);
    const handle = installGoodNeighbor(agent, { config: { fair_play: 'off', good_neighbor: {
        protect_builds: false, protect_chests: false, protect_animals: false, protect_players: false, close_gates: true } } });
    const isOpen = () => bot.blockAt(new Vec3(2, 1, 0)).getProperties().open;
    const update = () => modeNamed(bot.modes, 'door_closing').update(agent);
    return { bot, agent, handle, clicks, isOpen, update };
}

test('installed, the door_closing mode shuts a door a skill opened once the bot is through it', async () => {
    const { bot, handle, clicks, isOpen, update } = doorYard();
    try {
        assert.equal(bot.modes.isOn('door_closing'), true);
        await bot.activateBlock(bot.blockAt(new Vec3(2, 2, 0))); // a skill opens it by its upper half
        assert.equal(isOpen(), true);
        bot.entity.position = new Vec3(2.5, 1, 0.5);
        update();
        assert.deepEqual(clicks, ['(2, 2, 0)'], 'not shut on the bot in the doorway');
        bot.entity.position = new Vec3(4.5, 1, 0.5);
        update();
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(clicks, ['(2, 2, 0)', '(2, 1, 0)']);
        assert.equal(isOpen(), false, 'shut behind it, through the bot\'s own click');
    } finally { handle.stop(); }
    assert.equal(bot.modes.exists?.('door_closing') ?? Boolean(modeNamed(bot.modes, 'door_closing')), false, 'the mode goes with the module');
});

test('installed, a profile with door_closing off has the bot shut nothing', async () => {
    const { bot, handle, clicks, isOpen, update } = doorYard({ modes: { door_closing: false } });
    try {
        assert.equal(bot.modes.isOn('door_closing'), false);
        const results = { path: [{ x: 1.5, y: 1, z: 0.5, toBreak: [], toPlace: [] },
            { x: 2.5, y: 1, z: 0.5, toBreak: [], toPlace: [{ x: 2, y: 1, z: 0, dx: 0, dy: 0, dz: 0, useOne: true }] },
            { x: 3.5, y: 1, z: 0.5, toBreak: [], toPlace: [] }, { x: 4.5, y: 1, z: 0.5, toBreak: [], toPlace: [] }] };
        bot.emit('path_update', results);
        assert.equal(results.path.flatMap(n => n.toPlace).filter(step => step.closing).length, 0, 'no step to shut it');
        await bot.activateBlock(bot.blockAt(new Vec3(2, 1, 0)));
        bot.entity.position = new Vec3(4.5, 1, 0.5);
        bot.modes.setOn('door_closing', true);
        bot.modes.setOn('door_closing', false);
        assert.equal(clicks.length, 1);
        assert.equal(isOpen(), true);
        // Turned on, it shuts what the bot opened while it was off.
        bot.modes.setOn('door_closing', true);
        update();
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(isOpen(), false);
    } finally { handle.stop(); }
});
