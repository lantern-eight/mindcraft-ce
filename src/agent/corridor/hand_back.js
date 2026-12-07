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

// Health and food (of 20) at or under which the bot is hurt or hungry.
export const LOW_HEALTH = 6;
export const LOW_FOOD = 6;
// Night, by the time of day: from when mobs start to spawn until the sky lightens.
const NIGHT_FROM = 13000, NIGHT_TO = 23000;
// Night counts only with this many blocks still to go: the end of a walk is finished in the dark.
export const NIGHT_LEFT = 150;
// The way on is much longer than it looked when it costs this many times what was left of the first plan, and
// this many blocks more.
export const LONGER = 1.4;
export const LONGER_BY = 64;
// How near another player must come to count.
export const PLAYER_NEAR = 12;

/**
 * What the walk would hand the trip back for now, each as a key and the words for it.
 * @param {object} now
 * @param {number} [now.health], [now.food] - of 20
 * @param {number} [now.timeOfDay] - ticks of the day
 * @param {number} now.left - blocks to go, flat
 * @param {number} [now.toGo] - what the plan says the rest of the way costs
 * @param {number} [now.planned] - what the first plan of the trip said this much of the way would cost
 * @param {string[]} [now.players] - other players within PLAYER_NEAR, as the bot perceives them
 * @returns {Map<string, string>}
 */
export function reasonsNow({ health, food, timeOfDay, left, toGo, planned, players = [] }) {
    const reasons = new Map();
    if (Number.isFinite(health) && health <= LOW_HEALTH) reasons.set('hurt', `it is hurt (${Math.round(health)} of 20 health)`);
    if (Number.isFinite(food) && food <= LOW_FOOD) reasons.set('hungry', `it is hungry (${Math.round(food)} of 20 food)`);
    const t = Number.isFinite(timeOfDay) ? ((timeOfDay % 24000) + 24000) % 24000 : null;
    if (t !== null && t >= NIGHT_FROM && t < NIGHT_TO && left >= NIGHT_LEFT) {
        reasons.set('night', 'night has fallen');
    }
    if (Number.isFinite(toGo) && Number.isFinite(planned) && planned > 0 && toGo >= planned * LONGER && toGo - planned >= LONGER_BY) {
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
