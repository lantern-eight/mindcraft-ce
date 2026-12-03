// SPDX-License-Identifier: CC0-1.0
// The land under a route map: how high the ground is, where water and trees are, read from a saved world.
//
// A saved chunk keeps a few height maps the game uses itself: the top block that stops movement
// (MOTION_BLOCKING, leaves and water included), the same without leaves, and the top solid block under any
// water (OCEAN_FLOOR). Those three give the ground's height, the water over it and how deep it is, and the
// trees, for every column, without decoding a single block. That is all a map from above needs, and it reads
// a whole region (32 x 32 chunks) in well under a second.
//
// The land is read from a copy of the routing head-to-head's kept land, kept for the maps alone, so that land
// made for them (round a route that leaves the kept square) never changes what a run starts on.
import { cpSync, existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import nbt from 'prismarine-nbt';

/** What a column with no saved chunk holds. */
export const NO_DATA = -32768;

/**
 * Unpacks one of a chunk's height maps: 256 heights, x fastest, packed into longs that hold a whole number of
 * entries each (no entry spans two longs, as since 1.16).
 * @param {Array<[number, number]>} longs - the long array as prismarine-nbt gives it, [high, low] halves
 * @param {number} minY - the lowest block of the world (the chunk's yPos times 16)
 * @returns {Int16Array} the y of the block above the top one, per column
 */
export function unpackHeightmap(longs, minY) {
    const perLong = Math.ceil(256 / longs.length);
    const bits = Math.floor(64 / perLong);
    const mask = (1n << BigInt(bits)) - 1n, shift = BigInt(bits);
    const out = new Int16Array(256);
    let i = 0;
    for (const [high, low] of longs) {
        let value = (BigInt(high >>> 0) << 32n) | BigInt(low >>> 0);
        for (let k = 0; k < perLong && i < 256; k++, i++) {
            out[i] = Number(value & mask) + minY;
            value >>= shift;
        }
    }
    return out;
}

/** Where a saved world keeps its overworld regions: 26.x saves under dimensions/, older ones at the top. */
export function regionFolder(world) {
    const now = path.join(world, 'dimensions', 'minecraft', 'overworld', 'region');
    return existsSync(now) ? now : path.join(world, 'region');
}

/** One chunk's compressed bytes out of a region file, or null when the chunk was never saved. */
function chunkBytes(buffer, index) {
    const sector = buffer.readUIntBE(index * 4, 3);
    if (!sector || sector * 4096 + 5 > buffer.length) return null;
    const at = sector * 4096, length = buffer.readUInt32BE(at), kind = buffer[at + 4];
    const body = buffer.subarray(at + 5, at + 4 + length);
    // 1 gzip, 2 zlib, 3 none; 128 and up means the chunk is kept in a file of its own, which a map can do without.
    if (kind === 2) return zlib.inflateSync(body);
    if (kind === 1) return zlib.gunzipSync(body);
    if (kind === 3) return body;
    return null;
}

/**
 * The heights of every column in a box, from a saved world.
 * @param {string} world - the world folder
 * @param {{x0: number, z0: number, x1: number, z1: number}} box - inclusive block bounds
 * @returns {Promise<{x0, z0, width, height, top: Int16Array, noLeaves: Int16Array, floor: Int16Array, missing: number}>}
 *   heights are of the block above the top one (so standing height), row by row from the north; `top` counts
 *   leaves and water, `noLeaves` water but not leaves, `floor` neither. `missing` counts chunks not saved.
 */
export async function readLand(world, { x0, z0, x1, z1 }) {
    const width = x1 - x0 + 1, height = z1 - z0 + 1;
    const grids = { top: new Int16Array(width * height), noLeaves: new Int16Array(width * height), floor: new Int16Array(width * height) };
    for (const grid of Object.values(grids)) grid.fill(NO_DATA);
    const put = (grid, heights, cx, cz) => {
        for (let i = 0; i < 256; i++) {
            const x = cx * 16 + (i & 15) - x0, z = cz * 16 + (i >> 4) - z0;
            if (x >= 0 && x < width && z >= 0 && z < height) grid[z * width + x] = heights[i];
        }
    };
    const folder = regionFolder(world);
    let missing = 0;
    for (let rx = Math.floor(x0 / 512); rx <= Math.floor(x1 / 512); rx++) {
        for (let rz = Math.floor(z0 / 512); rz <= Math.floor(z1 / 512); rz++) {
            const file = path.join(folder, `r.${rx}.${rz}.mca`);
            const buffer = existsSync(file) ? readFileSync(file) : null;
            for (let index = 0; index < 1024; index++) {
                const cx = rx * 32 + (index & 31), cz = rz * 32 + (index >> 5);
                if (cx * 16 + 15 < x0 || cx * 16 > x1 || cz * 16 + 15 < z0 || cz * 16 > z1) continue;
                const maps = buffer && await heightmapsOf(buffer, index);
                if (!maps) { missing++; continue; }
                put(grids.top, maps.top, cx, cz);
                put(grids.noLeaves, maps.noLeaves, cx, cz);
                put(grids.floor, maps.floor, cx, cz);
            }
        }
    }
    return { x0, z0, width, height, ...grids, missing };
}

/** A saved chunk's three height maps, or null when it isn't saved or isn't finished. */
async function heightmapsOf(buffer, index) {
    const bytes = chunkBytes(buffer, index);
    if (!bytes) return null;
    const { parsed } = await nbt.parse(bytes);
    const root = parsed.value;
    const maps = root.Heightmaps?.value;
    // A chunk the server only began (round the edge of the land it made) has no finished height maps.
    if (!maps?.MOTION_BLOCKING || !maps.MOTION_BLOCKING_NO_LEAVES || !maps.OCEAN_FLOOR) return null;
    const minY = (root.yPos?.value ?? -4) * 16;
    return {
        top: unpackHeightmap(maps.MOTION_BLOCKING.value, minY),
        noLeaves: unpackHeightmap(maps.MOTION_BLOCKING_NO_LEAVES.value, minY),
        floor: unpackHeightmap(maps.OCEAN_FLOOR.value, minY),
    };
}

/** The 256-block tiles (north-west corners, as makeTiles takes them) that hold any chunk of a box not saved. */
export async function missingTiles(world, box) {
    const land = await readLand(world, box);
    const tiles = new Map();
    for (let z = 0; z < land.height; z += 4) for (let x = 0; x < land.width; x += 4) {
        if (land.floor[z * land.width + x] !== NO_DATA) continue;
        const tx = Math.floor((land.x0 + x) / 256) * 256, tz = Math.floor((land.z0 + z) / 256) * 256;
        tiles.set(`${tx},${tz}`, [tx, tz]);
    }
    return [...tiles.values()];
}

/**
 * The world the maps read: a copy of the kept land for a seed, with land made round every box that leaves it
 * when a server can be started (MC_TEST_JAVA, MC_TEST_SERVER_JAR, as for the live scripts). Without one, the
 * boxes are drawn with what there is, and the rest left blank.
 * @param {object} options
 * @param {string} options.seed
 * @param {Array<{x0, z0, x1, z1}>} options.boxes - what the maps will cover
 * @param {boolean} [options.make] - make land that is missing (default true)
 * @param {number} [options.port]
 * @param {(line: object) => void} [options.report]
 * @returns {Promise<{world: string, missing: number[][], note: string|null}>} the world, and the tiles still missing
 */
export async function landForMaps({ seed, boxes, make = true, port = 55947, report = () => {} }) {
    const { landDir, makeTiles } = await import('../seeded_land.js');
    const { GAME_VERSION } = await import('../game_version.js');
    const dir = path.resolve(`server_data/route-map-land-${GAME_VERSION}-${seed}`);
    const world = path.join(dir, 'world');
    if (!existsSync(path.join(world, 'level.dat'))) {
        const kept = path.join(landDir(seed), 'world');
        if (!existsSync(path.join(kept, 'level.dat')))
            return { world: null, missing: [], note: `No kept land for seed ${seed} (${kept}): a routing head-to-head run makes it` };
        report({ copyingLand: kept });
        cpSync(kept, world, { recursive: true });
    }
    const wanted = new Map();
    for (const box of boxes) for (const tile of await missingTiles(world, box)) wanted.set(tile.join(','), tile);
    let missing = [...wanted.values()];
    if (!missing.length) return { world, missing, note: null };
    if (!make) return { world, missing, note: `${missing.length} tiles of land are not made: drawn blank` };
    try {
        const { vanillaFixture } = await import('../../live/vanilla_fixture.js');
        report({ makingLand: missing.length, tiles: missing });
        const server = await vanillaFixture(port, { properties: {
            'level-type': 'minecraft:normal', 'level-seed': seed, 'level-name': world, 'view-distance': 4, 'simulation-distance': 4,
        } });
        try {
            await makeTiles(server, missing, line => report({ makingLand: line }));
        } finally {
            await server.stop();
            rmSync(path.join(world, 'session.lock'), { force: true });
        }
        missing = [];
    } catch (error) {
        return { world, missing, note: `${missing.length} tiles of land are not made (${error.message.split('\n')[0]}): drawn blank` };
    }
    return { world, missing, note: null };
}
