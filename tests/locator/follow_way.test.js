// SPDX-License-Identifier: CC0-1.0
// Following a player the bot sees and has no way to: when it looks for one, when it leaves off, and that it doesn't start over.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import { answer } from '../helpers/slots.js';
import { climbsKnown, followWay } from '../../src/agent/library/follow_way.js';
import { WAYS_TO_PLAYER } from '../../src/agent/library/points.js';

/** Sam on a ledge over the bot. `spot` is what each spot of the search does and answers. */
function below(t, { spot = () => false, until = Infinity, route = () => 'noPath', ways = true, known = () => ({ name: 'stone' }) } = {}) {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
    const sam = { username: 'Sam', position: new Vec3(4, 72, 0) };
    const bot = Object.assign(new EventEmitter(), { interrupt_code: false, entity: { position: new Vec3(0, 64, 0) }, pathfinder: { isMining: () => false } });
    const world = { bot, sam, seen: true, searches: 0, spots: 0, routes: 0, path: [{ x: 1, y: 64, z: 1 }] };
    if (ways) answer(bot, WAYS_TO_PLAYER, (_name, { over } = {}) => {
        if (over) world.searches++;
        const next = async () => { next.begun = true; world.spots++; return await spot(world, over); };
        next.along = path => { world.walked = path; return Promise.resolve(); };
        next.where = () => (world.seen ? sam.position : null);
        next.isAbout = () => Math.abs(sam.position.y - bot.entity.position.y) >= 4;
        return next;
    });
    world.way = followWay(bot, 'Sam', { distance: 3, until, known, route: () => { world.routes++; return Promise.resolve({ status: route(world), path: world.path }); } });
    /** The follow loop's turns for so many seconds: whether it was ever stuck. */
    world.turns = async (seconds, each = () => {}) => {
        let stuck = false;
        for (let i = 0; i < seconds * 2 && !stuck; i++) { t.mock.timers.tick(500); each(i); stuck = await world.way.stuck(); }
        return stuck;
    };
    return world;
}
const noPath = bot => bot.emit('path_update', { status: 'noPath' });

test('it is stuck after some seconds no nearer without a route, and only then', async t => {
    const w = below(t);
    assert.equal(await w.turns(3.5), false);
    assert.equal(w.routes, 0);
    assert.equal(await w.turns(3), true);
    w.bot.emit('path_update', { status: 'success' });
    assert.equal(await w.turns(20), false, 'on its way');
    t.mock.timers.reset();
    const other = below(t, { route: () => 'success' });
    assert.equal(await other.turns(20), true);
    await other.way.search();
    assert.equal(other.spots, 0, 'where there is a way nothing is searched');
    assert.deepEqual(other.walked, [{ x: 1, y: 64, z: 1 }], 'and the bot goes that way');
});

const STAIR = [{ x: 0.5, y: 64, z: 0.5 }, { x: 1.5, y: 65, z: 0.5 }];

test('a whole route up a stair it only takes to be there is no way to them: it would walk round and round after it', async t => {
    for (const [what, known, move, stuck] of [
        ['a stair it has seen', () => ({ name: 'stone' }), () => {}, false],
        ['one it has not', () => null, () => {}, true],
        ['and where only the air is known', () => ({ name: 'air' }), () => {}, true],
        ['a step up on the way to one about level with it', () => null, w => { w.sam.position = new Vec3(9, 66, 0); }, false],
    ]) {
        const w = below(t, { known, route: () => 'success' });
        move(w);
        w.path = STAIR;
        w.bot.emit('path_update', { status: 'success', path: STAIR });
        assert.equal(await w.turns(20), stuck, what);
        if (stuck) {
            await w.way.search();
            assert.equal(w.spots, 1, 'it looks for one');
            assert.equal(w.walked, undefined);
        }
        w.way.stop();
        t.mock.timers.reset();
    }
});

test('a player who walks away, a bot that climbs and one that digs are not stuck', async t => {
    const w = below(t);
    noPath(w.bot);
    assert.equal(await w.turns(20, i => { w.sam.position = new Vec3(4 + i, 72, 0); }), false);
    w.sam.position = new Vec3(4, 120, 0);
    assert.equal(await w.turns(20, i => { w.bot.entity.position = new Vec3(0, 64 + i, 0); }), false);
    w.bot.pathfinder.isMining = () => true;
    assert.equal(await w.turns(20), false);
});

test('up with them, or with nobody to search, it is not stuck', async t => {
    const w = below(t);
    noPath(w.bot);
    w.sam.position = new Vec3(3, 64, 0);
    assert.equal(await w.turns(20), false);
    t.mock.timers.reset();
    assert.equal(below(t, { ways: false }).way, null);
});

test('it searches from spot to spot until there is a route, and may search again after that', async t => {
    let status = 'noPath';
    const w = below(t, { spot: world => { if (world.spots === 3) status = 'success'; return true; }, route: () => status });
    await w.way.search();
    assert.equal(w.spots, 3);
    assert.equal(w.way.waiting(), false);
    status = 'noPath';
    assert.equal(await w.turns(6), true);
});

test('a search that found nothing is not made again until one of them has moved a good way', async t => {
    for (const [what, move] of [['the player', w => { w.sam.position = new Vec3(4, 72, 10); }], ['the bot', w => { w.bot.entity.position = new Vec3(0, 64, 17); }]]) {
        const w = below(t);
        await w.way.search();
        assert.equal(w.searches, 1);
        assert.equal(w.way.waiting(), true);
        assert.equal(await w.turns(120), false);
        assert.equal(w.routes, 0);
        w.sam.position = new Vec3(4, 72, 5);
        assert.equal(await w.turns(120), false, 'a few steps on the ledge');
        assert.equal(w.routes, 1, 'only the way there is asked for once more');
        move(w);
        assert.equal(await w.turns(8), true, what);
        t.mock.timers.reset();
    }
});

test('one it waits for below who comes to where there is a way is gone to, with no new search', async t => {
    let status = 'noPath';
    const w = below(t, { route: () => status });
    await w.way.search();
    status = 'success';
    w.sam.position = new Vec3(8, 66, 3);
    assert.equal(await w.turns(4), true);
    await w.way.search();
    assert.equal(w.spots, 1);
    assert.ok(w.walked);
    assert.equal(w.way.waiting(), false);
});

test('the search is over once they are near, once there is a route after they moved, and when the time is up', async t => {
    for (const [what, change, options] of [
        ['near', w => { w.sam.position = new Vec3(3, 64, 0); }],
        ['route', async w => { w.sam.position = new Vec3(20, 64, 0); t.mock.timers.tick(500); await new Promise(resolve => setImmediate(resolve)); }, { route: () => 'success' }],
        ['time', () => { t.mock.timers.tick(5000); }, { until: 1_004_000 }],
    ]) {
        let before = null, after = null;
        const w = below(t, { ...options, spot: async (world, over) => { before = over(); await change(world); after = over(); return !after; } });
        await w.way.search();
        assert.deepEqual([what, before, after, w.spots], [what, false, true, 1]);
        t.mock.timers.reset();
    }
});

test('once the bot is up on their level it asks for the route there and then, in the middle of a walk to somewhere else', async t => {
    let up = false;
    const w = below(t, { route: () => (up ? 'success' : 'noPath'), spot: async (world, over) => {
        // A walk that gets nowhere, and takes a minute over it.
        for (let i = 0; i < 120 && !over(); i++) {
            if (i === 10) world.bot.entity.position = new Vec3(0, 68, 6);  // on the stair, still well below
            if (i === 20) { world.bot.entity.position = new Vec3(0, 71, 9); up = true; }
            t.mock.timers.tick(500);
            await Promise.resolve();
            if (i < 20) assert.equal(world.routes, 0);
            world.lasted = i;
        }
        return true;
    } });
    await w.way.search();
    assert.ok(w.walked, 'it goes the way there is');
    assert.ok(w.lasted < 25, `after ${w.lasted / 2} seconds`);
    assert.equal(w.spots, 1);
});

test('an interrupt ends it, and leaves nothing listening', async t => {
    const w = below(t, { spot: world => { world.bot.interrupt_code = true; return true; } });
    await w.way.search();
    assert.equal(w.spots, 1);
    w.way.stop();
    assert.equal(w.bot.listenerCount('path_update'), 0);
});

test('a route that climbs where the bot has seen nothing is no way up', () => {
    const path = [{ x: 0.5, y: 64, z: 0.5 }, { x: 1.5, y: 64, z: 0.5 }, { x: 2.5, y: 65, z: 0.5 }];
    assert.equal(climbsKnown(path, () => ({ name: 'stone' })), true);
    assert.equal(climbsKnown(path, ({ x }) => (x === 1 ? null : { name: 'stone' })), true, 'the flat may be a guess');
    assert.equal(climbsKnown(path, ({ x, y }) => (x === 2 && y === 64 ? null : { name: 'stone' })), false);
    assert.equal(climbsKnown(path, () => ({ name: 'cave_air' })), false, 'nothing bears it there');
    assert.equal(climbsKnown(path, () => ({ name: 'ladder', boundingBox: 'empty' })), true);
    assert.equal(climbsKnown([...path.slice(0, 2), { ...path[2], toPlace: [{ x: 2, y: 63, z: 0 }] }], () => ({ name: 'air' })), true, 'it builds that step itself');
});
