// SPDX-License-Identifier: CC0-1.0
// Where the bot stands to place a block: only where it sees a side to click, in reach, and out of the way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { coveredBy, fits, GoalDown, GoalStand, isClearLine, standsFor, wayOut } from '../../src/agent/build_plans/stand.js';
import { clickPoint } from '../../src/agent/library/turned_blocks.js';

const key = (x, y, z) => `${x},${y},${z}`;
/** A flat floor with its top at y 64, and these blocks. */
const landWith = (...blocks) => { const there = new Set(blocks.map(block => key(...block))); return { isBlocked: (x, y, z) => y < 64 || there.has(key(x, y, z)) }; };
/** The side of a spot toward its neighbor at this step from it. */
const side = (cell, x, y, z) => { const face = { x: -x, y: -y, z: -z }; return { face, point: clickPoint({ x: cell.x + x, y: cell.y + y, z: cell.z + z }, face) }; };
const cellsOf = stands => [...stands].map(text => text.split(',').map(Number));

test('a line is clear when no block stands between its ends', () => {
    const { isBlocked } = landWith([2, 65, 0]);
    assert.ok(!isClearLine({ x: 0.5, y: 65.5, z: 0.5 }, { x: 4.5, y: 65.5, z: 0.5 }, isBlocked));
    assert.ok(isClearLine({ x: 0.5, y: 66.5, z: 0.5 }, { x: 4.5, y: 66.5, z: 0.5 }, isBlocked));
    assert.ok(isClearLine({ x: 0.5, y: 65.5, z: 0.5 }, { x: 2.5, y: 65.5, z: 0.5 }, isBlocked), 'the block looked at doesn\'t hide itself');
});

test('the top of a wall is seen from as high as its top, and not from the ground', () => {
    const cell = { x: 0, y: 66, z: 0 }, world = landWith([0, 64, 0], [0, 65, 0]);
    const heights = new Set(cellsOf(standsFor(cell, [side(cell, 0, -1, 0)], world)).map(([, y]) => y));
    assert.ok(!heights.has(64), 'the wall\'s top is over the eyes there');
    assert.ok(heights.has(65) && heights.has(66));
});

test('beside a block of the same layer it goes in from the ground, with no climbing', () => {
    const cell = { x: 0, y: 66, z: 0 }, world = landWith([0, 64, 0], [0, 65, 0], [1, 64, 0], [1, 65, 0], [1, 66, 0]);
    const ground = cellsOf(standsFor(cell, [side(cell, 0, -1, 0), side(cell, 1, 0, 0)], world)).filter(([, y]) => y === 64);
    assert.ok(ground.length);
    assert.ok(ground.every(([x]) => x < 1), 'from the end it is built off at, that side is turned away');
});

test('where a block hides the side, the bot doesn\'t go', () => {
    const cell = { x: 0, y: 64, z: 0 }, wall = [-2, -1, 0, 1, 2].flatMap(x => [64, 65, 66].map(y => [x, y, 1]));
    const stands = cellsOf(standsFor(cell, [side(cell, 0, -1, 0)], landWith(...wall)));
    assert.ok(stands.length);
    assert.ok(!stands.some(([x, y, z]) => z > 1 && Math.abs(x) < 2 && y === 64), 'behind the wall');
    const shut = [[1, 64, 0], [-1, 64, 0], [0, 64, 1], [0, 64, -1], [0, 65, 0]];
    assert.equal(standsFor(cell, [side(cell, 0, -1, 0)], landWith(...shut)).size, 0, 'shut in all round');
});

test('it stands out of the spot and out of the way of what is to come, in reach', () => {
    const cell = { x: 0, y: 64, z: 0 }, down = [side(cell, 0, -1, 0)], world = landWith();
    const stands = standsFor(cell, down, { ...world, keepOff: x => x === 2 });
    assert.ok(stands.has('-2,64,0') && !stands.has('2,64,0'));
    assert.ok(!stands.has('0,64,0') && !stands.has('-1,64,0'), 'right at it, it would have to step back first');
    assert.ok(cellsOf(stands).every(([x, , z]) => Math.hypot(x, z) <= 4.5));
    assert.ok(fits(cell, down, { x: 2.5, y: 64, z: 0.5 }, world) && !fits(cell, down, { x: 0.5, y: 64, z: 0.5 }, world));
});

test('it doesn\'t plan to stand over the spot on a step that would hide it', () => {
    // A shaft with its wall to the west, seen from the roof round its top.
    const cell = { x: 0, y: 70, z: 0 }, roof = [-3, -2, -1, 0, 1, 2, 3].flatMap(x => [-3, -2, -1, 0, 1, 2, 3].filter(z => x || z).flatMap(z => [[x, 71, z], ...(Math.abs(x) + Math.abs(z) === 1 ? [[x, 70, z]] : [])]));
    const stands = cellsOf(standsFor(cell, [side(cell, -1, 0, 0)], landWith(...roof)));
    assert.ok(stands.length);
    assert.ok(!stands.some(([x, y, z]) => x === 0 && z === 0 && y > 70), 'right over it');
});

test('a block that is to be turned is placed only from where a click turns it so', () => {
    const cell = { x: 0, y: 64, z: 0 }, fromWest = { ...side(cell, 0, -1, 0), exact: true, gives: eye => eye.x < 0 };
    const stands = standsFor(cell, [fromWest], landWith());
    assert.ok(stands.size && cellsOf(stands).every(([x]) => x < 0));
    const goal = new GoalStand(cell, stands);
    assert.ok(goal.isEnd({ x: -2, y: 64, z: 0 }) && !goal.isEnd({ x: 2, y: 64, z: 0 }));
});

test('where no place does all over its cell, one that does in the middle is taken', () => {
    const cell = { x: 0, y: 64, z: 0 }, middle = { ...side(cell, 0, -1, 0), exact: true, gives: eye => Math.abs(eye.x % 1) === 0.5 && Math.abs(eye.z % 1) === 0.5 };
    assert.equal(standsFor(cell, [middle], landWith()).size, 0);
    assert.ok(standsFor(cell, [middle], { ...landWith(), tight: true }).has('2,64,0'));
});

test('of the leaves that hide a spot only the few in the way of the easiest place are named, the nearest first', () => {
    const cell = { x: 0, y: 64, z: 0 }, down = [side(cell, 0, -1, 0)], ground = landWith(), world = leaves => ({ isBlocked: (x, y, z) => ground.isBlocked(x, y, z) || leaves(x, y, z), mayGo: (x, y, z) => y > 63 && leaves(x, y, z) });
    const feet = { x: -5.5, y: 64, z: 0.5 }, ring = (x, y, z) => y < 66 && Math.max(Math.abs(x), Math.abs(z)) === 1 || (x === 0 && z === 0 && y > 64 && y < 66);
    const named = coveredBy(cell, down, feet, world((x, y, z) => y < 70 && (x !== 0 || y !== 64 || z !== 0)));
    assert.ok(named.length >= 2 && named.length <= 5, JSON.stringify(named));
    const far = ({ x, y, z }) => Math.hypot(x - feet.x, y - feet.y, z - feet.z);
    assert.deepEqual(named, [...named].sort((a, b) => far(a) - far(b)));
    const stone = { isBlocked: (x, y, z) => ground.isBlocked(x, y, z) || ring(x, y, z), mayGo: () => false };
    assert.deepEqual(coveredBy(cell, down, feet, stone), [], 'stone round it is nothing to cut');
});

test('in a closed room there is no way out, and through a gap in its roof or its wall there is', () => {
    const cells = []; // a room of 3 x 3, 2 high, with walls and a roof
    for (let x = 0; x <= 4; x++) for (let z = 0; z <= 4; z++) for (let y = 64; y <= 66; y++) if (y === 66 || x === 0 || x === 4 || z === 0 || z === 4) cells.push({ x, y, z });
    const out = (...gaps) => { const { isBlocked } = landWith(...cells.map(({ x, y, z }) => [x, y, z]).filter(spot => !gaps.some(gap => String(gap) === String(spot)))); return wayOut(cells, isBlocked); };
    assert.ok(!out()(2, 64, 2));
    assert.ok(out()(2, 67, 2) && out()(9, 64, 2), 'on its roof and beside it');
    assert.ok(out([2, 66, 2])(1, 64, 1));
    assert.ok(out([0, 64, 2], [0, 65, 2])(1, 64, 1));
    assert.ok(!out([0, 65, 2])(1, 64, 1), 'a window is too low to get through');
});

test('the way down ends on the ground beside the building or on its floor, not on what the bot climbed on', () => {
    const cells = [0, 1, 2, 3].map(y => ({ x: 0, y: 63 + y, z: 0 })), down = new GoalDown(cells, [{ x: 2, y: 64, z: 0 }, { x: 2, y: 65, z: 0 }]);
    assert.ok(!down.isEnd({ x: 0, y: 67, z: 0 }), 'the roof');
    assert.ok(!down.isEnd({ x: 2, y: 66, z: 0 }), 'its pillar');
    assert.ok(down.isEnd({ x: 2, y: 64, z: 1 }) && down.isEnd({ x: 0, y: 64, z: 0 }));
    assert.ok(down.isEnd({ x: 5, y: 68, z: 0 }), 'the hillside over it is ground too');
});
