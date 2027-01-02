// SPDX-License-Identifier: CC0-1.0
// Where the bot lives, worked out from the chest, the furnace and the bed it set up for itself (memory/home.js), and who
// asks for it: the walk to "home" or "base", !recall, and everything that asks `homeOf` (src/agent/home.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { homeOf, placeOf } from '../../src/agent/home.js';
import { MemoryBank } from '../../src/agent/memory_bank.js';
import { goToPlace, recallText } from '../../src/agent/memory/commands.js';
import { STORE, memoryQuestions } from '../../src/agent/memory/handle.js';
import { ownThings, placeCalled, workedOutHome } from '../../src/agent/memory/home.js';
import { WORLD_MEMORY } from '../../src/agent/memory/points.js';
import { openMemory } from '../../src/agent/memory/store.js';
import { answer } from '../helpers/slots.js';
import { tempDir } from '../helpers/temp_dir.js';

const HOUR = 3_600_000, HERE = { x: 0.5, y: 64, z: 0.5 };

/** A world's memory on a clock of its own. `sets(name, x, z)` has the bot set something up, and `uses(x, z)` use it. */
function world() {
    let t = 1_000_000, day = 0;
    const memory = openMemory({ baseDir: tempDir('home-'), scope: 'local:1/w1/overworld', now: () => t });
    const sees = (name, x, z, more = {}) => { const { thing } = memory.things.see({ x, y: 64, z }, name, more); memory.places.noteThing(thing); return thing; };
    const uses = (x, z) => memory.things.use({ x, y: 64, z }, { day });
    return {
        memory, sees, uses,
        later(hours, days = hours * 3) { t += hours * HOUR; day += days; },
        sets(name, x, z, { tag = 'kept', owner = null, partner } = {}) {
            memory.cells.tag(x, 64, z, tag, owner);
            sees(name, x, z, partner ? { partner } : {});
            uses(x, z);
        },
    };
}
const at = home => home && [home.x, home.z, home.has.join()];

test('two of its own chest, furnace and bed that stand together are its home, and one alone is not', () => {
    const { memory, sets } = world();
    assert.equal(workedOutHome(memory), null);
    sets('furnace', 20, 0);
    assert.equal(workedOutHome(memory), null);
    sets('crafting_table', 21, 0);
    assert.equal(workedOutHome(memory), null, 'a table is set down anywhere');
    sets('chest', 22, 3);
    assert.deepEqual(at(workedOutHome(memory)), [22, 3, 'chest,furnace']);
    sets('red_bed', 25, 0, { partner: { x: 26, y: 64, z: 0 } });
    assert.deepEqual(at(workedOutHome(memory)), [22, 3, 'chest,bed,furnace']);
});

test('what somebody else set up, or the bot for a player, is not its own', () => {
    const { memory, sees, sets } = world();
    sees('chest', 10, 0); sees('red_bed', 12, 0);
    memory.cells.tag(10, 64, 0, 'built');
    sets('furnace', 14, 0);
    sets('chest', 16, 0, { owner: 'Steve' });
    assert.equal(workedOutHome(memory), null);
    assert.deepEqual(ownThings(memory, HERE, { kinds: ['container', 'bed'] }).map(({ name }) => name), ['furnace']);
});

test('a bed the bot placed by either half is its own', () => {
    const { memory, sees } = world();
    memory.cells.tag(5, 64, 1, 'kept');
    sees('red_bed', 5, 0);
    sees('red_bed', 5, 1, { partner: { x: 5, y: 64, z: 0 } });
    assert.deepEqual(ownThings(memory, HERE, { kinds: ['bed'] }).map(bed => [bed.x, bed.z]), [[5, 0]]);
});

test('of two homes it is the one used last, whichever was built last', () => {
    const { memory, sets, uses, later } = world();
    sets('chest', 0, 0); sets('furnace', 2, 0);
    later(0.1);
    sets('chest', 300, 0); sets('furnace', 302, 0);
    assert.equal(workedOutHome(memory).x, 300);
    later(0.1);
    uses(2, 0);
    assert.equal(workedOutHome(memory).x, 0);
});

test('an old camp is no home: once its bed stands somewhere else, or days after, with things of its own in use elsewhere', () => {
    const moved = world();
    moved.sets('chest', 0, 0); moved.sets('furnace', 2, 0);
    moved.later(0.1);
    moved.sets('red_bed', 200, 0);
    assert.equal(workedOutHome(moved.memory), null);
    moved.later(0.1);
    moved.uses(0, 0);
    assert.equal(workedOutHome(moved.memory).x, 0, 'back there, it lives there');

    const mining = world();
    mining.sets('chest', 0, 0); mining.sets('furnace', 2, 0);
    mining.later(0.5, 2);
    mining.sets('chest', 200, 0);
    assert.equal(workedOutHome(mining.memory).x, 0, 'a chest by the mine is no move');
    mining.later(0.5, 2);
    mining.uses(200, 0);
    assert.equal(workedOutHome(mining.memory), null);
    mining.later(5, 20);
    mining.uses(0, 0);
    assert.equal(workedOutHome(mining.memory).x, 0);
});

test('time alone takes no home away, and neither does a save from before things kept when they were used', () => {
    const { memory, sets, later } = world();
    sets('chest', 0, 0); sets('red_bed', 3, 0);
    later(50);
    assert.equal(workedOutHome(memory).x, 0);
    const old = world();
    for (const [name, x] of [['chest', 0], ['furnace', 2]]) { old.memory.cells.tag(x, 64, 0, 'kept'); old.sees(name, x, 0); }
    assert.equal(workedOutHome(old.memory).x, 0);
});

test('what is gone is no part of it', () => {
    const { memory, sets } = world();
    sets('chest', 0, 0); sets('red_bed', 3, 0);
    memory.things.seeCell({ x: 3, y: 64, z: 0 }, 'air');
    assert.equal(workedOutHome(memory), null);
});

test('"home" and "base" are the place saved by the name, then the one saved by the other, then the home worked out', () => {
    const { memory, sets } = world();
    assert.equal(placeCalled(memory, 'base'), null);
    sets('chest', 20, 0); sets('furnace', 22, 0);
    for (const name of ['home', 'Base']) {
        const place = placeCalled(memory, name);
        assert.deepEqual([place.name, place.spot, place.min.x, place.max.x], ['home', { x: 20, y: 64, z: 0 }, 20, 22]);
    }
    assert.equal(placeCalled(memory, 'mine'), null);
    memory.places.remember('base', { x: 90, y: 70, z: 9 });
    assert.equal(placeCalled(memory, 'home').spot.x, 90);
    memory.places.remember('home', { x: -5, y: 70, z: 9 });
    assert.equal(placeCalled(memory, 'home').spot.x, -5);
    assert.equal(placeCalled(memory, 'base').spot.x, 90);
});

test('!goToPlace walks there, and !recall says what stands there', async () => {
    const { memory, sets } = world(), walks = [];
    const agent = { bot: { entity: { position: HERE } }, worldMemory: { [STORE]: memory } };
    const goTo = (_bot, spot) => { walks.push(spot); return true; };
    assert.match((await goToPlace(agent, 'base', { goTo })).text, /You don't know a place called "base"/);
    sets('chest', 20, 0); sets('furnace', 22, 0);
    assert.deepEqual(await goToPlace(agent, 'base', { goTo }), { arrived: true, text: 'You are at "home".' });
    assert.deepEqual(walks, [{ x: 20, y: 64, z: 0 }]);
    assert.match(recallText(memory, HERE, 'home'), /PLACE\n- "home" near 20, 64, 0: chest 1, furnace 1 \(20 blocks east\)/);
});

test('homeOf: a saved place wins, and with none it is the home worked out, with what stands there', () => {
    const { memory, sets } = world();
    const agent = { name: 'Andy', bot: {}, memory_bank: new MemoryBank() };
    assert.equal(homeOf(agent), null, 'with memory off and nothing saved');
    answer(agent, WORLD_MEMORY, memoryQuestions({ [STORE]: memory }));
    assert.equal(homeOf(agent), null);
    sets('chest', 20, 0); sets('red_bed', 22, 0);
    assert.deepEqual(homeOf(agent), { name: 'home', x: 20, y: 64, z: 0, has: ['chest', 'bed'] });
    assert.equal(placeOf(agent, 'base').x, 20);
    assert.equal(placeOf(agent, 'mine'), null);
    agent.memory_bank.rememberPlace('base', 90, 70, 9);
    assert.deepEqual(homeOf(agent), { name: 'base', x: 90, y: 70, z: 9 });
    assert.equal(placeOf(agent, 'home').x, 90);
});

test('a home saved with a capital is the home all the same, and is told of in that spelling', () => {
    const agent = { memory_bank: new MemoryBank() };
    agent.memory_bank.rememberPlace('Home', 12, 64, -7);
    assert.deepEqual(homeOf(agent), { name: 'Home', x: 12, y: 64, z: -7 });
    assert.equal(placeOf(agent, 'home').x, 12);
});
