// SPDX-License-Identifier: CC0-1.0
// What the two bots of a team are told of each other, in words.

/** What a helper is told of whom it helps, with its standing instructions. */
export const helperText = lead => `You help ${lead}, another bot, who leads. What ${lead} tells you counts as what a player asks of you, and a person's word goes first. `
    + `What you answer ${lead} reaches ${lead} alone, and wakes nobody.`;

/** "40 s", "12 min", "3 h". */
export function forHowLong(ms) {
    const seconds = Math.round(ms / 1000), minutes = Math.round(seconds / 60);
    return seconds < 60 ? `${seconds} s` : minutes < 120 ? `${minutes} min` : `${Math.round(minutes / 60)} h`;
}
