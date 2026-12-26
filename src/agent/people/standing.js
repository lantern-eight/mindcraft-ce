// SPDX-License-Identifier: CC0-1.0
// What someone is to the bot. It follows from evidence alone: how many days it has known them, and what they did. Each
// deed weighs less as time goes by, a blow sooner than a kindness. Nothing else moves it, so no deed counts twice.
import { DAY_MS } from '../../utils/days.js';

const START = 50, A_DAY_KNOWN = 2, MOST_FOR_DAYS = 20;

/** What each kind of deed weighs, and in how many days that halves. `each`: by how often it was done that day. */
const WEIGHTS = {
    gift: { weight: 5, halfLife: 60 },
    treated: { weight: 5, halfLife: 60, each: deed => deed.value },
    hit: { weight: -4, halfLife: 3, each: deed => deed.times },
    killed: { weight: -25, halfLife: 14, each: deed => deed.times },
};
/** The kinds of deed there are. */
export const DEEDS = Object.keys(WEIGHTS);

const STANDINGS = [
    [85, 'a close friend'],
    [66, 'a friend'],
    [45, 'someone you know'],
    [22, 'someone you are wary of'],
    [-Infinity, 'someone who treats you badly'],
];

/** @returns {string} a few words, to follow "Sam is" */
export function standingOf(person, now) {
    if (person.days < 2 && !person.deeds.length) return 'someone new to you';
    const known = Math.min(MOST_FOR_DAYS, person.days * A_DAY_KNOWN);
    const deeds = person.deeds.reduce((sum, deed) => {
        const { weight, halfLife, each = () => 1 } = WEIGHTS[deed.kind];
        return sum + weight * each(deed) * 0.5 ** ((now - deed.at) / DAY_MS / halfLife);
    }, 0);
    return STANDINGS.find(([least]) => START + known + deeds >= least)[1];
}
