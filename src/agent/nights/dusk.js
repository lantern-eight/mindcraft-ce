// SPDX-License-Identifier: CC0-1.0
// When the night is brought up, and when the bot sees to it by itself: plain code over how the bot stands.
//
//   - At nightfall in the open the Brain is told once, with the facts (`duskNews`).
//   - When it has decided nothing half a minute later and the bot is still in the open, the bot sleeps or shelters by
//     itself. Not in the middle of a job a player asked for or of what it is at by itself (setting a torch), and not beside
//     a player or in the light of a lamp, unless it is in danger there.
//   - A bot that comes back from a death at night with nothing on it shelters at once, however often that happens, and so
//     does one that is badly hurt with mobs about, whatever was decided.
import { DUSK, NIGHT_ENDS, NIGHT_FALLS } from '../library/night.js';

export const DECIDE_MS = 30_000;
const AGAIN_MS = 45_000; // after a try at safety that came to nothing
const SOON_MS = 2_000;   // and after one that a mob cut short

/**
 * @typedef {object} View
 * @property {number|null} time - the time of day, in ticks
 * @property {boolean} plays - survival, in the overworld, with mobs about (not peaceful)
 * @property {boolean} open - what walks about outside can come at the bot: no roof, or a side open
 * @property {boolean} danger - hurt with a hostile in view, or one close
 * @property {boolean} [dire] - badly hurt with a hostile in view: no fight and no job is worth it any more
 * @property {boolean} forPlayer - at work on what someone asked for
 * @property {boolean} [atSomething] - a mode of the bot's own is at something, which is done in a moment
 * @property {boolean} company - a player near, or a lamp
 * @property {boolean} [toBed] - it goes to bed by itself in a moment (bedtime.js)
 * @property {boolean} asks - whether there is a Brain to tell
 */

export function createDusk({ now = Date.now } = {}) {
    let toldAt = null, decidedAt = -Infinity, triedAt = -Infinity, bare = false;
    return {
        /** Whoever decides has said what to do. */
        decided() { decidedAt = now(); },
        /** The bot is back from a death with nothing on it. */
        cameBackBare() { bare = true; triedAt = -Infinity; },
        /**
         * The bot has tried to make itself safe. Cut short (a fight, a run, a shelter it had to open again), it tries again
         * as soon as that is over; a place that offers nothing it leaves alone for a while.
         */
        tried({ safe = false, cutShort = false } = {}) { triedAt = cutShort ? now() - AGAIN_MS + SOON_MS : now(); if (safe) bare = false; },
        forget() { toldAt = null; bare = false; },
        /** @param {View} view @returns {'tell'|'act'|null} what is due now */
        due({ time, plays, open, danger, dire = false, forPlayer, atSomething = false, company, toBed = false, asks }) {
            if (time === null) return null;
            if (time < DUSK || time >= NIGHT_ENDS) { toldAt = null; bare = false; return null; }
            if (!plays || !open) return null;
            const dark = time >= NIGHT_FALLS, again = now() - triedAt >= AGAIN_MS;
            if ((bare || dire) && dark) return again ? 'act' : null;
            if (toBed) return null;
            if (toldAt === null) { toldAt = now(); if (asks) return 'tell'; }
            if (!dark || !again || now() - toldAt < DECIDE_MS || decidedAt >= toldAt) return null;
            return (forPlayer || atSomething || company) && !danger ? null : 'act';
        },
    };
}

const at = p => `${Math.floor(p.x)}, ${Math.floor(p.y)}, ${Math.floor(p.z)}`;
const away = place => `at ${at(place)}, ${Math.round(place.blocks)} blocks away`;

/**
 * What the Brain is told at nightfall.
 * @param {object} facts
 * @param {string|null} facts.bed - the bed the bot has for the night, and whether it goes there by itself or why it is not in it
 * @param {{x, y, z, blocks}|null} facts.home
 * @param {number} facts.blocks - blocks to build with
 * @param {number} facts.food - things to eat
 * @param {number} [facts.rawChicken] - raw chicken, which is not among those
 * @param {{name: string, blocks: number}[]} facts.hostiles - in view, nearest first
 * @param {boolean} facts.player - a player near
 * @param {string[]} [facts.openTo] - for a spot with a roof, the ways it is open
 * @param {boolean} facts.byItself - whether the bot will act if nothing is decided
 */
export function duskNews({ bed, home, blocks, food, rawChicken = 0, hostiles, player, byItself, openTo = [] }) {
    const seen = hostiles.length ? hostiles.slice(0, 3).map(mob => `a ${mob.name.replaceAll('_', ' ')} ${Math.round(mob.blocks)} blocks away`).join(', ') : 'none in view';
    return [
        `Night is falling and ${openTo.length ? `where you are is open (${openTo.join(', ')})` : 'you are out in the open'}. Monsters come up in the dark until morning, about 10 minutes from now.`,
        `${bed ?? 'You know of no bed.'} Home: ${home ? away(home) : 'none that you know of'}. `
            + `Blocks to build with: ${blocks}. Food: ${food || (rawChicken ? `only ${rawChicken} raw chicken` : 0)}. Hostile mobs: ${seen}.${player ? ' A player is near.' : ''}`,
        `Ways through it: sleep (goToBed: it also puts down a bed you carry), home, a hole where you are until morning (shelter: it needs nothing), or what you are at, with the risk of it.`
            + (byItself ? ' With nothing decided, you sleep or dig in by yourself in half a minute.' : ''),
    ].join('\n');
}
