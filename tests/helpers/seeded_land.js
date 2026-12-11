// SPDX-License-Identifier: CC0-1.0
// Land made once from a seed and kept, for the live scripts that walk long distances over natural terrain.
//
// A server makes land the first time a player comes near it, and a long walk over land not made yet is a
// walk the server is busy making as it goes. So the land round spawn is made once, a square at a time, saved,
// and kept under server_data/; each run then starts its server on a fresh copy of it, so nothing one run dug
// or placed is there for the next.
//
// Runs side by side on one machine may each find a land not made yet. One of them makes it while the rest wait,
// then take it, as they would have if it had been there: two servers making land at once would want the same
// port and twice the memory, and the second would make the land again for nothing.
import { cpSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { vanillaFixture, delay, waitFor } from '../live/vanilla_fixture.js';
import { GAME_VERSION } from './game_version.js';

/** Where the kept land for a seed lives. */
export function landDir(seed) {
    return path.resolve(`server_data/seeded-land-${GAME_VERSION}-${seed}`);
}

/**
 * Has a running server make every chunk of a square round spawn, and save them.
 * @param {object} server - a vanillaFixture
 * @param {number} radius - half the square's side, in blocks
 * @param {(line: object) => void} [report]
 */
export async function makeLand(server, radius, report = () => {}) {
    const tiles = [];
    for (let x = -radius; x < radius; x += 256) for (let z = -radius; z < radius; z += 256) tiles.push([x, z]);
    await makeTiles(server, tiles, report);
}

/**
 * Has a running server make the given 256-block square tiles, each named by its north-west corner, and save
 * them: for land wanted somewhere other than round spawn, such as round a route that leaves the kept square.
 * @param {object} server - a vanillaFixture
 * @param {number[][]} tiles - [x, z] corners
 * @param {(line: object) => void} [report]
 */
export async function makeTiles(server, tiles, report = () => {}) {
    // The server allows 256 chunks a command, so the land is made a 16 x 16 chunk tile at a time. A tile is
    // let go once its corners answer as loaded, which is when the server has finished making it.
    const started = Date.now();
    for (const [i, [x, z]] of tiles.entries()) {
        await server.command(`forceload add ${x} ${z} ${x + 255} ${z + 255}`);
        const probe = async () => {
            const before = server.log.length;
            await server.command(`execute if loaded ${x + 255} 64 ${z + 255} if loaded ${x} 64 ${z} run say tile-ready`);
            return server.log.slice(before).includes('tile-ready');
        };
        let ready = false;
        for (const until = Date.now() + 180000; !ready && Date.now() < until;) { ready = await probe(); if (!ready) await delay(500); }
        if (!ready) throw new Error(`tile ${x},${z} never finished`);
        await server.command('forceload remove all');
        report({ tile: i + 1, of: tiles.length, x, z, seconds: Math.round((Date.now() - started) / 1000) });
    }
    const savedAt = server.log.length;
    await server.command('save-all flush');
    await waitFor(() => server.log.slice(savedAt).includes('Saved the game'), 600000, () => 'the save never finished');
}

// Held while a land is made, by the one run on this machine making one. A lock older than this was left by a run
// that stopped while it made land (making the biggest takes about a quarter of an hour on a slow machine).
const MAKING_LOCK = path.resolve('server_data/seeded-land.making');
const STALE_LOCK_MS = 90 * 60 * 1000;

/**
 * Waits until this run is the one making land on this machine, and returns the way to let go.
 * @param {(line: object) => void} report
 * @param {object} [options] - for tests
 * @returns {Promise<() => void>}
 */
export async function holdLandLock(report, { lock = MAKING_LOCK, staleMs = STALE_LOCK_MS, pollMs = 5000 } = {}) {
    let said = false;
    for (;;) {
        try {
            mkdirSync(path.dirname(lock), { recursive: true });
            mkdirSync(lock);
            return () => rmSync(lock, { recursive: true, force: true });
        } catch (error) {
            if (error.code !== 'EEXIST') throw error;
        }
        let age = 0;
        try { age = Date.now() - statSync(lock).mtimeMs; } catch { continue; } // let go just now: try again
        if (age > staleMs) { rmSync(lock, { recursive: true, force: true }); continue; }
        if (!said) { report({ waiting: 'another run on this machine is making land' }); said = true; }
        await delay(pollMs);
    }
}

/**
 * The kept land for a seed, made first if it isn't there yet.
 * @returns {Promise<string>} the world folder
 */
export async function seededLand({ seed, radius = 1024, port = 55949, report = () => {} }) {
    const dir = landDir(seed);
    const world = path.join(dir, 'world');
    if (existsSync(path.join(world, 'level.dat'))) return world;
    const letGo = await holdLandLock(report);
    try {
        // Made while this run waited for the lock.
        if (existsSync(path.join(world, 'level.dat'))) return world;
        return await makeSeededLand({ seed, radius, port, report, dir, world });
    } finally {
        letGo();
    }
}

async function makeSeededLand({ seed, radius, port, report, dir, world }) {
    // Given more memory than a test server usually has: a tile is 256 chunks made at once, on as many threads
    // as the machine has cores, and on a machine with many the usual limit runs out. The save at the end writes
    // every chunk in one tick of the server, which on a slow disk is minutes: so chunks are written without
    // waiting for the disk each time, and the server's watchdog, which ends a server whose tick runs long, is off.
    const server = await vanillaFixture(port, { heap: '4G', properties: {
        'level-type': 'minecraft:normal', 'level-seed': seed, 'view-distance': 4, 'simulation-distance': 4,
        'sync-chunk-writes': 'false', 'max-tick-time': '-1',
    } });
    try {
        await makeLand(server, radius, report);
    } finally {
        await server.stop();
    }
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    renameSync(path.join(server.dir, 'world'), world);
    rmSync(path.join(world, 'session.lock'), { force: true });
    return world;
}

/**
 * Starts a server on a fresh copy of the kept land.
 * @param {string} land - the kept world folder
 * @param {number} port
 * @param {object} [properties] - more server.properties lines
 */
export async function serverOnLand(land, port, properties = {}) {
    const copy = path.resolve(`server_data/land-run-${Date.now()}-${port}`);
    cpSync(land, path.join(copy, 'world'), { recursive: true });
    const server = await vanillaFixture(port, { properties: {
        'level-type': 'minecraft:normal', 'level-name': path.join(copy, 'world'), ...properties,
    } });
    const stop = server.stop;
    return { ...server, get log() { return server.log; }, copy, stop: async () => { await stop(); rmSync(copy, { recursive: true, force: true }); } };
}
