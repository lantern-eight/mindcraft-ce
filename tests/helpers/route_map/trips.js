// SPDX-License-Identifier: CC0-1.0
// The trips a route map draws, read from the files the routing head-to-head writes: a fleet round
// (server_data/<round>.json), one run of routing_head_to_head.js (--out=), or a replay (routing_replay.js
// --out=). Each trip is put in one shape, with its way as points and what happened on it as events with
// places, so the drawing never has to know which file it came from.
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** Reads round files into trips. Each trip keeps its file's name as `source`. */
export function loadRounds(files) {
    const trips = [];
    for (const file of files) {
        const json = JSON.parse(readFileSync(file, 'utf8'));
        trips.push(...tripsOf(json, path.basename(file).replace(/\.json$/, '')));
    }
    return trips;
}

/** The trips in one round file's JSON, each with its way (`path`) and `events`, and the round's name. */
export function tripsOf(json, source) {
    return (json.trips ?? []).filter(trip => trip.track?.length && !trip.error).map((trip, i) => {
        const out = {
            ...trip, source, id: `${source}#${i}`,
            edition: trip.edition ?? json.edition ?? 'java', contender: trip.contender ?? json.contender ?? null,
            leg: trip.leg ?? 'there',
        };
        out.path = pathOf(out);
        out.events = eventsOf(out);
        return out;
    });
}

/**
 * A trip's way as points {t, x, y, z, doing}: the replay's track a second apart when there is one, else the
 * head-to-head's, five seconds apart. Positions are block positions of the feet.
 */
export function pathOf(trip) {
    const points = (trip.fineTrack?.length ? trip.fineTrack : trip.track).map(([t, x, y, z, doing]) => ({ t, x, y, z, doing: doing ?? '' }));
    // The track's labels come from the five-second track even when the finer one is drawn.
    if (trip.fineTrack?.length && trip.track?.length) for (const point of points) point.doing = labelAt(trip.track, point.t);
    return points;
}

function labelAt(track, t) {
    let label = '';
    for (const [at, , , , doing] of track) { if (at > t) break; label = doing ?? ''; }
    return label;
}

/** Where a trip was at a time, between its points. */
export function positionAt(points, t) {
    if (!points.length) return null;
    if (t <= points[0].t) return points[0];
    for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        if (t <= b.t) {
            const f = b.t > a.t ? (t - a.t) / (b.t - a.t) : 1;
            return { t, x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f, doing: a.doing };
        }
    }
    return points.at(-1);
}

/**
 * What happened on a trip, each with a place: stalls, dithers (moving without getting nearer), long falls,
 * deaths, refused blocks, where stretching toward the goal ended, the replay's snapshots of the blocks round the
 * bot, and where a trip that
 * didn't arrive ended. `rank` orders them for close-ups, worst first.
 */
export function eventsOf(trip) {
    const events = [];
    const at = t => positionAt(trip.path, t);
    const add = (kind, rank, t, place, detail) => {
        if (!place || ![place.x, place.z].every(Number.isFinite)) return;
        events.push({ kind, rank, t: t ?? null, x: place.x, y: place.y, z: place.z, detail });
    };
    const point = ([x, y, z]) => ({ x, y, z });
    for (const death of trip.deathsSaid ?? []) {
        const t = death.way?.at(-1)?.[0] ?? trip.seconds;
        add('death', 0, t, death.at ? point(death.at) : at(t), { said: death.said, fell: death.fell, doing: death.doing, planned: death.planned, way: death.way });
    }
    if (!trip.arrived && !trip.deaths) add('short', 1, trip.seconds, trip.path.at(-1), { left: trip.left, seconds: trip.seconds, texts: trip.texts });
    for (const stall of trip.stalls ?? []) {
        add('stall', 2 + 1 / (1 + (stall.seconds ?? 0)), stall.t, point(stall.at), {
            seconds: stall.seconds, onGround: stall.onGround, inWater: stall.inWater, controls: stall.controls, doing: stall.doing,
            route: (stall.route ?? []).filter(Array.isArray), resets: stall.resets, routes: stall.routes, misbelieved: stall.misbelieved,
        });
    }
    for (const fall of trip.falls ?? []) {
        add('fall', 3, fall.t, point(fall.landed), { from: fall.at, landed: fall.landed, drop: Math.round((fall.at[1] - fall.landed[1]) * 10) / 10, inWater: fall.inWater, doing: fall.doing, route: fall.route });
    }
    for (const dither of trip.dithers ?? []) {
        add('dither', 4, dither.t, point(dither.at), { seconds: dither.seconds, left: dither.left, box: dither.box, goals: dither.goals, resets: dither.resets });
    }
    for (const fail of trip.placeFails ?? []) add('refused', 5, fail.t, point(fail.cell), { kind: fail.kind, against: fail.against, error: fail.error });
    for (const end of trip.stretchEnds ?? []) add('stretch', 6, end.t, at(end.t), { why: end.why, left: end.left, walked: end.walked });
    for (const shot of trip.snapshots ?? []) {
        add('snapshot', 7, shot.t, point(shot.at), { why: shot.why, yaw: shot.yaw, feet: shot.feet, palette: shot.palette, cells: shot.cells });
    }
    return events;
}

/** How trips are grouped into sets, each with its own colour: by round when there are several, else contender, else edition. */
export function chooseGrouping(trips) {
    const count = key => new Set(trips.map(trip => trip[key])).size;
    if (count('source') > 1) return 'source';
    if (count('contender') > 1) return 'contender';
    return 'edition';
}

const ORDER = { edition: ['java', 'bedrock'], contender: ['ours', 'stock', 'theirs', 'together'] };

/** The sets of trips, in a fixed order (so a set keeps its colour whatever else is drawn): [{key, trips}]. */
export function groupTrips(trips, by) {
    const groups = new Map();
    for (const trip of trips) {
        const key = String(trip[by] ?? 'unknown');
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(trip);
    }
    const order = ORDER[by];
    const rank = key => (order?.includes(key) ? order.indexOf(key) : (order?.length ?? 0));
    // Rounds keep the order they were named in; editions and contenders a fixed one.
    return [...groups.entries()].sort((a, b) => (by === 'source' ? 0 : rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0])))
        .map(([key, list]) => ({ key, trips: list }));
}

/** The box (inclusive block bounds) holding a route's ends and every trip on it, with room round it. */
export function boxOf(trips, route, pad = 96) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    const take = (x, z) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); };
    if (route) { take(route.from[0], route.from[2]); take(route.to[0], route.to[2]); }
    for (const trip of trips) for (const p of trip.path) take(p.x, p.z);
    return { x0: Math.floor(x0 - pad), z0: Math.floor(z0 - pad), x1: Math.ceil(x1 + pad), z1: Math.ceil(z1 + pad) };
}

/** How far along a route's straight line a place is, from its start, in blocks, and how far off the line. */
export function along(route, x, z) {
    const [fx, , fz] = route.from, [tx, , tz] = route.to;
    const dx = tx - fx, dz = tz - fz, length = Math.hypot(dx, dz) || 1;
    return { along: ((x - fx) * dx + (z - fz) * dz) / length, across: ((x - fx) * dz - (z - fz) * dx) / length, length };
}

/**
 * Seconds spent in each cell of a box, over a set of trips: each stretch between two points of a trip
 * shares its time out along the way it went, a block at a time, so a trip tracked every five seconds leaves
 * a line, not a row of dots. Cells are `cell` blocks across.
 * @returns {{width, height, cell, seconds: Float32Array, trips: number}}
 */
export function timeSpent(trips, box, cell = 2) {
    const width = Math.ceil((box.x1 - box.x0 + 1) / cell), height = Math.ceil((box.z1 - box.z0 + 1) / cell);
    const seconds = new Float32Array(width * height);
    const put = (x, z, s) => {
        const cx = Math.floor((x - box.x0) / cell), cz = Math.floor((z - box.z0) / cell);
        if (cx >= 0 && cx < width && cz >= 0 && cz < height) seconds[cz * width + cx] += s;
    };
    for (const trip of trips) {
        const points = trip.path;
        for (let i = 1; i < points.length; i++) {
            const a = points[i - 1], b = points[i], dt = b.t - a.t;
            if (dt <= 0) continue;
            // A jump of more than a sprint's worth is a respawn or a teleport: its time is put where it landed.
            const distance = Math.hypot(b.x - a.x, b.z - a.z);
            if (distance > dt * 12) { put(b.x, b.z, dt); continue; }
            const steps = Math.max(1, Math.ceil(distance));
            for (let k = 0; k < steps; k++) {
                const f = (k + 0.5) / steps;
                put(a.x + (b.x - a.x) * f, a.z + (b.z - a.z) * f, dt / steps);
            }
        }
    }
    return { width, height, cell, seconds, trips: trips.length };
}

/** Spreads a grid's values over their neighbours (a box blur, twice), so nearby time reads as one patch. */
export function smooth(values, width, height, radius = 2) {
    let from = values;
    for (let pass = 0; pass < 2; pass++) {
        const to = new Float32Array(values.length);
        for (let z = 0; z < height; z++) for (let x = 0; x < width; x++) {
            let sum = 0, n = 0;
            for (let dz = -radius; dz <= radius; dz++) for (let dx = -radius; dx <= radius; dx++) {
                const xx = x + dx, zz = z + dz;
                if (xx < 0 || zz < 0 || xx >= width || zz >= height) continue;
                sum += from[zz * width + xx]; n++;
            }
            to[z * width + x] = sum / n;
        }
        from = to;
    }
    return from;
}

/** A trip's name for keys and lists: route, leg, run, and its set. */
export function tripName(trip) {
    return `${trip.route} ${trip.leg} #${trip.run ?? '?'} ${trip.edition}${trip.contender && trip.contender !== 'ours' ? ` ${trip.contender}` : ''}${trip.machine ? ` (${trip.machine})` : ''}`;
}

/** The snapshot nearest an event's time, within ten seconds, from the same trip: what was round the bot then. */
export function snapshotNear(trip, event) {
    if (event.kind === 'snapshot') return event;
    return trip.events.filter(e => e.kind === 'snapshot' && Math.abs((e.t ?? 0) - (event.t ?? 0)) <= 10)
        .sort((a, b) => Math.abs(a.t - event.t) - Math.abs(b.t - event.t))[0] ?? null;
}

/** The route planned last before a time, from a replay's plans: [[x, y, z]...], or []. */
export function planAt(trip, t) {
    return (trip.plans ?? []).filter(plan => plan.t <= (t ?? 0)).at(-1)?.path ?? [];
}

/**
 * The trips with each machine's name swapped for a label that says nothing about who runs it, so the pictures
 * and pages can be passed on as they are. A machine is labelled by its place in the fleet file ("machine 2" for
 * the second listed), so the same machine has the same number in every round; a machine can pin its own
 * label there instead ("label"), which then stays put when the file's order changes. A machine the file doesn't
 * list is "machine ?", never its name. With `realNames`, the names are kept, for looking alone.
 * @param {object[]} trips
 * @param {Array<{name: string, label?: string}>} machines - the fleet file's machines, in its order
 * @param {{realNames?: boolean}} [options]
 */
export function labelMachines(trips, machines = [], { realNames = false } = {}) {
    if (realNames) return trips;
    const labels = new Map(machines.map((machine, i) => [machine.name, machine.label ?? `machine ${i + 1}`]));
    return trips.map(trip => (trip.machine ? { ...trip, machine: labels.get(trip.machine) ?? 'machine ?' } : trip));
}
