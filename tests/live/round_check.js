// SPDX-License-Identifier: CC0-1.0
// What went wrong in a round of route trips, counted, and where it did worse than another round. No model calls
// and no game: it reads the trip records a round already wrote (tests/helpers/round_check.js says what it counts).
//   node tests/live/round_check.js <round> [--against=<round>] [--routes=highland,canyon] [--trips]
// A round is a fleet round's name (server_data/fleet-rounds/<name>/<name>.json) or the path of such a file, or
// of a routing head-to-head's --out file. --against flags the groups (edition, route, leg) where the round did
// worse; --trips lists every trip that stood trapped or died in a loop, with where and its log.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { checkTrip, summarize, worseThan, TRAPPED_S, LOOP_S } from '../helpers/round_check.js';

const args = process.argv.slice(2);
const option = name => args.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const named = args.filter(a => !a.startsWith('--'));
if (named.length !== 1) {
    console.log('usage: node tests/live/round_check.js <round> [--against=<round>] [--routes=a,b] [--trips]');
    process.exit(2);
}

function load(name) {
    const file = existsSync(name) ? name : path.join('server_data', 'fleet-rounds', name, `${name}.json`);
    if (!existsSync(file)) throw new Error(`no round at ${file}`);
    const routes = option('routes')?.split(',');
    const trips = JSON.parse(readFileSync(file, 'utf8')).trips ?? [];
    return trips.filter(trip => !routes || routes.includes(trip.route));
}

// Against another round, only the routes and legs both ran are counted, so the totals for an edition compare
// like with like.
const groupOf = trip => `${trip.edition} ${trip.route} ${trip.leg}`;
let trips = load(named[0]), others = option('against') ? load(option('against')) : null;
if (others) {
    const shared = new Set(trips.map(groupOf).filter(key => others.some(trip => groupOf(trip) === key)));
    trips = trips.filter(trip => shared.has(groupOf(trip)));
    others = others.filter(trip => shared.has(groupOf(trip)));
}
const round = summarize(trips);
const against = others ? summarize(others) : null;

const columns = [['arrived', 9], ['mid s', 6], ['trapped', 8], ['trap s', 7], ['deaths', 7], ['looped', 7], ['dug', 5],
    ['placed', 7], ['swim s', 7], ['failed', 7], ['stuck', 6]];
const cells = g => [`${g.arrived}/${g.trips}`, g.secondsMid ?? '-', g.trapped, Math.round(g.trappedSeconds), g.deaths,
    g.loopedDeaths, g.dug, g.placeTries, Math.round(g.waterSeconds), g.failedLegs, g.stuckResets];
console.log(`${'group'.padEnd(28)}${columns.map(([name, width]) => name.padStart(width)).join('')}`);
const keys = [...round.keys()].sort((a, b) => (a.endsWith(' all') - b.endsWith(' all')) || a.localeCompare(b));
for (const key of keys) {
    const row = cells(round.get(key)).map((cell, i) => String(cell).padStart(columns[i][1])).join('');
    const was = against?.get(key);
    const then = was ? `   was ${cells(was).slice(0, 2).join(' ')}` : '';
    console.log(`${key.padEnd(28)}${row}${then}`);
}
console.log(`(trapped: ${TRAPPED_S} s or more within a couple of blocks; looped: a death within ${LOOP_S} s of the last)`);

if (against) {
    const flags = worseThan(round, against);
    console.log(flags.length ? `\nWorse than ${option('against')}:` : `\nNothing worse than ${option('against')}.`);
    for (const { key, what } of flags) console.log(`  ${key}: ${what}`);
}

if (args.includes('--trips')) {
    console.log('');
    for (const trip of trips) {
        const check = checkTrip(trip);
        if (!check.trapped && !check.loopedDeaths) continue;
        const spells = check.spells.map(([from, to, x, y, z]) => `${Math.round(to - from)} s at ${x},${y},${z} from ${Math.round(from)} s`);
        console.log(`${trip.edition} ${trip.route} ${trip.leg} run ${trip.run}${trip.arrived ? '' : ' (missed)'}: ${spells.join('; ')}`
            + `${check.loopedDeaths ? `; ${check.loopedDeaths} deaths in a loop` : ''}${trip.log ? `\n  ${trip.log}` : ''}`);
    }
}
