// SPDX-License-Identifier: CC0-1.0
// A player right under the bot with no way known to them: the spots it goes to for a look, and when it leaves off.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openings } from '../../src/agent/locator/openings.js';
import { waysRound } from '../../src/agent/locator/ways_round.js';

/** A bot at 0, 84, 0. `walks` false for ground it can't get about on. */
function above({ target = { x: 0, y: 64, z: 0 }, walks = true, stopped = () => false, minutes = 0, openings = () => [] } = {}) {
    const bot = { at: { x: 0, y: 84, z: 0 }, spots: [], looks: 0, said: [], clock: 0 };
    const next = waysRound({
        target: () => target, here: () => bot.at, stopped: () => stopped(bot), openings: to => openings(bot, to), say: text => bot.said.push(text), now: () => bot.clock,
        walk: (to, close) => { bot.spots.push([to.x, to.z]); bot.close = close; bot.clock += minutes * 60_000; if (walks) bot.at = { x: to.x, y: to.y ?? 84, z: to.z }; return Promise.resolve(); },
        look: () => { bot.looks++; return Promise.resolve(); },
    });
    return { bot, next };
}

test('it says whether they are about over or under the bot, which is when it looks for a way at all', async () => {
    for (const [target, about] of [
        [{ x: 0, y: 64, z: 0 }, true], [{ x: 32, y: 64, z: 0 }, true], [{ x: 33, y: 64, z: 0 }, false], [{ x: 0, y: 81, z: 0 }, false], [null, false],
    ]) {
        const { next } = above({ target });
        assert.equal(next.isAbout(), about, JSON.stringify(target));
        assert.equal(await next(), about);
    }
});

test('it goes round them, the near spots first, looks at each, and leaves off after the last', async () => {
    const { bot, next } = above();
    let tries = 0;
    while (await next()) tries++;
    assert.equal(tries, 8);
    assert.equal(bot.looks, 8);
    assert.deepEqual(bot.spots.map(([x, z]) => Math.hypot(x, z)), [8, 8, 8, 8, 16, 16, 16, 16]);
    assert.deepEqual(bot.said, ['They are below you, and no way there is known: walking round to look for one.',
        'Looked about for a way down to them and found none.'], 'said once, and no position');
});

test('it goes right up to an edge, from where the bottom shows, and only near to a step', async () => {
    for (const [way, close] of [[{ x: 5, y: 84, z: 0, edge: true }, 0], [{ x: 5, y: 83, z: 0 }, 1]]) {
        const { bot, next } = above({ openings: () => [way] });
        assert.equal(await next(), true);
        assert.deepEqual([bot.spots, bot.close], [[[5.5, 0.5]], close]);
    }
});

test('a spot it can not get to is passed over, and with none left it leaves off', async () => {
    const { bot, next } = above({ walks: false });
    assert.equal(await next(), false);
    assert.equal(bot.spots.length, 8);
    assert.equal(bot.looks, 0);
});

test('one far off, at the same height or out of view is not looked for this way, and neither once stopped', async () => {
    for (const options of [{ target: { x: 40, y: 64, z: 0 } }, { target: { x: 5, y: 83, z: 0 } }, { target: null }, { stopped: () => true }]) {
        const { bot, next } = above(options);
        assert.equal(await next(), false);
        assert.deepEqual(bot.spots, []);
    }
    const { bot, next } = above({ stopped: b => b.spots.length > 0 });
    assert.equal(await next(), false);
    assert.equal(bot.looks, 0);
});

test('it takes three minutes at the most', async () => {
    const { bot, next } = above({ minutes: 2 });
    while (await next());
    assert.equal(bot.spots.length, 2);
});

test('a way down it has seen comes before the next spot, each once', async () => {
    const stair = [{ x: 9, y: 82, z: 0 }, { x: 10, y: 81, z: 0 }];
    const { bot, next } = above({ openings: b => (b.spots.length ? stair : []) });
    assert.equal(await next(), true);
    assert.equal(await next(), true);
    assert.equal(await next(), true);
    assert.deepEqual(bot.spots.slice(1), [[9.5, 0.5], [10.5, 0.5]]);
    assert.equal(bot.at.y, 81);
});

test('a step into the ground is a way down, a pit too deep to step out of and what was never seen are none', () => {
    const cells = new Map();
    const set = (x, y, z, block) => cells.set(`${x},${y},${z}`, block);
    const stone = { name: 'stone', boundingBox: 'block' }, air = { name: 'air', boundingBox: 'empty' };
    for (let x = -6; x <= 8; x++) for (let z = -6; z <= 6; z++) for (let y = 78; y <= 87; y++) set(x, y, z, y < 84 ? stone : air);
    set(-3, 83, 0, air); set(-3, 82, 0, air);                    // a pit it would not get out of
    set(4, 83, 0, air); set(5, 83, 0, air); set(5, 82, 0, air);  // a step down, and another
    const at = ({ x, y, z }) => cells.get(`${x},${y},${z}`) ?? null;
    const found = openings(at, { x: 0.5, y: 84, z: 0.5 }, { x: 0, y: 64, z: 0 });
    assert.deepEqual(found.map(({ x, y }) => [x, y]), [[5, 82], [4, 83]]);
    assert.deepEqual(openings(() => null, { x: 0.5, y: 84, z: 0.5 }, { x: 0, y: 64, z: 0 }), []);
});

test('a hole it can not see the bottom of is gone up to, for one below alone', () => {
    const stone = { name: 'stone', boundingBox: 'block' }, air = { name: 'air', boundingBox: 'empty' };
    // Only the air at the top of a stairwell is known, three long and one wide.
    const at = ({ x, y, z }) => (z === 0 && x >= 6 && x <= 8 && y < 84 ? (y === 83 ? air : null) : y < 84 ? stone : air);
    const here = { x: 0.5, y: 84, z: 0.5 };
    assert.deepEqual(openings(at, here, { x: 0, y: 64, z: 0 }), [{ x: 5, y: 84, z: 0, edge: true }]);
    assert.deepEqual(openings(at, here, { x: 0, y: 99, z: 0 }), []);
});

test('up to a player on a ledge: the steps are a way, the ledge itself is none', () => {
    const stone = { name: 'stone', boundingBox: 'block' }, air = { name: 'air', boundingBox: 'empty' };
    // A ledge five high from x 6 on, with steps along its front at z 4.
    const at = ({ x, y, z }) => (y < 64 || (x >= 6 && y < 69) || (x === 5 && z >= 4 && z <= 6 && y < 64 + z - 3) ? stone : air);
    const found = openings(at, { x: 0.5, y: 64, z: 0.5 }, { x: 8, y: 69, z: 0 });
    assert.deepEqual(found, [{ x: 5, y: 67, z: 6 }, { x: 5, y: 66, z: 5 }, { x: 5, y: 65, z: 4 }]);
});

test('steps past a stretch of level ground it has not looked at are a way', () => {
    const stone = { name: 'stone', boundingBox: 'block' }, air = { name: 'air', boundingBox: 'empty' };
    // The ground right before its feet is off the screen, and one step at x 5 shows.
    const at = ({ x, y, z }) => (y === 63 && x > 0 && x < 5 ? null : y < 64 || (x === 5 && z === 0 && y === 64) ? stone : air);
    assert.deepEqual(openings(at, { x: 0.5, y: 64, z: 0.5 }, { x: 8, y: 70, z: 0 }), [{ x: 5, y: 65, z: 0 }]);
});
