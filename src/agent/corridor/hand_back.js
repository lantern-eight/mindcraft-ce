// SPDX-License-Identifier: CC0-1.0
// When a long walk stops and hands the trip back to whoever sent the bot, and why.
//
// A long walk takes minutes, and a lot can change on the way: the bot gets hurt or hungry, night falls with
// most of the way still to go, the way turns out much longer than it looked, or someone turns up. A player
// sent on an errand stops and thinks again then; a bot that walks on regardless arrives in the dark, starving,
// or never. So between legs the walk looks for such a change, and when it finds one it stops and says why,
// and the model decides: go on (the same command again), eat, shelter, or do something else.
//
// Only a change counts: what was already so when the trip began (setting out at night, say) was the model's
// to weigh when it sent the bot. And a trip is handed back once: sent on again, it goes on to the end.

import { shownHealth } from '../library/health.js';

// The limits, as `topography_handback` names them: the one list a long walk's hand-back goes by, whichever
// planner walks it (this corridor walk, or the route over Cartography's map). These are the defaults; the
// setting, in settings.js or a profile, moves any of them, and null or false turns that check off.
export const LIMITS = Object.freeze({
    lowHealth: 6,          // health (of 20) at or under which the bot is hurt
    lowFood: 6,            // food (of 20) at or under which it is hungry
    nightStart: 13000,     // night, by the time of day: from when mobs start to spawn
    nightEnd: 23000,       // until the sky lightens
    nightLongTrip: 150,    // night counts only with this many blocks still to go: the end of a walk is finished in the dark
    rerouteFactor: 1.4,    // the way on is much longer than it looked when it costs this many times what was left of the first plan
    rerouteExtra: 64,      // and this many blocks more
    playerNear: 12,        // how near another player must come to count
});
export const LOW_HEALTH = LIMITS.lowHealth, LOW_FOOD = LIMITS.lowFood, NIGHT_LEFT = LIMITS.nightLongTrip;
export const LONGER = LIMITS.rerouteFactor, LONGER_BY = LIMITS.rerouteExtra, PLAYER_NEAR = LIMITS.playerNear;

/**
 * The hand-back limits: LIMITS with each `topography_handback` given laid over them in turn, settings first and
 * then the bot's profile, key by key. A number replaces a limit; null or false turns off the check that limit
 * decides (for the night, any of its three; for a longer way, either of its two). Other keys are kept as they
 * are, for a route over the map, which has checks of its own; other values are left out.
 * @param {...object} layers - `topography_handback` values, lowest first
 * @returns {{[key: string]: number|null}}
 */
export function handBackLimits(...layers) {
    const limits = { ...LIMITS };
    for (const given of layers) {
        if (!given || typeof given !== 'object') continue;
        for (const [key, value] of Object.entries(given)) {
            if (value === null || value === false) limits[key] = null;
            else if (Number.isFinite(value)) limits[key] = value;
        }
    }
    return limits;
}

/**
 * What the walk would hand the trip back for now, each as a key and the words for it.
 * @param {object} now
 * @param {number} [now.health], [now.food] - of 20
 * @param {number} [now.timeOfDay] - ticks of the day
 * @param {number} now.left - blocks to go, flat
 * @param {number} [now.toGo] - what the plan says the rest of the way costs
 * @param {number} [now.planned] - what the first plan of the trip said this much of the way would cost
 * @param {string[]} [now.players] - other players within the `playerNear` limit, as the bot perceives them
 * @param {object} [now.limits] - the limits to go by (handBackLimits)
 * @returns {Map<string, string>}
 */
export function reasonsNow({ health, food, timeOfDay, left, toGo, planned, players = [], limits = LIMITS }) {
    const reasons = new Map();
    const { lowHealth, lowFood, nightStart, nightEnd, nightLongTrip, rerouteFactor, rerouteExtra } = limits;
    if (lowHealth !== null && Number.isFinite(health) && health <= lowHealth) reasons.set('hurt', `it is hurt (${shownHealth(health)} of 20 health)`);
    if (lowFood !== null && Number.isFinite(food) && food <= lowFood) reasons.set('hungry', `it is hungry (${Math.round(food)} of 20 food)`);
    const t = Number.isFinite(timeOfDay) ? ((timeOfDay % 24000) + 24000) % 24000 : null;
    if (t !== null && nightStart !== null && nightEnd !== null && nightLongTrip !== null && t >= nightStart && t < nightEnd && left >= nightLongTrip) {
        reasons.set('night', 'night has fallen');
    }
    if (rerouteFactor !== null && rerouteExtra !== null && Number.isFinite(toGo) && Number.isFinite(planned) && planned > 0
        && toGo >= planned * rerouteFactor && toGo - planned >= rerouteExtra) {
        reasons.set('longer', `the way on has turned out about ${(toGo / planned).toFixed(1)} times as long as it first looked`);
    }
    for (const name of players) reasons.set(`player:${name}`, `${name} is near`);
    return reasons;
}

/**
 * Keeps one trip's watch for a reason to hand it back.
 * @param {Map<string, string>} atStart - the reasons there were when the trip began, which don't count
 * @returns {{check: (now: Map<string, string>) => string|null, handedBack: boolean}}
 */
export function handBackWatch(atStart) {
    const watch = {
        handedBack: false,
        /** The words for the first new reason, once per trip; null while there is none. */
        check(now) {
            if (watch.handedBack) return null;
            for (const [key, words] of now) {
                if (atStart.has(key)) continue;
                watch.handedBack = true;
                return words;
            }
            return null;
        },
    };
    return watch;
}

/** The text that hands the trip back. */
export const handBackText = (reason, left) =>
    `Stopped the walk with ${Math.round(left)} blocks to go: ${reason}. To go on, give the same command again; or do something about it first.`;
