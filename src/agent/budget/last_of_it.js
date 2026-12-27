// SPDX-License-Identifier: CC0-1.0
// The last of a usage limit, kept back so that the bot isn't left standing in the open without a model: when it is nearly
// used up no job goes on, and the bot gets somewhere safe, which is plain code. What is left is for answers to people.

const LAST_MS = 5 * 60_000;     // how much sooner than it would run out, as fast as it went lately
const LATELY_MS = 15 * 60_000;
const SAMPLE_MS = 10_000;
const LEAST = 0.01, MOST = 0.1; // of the limit: what is kept back at the least, and at the most
const TRY_MS = 60_000, TRY_MOST_MS = 8 * 60_000; // between two tries to get safe

/**
 * @param {object} options
 * @param {object} options.usage - the usage meter
 * @param {() => object|null} options.place - who gets the bot safe (SAFE_PLACE, nights/points.js)
 * @param {() => boolean} options.free - whether nobody has the bot do something that needs no model
 * @param {() => number} [options.now]
 */
export function createLastOfIt({ usage, place, free, now = Date.now }) {
    const samples = new Map(); // limit -> [{ at, used }]
    const waived = new Set();  // limits somebody set anew while they were kept back: go on, they say
    const kept = new Set();    // what this has kept back
    let away = false, tryAt = 0, pause = TRY_MS, looked = -Infinity;

    /** Whether so little is left of a limit that it is over in a few minutes. */
    function nearlyOver({ name, limit, used, share }) {
        const past = (samples.get(name) ?? []).filter(({ at }) => now() - at <= LATELY_MS);
        samples.set(name, past);
        const first = past[0], ms = first ? now() - first.at : 0;
        const rate = ms >= 60_000 ? Math.max(0, used - first.used) / ms : 0;
        if (now() - (past.at(-1)?.at ?? -Infinity) >= SAMPLE_MS) past.push({ at: now(), used });
        const keep = Math.min(Math.max(rate * LAST_MS / limit, LEAST), MOST);
        return share < 1 && 1 - share <= keep;
    }

    return {
        /** Looks at the limits and at the bot. Whether the rest is being kept back. */
        look() {
            const where = place();
            if (!where?.needed()) return this.keeps();
            if (now() - looked >= 1000) {
                looked = now();
                for (const limit of usage.limits()) {
                    const { name, share } = limit;
                    if (kept.has(name) && !usage.kept.has(name)) { kept.delete(name); if (share >= 0.8) waived.add(name); }
                    if (share < 0.5) waived.delete(name);
                    if (nearlyOver(limit) && !waived.has(name) && !kept.has(name)) { usage.keepRest(name); kept.add(name); }
                }
            }
            if (usage.available()) {
                if (away) where.over();
                away = false;
                pause = TRY_MS;
                tryAt = 0;
                return false;
            }
            away = true;
            if (where.safe()) { pause = TRY_MS; tryAt = 0; }
            else if (now() >= tryAt && free()) {
                where.go();
                tryAt = now() + pause;
                pause = Math.min(pause * 2, TRY_MOST_MS);
            }
            return this.keeps();
        },
        /** Whether a rest is kept back: the limit isn't reached yet, and answers still go out. */
        keeps() {
            if (!usage.kept.size) return false;
            try { usage.checkLimits(); return true; } catch { return false; }
        },
    };
}
