// SPDX-License-Identifier: CC0-1.0
// The handle's questions: answered from the store open now, and as if nothing were remembered with none open.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RECORDER, STORE, memoryQuestions } from '../../src/agent/memory/handle.js';
import { createCells, memoryStorage } from '../../src/agent/memory/cells.js';
import { createThings } from '../../src/agent/memory/things.js';

const asked = handle => Object.defineProperties(handle, Object.getOwnPropertyDescriptors(memoryQuestions(handle)));

test('with no world open, every question answers as if nothing were remembered', async () => {
    const handle = asked({ [STORE]: null, [RECORDER]: null });
    assert.equal(handle.isOpen, false);
    assert.equal(handle.dir, null);
    assert.equal(handle.blockAt(0, 0, 0), null);
    assert.equal(handle.seenOpen(0, 0, 0, 3), false);
    assert.equal(handle.tagOf(0, 0, 0), null);
    assert.deepEqual(handle.nearestBlocks(['stone'], { x: 0, y: 0, z: 0 }), []);
    assert.equal(handle.lookedAt(0, 0, 0), 0);
    assert.equal(handle.hasCells(0, 0, 0), false);
    const visited = [];
    handle.eachCell(0, 0, 0, (...cell) => visited.push(cell));
    assert.deepEqual(visited, []);
    assert.equal(handle.contentsAt(0, 0, 0), null);
    assert.deepEqual(handle.thingsWithin({ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 }), []);
    assert.deepEqual(handle.findItem('iron', { x: 0, y: 0, z: 0 }), []);
    assert.deepEqual(handle.fieldsNear({ x: 0, y: 0, z: 0 }), []);
    assert.deepEqual(handle.herdsNear({ x: 0, y: 0, z: 0 }), []);
    assert.equal(handle.placeNamed('home'), null);
    assert.equal(handle.placeAt({ x: 0, y: 0, z: 0 }), null);
    assert.equal(handle.home(), null);
    assert.equal(handle.isOwn({ x: 0, y: 0, z: 0 }), false);
    assert.deepEqual(handle.ownThings({ x: 0, y: 0, z: 0 }, { kinds: ['bed'] }), []);
    assert.deepEqual(handle.placesNear({ x: 0, y: 0, z: 0 }), []);
    assert.equal(await handle.takeInView(), false, 'nobody to take it in');
});

test('the questions follow the store the handle holds when asked, as a new dimension swaps it', async () => {
    const handle = asked({ [STORE]: null, [RECORDER]: null });
    const now = () => 1000;
    const open = name => {
        const cells = createCells({ storage: memoryStorage(), now });
        cells.write(1, 2, 3, name);
        cells.tag(1, 2, 3, 'built');
        const things = createThings({ scope: name, now });
        things.see({ x: 5, y: 2, z: 5 }, 'chest', {});
        things.setContents({ x: 5, y: 2, z: 5 }, [{ name: 'iron_ingot', count: 3 }], { freeSlots: 20 });
        const places = { byName: wanted => (wanted === 'home' ? { name: 'home', where: name } : null) };
        return { dir: `/memory/${name}`, cells, things, places };
    };
    handle[STORE] = open('stone');
    handle[RECORDER] = { takeInView: ({ afresh }) => Promise.resolve(`taken in${afresh ? ' afresh' : ''}`) };
    assert.equal(handle.isOpen, true);
    assert.equal(handle.dir, '/memory/stone');
    assert.equal(handle.blockAt(1, 2, 3), 'stone');
    assert.equal(handle.tagOf(1, 2, 3), 'built');
    assert.equal(handle.hasCells(0, 0, 0), true);
    assert.deepEqual(handle.nearestBlocks(['stone'], { x: 0, y: 2, z: 0 }).map(hit => hit.name), ['stone']);
    assert.deepEqual(handle.thingsWithin({ x: 4, y: 1, z: 4 }, { x: 6, y: 3, z: 6 }).map(thing => thing.name), ['chest']);
    assert.deepEqual(handle.contentsAt(5, 2, 5).items, { iron_ingot: 3 });
    assert.deepEqual(handle.findItem('iron', { x: 0, y: 2, z: 0 }).map(hit => hit.items), [{ iron_ingot: 3 }]);
    assert.deepEqual(handle.placeNamed('home'), { name: 'home', where: 'stone' });
    assert.equal(handle.placeNamed('the tower'), null);
    assert.equal(await handle.takeInView({ afresh: true }), 'taken in afresh');

    handle[STORE] = open('netherrack');
    assert.equal(handle.blockAt(1, 2, 3), 'netherrack');
});
