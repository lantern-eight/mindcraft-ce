// SPDX-License-Identifier: CC0-1.0
// When a bot with a bed goes to it by itself: plain code over how the bot stands.
//
// A player with a bed is in it as the night falls, whatever they were at: slept through, a night is over in seconds. So the
// bot sets out in time to be there then. It doesn't leave what a player asked for, it lets a fight or a mob close by come to
// an end first, and among others it lies down only when that can count. When somebody else goes to bed later on, it gets up
// for that from wherever it waits for the morning.
import { EVENING, NIGHT_ENDS, NIGHT_FALLS } from '../library/night.js';

const TICKS_A_BLOCK = 12.5; // over rough ground a bot makes 1.6 blocks a second
const PUT_DOWN = 100;       // ticks to find a place for a bed and to put it down, or to step up to one
const WAITS_MS = 20_000;    // how long a mob or a fight holds it up before the night is seen to without a bed
const TRIES = 3;

/**
 * @typedef {object} View
 * @property {number|null} time - the time of day, in ticks
 * @property {{blocks?: number}|null} bed - the bed it would take: how far off, or carried
 * @property {boolean} counts - whether its lying down can have the night skipped
 * @property {boolean} [called] - somebody else has gone to bed, and waits for it
 * @property {boolean} forPlayer - at work on what someone asked for
 * @property {boolean} busy - a mode of its own is at something: a fight, a run, a torch
 * @property {boolean} near - a hostile mob close by
 * @property {boolean} shutIn - in a shelter, which is another way through the night
 */

/** The time of day at which the bot sets out for a bed. */
export const leavesAt = bed => Math.max(EVENING, NIGHT_FALLS - PUT_DOWN - Math.ceil((bed.blocks ?? 0) * TICKS_A_BLOCK));

export function createBedtime({ now = Date.now } = {}) {
    let over = false, heldUp = null, tries = 0; // `over`: it has been to bed tonight, or tried to and gave it up
    return {
        /** Whether it goes to no bed any more tonight, unless somebody else calls it to one. */
        get isOver() { return over || tries >= TRIES; },
        /** Whether it goes to none at all any more. */
        get isSpent() { return tries >= TRIES; },
        /** Whether a fight or a mob has kept it from its bed for longer than it waits. */
        get isHeldUp() { return heldUp !== null && now() - heldUp >= WAITS_MS; },
        /** It went to bed, or tried to. Cut short by a fight, it tries again when that is over. */
        tried({ cutShort = false } = {}) { over = !cutShort; tries++; },
        forget() { over = false; heldUp = null; tries = 0; },
        /** @param {View} view @returns {'go'|'soon'|null} whether it goes now, or will in a while */
        due({ time, bed, counts, called = false, forPlayer, busy, near, shutIn }) {
            if (tries >= TRIES || ((over || shutIn) && !called) || !bed || !counts || forPlayer || time === null || time < EVENING || time >= NIGHT_ENDS) return null;
            if (time < leavesAt(bed)) return 'soon';
            if (!busy && !near) { heldUp = null; return 'go'; }
            heldUp ??= now();
            return now() - heldUp < WAITS_MS ? 'soon' : null;
        },
    };
}
