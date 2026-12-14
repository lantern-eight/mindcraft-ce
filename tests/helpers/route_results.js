// SPDX-License-Identifier: CC0-1.0
// Each release's route round, kept in the repository: tests/live/route_results.json.
//
// A round of route trips lives in server_data/, which isn't tracked and is cleared after 30 days, so a release
// would have nothing to compare its routes with once the last release's round is gone. Each release keeps a
// short record of its round here instead: what it ran on (the libraries, the view, the planner, the kit), and for
// each edition, route and leg the trips, the arrivals, the times, and the counts tests/helpers/round_check.js
// makes (trapped, deaths, digs, placings, swims, failed legs). `round_check.js <round> --against=release`
// compares a round with the last release recorded.
//
// A record is a yardstick, not a check: a trip over natural land can miss, and the times depend on the machines
// and how busy they were. It names no machine, only how many there were: the file is public.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { baselineOf } from './release_baseline.js';
import { summarize } from './round_check.js';

export const RESULTS_FILE = 'tests/live/route_results.json';

// What a group keeps, in this order: the trips and arrivals, the times of those that arrived, and the counts.
const KEPT = ['trips', 'arrived', 'secondsMid', 'secondsSlowest', 'deaths', 'loopedDeaths', 'trapped', 'trappedSeconds',
    'dug', 'placeTries', 'waterSeconds', 'failedLegs', 'stuckResets'];

const keep = group => Object.fromEntries(KEPT.map(key => [key, typeof group[key] === 'number' ? Math.round(group[key]) : group[key] ?? null]));

/**
 * The record of a round for a release.
 * @param {object} round - a fleet round's file, as read ({ trips, libraries, routeRuns, ... })
 * @param {object} about - { release, date, gameVersions: { java, bedrock } }
 */
export function recordOf(round, { release, date, gameVersions = {} }) {
    const trips = round.trips ?? [];
    const first = trips[0] ?? {};
    const groups = summarize(trips);
    const editions = {};
    for (const [key, group] of groups) {
        const [edition, route, leg] = key.split(' ');
        const entry = editions[edition] ??= { all: null, routes: {} };
        if (route === 'all') entry.all = keep(group);
        else entry.routes[`${route} ${leg}`] = keep(group);
    }
    for (const entry of Object.values(editions)) {
        entry.routes = Object.fromEntries(Object.entries(entry.routes).sort(([a], [b]) => a.localeCompare(b)));
    }
    const libraries = Object.fromEntries(Object.entries(round.libraries ?? {}).map(([edition, set]) => [edition, set.pins ?? []]));
    return {
        release, date,
        game_versions: Object.fromEntries(Object.keys(editions).map(edition => [edition, gameVersions[edition] ?? null])),
        libraries,
        contender: first.contender ?? null,
        view: first.view ?? null,
        planner: first.planner ?? null,
        kit: first.kit ?? null,
        night: Boolean(first.night),
        // A trip that doesn't say had none: route trips were made without the threat reflexes before they said.
        reflexes: Boolean(first.reflexes),
        trips_per_route: Number(round.routeRuns) || null,
        machines: new Set(trips.map(trip => trip.machine).filter(Boolean)).size,
        editions,
    };
}

/** The recorded releases, oldest first. */
export function readResults(file = RESULTS_FILE) {
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).releases ?? [] : [];
}

/**
 * Adds a release's record, in place of one recorded before for the same release and view.
 * @returns {object[]} the releases now recorded
 */
export function addResult(record, file = RESULTS_FILE) {
    const releases = readResults(file).filter(r => r.release !== record.release || r.view !== record.view);
    releases.push(record);
    writeFileSync(file, `${JSON.stringify({ releases }, null, 2)}\n`);
    return releases;
}

/**
 * The release recorded with this view to compare a round with, or null: `release`'s own record once it is
 * released, the last one before it while it is being made (release_baseline.js).
 */
export function lastRecorded(releases, { release = null, view = 'narrow', released = false } = {}) {
    return baselineOf(releases.filter(r => r.view === view), release, { released });
}

/** A record's groups in the shape summarize gives, keyed "edition route leg" and "edition all", to compare with. */
export function groupsOf(record) {
    const groups = new Map();
    for (const [edition, entry] of Object.entries(record.editions ?? {})) {
        for (const [routeLeg, group] of Object.entries(entry.routes)) groups.set(`${edition} ${routeLeg}`, group);
        if (entry.all) groups.set(`${edition} all`, entry.all);
    }
    return groups;
}
