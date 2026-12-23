// SPDX-License-Identifier: CC0-1.0
// What went wrong in a round of route trips, counted: the checks behind tests/live/round_check.js.
//
// A round's arrivals and times say how it went; they don't say how a trip that arrived got there. A trip can
// arrive after standing trapped in a hole for a minute, or dying twice in a row at the same cliff, and its time
// hides it among the slow ones. These count, for each trip, the spells it stood trapped, the deaths that came
// in a loop, and the digs, placings, swims and failed corridor legs it made, so two rounds can be put side by
// side and a change that made trips worse in one of those ways is flagged, even where the times look the same.
//
// It reads only the trip records the routing head-to-head writes (a fleet round's trips), so it can be run on
// any round, old ones included. No game, no model.

// A trapped spell: this long with the bot never more than TRAPPED_REACH blocks from where the spell began.
export const TRAPPED_S = 20;
export const TRAPPED_REACH = 2;
// The track is one sample a second; a jump of this many blocks between samples is a respawn after a death.
const RESPAWN_JUMP = 32;
// Deaths this close together are a loop: the bot died, came back the same way, and died again.
export const LOOP_S = 90;
// A round is flagged against another when a share or a count per trip has got this much worse, and by at least
// the floor, so that one more dig in a round of two trips is no alarm.
const WORSE = 1.5;
const FLOORS = { trappedSeconds: 20, dug: 5, placeTries: 5, waterSeconds: 20, failedLegs: 2 };

const distance = (a, b) => Math.hypot(a[1] - b[1], a[2] - b[2], a[3] - b[3]);

/**
 * The spells a trip stood trapped: [start s, end s, x, y, z] of each. The track's first and last samples are
 * where the trip began and ended, and a trip that arrived stood at the goal: a spell ending at the end of the
 * track of a trip that arrived is not counted.
 * @param {object} trip - a trip record ({ track: [[t, x, y, z, doing], ...], arrived })
 * @returns {number[][]}
 */
export function trappedSpells(trip, { seconds = TRAPPED_S, reach = TRAPPED_REACH } = {}) {
    const track = trip.track ?? [];
    const spells = [];
    let i = 0;
    while (i < track.length) {
        let j = i + 1;
        // A respawn ends a spell: the bot standing at the spawn point after it is not trapped where it died.
        while (j < track.length && distance(track[i], track[j]) <= reach) j++;
        const last = track[j - 1];
        const atEnd = j === track.length && trip.arrived;
        if (last[0] - track[i][0] >= seconds && !atEnd) {
            spells.push([track[i][0], last[0], ...track[i].slice(1, 4).map(Math.round)]);
            i = j;
        } else {
            i++;
        }
    }
    return spells;
}

/** When a trip's bot came back from a death, by the track's jumps: seconds into the trip. */
export function respawnsOf(trip) {
    const track = trip.track ?? [];
    const times = [];
    for (let i = 1; i < track.length; i++) {
        if (track[i][0] - track[i - 1][0] <= 3 && distance(track[i - 1], track[i]) > RESPAWN_JUMP) times.push(track[i][0]);
    }
    return times;
}

/** How many deaths of a trip came within LOOP_S of the one before. */
export function loopedDeaths(trip, { seconds = LOOP_S } = {}) {
    const times = respawnsOf(trip);
    let looped = 0;
    for (let i = 1; i < times.length; i++) if (times[i] - times[i - 1] <= seconds) looped++;
    return looped;
}

/**
 * Everything counted for one trip.
 * @param {object} trip - a trip record
 */
export function checkTrip(trip) {
    const spells = trappedSpells(trip);
    return {
        arrived: Boolean(trip.arrived),
        seconds: trip.seconds ?? 0,
        trapped: spells.length,
        trappedSeconds: spells.reduce((sum, [from, to]) => sum + to - from, 0),
        spells,
        deaths: Math.max(trip.deaths ?? 0, respawnsOf(trip).length),
        loopedDeaths: loopedDeaths(trip),
        dug: trip.dug ?? 0,
        placeTries: trip.placeTries ?? 0,
        waterSeconds: trip.waterSeconds ?? 0,
        failedLegs: trip.corridor?.failed?.length ?? 0,
        stuckResets: trip.resets?.stuck ?? 0,
    };
}

export const COUNTS = ['trapped', 'trappedSeconds', 'deaths', 'loopedDeaths', 'dug', 'placeTries', 'waterSeconds', 'failedLegs', 'stuckResets'];

/**
 * The trips of a round in groups, by edition, route and leg, with their counts summed, and all of them as one
 * group per edition.
 * @param {object[]} trips
 * @returns {Map<string, {trips: number, arrived: number, secondsMid: number, secondsSlowest: number, [count: string]: number}>}
 */
export function summarize(trips) {
    const groups = new Map();
    const add = (key, check) => {
        let group = groups.get(key);
        if (!group) groups.set(key, group = { trips: 0, arrived: 0, times: [], ...Object.fromEntries(COUNTS.map(c => [c, 0])) });
        group.trips++;
        if (check.arrived) { group.arrived++; group.times.push(check.seconds); }
        for (const count of COUNTS) group[count] += check[count];
    };
    for (const trip of trips) {
        const check = checkTrip(trip);
        add(groupOf(trip), check);
        add(`${trip.edition} all`, check);
    }
    for (const group of groups.values()) {
        const times = group.times.sort((a, b) => a - b);
        group.secondsMid = times.length ? times[Math.floor(times.length / 2)] : null;
        group.secondsSlowest = times.length ? times.at(-1) : null;
        delete group.times;
    }
    return groups;
}

/** The group a trip is counted in. A run that gave no result never got there: it is a miss of the way there. */
export const groupOf = trip => `${trip.edition} ${trip.route} ${trip.leg ?? 'there'}`;

/**
 * A round's trips parted by whether the round or release it is compared with has their group too. Only those of
 * groups both have are compared, and only they go into an edition's total: a route made since would weigh on one
 * side alone. The rest are new, with nothing yet to compare with.
 * @param {object[]} trips
 * @param {(key: string) => boolean} has - whether the other side has a group
 * @returns {{shared: object[], fresh: object[]}}
 */
export function partShared(trips, has) {
    const parts = { shared: [], fresh: [] };
    for (const trip of trips) parts[has(groupOf(trip)) ? 'shared' : 'fresh'].push(trip);
    return parts;
}

/**
 * Where one round did worse than another, group by group: fewer arrivals, any deaths in a loop it didn't have,
 * or more of a count per trip by WORSE and by at least its floor.
 * @returns {{key: string, what: string}[]}
 */
export function worseThan(round, other) {
    const flags = [];
    for (const [key, group] of round) {
        const was = other.get(key);
        if (!was) continue;
        const share = g => g.arrived / g.trips;
        if (share(group) < share(was)) flags.push({ key, what: `arrived ${group.arrived}/${group.trips} against ${was.arrived}/${was.trips}` });
        if (group.loopedDeaths > 0 && group.loopedDeaths / group.trips > was.loopedDeaths / was.trips) {
            flags.push({ key, what: `${group.loopedDeaths} deaths in a loop against ${was.loopedDeaths}` });
        }
        for (const [count, floor] of Object.entries(FLOORS)) {
            const now = group[count] / group.trips, before = was[count] / was.trips;
            if (now > before * WORSE && now - before >= floor) {
                flags.push({ key, what: `${count} ${Math.round(now)} a trip against ${Math.round(before)}` });
            }
        }
    }
    return flags;
}
