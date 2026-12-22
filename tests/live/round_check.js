// SPDX-License-Identifier: CC0-1.0
// What went wrong in a round of route trips, counted, and where it did worse than another round. No model calls
// and no game: it reads the trip records a round already wrote (tests/helpers/round_check.js says what it counts).
//   node tests/live/round_check.js <round> [--against=<round>|release] [--routes=highland,canyon] [--trips] [--risky] [--record]
// A round is a fleet round's name (server_data/fleet-rounds/<name>/<name>.json) or the path of such a file, or
// of a routing head-to-head's --out file. --against flags the groups (edition, route, leg) where the round did
// worse; --against=release compares with a release recorded in tests/live/route_results/, with the same view:
// the one this checkout is built on, or, on the "Release X" commit, the one before X (release_baseline.js). --trips lists every trip that stood trapped or died in a loop, with where and its log.
// A route the other side hasn't got is new: its rows are shown apart, and count in no total.
// --risky reads the round's risky trips (fleet.js --risky), which it keeps apart, in place of its own.
// --record keeps the round in tests/live/route_results/ as this release's (the version in package.json):
// run on the release's full route round, for the "Release X" commit (tests/helpers/route_results.js). A round that
// didn't make two trips of each route is refused.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { checkTrip, summarize, worseThan, groupOf, partShared, COUNTS, TRAPPED_S, LOOP_S } from '../helpers/round_check.js';
import { recordOf, readResults, addResult, lastRecorded, groupsOf, unevenRound, RESULTS_DIR } from '../helpers/route_results.js';
import { isReleased, recordRefusal } from '../helpers/release_baseline.js';
import { GAME_VERSION } from '../helpers/game_version.js';

const args = process.argv.slice(2);
const option = name => args.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const named = args.filter(a => !a.startsWith('--'));
if (named.length !== 1) {
    console.log('usage: node tests/live/round_check.js <round> [--against=<round>|release] [--routes=a,b] [--trips] [--risky] [--record]');
    process.exit(2);
}

const fileOf = name => existsSync(name) ? name : path.join('server_data', 'fleet-rounds', name, `${name}.json`);
function readRound(name) {
    const file = fileOf(name);
    if (!existsSync(file)) throw new Error(`no round at ${file}`);
    return JSON.parse(readFileSync(file, 'utf8'));
}

function load(name) {
    const routes = option('routes')?.split(',');
    const round = readRound(name);
    return ((args.includes('--risky') ? round.riskyTrips : round.trips) ?? []).filter(trip => !routes || routes.includes(trip.route));
}

const release = JSON.parse(readFileSync('package.json', 'utf8')).version;
const released = isReleased(release);

// The Bedrock server names its version as the bot connects, in each trip's log; Java's is the one the tests play.
function bedrockVersion(trips) {
    for (const trip of trips) {
        if (trip.edition !== 'bedrock' || !trip.log || !existsSync(trip.log)) continue;
        const found = readFileSync(trip.log, 'utf8').match(/Connecting over .*version (\d+(?:\.\d+)+)/);
        if (found) return found[1];
    }
    return null;
}

if (args.includes('--record')) {
    const refused = recordRefusal(release, { released });
    if (refused) throw new Error(refused);
    const round = readRound(named[0]);
    if (round.slow) throw new Error('Not recorded: its runs were slowed on purpose (--slow)');
    const uneven = unevenRound(round);
    if (uneven) throw new Error(`Not recorded: ${uneven}`);
    const record = recordOf(round, { release, date: new Date().toISOString().slice(0, 10),
        gameVersions: { java: GAME_VERSION, bedrock: bedrockVersion(round.trips ?? []) } });
    addResult(record);
    console.log(`Recorded ${named[0]} for ${release} (${record.view} view) in ${RESULTS_DIR}/.`);
}

// Against another round, only the routes and legs both ran are counted, so the totals for an edition compare
// like with like.
let trips = load(named[0]), fresh = [];
let against = null, againstName = option('against');
if (againstName === 'release') {
    // The release to compare with, recorded with the round's own view: its groups for the routes and legs both have, and
    // their counts summed for each edition (the times of a group don't add up, so an edition's are left out).
    const view = trips[0]?.view ?? 'narrow';
    const last = lastRecorded(readResults(), { release, view, released });
    if (!last) throw new Error(`no release recorded with the ${view} view in ${RESULTS_DIR}/`);
    againstName = `release ${last.release}`;
    // A release recorded before records said whether the reflexes were on had its trips made without them.
    const reflexes = Boolean(trips[0]?.reflexes), then = Boolean(last.reflexes);
    if (reflexes !== then) console.log(`Note: this round's trips were made ${reflexes ? 'with' : 'without'} the threat reflexes, `
        + `${last.release}'s ${then ? 'with' : 'without'} them. Water and lava routes may differ for that alone; `
        + `${then ? 'a round with them' : 'a round with --no-reflexes'} compares like with like.\n`);
    const recorded = groupsOf(last);
    ({ shared: trips, fresh } = partShared(trips, key => recorded.has(key)));
    against = new Map();
    for (const key of new Set(trips.map(groupOf))) {
        const group = recorded.get(key);
        against.set(key, group);
        const edition = key.split(' ')[0];
        const all = against.get(`${edition} all`) ?? { trips: 0, arrived: 0, secondsMid: null, ...Object.fromEntries(COUNTS.map(c => [c, 0])) };
        all.trips += group.trips; all.arrived += group.arrived;
        for (const count of COUNTS) all[count] += group[count] ?? 0;
        against.set(`${edition} all`, all);
    }
} else if (againstName) {
    let others = load(againstName);
    const mine = new Set(trips.map(groupOf)), theirs = new Set(others.map(groupOf));
    ({ shared: trips, fresh } = partShared(trips, key => theirs.has(key)));
    others = others.filter(trip => mine.has(groupOf(trip)));
    against = summarize(others);
}
const round = summarize(trips);

const columns = [['arrived', 9], ['mid s', 6], ['trapped', 8], ['trap s', 7], ['deaths', 7], ['looped', 7], ['dug', 5],
    ['placed', 7], ['swim s', 7], ['failed', 7], ['stuck', 6]];
const cells = g => [`${g.arrived}/${g.trips}`, g.secondsMid ?? '-', g.trapped, Math.round(g.trappedSeconds), g.deaths,
    g.loopedDeaths, g.dug, g.placeTries, Math.round(g.waterSeconds), g.failedLegs, g.stuckResets];
console.log(`${'group'.padEnd(28)}${columns.map(([name, width]) => name.padStart(width)).join('')}`);
const show = groups => {
    const keys = [...groups.keys()].sort((a, b) => (a.endsWith(' all') - b.endsWith(' all')) || a.localeCompare(b));
    for (const key of keys) {
        const row = cells(groups.get(key)).map((cell, i) => String(cell).padStart(columns[i][1])).join('');
        const was = against?.get(key);
        const then = was ? `   was ${cells(was).slice(0, 2).join(' ')}` : '';
        console.log(`${key.padEnd(28)}${row}${then}`);
    }
};
show(round);
console.log(`(trapped: ${TRAPPED_S} s or more within a couple of blocks; looped: a death within ${LOOP_S} s of the last)`);

if (against) {
    const flags = worseThan(round, against);
    console.log(flags.length ? `\nWorse than ${againstName}:` : `\nNothing worse than ${againstName}.`);
    for (const { key, what } of flags) console.log(`  ${key}: ${what}`);
}

if (fresh.length) {
    console.log(`\nNew since ${againstName}, with nothing to compare with and counted in no total:`);
    show(new Map([...summarize(fresh)].filter(([key]) => !key.endsWith(' all'))));
}

if (args.includes('--trips')) {
    console.log('');
    for (const trip of [...trips, ...fresh]) {
        const check = checkTrip(trip);
        if (!check.trapped && !check.loopedDeaths) continue;
        const spells = check.spells.map(([from, to, x, y, z]) => `${Math.round(to - from)} s at ${x},${y},${z} from ${Math.round(from)} s`);
        console.log(`${trip.edition} ${trip.route} ${trip.leg} run ${trip.run}${trip.arrived ? '' : ' (missed)'}: ${spells.join('; ')}`
            + `${check.loopedDeaths ? `; ${check.loopedDeaths} deaths in a loop` : ''}${trip.log ? `\n  ${trip.log}` : ''}`);
    }
}
