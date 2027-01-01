// SPDX-License-Identifier: CC0-1.0
// When the Brain is told that a night is over: a job or a goal it had for the night doesn't always end with news. It is told
// once the morning is clear: a shelter is opened by then, and not at sunrise with the night's mobs still about. A bot nobody
// ever gave anything to do is left alone, and a helper hears of it when it spent the night as it was ordered to.
import { CLEAR_MORNING, EVENING, NIGHT_ENDS, NIGHT_FALLS } from '../library/night.js';

export function createMorning() {
    let night = false, ordered = null; // whether a night went by that the Brain knows nothing of, and its short order for it
    return {
        /** The Brain is at something: it sees the time of day for itself. */
        asked() { night = false; },
        /**
         * Whether the Brain is to be told now. To be asked every few seconds.
         * @param {object} now
         * @param {number|null} now.time - the time of day, in ticks
         * @param {boolean} now.free - nothing is under way, the bot is in no shelter, and the Brain may be asked
         * @param {boolean} now.job - a job of the Task's is under way, whose end is told
         * @param {string|null} now.order - the short order under way, by its id
         * @param {string|null} now.last - the last job or order that ended
         * @param {boolean} now.worked - the bot has had a job or a goal
         * @param {boolean} now.helper
         */
        due({ time, free, job, order, last, worked, helper }) {
            if (time === null) return false;
            if (time >= NIGHT_FALLS && time < NIGHT_ENDS) {
                night = true;
                ordered = order;
                return false;
            }
            if (!night || time >= NIGHT_ENDS || time < CLEAR_MORNING) return false;
            const over = job || (time >= EVENING && time < NIGHT_FALLS);
            if (!over && !free) return false;
            night = false;
            return !over && worked && (!helper || (ordered !== null && ordered === last));
        },
    };
}
