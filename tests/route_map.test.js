// SPDX-License-Identifier: CC0-1.0
// The route maps (tests/live/route_map.js): reading the land's heights out of a saved world, putting trips from
// the head-to-head's files in one shape, sharing time out over the land, and drawing each picture. Nothing is
// written to disk but a small made-up world in a temporary folder; the pictures are drawn and measured only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import nbt from 'prismarine-nbt';
import { unpackHeightmap, readLand, missingTiles, NO_DATA } from './helpers/route_map/land.js';
import { tripsOf, pathOf, positionAt, timeSpent, along, groupTrips, chooseGrouping, boxOf, labelMachines, tripName } from './helpers/route_map/trips.js';
import { shadeLand, groundAlong } from './helpers/route_map/terrain.js';
import { blockColour } from './helpers/route_map/theme.js';
import { tempDir } from './helpers/temp_dir.js';
import { needsViewerPackages } from './helpers/viewer_packages.js';

// The pictures are drawn on canvas, one of the optional viewer packages.
const { routeMap, profile, heat, difference, timeline, closeUp } = needsViewerPackages ? {} : await import('./helpers/route_map/draw.js');
const { viewerPage } = needsViewerPackages ? {} : await import('./helpers/route_map/viewer.js');

/** Packs 256 heights the way a saved chunk does: 9 bits each, 7 to a long, as [high, low] halves. */
function pack(heights, minY = -64) {
    const longs = [];
    for (let i = 0; i < 256; i += 7) {
        let value = 0n;
        for (let k = Math.min(6, 255 - i); k >= 0; k--) value = (value << 9n) | BigInt(heights[i + k] - minY);
        longs.push([Number((value >> 32n) & 0xffffffffn) | 0, Number(value & 0xffffffffn) | 0]);
    }
    return longs;
}

/** A saved chunk with height maps only: the ground at `ground`, water up to `water` where given. */
function chunk(cx, cz, ground, water = null) {
    const floor = Array.from({ length: 256 }, (_, i) => ground(cx * 16 + (i & 15), cz * 16 + (i >> 4)));
    const surface = floor.map((h, i) => (water && water(cx * 16 + (i & 15), cz * 16 + (i >> 4)) ? Math.max(h, 63) : h));
    const long = values => ({ type: 'longArray', value: pack(values) });
    return nbt.writeUncompressed({ type: 'compound', name: '', value: {
        xPos: { type: 'int', value: cx }, zPos: { type: 'int', value: cz }, yPos: { type: 'int', value: -4 },
        Heightmaps: { type: 'compound', value: {
            MOTION_BLOCKING: long(surface), MOTION_BLOCKING_NO_LEAVES: long(surface), OCEAN_FLOOR: long(floor),
        } },
    } });
}

/** A world folder with one region file holding the chunks given, laid out as 26.x saves it. */
function savedWorld(chunks) {
    const world = tempDir('route-map-world-');
    const folder = path.join(world, 'dimensions', 'minecraft', 'overworld', 'region');
    mkdirSync(folder, { recursive: true });
    const header = Buffer.alloc(8192), bodies = [];
    let sector = 2;
    for (const [cx, cz, bytes] of chunks) {
        const packed = zlib.deflateSync(bytes);
        const body = Buffer.alloc(Math.ceil((packed.length + 5) / 4096) * 4096);
        body.writeUInt32BE(packed.length + 1, 0); body[4] = 2; packed.copy(body, 5);
        const index = (cx & 31) + (cz & 31) * 32;
        header.writeUIntBE(sector, index * 4, 3); header[index * 4 + 3] = body.length / 4096;
        sector += body.length / 4096;
        bodies.push(body);
    }
    writeFileSync(path.join(folder, 'r.0.0.mca'), Buffer.concat([header, ...bodies]));
    return world;
}

test('a height map unpacks to the heights it was packed from', () => {
    const heights = Array.from({ length: 256 }, (_, i) => -64 + (i * 37) % 384);
    assert.deepEqual([...unpackHeightmap(pack(heights), -64)], heights);
});

test('the land is read from a saved world, with water and missing chunks told apart', async () => {
    // Ground rising one block a column to the east; water over the south-west corner of chunk 0,0.
    const world = savedWorld([
        [0, 0, chunk(0, 0, x => 60 + x, (x, z) => x < 2 && z > 13)],
        [1, 0, chunk(1, 0, x => 60 + x)],
    ]);
    try {
        const land = await readLand(world, { x0: 0, z0: 0, x1: 31, z1: 31 });
        assert.equal(land.width, 32);
        assert.equal(land.floor[0], 60);
        assert.equal(land.floor[31], 91);
        assert.equal(land.noLeaves[15 * 32 + 0], 63, 'the water over the low corner');
        assert.equal(land.floor[15 * 32 + 0], 60, 'the ground under it');
        assert.equal(land.floor[20 * 32 + 5], NO_DATA, 'chunk 0,1 was never saved');
        assert.equal(land.missing, 2);
        assert.deepEqual(await missingTiles(world, { x0: 0, z0: 0, x1: 31, z1: 31 }), [[0, 0]]);
        assert.deepEqual(await missingTiles(world, { x0: 0, z0: 0, x1: 31, z1: 15 }), []);
        // Shaded, water and land differ, and land never made is drawn as a check, not as ground.
        const pixels = shadeLand(land);
        const pixel = (x, z) => [...pixels.slice((z * 32 + x) * 4, (z * 32 + x) * 4 + 3)];
        assert.ok(pixel(0, 15)[2] > pixel(0, 15)[1], 'water is bluer than it is green');
        assert.notDeepEqual(pixel(5, 20), pixel(5, 5));
        const line = groundAlong(land, { from: [0, 70, 5], to: [20, 70, 5] });
        assert.equal(line[0].ground, 60);
        assert.equal(line.at(-1).ground, 80);
    } finally {
        rmSync(world, { recursive: true, force: true });
    }
});

/** A head-to-head trip, five seconds a point, with a stall, a fall and a death on it. */
function headToHeadTrip(extra = {}) {
    return {
        contender: 'ours', route: 'dry', run: 1, leg: 'there', arrived: false, left: 40, seconds: 20, edition: 'java',
        track: [[0, 0, 64, 0, 'h2h:travel'], [5, 10, 64, 0, 'h2h:travel'], [10, 20, 64, 0, 'mode:unstuck'], [15, 20, 64, 0, 'h2h:travel'], [20, 25, 60, 0, 'h2h:travel']],
        stalls: [{ t: 10, at: [20.3, 64, 0.5], seconds: 6, route: ['noPath', [21, 64, 0], [22, 64, 0]], misbelieved: [[1, 0, 0, '?', 'stone']] }],
        falls: [{ t: 18, at: [24, 66, 0], landed: [25, 60, 0], inWater: false }],
        deathsSaid: [{ at: [25, 60, 0], said: 'H2HOurs fell', way: [[19, 25, 61, 0]] }], deaths: 1,
        stretchEnds: [{ t: 5, why: 'near', left: 30, walked: 10 }],
        ...extra,
    };
}

test('a trip is put in one shape, with its events placed', () => {
    const [trip] = tripsOf({ edition: 'java', trips: [headToHeadTrip(), { route: 'dry', error: 'boom' }] }, 'round1');
    assert.equal(trip.source, 'round1');
    assert.equal(trip.path.length, 5);
    const kinds = trip.events.map(e => e.kind).sort();
    assert.deepEqual(kinds, ['death', 'fall', 'stall', 'stretch']);
    const stall = trip.events.find(e => e.kind === 'stall');
    assert.deepEqual(stall.detail.route, [[21, 64, 0], [22, 64, 0]], 'the route without its status word');
    const stretch = trip.events.find(e => e.kind === 'stretch');
    assert.equal(stretch.x, 10, 'placed where the trip was at its time');
    // A trip that ended short (and didn't die) is marked where it ended.
    const [short] = tripsOf({ trips: [headToHeadTrip({ deaths: 0, deathsSaid: [] })] }, 'r');
    assert.ok(short.events.some(e => e.kind === 'short' && e.x === 25));
    // A replay's finer track is drawn instead, with the coarse track's labels.
    const fine = pathOf({ track: [[0, 0, 64, 0, 'a'], [5, 5, 64, 0, 'b']], fineTrack: [[0, 0, 64, 0], [1, 1, 64, 0], [5, 5, 64, 0], [6, 6, 64, 0]] });
    assert.deepEqual(fine.map(p => p.doing), ['a', 'a', 'b', 'b']);
    assert.deepEqual(positionAt(trip.path, 2.5), { t: 2.5, x: 5, y: 64, z: 0, doing: 'h2h:travel' });
});

test('time spent is shared out along the way, and adds up to the trip', () => {
    const [trip] = tripsOf({ trips: [headToHeadTrip()] }, 'r');
    const box = boxOf([trip], null, 4);
    const spent = timeSpent([trip], box, 2);
    const total = spent.seconds.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(total - 20) < 1e-6, `all 20 s are somewhere (${total})`);
    // The five seconds stood still at x 20 are in one cell, the walks spread over the cells they crossed.
    const cell = (x, z) => spent.seconds[Math.floor((z - box.z0) / 2) * spent.width + Math.floor((x - box.x0) / 2)];
    assert.ok(cell(20, 0) >= 5);
    assert.ok(cell(4, 0) > 0 && cell(4, 0) <= 1, "a cell walked through gets the second or so it took");
});

test('progress along a route is measured on its straight line', () => {
    const route = { from: [0, 64, 0], to: [100, 64, 0] };
    assert.deepEqual(along(route, 50, 10), { along: 50, across: -10, length: 100 });
});

test('sets of trips keep a fixed order, so each keeps its colour', () => {
    const trips = [{ edition: 'bedrock', source: 'a', contender: 'ours' }, { edition: 'java', source: 'a', contender: 'ours' }];
    assert.equal(chooseGrouping(trips), 'edition');
    assert.deepEqual(groupTrips(trips, 'edition').map(g => g.key), ['java', 'bedrock']);
    assert.equal(chooseGrouping([...trips, { edition: 'java', source: 'b', contender: 'ours' }]), 'source');
});

test('machines are labelled by their place in the fleet file, never by name unless asked', () => {
    const fleet = [{ name: 'alpha' }, { name: 'beta', label: 'pc b' }, { name: 'gamma' }];
    const trip = machine => ({ route: 'dry', leg: 'there', run: 1, edition: 'java', machine });
    // The same machine has the same number whichever round it is in, and whatever else ran in that round.
    const one = labelMachines([trip('gamma'), trip('alpha')], fleet);
    const two = labelMachines([trip('alpha')], fleet);
    assert.deepEqual(one.map(t => t.machine), ['machine 3', 'machine 1']);
    assert.equal(two[0].machine, 'machine 1');
    assert.equal(labelMachines([trip('beta')], fleet)[0].machine, 'pc b');
    // A machine the file doesn't list, or no file at all, never shows its name.
    assert.equal(labelMachines([trip('delta')], fleet)[0].machine, 'machine ?');
    assert.equal(labelMachines([trip('alpha')])[0].machine, 'machine ?');
    assert.ok(!tripName(labelMachines([trip('delta')], fleet)[0]).includes('delta'));
    // A trip with no machine (a replay, a single run) is left as it is; real names only when asked.
    assert.equal(labelMachines([trip(undefined)], fleet)[0].machine, undefined);
    assert.equal(labelMachines([trip('alpha')], fleet, { realNames: true })[0].machine, 'alpha');
});

test('every picture draws from a small land and a trip', { skip: needsViewerPackages }, async () => {
    const width = 48, height = 24;
    const land = { x0: -12, z0: -12, width, height, missing: 0,
        floor: new Int16Array(width * height).map((_, i) => 62 + (i % width) % 7), noLeaves: new Int16Array(width * height).fill(63), top: new Int16Array(width * height).fill(64) };
    const box = { x0: -12, z0: -12, x1: -12 + width - 1, z1: -12 + height - 1 };
    const route = { name: 'dry', label: 'Dry', from: [0, 64, 0], to: [25, 64, 0] };
    const trips = tripsOf({ trips: [headToHeadTrip(), headToHeadTrip({ leg: 'back', run: 2, edition: 'bedrock' })] }, 'r');
    const groups = groupTrips(trips, 'edition');
    const map = routeMap({ land, box, route, groups, title: 'Dry' });
    assert.ok(map.width >= width && map.height > height);
    assert.ok(profile({ land, route, groups, title: 'Dry' }).width > 0);
    assert.ok(heat({ land, box, route, groups, title: 'Dry' }).width > 0);
    assert.ok(difference({ land, box, route, now: groups[0], before: groups[1], title: 'Dry' }).width > 0);
    assert.ok(timeline({ groups, title: 'All' }).height > 0);
    const stall = trips[0].events.find(e => e.kind === 'stall');
    const plain = await closeUp({ land, event: stall, trip: trips[0], others: [trips[1]], title: 'stall' });
    assert.ok(plain.width > 0);
    // A replay's snapshot of the blocks round the bot, near the stall's time, goes beside it.
    const [replayed] = tripsOf({ trips: [headToHeadTrip({ snapshots: [{ t: 12, at: [20.5, 64, 0.5], feet: [20, 64, 0], yaw: 0, why: 'stuck',
        palette: ['stone', 'water', 'short_grass'], cells: [[0, -1, 0, 0], [1, -1, 0, 0], [0, 0, 1, 1], [-1, 0, 0, 2]] }],
        plans: [{ t: 9, path: [[20, 64, 0], [21, 65, 0]] }] })] }, 'replay');
    assert.ok(replayed.events.some(e => e.kind === 'snapshot'));
    const withBlocks = await closeUp({ land, event: replayed.events.find(e => e.kind === 'stall'), trip: replayed, title: 'stall' });
    assert.ok(withBlocks.height >= plain.height);
    // As SVG too.
    assert.match(routeMap({ land, box, route, groups, title: 'Dry', svg: true }).toBuffer().toString().slice(0, 200), /<svg/);
});

test('snapshot blocks are coloured by kind, and plants left out', () => {
    assert.equal(blockColour('sandstone'), blockColour('sand'), 'sandstone is sand-coloured, not stone');
    assert.notEqual(blockColour('deepslate'), blockColour('stone'));
    assert.equal(blockColour('short_grass'), null);
    assert.ok(blockColour('grass_block'));
});

test('the route page carries its data so nothing in it can end its script', { skip: needsViewerPackages }, async () => {
    const width = 16, height = 16;
    const land = { x0: 0, z0: 0, width, height, missing: 0, floor: new Int16Array(256).fill(64), noLeaves: new Int16Array(256).fill(64), top: new Int16Array(256).fill(64) };
    const trips = tripsOf({ trips: [headToHeadTrip({ deathsSaid: [{ at: [5, 64, 5], said: '</script><b>' }] })] }, 'r');
    const page = await viewerPage({ land, box: { x0: 0, z0: 0, x1: 15, z1: 15 }, route: { name: 'dry', from: [0, 64, 0], to: [15, 64, 0] }, groups: groupTrips(trips, 'edition'), title: 'Dry' });
    const data = page.slice(page.indexOf('<script type="application/json" id="data">'), page.indexOf('</script>', page.indexOf('id="data"')) + 9);
    assert.ok(!data.slice(0, -9).includes('</script'), 'the death message is escaped');
    const parsed = JSON.parse(data.slice(data.indexOf('>') + 1, -9));
    assert.equal(parsed.trips[0].events.find(e => e.kind === 'death').detail.said, '</script><b>');
    assert.equal(parsed.land.heights.width, 16);
});
