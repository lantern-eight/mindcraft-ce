// SPDX-License-Identifier: CC0-1.0
// The tile map: what the bot knows of the land at the scale a person plans a long walk on.
//
// A person crossing country doesn't plan block by block. They think in pieces of land: "the lake is that way,
// the slope on the left can be walked, I tried the gully and it was a dead end". This is that picture, in
// tiles of 16 blocks. For a tile it may hold a survey (how high the ground stands at a few spots in it, and
// where it is water), and for a crossing from one tile to the next, in that direction, whether the bot has
// walked it and whether a walk across it failed.
//
// Everything here is a price, never a wall. A crossing costs its length, less when the bot has walked it,
// more when the ground climbs, drops away, is water, or was tried and failed. A tile the bot hasn't seen is
// taken to stand as high as the surveyed tiles beside it: a gap in what was seen of a mountain is more
// mountain, not a way through. Land with nothing known near it costs its length and no more: it is open
// ground, as fair legs take it. So there is always a way to plan, and what was tried and failed is tried again
// only when everything else is dearer.
//
// This is a plain store. It never touches the game: it is handed positions and what was seen there.

export const TILE = 16;
const AREA = TILE * TILE;
/** In a survey's heights: a column whose ground wasn't seen. */
export const UNSEEN = -32768;
export const WATER = 1, LAVA = 2;
const DIAGONAL = Math.SQRT2;

// What a crossing costs, in blocks of level walking.
const WALKED = 0.6;           // a crossing the bot has walked costs this much of its length
const KEPT = 0.85;            // one on the corridor chosen last time, this much of its cost
// From one column of ground to the next: a block up is a jump (UP), and each block beyond that is a face to
// dig steps into or build up (SHEER_UP), priced at what a bot with nothing in its hands takes over it: a
// few seconds a block, in which it would have walked this far. A few blocks down are stepped or dropped (DOWN), and each block
// beyond DROP is a fall, or a way down to look for (SHEER_DOWN).
const UP = 1;
const SHEER_UP = 16;
const DOWN = 0.25;
const DROP = 3;
const SHEER_DOWN = 2;
const ASIDE = 0.4;            // stepping a column to the side on the way across
const WET = 1.5;              // a block of water: swum, at about the price of two and a half walked
// A block of a way someone laid (a path, a bridge, a road; ground.js): it goes somewhere and is walked without a
// misstep, so a crossing along one costs what a crossing walked before does (WALKED).
const PAVED = WALKED - 1;
const BURNS = 10;             // a block of lava
const FAR = 0.5;              // heights known only from far off count this much
const GENTLE = TILE / 2;      // the rise across a tile that a slope walked without digging makes, at most
// A survey made near by that saw fewer of a tile's columns than this is thin: the foot of a face looked up at,
// or one corner of the tile. Where the tile was seen from far off as well, that height is still what is known
// of the rest of it.
const THIN = AREA / 2;
// A crossing that failed costs this much on top, by why: the walk found no way and went nowhere (`noWay`), it
// walked and got no nearer (`stalled`), or it led underground (`underground`). Failing again doubles it.
const MARKS = { noWay: 160, stalled: 64, underground: 240 };
const MARK_MS = 15 * 60_000;  // how long a failed crossing stays marked
const MARK_MOST = 1280;
const DOUBT = 0.5;            // the share of a mark that the other crossings of the tile it led into get

const DIRECTIONS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const directionOf = (dx, dz) => DIRECTIONS.findIndex(([x, z]) => x === dx && z === dz);

/** The tile a block is in. */
export const tileOf = (x, z) => ({ tx: Math.floor(x / TILE), tz: Math.floor(z / TILE) });
/** A tile as one number, for maps and sets. */
export const tileKey = (tx, tz) => (tx + 32768) * 65536 + (tz + 32768);
/** The eight tiles round a tile. */
export const neighborsOf = (tx, tz) => DIRECTIONS.map(([dx, dz]) => ({ tx: tx + dx, tz: tz + dz }));

/** What stepping from ground at one height onto ground at another costs on top of the step. */
function stepCost(from, to) {
    const d = to - from;
    if (d > 0) return UP + SHEER_UP * Math.max(0, d - 1);
    return DOWN * Math.min(-d, DROP) + SHEER_DOWN * Math.max(0, -d - DROP);
}

/**
 * What a rise or fall spread over a tile's width costs, for heights known only as one figure a tile. A rise
 * of up to GENTLE is a slope, walked a jump at a time; what is over that is a face somewhere in the tile.
 */
function slopeCost(rise) {
    if (rise > 0) return UP * Math.min(rise, GENTLE) + SHEER_UP * Math.max(0, rise - GENTLE);
    return DOWN * Math.min(-rise, DROP * TILE) + SHEER_DOWN * Math.max(0, -rise - DROP * TILE);
}

/** Whether two surveys' columns hold the same. */
function sameColumns(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
}

/** The middle height of the ground seen in a survey, and the share of it that is water; cached on the survey. */
function summaryOf(survey) {
    if (survey.far) return survey;
    if (survey.summary) return survey.summary;
    const seen = [];
    let wet = 0;
    for (let i = 0; i < AREA; i++) {
        if (survey.heights[i] === UNSEEN) continue;
        seen.push(survey.heights[i]);
        if (survey.wet[i] === WATER) wet++;
    }
    seen.sort((a, b) => a - b);
    const thin = survey.farY != null && seen.length < THIN;
    return survey.summary = {
        y: thin ? survey.farY : seen.length ? seen[seen.length >> 1] : null,
        wet: seen.length ? wet / seen.length : 0,
        thin,
    };
}

/**
 * @param {object} [options]
 * @param {() => number} [options.now]
 * @param {number} [options.markMs] - how long a failed crossing stays marked
 */
export function createTileMap({ now = Date.now, markMs = MARK_MS } = {}) {
    const surveys = new Map();  // tile key -> a survey made near by { heights, wet }, or from far off { far, y, wet }
    const grounds = new Map();  // crossing key -> what its ground costs, and what that was worked out from
    const guesses = new Map();  // tile key -> the height guessed for a tile with no survey, as the surveys stand
    let surveyed = 0;           // counts every change to the surveys: what was worked out from them is as old as this
    const walked = new Set();   // crossing keys
    const marks = new Map();    // crossing key -> { cost, until, why, times }

    const crossing = (a, b) => {
        const direction = directionOf(b.tx - a.tx, b.tz - a.tz);
        return direction < 0 ? null : tileKey(a.tx, a.tz) * 8 + direction;
    };
    const markAt = key => {
        const mark = marks.get(key);
        if (mark && mark.until < now()) { marks.delete(key); return null; }
        return mark ?? null;
    };

    /**
     * The columns a walk from the middle of one tile to the middle of the next goes over, row by row: for each
     * of the 16 steps, the survey and the index of each column across the way (16 lanes side by side for a
     * crossing straight across, one for a crossing corner to corner).
     */
    function rowsOf(a, b, sa, sb) {
        const dx = b.tx - a.tx, dz = b.tz - a.tz, rows = [];
        // Along an axis the walk goes from the middle column of the tile left to the middle of the tile entered.
        const along = (d, step) => (d > 0 ? (step < 8 ? [sa, 8 + step] : [sb, step - 8]) : (step < 8 ? [sa, 7 - step] : [sb, 23 - step]));
        for (let step = 0; step < TILE; step++) {
            if (dx && dz) {
                const [survey, x] = along(dx, step), [, z] = along(dz, step);
                rows.push([[survey, z * TILE + x]]);
            } else if (dx) {
                const [survey, x] = along(dx, step);
                rows.push(Array.from({ length: TILE }, (_, lane) => [survey, lane * TILE + x]));
            } else {
                const [survey, z] = along(dz, step);
                rows.push(Array.from({ length: TILE }, (_, lane) => [survey, z * TILE + lane]));
            }
        }
        return rows;
    }

    /**
     * What the ground adds to a walk from the middle of one surveyed tile to the middle of the next: the cheapest
     * line of columns across, which may step a column aside at each step, as a walk goes round a boulder. A
     * column whose ground wasn't seen is taken to be level with the one before it.
     */
    function acrossCost(a, b, sa, sb) {
        const rows = rowsOf(a, b, sa, sb), lanes = rows[0].length;
        let costs = new Float64Array(lanes), heights = new Float64Array(lanes).fill(NaN);
        for (const row of rows) {
            const nextCosts = new Float64Array(lanes), nextHeights = new Float64Array(lanes);
            for (let lane = 0; lane < lanes; lane++) {
                const [survey, index] = row[lane];
                const height = survey ? survey.heights[index] : UNSEEN, kind = survey ? survey.wet[index] : 0;
                const laid = survey?.paved?.[index] === 1;
                let best = Infinity, bestHeight = NaN;
                for (let from = Math.max(0, lane - 1); from <= Math.min(lanes - 1, lane + 1); from++) {
                    const known = height !== UNSEEN && !Number.isNaN(heights[from]);
                    const cost = costs[from] + (from === lane ? 0 : ASIDE) + (known ? stepCost(heights[from], height) : 0);
                    if (cost < best) { best = cost; bestHeight = height === UNSEEN ? heights[from] : height; }
                }
                nextCosts[lane] = best + (kind === LAVA ? BURNS : kind === WATER ? WET : laid ? PAVED : 0);
                nextHeights[lane] = bestHeight;
            }
            costs = nextCosts; heights = nextHeights;
        }
        return Math.min(...costs);
    }

    /**
     * How high a tile with no survey is taken to stand: as high as the surveyed tiles beside it, on average.
     * Land is of a piece, and what hides a tile from view is most often the height in front of it. Null when
     * nothing beside it is known either.
     */
    function guessOf(tx, tz) {
        const key = tileKey(tx, tz);
        if (guesses.has(key)) return guesses.get(key);
        let sum = 0, known = 0;
        for (const [dx, dz] of DIRECTIONS) {
            const beside = surveys.get(tileKey(tx + dx, tz + dz));
            const y = beside ? summaryOf(beside).y : null;
            if (y != null) { sum += y; known++; }
        }
        const guess = known ? sum / known : null;
        guesses.set(key, guess);
        return guess;
    }

    /** What the ground between two tiles adds to a crossing: climbs, drops, water and lava, as far as they are known. */
    function groundCost(a, b) {
        const sa = surveys.get(tileKey(a.tx, a.tz)), sb = surveys.get(tileKey(b.tx, b.tz));
        const ya = sa ? summaryOf(sa).y : guessOf(a.tx, a.tz), yb = sb ? summaryOf(sb).y : guessOf(b.tx, b.tz);
        if (!sa && !sb && (ya === null || yb === null)) return 0;
        const key = crossing(a, b), cached = grounds.get(key);
        if (cached && cached.a === sa && cached.b === sb && (cached.at === surveyed || (sa && sb))) return cached.cost;
        const columns = survey => Boolean(survey) && !survey.far;
        const near = survey => columns(survey) && !summaryOf(survey).thin;
        let cost;
        if (near(sa) && near(sb)) {
            cost = acrossCost(a, b, sa, sb);
        } else {
            // One of the two is known as one height only, seen from far off or guessed, or seen near by only
            // in part: the rise between them is taken as a slope, at less than what ground seen near by
            // costs. What either shows of the way across its own half, column by column, is counted as well.
            cost = ya != null && yb != null ? slopeCost(yb - ya) : 0;
            if (sa?.far) cost += TILE / 2 * WET * sa.wet;
            if (sb?.far) cost += TILE / 2 * WET * sb.wet;
            cost *= FAR;
            if (columns(sa) || columns(sb)) cost += acrossCost(a, b, columns(sa) ? sa : null, columns(sb) ? sb : null);
        }
        grounds.set(key, { a: sa, b: sb, at: surveyed, cost });
        return cost;
    }

    return {
        /**
         * What was seen of a tile's ground. Seen near by: `heights`, for each of its 256 columns (z * 16 + x)
         * the height the ground can be stood on at, or UNSEEN, and `wet`, WATER or LAVA where the column is
         * that, and `paved`, 1 where the ground on top is a way someone laid. Seen from far off (`far`): one height `y` for the whole tile and the share of it that is water
         * (`wet`), which counts for less and never replaces a survey made near by: beside one, only its
         * height is kept (`farY`), for as long as the survey near by is thin.
         */
        survey(tx, tz, survey) {
            const key = tileKey(tx, tz), old = surveys.get(key);
            if (survey.far) {
                const wet = survey.wet ?? 0;
                if (old && !old.far) {
                    if (old.farY === survey.y) return;
                    surveys.set(key, { heights: old.heights, wet: old.wet, paved: old.paved, farY: survey.y });
                } else {
                    if (old && old.y === survey.y && old.wet === wet) return;
                    surveys.set(key, { far: true, y: survey.y, wet });
                }
            } else {
                const wet = survey.wet ?? new Uint8Array(AREA), paved = survey.paved ?? null;
                // The same survey again changes nothing, and what was worked out from the old one stands.
                if (old && !old.far && sameColumns(old.heights, survey.heights) && sameColumns(old.wet, wet)
                    && (old.paved && paved ? sameColumns(old.paved, paved) : old.paved === paved)) return;
                surveys.set(key, { heights: survey.heights, wet, paved, farY: old ? (old.far ? old.y : old.farY) ?? null : null });
            }
            surveyed++;
            guesses.clear();
        },
        surveyOf: (tx, tz) => surveys.get(tileKey(tx, tz)) ?? null,
        /**
         * Where the ground of a tile stands, as far as it was seen: the middle height of what was seen near
         * by, or half a tile's width under the one height seen from far off, since the tile may slope away
         * from its middle. Null for a tile not seen, or with `guessed` the same way under the height guessed
         * for it from the tiles beside it. What lies well under this is a pit, a cave or the foot of a
         * ravine, not the ground the plan counted on.
         */
        groundOf(tx, tz, { guessed = false } = {}) {
            const survey = surveys.get(tileKey(tx, tz));
            if (!survey) {
                const guess = guessed ? guessOf(tx, tz) : null;
                return guess === null ? null : guess - TILE / 2;
            }
            const summary = summaryOf(survey);
            return survey.far || summary.thin ? summary.y - TILE / 2 : summary.y;
        },

        /**
         * The bot went from one tile into the next on foot. The way back counts as walked too, unless it fell:
         * a drop it can't climb is a crossing one way only.
         */
        walkedCrossing(a, b, { fell = false } = {}) {
            const there = crossing(a, b);
            if (there === null) return;
            walked.add(there);
            if (!fell) walked.add(crossing(b, a));
        },
        hasWalked: (a, b) => walked.has(crossing(a, b)),

        /**
         * A walk across this crossing failed. Marks it with a cost for a while, more each time, and the other
         * crossings of the tile it led into with a share of it, and returns the cost.
         * @param {'noWay'|'stalled'|'underground'} why
         */
        mark(a, b, why) {
            const key = crossing(a, b);
            if (key === null) return 0;
            const old = markAt(key);
            const cost = Math.min(MARK_MOST, old ? old.cost * 2 : MARKS[why] ?? MARKS.stalled);
            marks.set(key, { cost, until: now() + markMs, why, times: (old?.times ?? 0) + 1 });
            // What couldn't be crossed is doubtful from the other sides too, at a share of the cost: whatever
            // stopped the walk most likely stands in the tile it was going into, and a wall stops a walk from
            // either side. The way back out of that tile gets the share as well.
            const doubt = { cost: cost * DOUBT, until: now() + markMs, why, times: 0 };
            const doubted = [crossing(b, a), ...neighborsOf(b.tx, b.tz).filter(tile => tile.tx !== a.tx || tile.tz !== a.tz).map(tile => crossing(tile, b))];
            for (const other of doubted) if (!(markAt(other)?.cost >= doubt.cost)) marks.set(other, { ...doubt, times: markAt(other)?.times ?? 0 });
            return cost;
        },
        markOf: (a, b) => markAt(crossing(a, b)),
        /** The crossings marked now, for a trip's record: [from tx, from tz, to tx, to tz, why, cost]. */
        marksNow() {
            const out = [];
            for (const key of [...marks.keys()]) {
                const mark = markAt(key);
                if (!mark) continue;
                const tile = Math.floor(key / 8), [dx, dz] = DIRECTIONS[key % 8];
                const tx = Math.floor(tile / 65536) - 32768, tz = tile % 65536 - 32768;
                out.push([tx, tz, tx + dx, tz + dz, mark.why, mark.cost]);
            }
            return out;
        },

        /**
         * What going from tile `a` into the tile `b` beside it costs, in blocks of level walking.
         * @param {Set<number>|null} [kept] - the crossings of the corridor chosen last time (see crossingKey)
         */
        cost(a, b, kept = null) {
            const key = crossing(a, b);
            const length = a.tx !== b.tx && a.tz !== b.tz ? TILE * DIAGONAL : TILE;
            let cost = walked.has(key) ? length * WALKED : length + groundCost(a, b);
            if (kept?.has(key)) cost *= KEPT;
            return cost + (markAt(key)?.cost ?? 0);
        },
        crossingKey: crossing,
    };
}
