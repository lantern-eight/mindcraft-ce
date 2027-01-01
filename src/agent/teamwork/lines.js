// SPDX-License-Identifier: CC0-1.0
// What the two bots of a team are told of each other, in words.
import { whereFrom } from '../library/where.js';

const FRESH_MS = 90_000, OLDEST_MS = 10 * 60_000, HURT = 10;

/** What a helper is told of whom it helps, with its standing instructions. */
export const helperText = lead => `You help ${lead}, another bot, who leads. What ${lead} tells you counts as what a player asks of you, and a person's word goes first. `
    + `What you answer ${lead} reaches ${lead} alone, and wakes nobody. What ${lead} has you do is among your goals already, older orders beside newer ones, until you complete or remove it, and ${lead} is told which.`;

/** "40 s", "12 min", "3 h". */
export function forHowLong(ms) {
    const seconds = Math.round(ms / 1000), minutes = Math.round(seconds / 60);
    return seconds < 60 ? `${seconds} s` : minutes < 120 ? `${minutes} min` : `${Math.round(minutes / 60)} h`;
}

/** Whether what another bot told of itself still holds, as far as that goes for where it is and what it does. */
export const isFresh = (told, now = Date.now()) => Boolean(told?.state) && now - told.at <= FRESH_MS;

function doingWords({ kind, what, since }, me, now) {
    const long = forHowLong(Math.max(0, now - since));
    switch (kind) {
        case 'dead': return 'dead';
        case 'stopped': return `told to stop ${long} ago`;
        case 'follow': return `following ${what === me ? 'you' : what ?? 'a player'} for ${long}`;
        case 'lost': return `lost sight of ${what === me ? 'you' : what} ${long} ago`;
        case 'job': return `${what ? `at "${what}"` : 'at a job'} for ${long}`;
        case 'goals': return `no job under way for ${long}`;
        default: return `nothing to do for ${long}`;
    }
}

/** "Last order: "get 3 wool", not done after 12 min.", with a space before it; nothing when none was given. */
function orderWords(orders, now) {
    if (!orders?.length) return '';
    const words = orders.map(({ text, at, state, since, waits, why }) => `"${text}", ${{
        begun: `begun ${forHowLong(Math.max(0, now - since))} ago`,
        open: `not done after ${forHowLong(Math.max(0, now - at))}${waits ? `, waits for: ${waits}` : ''}`, done: `done ${forHowLong(Math.max(0, now - since))} ago`,
        'given up': `given up ${forHowLong(Math.max(0, now - since))} ago${why ? ` (${why})` : ''}`, stopped: 'stopped by you',
    }[state]}`);
    return ` ${words.length > 1 ? 'Orders' : 'Last order'}: ${words.join('; ')}.`;
}

/**
 * How another bot of the team is, in one line. What it told long ago is told with how long ago that was, and then not at all.
 * @param {string} name
 * @param {string} what - who it is to this bot: "your helper"
 * @param {{state: object|null, at: number}|null} told - what it told last (state.js), and when
 * @param {object} now
 * @param {string} now.me - this bot's name
 * @param {{x: number, y: number, z: number}} now.here
 * @param {string} now.dimension
 * @param {number} now.now - the clock's time
 * @param {boolean} now.inGame - whether that bot is in the game
 * @param {boolean} [now.needs] - whether what it lacks is told too
 * @returns {string|null}
 */
export function teamLine(name, what, told, { me, here, dimension, now, inGame, needs = false }) {
    if (!inGame) return `${name}, ${what}, is not in the game.`;
    const age = now - (told?.at ?? -Infinity), { state } = told ?? {};
    if (!state || age > OLDEST_MS) return null;
    const then = age > FRESH_MS ? now - age : now;
    const where = state.dimension === dimension ? whereFrom(here, state.at) : `in the ${state.dimension.replace(/^.*:/, '').replace(/^the_/, '').replaceAll('_', ' ')}`;
    const rests = { bed: 'in bed', shelter: 'shut in a shelter' }[state.rests];
    return `${name}, ${what}${age > FRESH_MS ? `, as of ${forHowLong(age)} ago` : ''}: ${[
        rests, doingWords(state.doing, me, then), where,
        ...(needs ? [state.health <= HURT && state.health > 0 && `health ${state.health} of 20`, ...state.lacks.map(thing => `no ${thing}`)] : []),
    ].filter(Boolean).join(', ')}.${needs ? orderWords(state.orders, then) : ''}`;
}
