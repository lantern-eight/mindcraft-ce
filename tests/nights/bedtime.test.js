// SPDX-License-Identifier: CC0-1.0
// When a bot with a bed goes to it by itself: in time to be there as the night falls, and when it leaves that be.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBedtime, leavesAt } from '../../src/agent/nights/bedtime.js';
import { EVENING, NIGHT_FALLS } from '../../src/agent/library/night.js';

const view = more => ({ time: NIGHT_FALLS, bed: { kind: 'bag' }, counts: true, forPlayer: false, busy: false, near: false, shutIn: false, ...more });
/** A bedtime on a clock of its own. */
function at() {
    const clock = { ms: 0 };
    return { clock, bedtime: createBedtime({ now: () => clock.ms }) };
}

test('it sets out in time to be there as the night falls, and not before the evening', () => {
    const { bedtime } = at(), bed = { kind: 'own', blocks: 40 };
    assert.equal(leavesAt({}), NIGHT_FALLS - 100);
    assert.equal(leavesAt(bed), NIGHT_FALLS - 600, 'forty blocks are twenty-five seconds');
    assert.equal(leavesAt({ blocks: 5000 }), EVENING);
    assert.equal(bedtime.due(view({ time: 9000 })), null);
    assert.equal(bedtime.due(view({ time: 12000 })), 'soon');
    assert.equal(bedtime.due(view({ time: 12000, bed })), 'go');
    assert.equal(bedtime.due(view({ time: 12480 })), 'go');
    assert.equal(bedtime.due(view({ time: 18000 })), 'go', 'and later in the night, when it could not before');
    assert.equal(bedtime.due(view({ time: 23500 })), null);
});

test('not with no bed, at what a player asked for, in a shelter, or where its lying down counts for nothing', () => {
    const { bedtime } = at();
    for (const less of [{ bed: null }, { forPlayer: true }, { shutIn: true }, { counts: false }, { time: null }]) assert.equal(bedtime.due(view(less)), null, JSON.stringify(less));
});

test('a fight or a mob close by comes to an end first, and a night that it holds up too long is left to the rest', () => {
    const { clock, bedtime } = at();
    assert.equal(bedtime.due(view({ near: true })), 'soon');
    clock.ms = 15_000;
    assert.equal(bedtime.due(view({ busy: true })), 'soon');
    clock.ms = 21_000;
    assert.equal(bedtime.due(view({ near: true })), null);
    assert.equal(bedtime.due(view()), 'go', 'and once it is over, to bed after all');
    assert.equal(bedtime.due(view({ near: true })), 'soon');
});

test('it gets up again for somebody who goes to bed later on, from a shelter too, as often as it tries in a night', () => {
    const { bedtime } = at(), called = { called: true, shutIn: true };
    assert.equal(bedtime.due(view(called)), 'go');
    bedtime.tried();
    assert.equal(bedtime.due(view()), null);
    assert.equal(bedtime.due(view(called)), 'go');
    bedtime.tried();
    bedtime.tried();
    assert.equal(bedtime.due(view(called)), null);
    assert.equal(bedtime.isSpent, true);
});

test('once a night, slept or not: only one that was cut short is tried again, a few times', () => {
    const { bedtime } = at();
    bedtime.tried({ cutShort: true });
    bedtime.tried({ cutShort: true });
    assert.equal(bedtime.due(view()), 'go');
    bedtime.tried({ cutShort: true });
    assert.equal(bedtime.due(view()), null);
    assert.equal(bedtime.isOver, true);
    bedtime.forget();
    assert.equal(bedtime.due(view()), 'go');
    bedtime.tried();
    assert.equal(bedtime.due(view()), null);
});
