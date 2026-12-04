// SPDX-License-Identifier: CC0-1.0
// Finds the land for the routing head-to-head (tests/live/routing_head_to_head.js) in a world made from a
// seed: lakes, bays, mountains and ravines near spawn. No model calls, free to run.
//   node tests/live/routing_scout.js --seed=8091 [--radius=1024] [--port=55941] [--map-port=8192]
//   node tests/live/routing_scout.js --world=<a world folder it made before>   ask the map again, make nothing
// Needs Node 22, Java 25 and a server jar (MC_TEST_JAVA, MC_TEST_SERVER_JAR), and a checkout of the map
// program (MC_TEST_CARTOGRAPHY, see tests/helpers/cartography_service.js).
//
// It is a tool for choosing routes, run when a new game version changes the land, not a test. The server
// makes every chunk in a square round spawn; the map program then reads that save, which holds the whole
// land at once, and is asked which landforms it sees. The result goes to a file under server_data/, and the
// world is left in place, so the routes can be checked against it with the map program by hand.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { vanillaFixture } from './vanilla_fixture.js';
import { makeLand } from '../helpers/seeded_land.js';
import { startCartography } from '../helpers/cartography_service.js';
import { GAME_VERSION } from '../helpers/game_version.js';

const option = (name, fallback) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const SEED = option('seed', '8091');
const RADIUS = Number(option('radius', 1024));
const port = Number(option('port', 55941));
const mapPort = Number(option('map-port', 8192));
const givenWorld = option('world', null);

const server = givenWorld ? null : await vanillaFixture(port, { properties: {
    'level-type': 'minecraft:normal', 'level-seed': SEED, 'view-distance': 4, 'simulation-distance': 4,
} });
let map = null;
try {
    if (server) await makeLand(server, RADIUS, line => console.log(JSON.stringify(line)));
    const world = givenWorld ? path.resolve(givenWorld) : path.join(server.dir, 'world');
    map = await startCartography({ port: mapPort, world });
    await survey(world);
} catch (error) {
    console.error(error);
    if (map) console.error(map.log.slice(-3000));
    process.exitCode = 1;
} finally {
    await map?.stop();
    await server?.stop();
}

async function survey(world) {
    const found = new Map();
    for (let x = -RADIUS + 128; x < RADIUS; x += 256) for (let z = -RADIUS + 128; z < RADIUS; z += 256) {
        const response = await fetch(`${map.url}/landforms?x=${x}&z=${z}&radius=256`, { signal: AbortSignal.timeout(60000) });
        const data = await response.json();
        for (const form of data.landforms ?? []) {
            const key = `${form.kind}@${Math.round(form.x / 16)},${Math.round(form.z / 16)}`;
            if (!found.has(key)) found.set(key, { kind: form.kind, x: form.x, z: form.z, y_min: form.y_min, y_max: form.y_max, size: form.size, facing: form.facing, partial: form.partial });
        }
    }
    const forms = [...found.values()].sort((a, b) => a.kind.localeCompare(b.kind) || (b.size?.area ?? 0) - (a.size?.area ?? 0));
    const out = path.resolve(`server_data/routing-scout-${GAME_VERSION}-${SEED}.json`);
    writeFileSync(out, JSON.stringify({ seed: SEED, gameVersion: GAME_VERSION, radius: RADIUS, world, landforms: forms }, null, 1));
    const counts = {};
    for (const form of forms) counts[form.kind] = (counts[form.kind] ?? 0) + 1;
    console.log(JSON.stringify({ status: 'done', file: out, counts }));
}
