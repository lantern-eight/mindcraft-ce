// SPDX-License-Identifier: CC0-1.0
// Tells when a bot is in trouble it will not get out of by itself, for whoever runs it. Plain code: it is told what
// happens, second by second, and answers with what has begun and what is over.
//
// - `trapped`: it has not got more than a few blocks from one spot in ten minutes of trying to.
// - `death_loop`: it keeps dying.
// - `locked_out`: its models can't be asked: every request fails, or a usage limit holds them back.
// - `stalled`: it has a job or a goal, and has done nothing about it for ten minutes.
//
// Each is raised once, and cleared when what it is about has passed.

const MINUTE = 60_000;
/** What each alarm waits for. */
export const LIMITS = Object.freeze({
    trappedMs: 10 * MINUTE, trappedBlocks: 8, trappedWalks: 3, trappedStuckMs: 5 * MINUTE, walkedBlocks: 4,
    deaths: 3, deathsMs: 10 * MINUTE,
    lockedMs: 3 * MINUTE, lockedRequests: 5,
    stalledMs: 10 * MINUTE,
});
/** The kinds of alarm, in the order a report lists them. */
export const ALARMS = Object.freeze(['trapped', 'death_loop', 'locked_out', 'stalled']);

// The models whose answers the bot can't go on without. A memory summary that fails holds nothing up.
const NEEDED = new Set(['brain', 'task', 'conversation']);
// Time that says nothing about whether the bot can get away: it isn't trying to.
const NOT_TRYING = new Set(['idle', 'hiding', 'dead', 'thinking']);

const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const minutes = ms => `${Math.round(ms / MINUTE)} min`;
const at = pos => pos.map(Math.floor).join(', ');

export class Alarms {
    /**
     * @param {object} [options]
     * @param {(alarm: {kind: string, state: 'raised'|'cleared', text: string, since: number}) => void} [options.tell] -
     *   told of each alarm as it is raised and as it is cleared; `since` is when the trouble began
     * @param {() => number} [options.now]
     * @param {object} [options.limits]
     */
    constructor({ tell = () => {}, now = Date.now, limits = {} } = {}) {
        this.tell = tell;
        this.now = now;
        this.limits = { ...LIMITS, ...limits };
        this.standing = new Map();
        this.deaths = [];
        this.failing = new Map(); // role -> { times, since, words } since its last good answer
        this.limitSince = null;
        this.quietSince = null;
        this.spot = null;
    }

    raise(kind, text, since) {
        if (this.standing.has(kind)) return;
        const alarm = { kind, state: 'raised', text, since };
        this.standing.set(kind, alarm);
        this.tell(alarm);
    }

    clear(kind, text) {
        const alarm = this.standing.get(kind);
        if (!alarm) return;
        this.standing.delete(kind);
        this.tell({ kind, state: 'cleared', text, since: alarm.since });
    }

    /** The bot has died. */
    died() {
        const now = this.now(), { deaths, deathsMs } = this.limits;
        this.deaths = [...this.deaths.filter(time => now - time < deathsMs), now];
        this.spot = null; // it comes back somewhere else
        this.clear('trapped', 'It died, and is out of there.');
        if (this.deaths.length >= deaths) this.raise('death_loop', `It died ${this.deaths.length} times in ${minutes(deathsMs)}.`, this.deaths[0]);
    }

    /** A request to a model has ended: well, or with an error. One that was called off says nothing, and isn't told. */
    asked(role, error = null) {
        if (!NEEDED.has(role)) return;
        if (!error) {
            this.failing.delete(role);
            return;
        }
        const known = this.failing.get(role) ?? { times: 0, since: this.now() };
        this.failing.set(role, { ...known, times: known.times + 1, words: String(error?.message ?? error).slice(0, 200) });
    }

    /** A walk has ended. `blocks` is how far from where it began. */
    walked(blocks, arrived) {
        if (!this.spot) return;
        if (blocks >= this.limits.walkedBlocks) this.spot = null;
        else if (!arrived) this.spot.failed++;
    }

    /**
     * The state of things now, once a second.
     * @param {object} look
     * @param {string} look.activity - what the time since the last look went on (activity.js)
     * @param {number} look.ms - how long that was
     * @param {number[]|null} look.pos
     * @param {boolean} look.wanted - whether there is a job or an open goal
     * @param {string|null} [look.limit] - what holds requests back (a usage limit), in words, or null
     */
    look({ activity, ms, pos, wanted, limit = null }) {
        const now = this.now();
        this.lookAtSpot(activity, ms, pos);
        if (this.standing.has('death_loop') && now - this.deaths.at(-1) >= this.limits.deathsMs) this.clear('death_loop', `It has stayed alive for ${minutes(this.limits.deathsMs)}.`);
        this.lookAtModels(limit);
        // One that can't ask its models has nothing to go on with, and has an alarm of its own.
        const quiet = wanted && activity === 'idle' && !this.standing.has('locked_out');
        this.quietSince = quiet ? this.quietSince ?? now : null;
        if (this.quietSince === null) this.clear('stalled', 'It is doing something again.');
        else if (now - this.quietSince >= this.limits.stalledMs) this.raise('stalled', `It has something to do, and has done nothing for ${minutes(this.limits.stalledMs)}.`, this.quietSince);
    }

    lookAtSpot(activity, ms, pos) {
        if (!pos) return;
        const { trappedMs, trappedBlocks, trappedWalks, trappedStuckMs } = this.limits;
        if (this.spot && apart(pos, this.spot.pos) > trappedBlocks) this.spot = null;
        if (!this.spot) {
            this.clear('trapped', 'It has got away.');
            this.spot = { pos, since: this.now(), tried: 0, stuck: 0, failed: 0 };
        }
        if (NOT_TRYING.has(activity)) return;
        const { spot } = this;
        spot.tried += ms;
        if (activity === 'stuck') spot.stuck += ms;
        if (spot.tried < trappedMs || (spot.failed < trappedWalks && spot.stuck < trappedStuckMs)) return;
        this.raise('trapped', `It has tried to get away from ${at(spot.pos)} for ${minutes(spot.tried)}: `
            + `${spot.failed} walks got nowhere, and it was stuck for ${minutes(spot.stuck)}.`, spot.since);
    }

    lookAtModels(limit) {
        const now = this.now(), { lockedMs, lockedRequests } = this.limits;
        this.limitSince = limit ? this.limitSince ?? now : null;
        const role = [...this.failing].find(([, { times, since }]) => times >= lockedRequests && now - since >= lockedMs);
        if (role) this.raise('locked_out', `Its ${role[0]} model has failed ${role[1].times} times in a row: ${role[1].words}`, role[1].since);
        else if (limit && now - this.limitSince >= lockedMs) this.raise('locked_out', `It can't ask its models: ${limit}`, this.limitSince);
        else if (!role && !limit) this.clear('locked_out', 'Its models answer again.');
    }
}
