// SPDX-License-Identifier: CC0-1.0
// Pictures of routing head-to-head trips, over the land they crossed. No model calls and no game: it reads
// the files the head-to-head already writes, so it can be run on any round, old ones included, and only when
// wanted (nothing else runs it, unless fleet.js is given --maps or a replay --maps).
//   node tests/live/route_map.js server_data/fleet-rounds/round87/round87.json [more rounds...] [--compare=round86.json[,...]]
//        [--routes=mountain,lake] [--kinds=map,profile,heat,diff,timeline,closeups,html] [--by=edition|contender|source]
//        [--closeups=6] [--out-dir=server_data/route-maps/<round>] [--svg] [--scale=2] [--land=<world folder>]
//        [--no-make-land] [--machines=fleet.json] [--machine-names]
//
// The files are fleet rounds (server_data/fleet-rounds/<round>/<round>.json, or server_data/<round>.json before),
// runs of routing_head_to_head.js (--out=) and replays
// (routing_replay.js --out=). What it draws, a set of pictures for each route:
//   map        every trip over the land (shaded by height, contours every 10 blocks, water, trees), with
//              stalls, dithers, long falls, deaths and trips that ended short marked
//   profile    height along the route's straight line, over the ground on that line, there and back
//   heat       where the time went, per trip, a panel for each set of trips
//   diff       with --compare: where this round spent more (red) or less (blue) time than the other
//   timeline   one picture for all routes: every trip as a bar over its time (speed, modes, stalls, falls)
//   closeups   the worst events of each route (deaths first, then trips that ended short, then the longest
//              stalls, falls, dithers, and a replay's snapshots), a few blocks round each, with the planned route
//              and what fair legs believed wrong there, and a replay's snapshot of the blocks round the bot in 3D
//              (--closeups= how many a route, 6 by default)
//   html       a page for each route to look round in: pan and zoom, trips on and off, a time slider that
//              moves every bot at once, the record behind each marker, and the land in 3D
// The trips are put in sets, each its own colour: by round when several are given, else by contender, else
// by edition (--by= to choose). With --compare, the rounds named there are one set and the others another.
//
// Fleet rounds name the machine each trip ran on. The pictures and pages show a number for it instead, so
// they can be passed on without giving away anyone's machines: its place in the fleet file (--machines=, as
// fleet.js takes it), or a "label" given it there, the same in every round. --machine-names shows the names.
//
// The land comes from the head-to-head's kept land (tests/helpers/seeded_land.js), copied once to
// server_data/route-map-land-<version>-<seed>/ for the maps alone. Where a route leaves it, more land is made
// there, once, when a server can be started (MC_TEST_JAVA, MC_TEST_SERVER_JAR, as for the live scripts);
// --no-make-land draws that land blank instead. Bedrock trips are drawn over the same land: the routes'
// heights are within a block of each other on both editions (routing_meter.js).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROUTES, seedOf } from './routing_meter.js';
import { loadRounds, chooseGrouping, groupTrips, boxOf, tripName, labelMachines } from '../helpers/route_map/trips.js';
import { landForMaps, readLand } from '../helpers/route_map/land.js';
import { routeMap, profile, heat, difference, timeline, closeUp } from '../helpers/route_map/draw.js';

const option = (name, fallback) => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const flag = name => process.argv.includes(`--${name}`);
const files = process.argv.slice(2).filter(a => !a.startsWith('--'));
if (!files.length) throw new Error('Name a round file: node tests/live/route_map.js server_data/fleet-rounds/<round>/<round>.json');
const KINDS = ['map', 'profile', 'heat', 'diff', 'timeline', 'closeups', 'html'];
const kinds = option('kinds', KINDS.join(',')).split(',');
for (const kind of kinds) if (!KINDS.includes(kind)) throw new Error(`--kinds= any of ${KINDS.join(', ')}`);
const compareFiles = option('compare', null)?.split(',') ?? [];
const svg = flag('svg');
const scale = option('scale', null) ? Number(option('scale', null)) : null;
const closeupCount = Number(option('closeups', 6));
const roundName = files.map(file => path.basename(file).replace(/\.json$/, '')).join('+');
const outDir = path.resolve(option('out-dir', `server_data/route-maps/${roundName}${compareFiles.length ? '-vs-' + compareFiles.map(f => path.basename(f).replace(/\.json$/, '')).join('+') : ''}`));
const say = line => console.log(JSON.stringify(line));

// With --compare, the two sides are one set each, named for their rounds.
let trips = loadRounds(files);
let before = [];
if (compareFiles.length) {
    const beforeName = compareFiles.map(file => path.basename(file).replace(/\.json$/, '')).join('+');
    trips = trips.map(trip => ({ ...trip, source: roundName }));
    before = loadRounds(compareFiles).map(trip => ({ ...trip, source: beforeName }));
}
// Machines by number, the same in every round, unless their names are asked for.
const fleetFile = path.resolve(option('machines', 'fleet.json'));
const fleetMachines = existsSync(fleetFile) ? JSON.parse(readFileSync(fleetFile, 'utf8')).machines ?? [] : [];
const realNames = flag('machine-names');
trips = labelMachines(trips, fleetMachines, { realNames });
before = labelMachines(before, fleetMachines, { realNames });
const everything = [...trips, ...before];
const by = option('by', compareFiles.length ? 'source' : chooseGrouping(everything));
const wanted = option('routes', null)?.split(',');
const routes = ROUTES.filter(route => everything.some(trip => trip.route === route.name) && (!wanted || wanted.includes(route.name)));
const unknown = [...new Set(everything.map(trip => trip.route).filter(name => !ROUTES.some(route => route.name === name)))];
if (unknown.length) say({ note: `no route called ${unknown.join(', ')} in routing_meter.js: not drawn` });
if (!routes.length && !kinds.includes('timeline')) throw new Error('No trips on the routes asked for');

mkdirSync(outDir, { recursive: true });
const written = [];
const write = async (name, canvas) => {
    const file = path.join(outDir, svg && !name.endsWith('.html') ? name.replace(/\.png$/, '.svg') : name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, typeof canvas === 'string' ? canvas : svg ? canvas.toBuffer() : canvas.toBuffer('image/png'));
    written.push(path.relative(outDir, file));
    say({ wrote: file });
};

const boxes = Object.fromEntries(routes.map(route => [route.name, boxOf(everything.filter(trip => trip.route === route.name), route)]));
// The land of each seed the routes are in: the one given (--land=), or the kept land of that seed.
const givenLand = option('land', null), worlds = new Map();
if (routes.length && !givenLand && kinds.some(kind => kind !== 'timeline')) {
    for (const seed of new Set(routes.map(seedOf))) {
        const seedBoxes = routes.filter(route => seedOf(route) === seed).map(route => boxes[route.name]);
        const land = await landForMaps({ seed, boxes: seedBoxes, make: !flag('no-make-land'), report: say });
        if (land.note) say({ note: land.note });
        if (!land.world) throw new Error(land.note);
        worlds.set(seed, land.world);
    }
}
const worldOf = route => givenLand ?? worlds.get(seedOf(route));
const roundsLine = compareFiles.length ? `${roundName} against ${compareFiles.map(f => path.basename(f).replace(/\.json$/, '')).join('+')}` : roundName;

for (const route of routes) {
    const box = boxes[route.name];
    const land = await readLand(worldOf(route), box);
    const routeTrips = everything.filter(trip => trip.route === route.name);
    const groups = groupTrips(routeTrips, by);
    const note = `${roundsLine} · ${routeTrips.length} trips${land.missing ? ` · ${land.missing} chunks of land not made, drawn as a check` : ''}`;
    if (kinds.includes('map')) await write(`${route.name}-map.png`, routeMap({ land, box, route, groups, title: route.label, note, svg, scale }));
    if (kinds.includes('profile')) await write(`${route.name}-profile.png`, profile({ land, route, groups, title: `${route.label}: height along the way`, svg }));
    if (kinds.includes('heat')) await write(`${route.name}-heat.png`, heat({ land, box, route, groups, title: `${route.label}: where the time went`, svg, scale }));
    if (kinds.includes('diff') && compareFiles.length) {
        const now = groups.find(group => group.key === roundName), then = groups.find(group => group.key !== roundName);
        if (now && then) await write(`${route.name}-diff.png`, difference({ land, box, route, now, before: then, title: `${route.label}: where the time went, against ${then.key}`, svg, scale }));
    }
    if (kinds.includes('closeups')) {
        const events = routeTrips.flatMap(trip => trip.events.filter(e => ['death', 'short', 'stall', 'fall', 'dither', 'snapshot'].includes(e.kind)).map(event => ({ event, trip })))
            .sort((a, b) => a.event.rank - b.event.rank)
            // A snapshot already shown beside a worse event of its trip (within ten seconds) gets no close-up of its own.
            .filter(({ event, trip }, i, all) => event.kind !== 'snapshot'
                || !all.slice(0, i).some(other => other.trip === trip && other.event.kind !== 'snapshot' && Math.abs((other.event.t ?? 0) - (event.t ?? 0)) <= 10));
        for (const [i, { event, trip }] of events.slice(0, closeupCount).entries()) {
            const title = `${route.label}: ${event.kind} · ${tripName(trip)}`;
            const canvas = await closeUp({ land, event, trip, others: routeTrips.filter(other => other !== trip), title, svg });
            await write(`closeups/${route.name}-${i + 1}-${event.kind}.png`, canvas);
        }
    }
    if (kinds.includes('html')) {
        const { viewerPage } = await import('../helpers/route_map/viewer.js');
        await write(`${route.name}.html`, await viewerPage({ land, box, route, groups, title: route.label, note }));
    }
}
if (kinds.includes('timeline') && everything.length) {
    const shown = everything.filter(trip => !wanted || wanted.includes(trip.route));
    await write('timeline.png', timeline({ groups: groupTrips(shown, by), title: `Every trip over its time · ${roundsLine}`, svg }));
}

// A page with every picture in the folder (this run's and any drawn there before), to look through them in a
// browser.
const inFolder = (dir, prefix = '') => readdirSync(dir, { withFileTypes: true }).flatMap(entry => (entry.isDirectory()
    ? inFolder(path.join(dir, entry.name), `${prefix}${entry.name}/`) : [`${prefix}${entry.name}`])).sort();
const present = inFolder(outDir);
const images = present.filter(file => /\.(png|svg)$/.test(file));
const pages = present.filter(file => file.endsWith('.html') && file !== 'index.html');
const escape = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
writeFileSync(path.join(outDir, 'index.html'), `<!DOCTYPE html><meta charset="utf-8"><title>${escape(roundsLine)}</title>
<style>body{background:#191919;color:#efefef;font:14px system-ui,sans-serif;margin:24px}a{color:#84b9f3}img{max-width:100%;display:block;margin:8px 0 28px}h2{margin-top:32px;font-size:15px}</style>
<h1>${escape(roundsLine)}</h1>
${pages.length ? `<p>Pages to look round in: ${pages.map(file => `<a href="${escape(file)}">${escape(file.replace(/\.html$/, ''))}</a>`).join(' · ')}</p>` : ''}
${images.map(file => `<h2>${escape(file)}</h2><a href="${escape(file)}"><img src="${escape(file)}" alt="${escape(file)}" loading="lazy"></a>`).join('\n')}
`);
say({ status: 'done', dir: outDir, wrote: written.length, index: path.join(outDir, 'index.html') });
