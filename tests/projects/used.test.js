// SPDX-License-Identifier: CC0-1.0
// What a bot used of its things, told from what else a bag can get smaller by.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createUsed } from '../../src/agent/projects/used.js';

function setup() {
    const clock = { at: 0 }, used = createUsed({ now: () => clock.at });
    /** The bag is so for a while. */
    const has = bag => { for (let n = 0; n < 3; n++) { clock.at += 500; used.look(bag); } };
    return { clock, used, has };
}

test('what is gone from the bag was used, each time it is, and is told once', () => {
    const { used, has } = setup();
    has({ white_wool: 3, oak_planks: 4, bread: 2 });
    assert.deepEqual(used.take(), {}, 'what it has to begin with says nothing');
    has({ white_bed: 1, oak_planks: 1, bread: 2 });
    has({ white_bed: 1, oak_planks: 1, bread: 1 });
    assert.deepEqual(used.take(), { white_wool: 3, oak_planks: 3, bread: 1 });
    assert.deepEqual(used.take(), {});
    has({ white_bed: 1, oak_planks: 6, bread: 1 });
    has({ white_bed: 1, oak_planks: 5, bread: 1 });
    assert.deepEqual(used.take(), { oak_planks: 1 });
});

test('a stack on its way from one slot to another is not gone', () => {
    const { clock, used, has } = setup();
    has({ dirt: 64, torch: 4 });
    clock.at += 500; used.look({ torch: 4 });
    has({ dirt: 64, torch: 4 });
    assert.deepEqual(used.take(), {});
});

test('what was lost, thrown away or put in a chest was not used', () => {
    const { clock, used, has } = setup();
    has({ dirt: 20 });
    used.moved(1000);
    has({ dirt: 5 });
    has({ dirt: 4 });
    assert.deepEqual(used.take(), { dirt: 1 }, 'the bag is taken as it is then, and looked at from there');
    used.moved(3000);
    clock.at += 500; used.look({ dirt: 4 });
    has({});
    clock.at += 3000;
    has({});
    assert.deepEqual(used.take(), {});
    has({ dirt: 2 }); has({});
    assert.deepEqual(used.take(), { dirt: 2 });
});

test('what a person took from it was used', () => {
    const { used, has } = setup();
    has({ dirt: 20 });
    used.moved(1000);
    used.gave('dirt', 8);
    has({ dirt: 12 });
    assert.deepEqual(used.take(), { dirt: 8 });
});
