// SPDX-License-Identifier: CC0-1.0
// The night, by the game's clock: a day is 24,000 ticks, 20 of them a second, from sunrise. A player reads it off the
// sky; the server sends it to every player.

const DAY = 24000;
/** Dusk: the sun is going down, and half a minute later it is night. Before this, on the same day, it is day. */
export const DUSK = 12000;
/** Evening: two minutes before dusk, when a player with nowhere to sleep sees to it. */
export const EVENING = DUSK - 2400;
/** From here a bed can be slept in, and hostile mobs soon come up in the open; until NIGHT_ENDS. */
export const NIGHT_FALLS = 12542;
/** Three minutes before that: time to think of the night, and to walk home. */
export const NIGHT_NEARS = NIGHT_FALLS - 3600;
/** The sun is up again: beds no longer take anyone, and the undead in the open begin to burn. */
export const NIGHT_ENDS = 23460;
/** Half a minute into the day: what burns in the sun has burned by then, and far fewer mobs are about than at sunrise. */
export const CLEAR_MORNING = 600;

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

/** How long until the night is over, in milliseconds, from the evening on: 0 by day. */
export function msToMorning(bot) {
    const time = timeOfDay(bot);
    return time !== null && time >= EVENING && time < NIGHT_ENDS ? (NIGHT_ENDS - time) * 50 : 0;
}
