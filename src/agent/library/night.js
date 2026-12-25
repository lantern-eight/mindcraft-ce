// SPDX-License-Identifier: CC0-1.0
// The night, by the game's clock: a day is 24,000 ticks, 20 of them a second, from sunrise. A player reads it off the
// sky; the server sends it to every player.

const DAY = 24000;
/** Dusk: the sun is going down, and half a minute later it is night. Before this, on the same day, it is day. */
export const DUSK = 12000;
/** From here a bed can be slept in, and hostile mobs soon come up in the open; until NIGHT_ENDS. */
export const NIGHT_FALLS = 12542;
/** The sun is up again: beds no longer take anyone, and the undead in the open begin to burn. */
export const NIGHT_ENDS = 23460;

/** The time of day in ticks, 0 to 23,999, or null when the server hasn't said yet. */
export function timeOfDay(bot) {
    const time = bot?.time?.timeOfDay;
    return Number.isFinite(time) ? ((time % DAY) + DAY) % DAY : null;
}

/** Whether it is night. Not known is not night. */
export function isNight(bot) {
    const time = timeOfDay(bot);
    return time !== null && time >= NIGHT_FALLS && time < NIGHT_ENDS;
}

/** How long the night still lasts, in milliseconds: 0 by day. */
export function msToMorning(bot) {
    return isNight(bot) ? (NIGHT_ENDS - timeOfDay(bot)) * 50 : 0;
}
