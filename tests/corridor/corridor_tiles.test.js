// SPDX-License-Identifier: CC0-1.0
// The tile map a long walk is planned on, and the plan over it: what a crossing costs, and which way the
// corridor goes. Nothing here touches a game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTileMap, tileOf, tileKey, TILE, UNSEEN, WATER } from '../../src/agent/corridor/tiles.js';
import { planField } from '../../src/agent/corridor/field.js';

const tile = (tx, tz) => ({ tx, tz });
/** A survey made near by, with the same ground in every column, or the height `at(x, z)` gives for each (null: not seen). */
const ground = at => ({ heights: Int16Array.from({ length: 256 }, (_, i) => { const y = typeof at === 'function' ? at(i % 16, i >> 4) : at; return y ?? UNSEEN; }) });

test('a block is in the tile of its 16-block square, on either side of zero', () => {
    assert.deepEqual(tileOf(0, 15.9), tile(0, 0));
    assert.deepEqual(tileOf(-0.5, 16), tile(-1, 1));
    assert.notEqual(tileKey(-1, 0), tileKey(0, -1));
});

test('land nothing is known of costs its length, and a walked crossing less', () => {
    const map = createTileMap();
    assert.equal(map.cost(tile(0, 0), tile(1, 0)), TILE);
    assert.ok(Math.abs(map.cost(tile(0, 0), tile(1, 1)) - TILE * Math.SQRT2) < 1e-9);
    map.walkedCrossing(tile(0, 0), tile(1, 0));
    assert.ok(map.cost(tile(0, 0), tile(1, 0)) < TILE);
    assert.equal(map.cost(tile(1, 0), tile(0, 0)), map.cost(tile(0, 0), tile(1, 0)), 'and so is the way back');
});

test('a crossing walked by falling is cheap only downward', () => {
    const map = createTileMap();
    map.walkedCrossing(tile(0, 0), tile(1, 0), { fell: true });
    assert.ok(map.cost(tile(0, 0), tile(1, 0)) < TILE);
    assert.equal(map.cost(tile(1, 0), tile(0, 0)), TILE);
});

test('a failed crossing is marked in its own direction, dearer each time, and the mark fades', () => {
    let time = 0;
    const map = createTileMap({ now: () => time, markMs: 1000 });
    const first = map.mark(tile(0, 0), tile(1, 0), 'stalled');
    assert.equal(map.cost(tile(0, 0), tile(1, 0)), TILE + first);
    assert.equal(map.cost(tile(1, 0), tile(0, 0)), TILE + first / 2, 'the way back is marked with a share of it');
    assert.equal(map.cost(tile(1, 1), tile(1, 0)), TILE + first / 2, 'and so is the way into that tile from another side');
    assert.equal(map.cost(tile(0, 0), tile(0, 1)), TILE, 'but no other way out of the tile the walk began in');
    assert.equal(map.mark(tile(0, 0), tile(1, 0), 'stalled'), first * 2);
    assert.ok(map.mark(tile(5, 5), tile(6, 5), 'noWay') > first, 'no way at all costs more than a stall');
    assert.equal(map.marksNow().filter(([, , , , , cost]) => cost >= first * 2).length, 2, 'the two crossings that failed');
    assert.equal(map.marksNow().length, 2 * 9, 'and the other crossings of the tiles they led into');
    time = 2000;
    assert.equal(map.cost(tile(0, 0), tile(1, 0)), TILE);
    assert.equal(map.marksNow().length, 0);
});

test('a sheer face costs a lot to go up, less to go down, and a slope little', () => {
    const map = createTileMap();
    map.survey(0, 0, ground(64));
    map.survey(1, 0, ground(90));                       // a face 26 blocks high at the border
    map.survey(0, 1, ground((x, z) => 64 + z));         // a slope, a block up every block
    map.survey(0, 2, ground((x, z) => 80 + z));
    const up = map.cost(tile(0, 0), tile(1, 0)), down = map.cost(tile(1, 0), tile(0, 0));
    const slope = map.cost(tile(0, 1), tile(0, 2));
    assert.ok(up > TILE + 100, `up the face costs ${up}`);
    assert.ok(down > TILE + 20 && down < up / 2, `down it costs ${down}`);
    assert.ok(slope > TILE && slope <= TILE * 2, `the slope costs ${slope}`);
});

test('one way through is enough: a gap in a face a block wide, found by stepping aside', () => {
    const map = createTileMap();
    map.survey(0, 0, ground(64));
    // A face along the border, with a gully through it at z 3, level with the ground before it.
    map.survey(1, 0, ground((x, z) => (z === 3 ? 64 : 90)));
    const through = map.cost(tile(0, 0), tile(1, 0));
    assert.ok(through <= TILE + 4, `through the gully costs ${through}`);
    // A boulder in the way is walked round.
    map.survey(0, 1, ground(64));
    map.survey(1, 1, ground((x, z) => (x >= 2 && x <= 4 && z >= 6 && z <= 9 ? 70 : 64)));
    assert.ok(map.cost(tile(0, 1), tile(1, 1)) <= TILE + 4);
});

test('ground not seen is taken to be level with what was seen before it', () => {
    const map = createTileMap();
    map.survey(0, 0, ground(64));
    // Only the near strip of the next tile was seen, a step up; the rest of it is unknown.
    map.survey(1, 0, ground(x => (x < 2 ? 65 : null)));
    assert.equal(map.cost(tile(0, 0), tile(1, 0)), TILE + 1);
    // A tile seen beside one never surveyed costs its length.
    assert.equal(map.cost(tile(0, 0), tile(-1, 0)), TILE);
});

test('water costs more than land, and heights seen only from far off count for less and never replace near ones', () => {
    const map = createTileMap();
    map.survey(0, 0, ground(64));
    map.survey(1, 0, { ...ground(62), wet: new Uint8Array(256).fill(WATER) });
    assert.ok(map.cost(tile(0, 0), tile(1, 0)) > TILE + 8);
    map.survey(0, 1, ground(64));
    map.survey(1, 1, ground(90));
    const near = map.cost(tile(0, 1), tile(1, 1));
    map.survey(0, 2, ground(64));
    map.survey(1, 2, { far: true, y: 90 });
    const far = map.cost(tile(0, 2), tile(1, 2));
    assert.ok(far > TILE && far - TILE < (near - TILE) * 0.6, `far ${far}, near ${near}`);
    // From far off a mountain is a slope, dearer the higher it stands, and a lake is water.
    map.survey(5, 5, { far: true, y: 64 });
    map.survey(6, 5, { far: true, y: 72 });
    map.survey(6, 6, { far: true, y: 110 });
    map.survey(5, 6, { far: true, y: 62, wet: 1 });
    assert.ok(map.cost(tile(5, 5), tile(6, 5)) < map.cost(tile(5, 5), tile(6, 6)) - TILE * 0.4);
    assert.ok(map.cost(tile(5, 5), tile(5, 6)) > TILE);
    map.survey(1, 1, { far: true, y: 64 });
    assert.equal(map.cost(tile(0, 1), tile(1, 1)), near, 'a far look does not replace a near one');
});

test('a crossing along a path or a bridge someone laid costs what one walked before does', () => {
    const map = createTileMap();
    const lane = z => Uint8Array.from({ length: 256 }, (_, i) => ((i >> 4) === z ? 1 : 0));
    // Open grass, and the same with a path across it, three lanes off the middle.
    map.survey(0, 0, ground(64));
    map.survey(1, 0, ground(64));
    map.survey(0, 1, { ...ground(64), paved: lane(11) });
    map.survey(1, 1, { ...ground(64), paved: lane(11) });
    const grass = map.cost(tile(0, 0), tile(1, 0)), path = map.cost(tile(0, 1), tile(1, 1));
    assert.equal(grass, TILE);
    assert.ok(path < TILE * 0.7, `along the path ${path}`);
    // No cheaper than walked, and walked crossings are not made cheaper again by a path.
    map.walkedCrossing(tile(0, 1), tile(1, 1));
    assert.equal(map.cost(tile(0, 1), tile(1, 1)), TILE * 0.6);
    // A bridge over a lake: the planks are ground, and the crossing costs far less than the swim beside it.
    const lake = { ...ground(62), wet: new Uint8Array(256).fill(WATER) };
    const bridge = {
        heights: Int16Array.from(lake.heights, (y, i) => ((i >> 4) === 8 ? 63 : y)),
        wet: Uint8Array.from(lake.wet, (w, i) => ((i >> 4) === 8 ? 0 : w)),
        paved: lane(8),
    };
    map.survey(0, 3, ground(63));
    map.survey(1, 3, lake);
    map.survey(0, 4, ground(63));
    map.survey(1, 4, bridge);
    const swim = map.cost(tile(0, 3), tile(1, 3)), over = map.cost(tile(0, 4), tile(1, 4));
    assert.ok(over < TILE && swim > TILE + 8, `over the bridge ${over}, swimming ${swim}`);
});

test('a tile not seen among seen ones is taken to stand as high as they do: a gap in a mountain is no way through', () => {
    const map = createTileMap();
    // A ridge along z = 5, seen from the plain at z = 4, with the tile at x 3 hidden.
    for (let tx = 0; tx <= 6; tx++) {
        map.survey(tx, 4, { far: true, y: 64 });
        if (tx !== 3) map.survey(tx, 5, { far: true, y: 140 });
    }
    const hidden = map.cost(tile(3, 4), tile(3, 5)), seen = map.cost(tile(2, 4), tile(2, 5));
    assert.ok(hidden > TILE + 30, `into the hidden tile ${hidden}`);
    assert.ok(hidden <= seen, `no dearer than the ridge beside it, ${seen}`);
    // The corridor from the plain to beyond the ridge goes round its end, not through the gap.
    const line = planField(map, tile(3, 0), tile(3, 12)).corridor(tile(3, 0));
    assert.ok(!line.some(t => t.tz === 5 && t.tx >= 0 && t.tx <= 6), JSON.stringify(line.map(t => [t.tx, t.tz])));
    // Land with nothing known beside it stays open ground.
    assert.equal(map.cost(tile(20, 20), tile(21, 20)), TILE);
    // The same survey handed in again changes nothing.
    map.survey(2, 5, { far: true, y: 140 });
    assert.equal(map.cost(tile(3, 4), tile(3, 5)), hidden);
});

test('the ground of a tile stands where the middle of what was seen does, and is unknown where nothing was seen', () => {
    const map = createTileMap();
    // A plateau with a ravine across a third of it: the ground is the plateau.
    map.survey(0, 0, ground((x, z) => (z < 5 ? 12 : 70)));
    assert.equal(map.groundOf(0, 0), 70);
    // Seen from far off, the tile may slope away from the one height read at its middle.
    map.survey(1, 0, { far: true, y: 70 });
    assert.equal(map.groundOf(1, 0), 70 - TILE / 2);
    assert.equal(map.groundOf(2, 0), null);
    map.survey(3, 0, ground(null));
    assert.equal(map.groundOf(3, 0), null, 'a survey that saw no ground says nothing');
});

test('a rise known only as one height a tile is a slope while it is gentle, and a face past that', () => {
    const map = createTileMap();
    map.survey(0, 0, { far: true, y: 70 });
    map.survey(1, 0, { far: true, y: 76 });
    map.survey(0, 2, { far: true, y: 70 });
    map.survey(1, 2, { far: true, y: 86 });
    const slope = map.cost(tile(0, 0), tile(1, 0)) - TILE, face = map.cost(tile(0, 2), tile(1, 2)) - TILE;
    assert.ok(slope <= 4, `6 blocks up over a tile: ${slope}`);
    assert.ok(face > 10 * slope, `16 blocks up over a tile: ${face}`);
    // The same climb made by way of a tile not seen, which is guessed to stand halfway up, is still a climb.
    map.survey(0, 5, { far: true, y: 80 });
    map.survey(2, 5, { far: true, y: 112 });
    const split = map.cost(tile(0, 5), tile(1, 5)) + map.cost(tile(1, 5), tile(2, 5)) - 2 * TILE;
    assert.ok(split > 100, `32 blocks up over two tiles: ${split}`);
});

test('a tile seen near by only in part keeps the height it was seen to have from far off', () => {
    const map = createTileMap();
    const foot = ground(x => (x < 3 ? 73 : null));
    map.survey(0, 0, ground(73));
    map.survey(1, 0, { far: true, y: 113 });
    const far = map.cost(tile(0, 0), tile(1, 0));
    // The bot comes to the foot of the face and sees a strip of the tile three columns wide.
    map.survey(1, 0, foot);
    assert.equal(map.groundOf(1, 0), 113 - TILE / 2);
    assert.ok(map.cost(tile(0, 0), tile(1, 0)) >= far, `${map.cost(tile(0, 0), tile(1, 0))} at its foot, ${far} from far off`);
    // The other way about: the foot seen first, the height over it afterward.
    map.survey(1, 3, ground(x => (x < 3 ? 73 : null)));
    assert.equal(map.groundOf(1, 3), 73);
    map.survey(1, 3, { far: true, y: 113 });
    assert.equal(map.groundOf(1, 3), 113 - TILE / 2);
    // Once most of the tile has been seen near by, it stands where that says.
    map.survey(1, 0, ground(x => (x < 12 ? 73 : null)));
    assert.equal(map.groundOf(1, 0), 73);
    assert.ok(map.cost(tile(0, 0), tile(1, 0)) < TILE + 2);
});

test('over open land the corridor heads straight for the goal', () => {
    const map = createTileMap();
    const field = planField(map, tile(0, 0), tile(10, 0));
    assert.deepEqual(field.corridor(tile(0, 0)).map(t => [t.tx, t.tz]), Array.from({ length: 11 }, (_, i) => [i, 0]));
    assert.equal(field.toGo(tile(10, 0)), 0);
    assert.equal(field.toGo(tile(0, 0)), 10 * TILE);
    assert.equal(field.toGo(tile(1000, 0)), Infinity, 'a tile outside the box has no way');
});

test('the corridor goes round crossings that failed, and through them when every way is marked', () => {
    const map = createTileMap();
    // A wall of failed crossings from x 4 to x 5, for z from -3 to 3.
    for (let z = -4; z <= 4; z++) for (let dz = -1; dz <= 1; dz++) if (Math.abs(z) <= 3) map.mark(tile(4, z), tile(5, z + dz), 'noWay');
    const round = planField(map, tile(0, 0), tile(10, 0)).corridor(tile(0, 0));
    assert.ok(round.some(t => Math.abs(t.tz) >= 4), 'round the end of the wall');
    assert.ok(round.every((t, i) => i === 0 || !(round[i - 1].tx === 4 && t.tx === 5 && Math.abs(round[i - 1].tz) <= 3)), 'not through it');
    // The same wall right across the box: the plan still has a way, through it.
    const shut = createTileMap();
    for (let z = -40; z <= 40; z++) for (let dz = -1; dz <= 1; dz++) shut.mark(tile(4, z), tile(5, z + dz), 'noWay');
    const through = planField(shut, tile(0, 0), tile(10, 0), { margin: 8 }).corridor(tile(0, 0));
    assert.deepEqual([through.at(-1).tx, through.at(-1).tz], [10, 0]);
});

test('the corridor chosen last time is kept to unless another is clearly better', () => {
    const map = createTileMap();
    const first = planField(map, tile(0, 0), tile(10, 3));
    const chosen = first.corridor(tile(0, 0));
    const kept = first.crossings(chosen);
    // Another line of tiles to the same goal, as long: with the first kept to, the plan stays on it.
    const again = planField(map, tile(0, 0), tile(10, 3), { kept }).corridor(tile(0, 0));
    assert.deepEqual(again, chosen);
    // A way that is clearly better (walked before) is taken instead.
    const other = Array.from({ length: 11 }, (_, i) => tile(i, Math.max(0, i - 7)));
    for (let i = 1; i < other.length; i++) map.walkedCrossing(other[i - 1], other[i]);
    const better = planField(map, tile(0, 0), tile(10, 3), { kept }).corridor(tile(0, 0));
    assert.deepEqual(better, other);
});
