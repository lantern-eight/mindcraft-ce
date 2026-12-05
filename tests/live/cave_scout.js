// SPDX-License-Identifier: CC0-1.0
// Finds cave routes for the routing head-to-head in an edition's own land, and says how alike the two
// editions' caves are. A tool for choosing routes, like routing_scout.js, run when a game version changes the
// land; not a test. No model calls, free to run.
//   node tests/live/cave_scout.js --edition=java|bedrock --box=x0,y0,z0,x1,y1,z1 [--out=file.json] [--port=56995]
//   node tests/live/cave_scout.js --read=file.json [--joined=air|walk] [--min-floors=200] [--below=40] [--ends=x,y,z:x,y,z]
//   node tests/live/cave_scout.js --compare=java.json,bedrock.json
//   node tests/live/cave_scout.js --shared=java.json,bedrock.json [--across=180,240] [--rise=16] [--min-floors=600] [--max-drop=3] [--below=40]
//
// The first form starts a server on the seeded land (seed 8091, as the head-to-head plays, or --seed=), puts a spectator
// in the box, and takes it across in stops until every chunk of the box has loaded. It saves what every cell of
// the box holds, then lists the cave systems in it: the floors joined by walking, and the two floors of each
// that are farthest apart, which make a route's ends. It reads the loaded world directly, with fair play off:
// it is the test choosing its land, nothing the bot decides by.
//
// --read lists the systems of a saved box again: the floors joined by open space (--joined=air, one cave as a
// player with a pickaxe goes through it) or by a walk both ways with nothing dug or placed (--joined=walk),
// counting only what is at or under --below, to stay underground. --ends asks whether two floors (feet cells)
// are joined, each way. --compare says how alike two editions' boxes are: 1 is the same caves, near 0 different
// ones. --shared lists route ends both editions have, joined in both by open space: the editions make a seed's
// big caves alike, so one route can have the same ends on either. Each end must be a real floor on both, one of
// --min-floors joined by walking and with no drop deeper than --max-drop beside it, since open space alone
// joins a ledge on the rim of a chasm to its far side.
//
// On Java it needs MC_TEST_JAVA and MC_TEST_SERVER_JAR; on Bedrock, Docker and the bedrock branch's libraries.
import { once } from 'node:events';
import { gunzipSync, gzipSync } from 'node:zlib';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import Vec3 from 'vec3';
import { grid, kindOf, caveSystems, sharedRoutes, walkBetween, airBetween, likeness, standable, UNKNOWN } from '../helpers/cave_routes.js';
import { SEED as FIRST_SEED } from './routing_meter.js';

const option = (name, fallback) => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
// The seed whose land is scouted: the head-to-head's first, or another (--seed=).
const SEED = option('seed', FIRST_SEED);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const NAME = 'CaveScout';
// How far apart the spectator's stops are. A server sends the chunks within its view distance (10 chunks
// here), so every cell within half a stop of one has loaded by the time its corners have.
const STOP = 96;

/** A saved box, as a grid with its block names. */
function load(file) {
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    const cells = new Uint16Array(gunzipSync(Buffer.from(saved.cells, 'base64')).buffer.slice(0));
    const kinds = Uint8Array.from(cells, i => saved.palette[i] ? kindOf(saved.palette[i][0], saved.palette[i][1]) : UNKNOWN);
    return { ...saved, cells, grid: grid(saved.box, kinds) };
}

/** Prints a box's cave systems, largest first. */
function report(saved) {
    const below = Number(option('below', 40));
    const wanted = (x, y) => y <= below;
    const systems = caveSystems(saved.grid, { joined: option('joined', 'air'), minFloors: Number(option('min-floors', 200)), wanted });
    console.log(JSON.stringify({ edition: saved.edition, version: saved.version, box: saved.box, systems: systems.length }));
    for (const system of systems.slice(0, 12)) console.log(JSON.stringify(system));
    const ends = option('ends', null);
    if (ends) {
        const [from, to] = ends.split(':').map(end => end.split(',').map(Number));
        console.log(JSON.stringify({ from, to, standable: [standable(saved.grid, ...from), standable(saved.grid, ...to)], walk: walkBetween(saved.grid, from, to), air: airBetween(saved.grid, from, to, wanted) }));
    }
}

const compare = option('compare', null);
const shared = option('shared', null);
const read = option('read', null);
if (shared) {
    const [a, b] = shared.split(',').map(load);
    const below = Number(option('below', 40));
    const routes = sharedRoutes(a.grid, b.grid, { minFloors: Number(option('min-floors', 600)), maxDrop: Number(option('max-drop', 3)), across: option('across', '180,240').split(',').map(Number), rise: Number(option('rise', 16)), wanted: (x, y) => y <= below });
    console.log(JSON.stringify({ a: a.edition, b: b.edition, box: a.box, routes: routes.length }));
    for (const route of routes.slice(0, 30)) console.log(JSON.stringify(route));
    process.exit(0);
}
if (compare) {
    const [a, b] = compare.split(',').map(load);
    const alike = likeness(a.grid, b.grid);
    console.log(JSON.stringify({ a: a.edition, b: b.edition, box: a.box, openInBoth: round(alike.openInBoth), sameKind: round(alike.sameKind), cells: alike.cells }));
    for (const band of alike.bands) console.log(JSON.stringify({ y: band.y, openInBoth: round(band.openInBoth), sameKind: round(band.sameKind) }));
    process.exit(0);
}
if (read) {
    report(load(read));
    process.exit(0);
}

const edition = option('edition', 'java');
const box = (option('box', '') || '').split(',').map(Number);
if (box.length !== 6 || !box.every(Number.isFinite)) throw new Error('--box=x0,y0,z0,x1,y1,z1');
const [x0, y0, z0] = [0, 1, 2].map(axis => Math.min(box[axis], box[axis + 3]));
const [x1, y1, z1] = [0, 1, 2].map(axis => Math.max(box[axis], box[axis + 3]));

const rootSettings = (await import('../../settings.js')).default;
const { setSettings } = await import('../../src/agent/settings.js');
let server, settings;
if (edition === 'bedrock') {
    const { bedrockTestServer, bedrockTestSettings } = await import('./bedrock_fixture.js');
    server = await bedrockTestServer({ world: { levelType: 'DEFAULT', seed: SEED, viewDistance: 10 } });
    if (!server.hasConsole) throw new Error('The scout is moved from the server console: set BEDROCK_TEST_CONSOLE');
    settings = bedrockTestSettings(server);
} else {
    const { seededLand, serverOnLand } = await import('../helpers/seeded_land.js');
    const { GAME_VERSION } = await import('../helpers/game_version.js');
    const port = Number(option('port', 56995));
    server = await serverOnLand(await seededLand({ seed: SEED }), port, { 'view-distance': 10, 'simulation-distance': 4 });
    settings = { host: '127.0.0.1', port, minecraft_version: GAME_VERSION, minecraft_edition: 'java', auth: 'offline' };
}
setSettings({ ...rootSettings, ...settings, fair_play: 'off', world_memory: false });
const { initBot } = await import('../../src/utils/mcdata.js');

let exitCode = 0;
try {
    const bot = await join();
    await server.command(`gamemode spectator ${NAME}`, 300);
    const palette = [], indexOf = new Map();
    const sx = x1 - x0 + 1, sz = z1 - z0 + 1, sy = y1 - y0 + 1;
    const cells = new Uint16Array(sx * sy * sz);
    const at = new Vec3(0, 0, 0);
    for (let cx = x0; cx <= x1; cx += STOP) for (let cz = z0; cz <= z1; cz += STOP) {
        const ex = Math.min(cx + STOP - 1, x1), ez = Math.min(cz + STOP - 1, z1);
        await server.command(`tp ${NAME} ${Math.round((cx + ex) / 2)} ${Math.round((y0 + y1) / 2)} ${Math.round((cz + ez) / 2)}`, 300);
        await loaded(bot, [[cx, cz], [ex, cz], [cx, ez], [ex, ez], [Math.round((cx + ex) / 2), Math.round((cz + ez) / 2)]]);
        for (let y = y0; y <= y1; y++) for (let z = cz; z <= ez; z++) for (let x = cx; x <= ex; x++) {
            const block = bot.blockAt(at.set(x, y, z), false);
            const key = block ? `${block.name}|${block.boundingBox}` : '';
            let index = indexOf.get(key);
            if (index === undefined) {
                index = palette.length;
                indexOf.set(key, index);
                palette.push(block ? [block.name, block.boundingBox] : null);
            }
            cells[((y - y0) * sz + (z - z0)) * sx + (x - x0)] = index;
        }
        console.log(JSON.stringify({ stop: [cx, cz], to: [ex, ez], kinds: palette.length }));
    }
    const out = path.resolve(option('out', `server_data/cave-scout/${edition}-${x0}_${y0}_${z0}_${x1}_${y1}_${z1}.json`));
    mkdirSync(path.dirname(out), { recursive: true });
    const version = edition === 'bedrock' ? bot.version : settings.minecraft_version;
    writeFileSync(out, JSON.stringify({ edition, version, seed: SEED, box: [x0, y0, z0, x1, y1, z1], palette, cells: gzipSync(Buffer.from(cells.buffer)).toString('base64') }));
    console.log(JSON.stringify({ status: 'saved', file: out }));
    report(load(out));
    bot.quit();
} catch (error) {
    console.error(error);
    exitCode = 1;
} finally {
    await delay(500);
    await server.stop();
}
process.exit(exitCode);

function round(share) {
    return Math.round(share * 1000) / 1000;
}

/** Joins the scout, waiting out a server that is still starting. */
async function join() {
    for (let tries = 0; ; tries++) {
        const bot = initBot(NAME);
        bot.on('error', error => console.error('Bot error:', error.message));
        try {
            await Promise.race([once(bot, 'spawn'), delay(30000).then(() => { throw new Error('no spawn within 30 s'); })]);
            await delay(2500);
            return bot;
        } catch (error) {
            try { bot.quit(); } catch { /* gone already */ }
            if (tries >= 20) throw error;
            await delay(5000);
        }
    }
}

/**
 * Waits until the world's columns at these places have loaded: the bottom of every world is bedrock, so a
 * column whose bottom cell reads as bedrock has come.
 */
async function loaded(bot, columns) {
    const bottom = bot.game.minY ?? -64;
    const has = ([x, z]) => bot.blockAt(new Vec3(x, bottom, z), false)?.name === 'bedrock';
    for (const until = Date.now() + 90000; Date.now() < until;) {
        if (columns.every(has)) { await delay(1500); return; }
        await delay(250);
    }
    throw new Error(`The land round ${columns[4]} never loaded`);
}
