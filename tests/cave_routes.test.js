// SPDX-License-Identifier: CC0-1.0
// Finding cave routes in a box of blocks (tests/helpers/cave_routes.js): which cells are floors, which floors a
// walk or open space joins, the two floors of a cave farthest apart, and the ends two editions' boxes share.
// All on small boxes drawn here; no game is read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { grid, kindOf, standable, dropNear, caveSystems, sharedRoutes, walkBetween, airBetween, likeness, OPEN, SOLID, WATER, LAVA, UNKNOWN } from './helpers/cave_routes.js';

/**
 * A box of rock with cells cut out of it. `layers` are top-down maps, the lowest first, one row for each z and
 * one character for each x: '#' rock, '.' open, '~' water, 'L' lava. The box starts at 0,0,0.
 */
function box(layers) {
    const sy = layers.length, sz = layers[0].length, sx = layers[0][0].length;
    const kinds = new Uint8Array(sx * sy * sz);
    const of = { '#': SOLID, '.': OPEN, '~': WATER, L: LAVA };
    for (let y = 0; y < sy; y++) for (let z = 0; z < sz; z++) for (let x = 0; x < sx; x++) kinds[(y * sz + z) * sx + x] = of[layers[y][z][x]];
    return grid([0, 0, 0, sx - 1, sy - 1, sz - 1], kinds);
}
const rock = (sx, sz) => Array.from({ length: sz }, () => '#'.repeat(sx));

test('a block is open, solid, water or lava to a walker, and cave plants do not close the way', () => {
    assert.equal(kindOf('stone', 'block'), SOLID);
    assert.equal(kindOf('air', 'empty'), OPEN);
    assert.equal(kindOf('short_grass', 'empty'), OPEN);
    assert.equal(kindOf('water', 'empty'), WATER);
    assert.equal(kindOf('flowing_lava', 'empty'), LAVA);
    assert.equal(kindOf('moss_carpet', 'block'), OPEN, 'a carpet of moss is walked over');
    assert.equal(kindOf('big_dripleaf', 'block'), OPEN);
    assert.equal(kindOf('moss_block', 'block'), SOLID);
    assert.equal(kindOf(null), UNKNOWN, 'a cell that never loaded');
});

test('a floor is two open cells over rock, and never beside lava', () => {
    const g = box([rock(5, 1), ['#..L#'], ['#...#'], rock(5, 1)]);
    assert.equal(standable(g, 1, 1, 0), true);
    assert.equal(standable(g, 2, 1, 0), false, 'lava at its side');
    assert.equal(standable(g, 1, 2, 0), false, 'nothing under its feet');
    assert.equal(standable(g, 0, 1, 0), false, 'rock');
    assert.equal(standable(g, 1, 0, 0), false, 'rock');
});

test('a walk joins floors a step apart, up or down one block, and not across a longer drop', () => {
    // Seen from the side: a tunnel that steps up one block, then a pit three blocks deep at its far end.
    const g = box([
        ['##########'],
        ['#######..#'],
        ['#######..#'],
        ['#...###..#'],
        ['#........#'],
        ['#........#'],
        ['##########'],
    ]);
    assert.equal(walkBetween(g, [1, 3, 0], [3, 3, 0]), 2);
    assert.equal(walkBetween(g, [1, 3, 0], [6, 4, 0]), 5, 'up the step and along');
    assert.equal(walkBetween(g, [1, 3, 0], [8, 1, 0]), -1, 'the pit is a drop too long to walk back up');
    assert.ok(airBetween(g, [1, 3, 0], [8, 1, 0]) > 0, 'but open space joins it: the same cave');
});

test('the cave systems of a box come largest first, each with its two floors farthest apart', () => {
    // Two tunnels with rock between: one 10 long, one 4 long.
    const g = box([rock(12, 3), ['#..........#', '############', '#....#######'], ['#..........#', '############', '#....#######'], rock(12, 3)]);
    const systems = caveSystems(g, { minFloors: 3 });
    assert.equal(systems.length, 2);
    assert.equal(systems[0].floors, 10);
    assert.deepEqual([systems[0].from, systems[0].to].sort((p, q) => p[0] - q[0]), [[1, 1, 0], [10, 1, 0]]);
    assert.equal(systems[0].steps, 9);
    assert.equal(systems[0].across, 9);
    assert.deepEqual(systems[0].extent, [1, 1, 0, 10, 1, 0]);
    assert.equal(systems[1].floors, 4);
    assert.equal(caveSystems(g, { minFloors: 5 }).length, 1, 'small systems are left out');
    assert.equal(caveSystems(g, { minFloors: 3, wanted: (x, y, z) => z > 0 }).length, 1, 'only the cells wanted are counted');
    assert.equal(caveSystems(g, { minFloors: 3, joined: 'air' })[0].floors, 10, 'open space joins the same floors here');
});

test('route ends two editions share are floors of both, joined by open space in both', () => {
    // One edition's tunnel runs straight; the other's has a rock in it and a way round, so the same ends are
    // farther apart there. A third box has the far end closed off: nothing to share.
    const straight = box([rock(40, 2), ['#' + '.'.repeat(38) + '#', '#'.repeat(40)], ['#' + '.'.repeat(38) + '#', '#'.repeat(40)], rock(40, 2)]);
    const round = box([rock(40, 2), ['#' + '.'.repeat(18) + '#' + '.'.repeat(19) + '#', '#'.repeat(18) + '...' + '#'.repeat(19)],
        ['#' + '.'.repeat(18) + '#' + '.'.repeat(19) + '#', '#'.repeat(18) + '...' + '#'.repeat(19)], rock(40, 2)]);
    const routes = sharedRoutes(straight, round, { across: [30, 40], rise: 2, minFloors: 10 });
    assert.ok(routes.length > 0);
    const { from, to, across, steps, floors, drops } = routes[0];
    assert.ok(standable(straight, ...from) && standable(round, ...from) && standable(straight, ...to) && standable(round, ...to));
    assert.ok(across >= 30 && across <= 40);
    assert.equal(steps[0], across, 'straight along the one');
    assert.equal(steps[1], across + 2, 'round the rock in the other');
    assert.deepEqual(floors, [38, 40, 38, 40], 'the floors joined to each end by walking, on each edition');
    assert.deepEqual(drops, [0, 0, 0, 0]);
    assert.deepEqual(sharedRoutes(straight, round, { across: [30, 40], rise: 2, minFloors: 39 }), [], 'an end with too few floors round it is no end');
    const shut = box([rock(40, 2), ['#' + '.'.repeat(18) + '#'.repeat(21), '#'.repeat(40)], ['#' + '.'.repeat(18) + '#'.repeat(21), '#'.repeat(40)], rock(40, 2)]);
    assert.deepEqual(sharedRoutes(straight, shut, { across: [30, 40], rise: 2, minFloors: 10 }), []);
    assert.throws(() => sharedRoutes(straight, box([rock(3, 1), rock(3, 1)])), /different boxes/);
});

test('a ledge on the rim of a chasm is no end for a route', () => {
    // Seen from the side: a ledge, a chasm five deep, and a floor beyond it at the ledge's height.
    const chasm = ['##########################################', ...Array.from({ length: 4 }, () => '##########...#############################'),
        '#.........................................', '#.........................................', '##########################################'].map(row => [row]);
    const g = box(chasm);
    assert.equal(dropNear(g, [9, 5, 0]), 4, 'four open cells under the edge beside it');
    assert.equal(dropNear(g, [30, 5, 0]), 0);
    assert.deepEqual(sharedRoutes(g, g, { across: [30, 40], rise: 2, minFloors: 5 }).filter(r => Math.max(...r.drops) > 3), []);
    assert.ok(sharedRoutes(g, g, { across: [20, 40], rise: 2, minFloors: 5, maxDrop: 9 }).length > 0, 'unless drops that deep are asked for');
});

test('two boxes are as alike as the share of their open cells that both have', () => {
    const a = box([rock(6, 1), ['#....#'], rock(6, 1)]);
    const b = box([rock(6, 1), ['#..###'], rock(6, 1)]);
    assert.equal(likeness(a, a).openInBoth, 1);
    assert.equal(likeness(a, b).openInBoth, 0.5);
    assert.equal(likeness(a, b).sameKind, 16 / 18);
    assert.equal(likeness(a, b).bands.length, 1);
});
