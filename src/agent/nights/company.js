// SPDX-License-Identifier: CC0-1.0
// Who is in bed tonight and who is not, by what a player has of it: the list of who is in the world, who is seen in a bed,
// and how many of how many lie in one, which the game says as people lie down. And whether it does any good that the bot lies
// down: a night is skipped with everybody in bed, or in some worlds with fewer, and some people stay up.
//
// Nobody is told which it is, so the bot finds out as a player does. In a world it knows nothing of it goes to bed with the
// rest. After a night it lay there for nothing it lets somebody else go first for a few nights, and once it has seen a night
// skipped with somebody up it always goes.
import { isNight, timeOfDay } from '../library/night.js';

const DAYBREAK = 600; // ticks: a skipped night is followed by the very start of the day, and one somebody ends by command seldom
const TICK_MS = 50;
export const NIGHTS_OFF = 3; // nights it lets somebody else go first, after one it lay in bed for nothing

const night = time => time !== null && isNight({ time: { timeOfDay: time } });

/**
 * What is known of the others' sleep, for one night after another.
 * @param {object} options
 * @param {() => string[]} options.names - the others in the world
 * @param {() => boolean} [options.lies] - whether the bot itself is in bed
 * @param {(known: {withoutAll: boolean, nightsOff: number}) => void} [options.learned] - told what to keep of this world
 */
export function createCompany({ names, lies = () => false, learned = () => {}, now = Date.now }) {
    const inBed = new Set();
    let count = null;  // the game's last count of tonight: { asleep, of }, to how many it takes
    let fresh = false; // somebody has lain down since the bot last lay there for nothing
    let last = null;   // the last look at the clock: { time, at }
    let known = { withoutAll: false, nightsOff: 0 }; // of this world: whether a night is skipped with somebody up, and how many it lets others go first
    const learn = next => {
        if (next.withoutAll === known.withoutAll && next.nightsOff === known.nightsOff) return;
        known = next;
        learned(known);
    };
    const forget = () => { inBed.clear(); count = null; fresh = false; };
    const someoneLies = () => [...inBed].some(name => names().includes(name)) || (count?.asleep ?? 0) - (lies() ? 1 : 0) > 0;
    /** Whether a night that was skipped took fewer in bed than there are in the world. Where one is enough, Java counts nobody. */
    const tookFewer = () => count === null || count.of <= names().length;
    return {
        /** The game's own count: how many lie in bed, of how many it takes. */
        counted({ asleep, of }) {
            fresh ||= asleep > (count?.asleep ?? 0);
            count = { asleep, of };
        },
        seen(name, isAsleep) {
            fresh ||= isAsleep && !inBed.has(name);
            if (isAsleep) inBed.add(name); else inBed.delete(name);
        },
        forget,
        /** What it knows of this world. */
        get known() { return known; },
        /** What was kept of this world, or nothing. */
        recall(kept) { known = { withoutAll: kept?.withoutAll === true, nightsOff: Math.max(0, Number(kept?.nightsOff) || 0) }; },
        /** The clock, as often as the game tells it: what a night shows that is over. One that is over from one moment to the next was skipped. */
        clock(bot) {
            const time = timeOfDay(bot), was = last;
            // In the Nether and the End nobody hears of who goes to bed.
            last = time === null || !/overworld/.test(bot.game?.dimension ?? 'overworld') ? null : { time, at: now() };
            if (!was || !last || !night(was.time) || night(time)) return;
            const skipped = time < DAYBREAK && (time - was.time + 24000) % 24000 - (last.at - was.at) / TICK_MS >= DAYBREAK;
            if (skipped && names().length) learn({ withoutAll: known.withoutAll || tookFewer(), nightsOff: 0 });
            else if (!skipped) learn({ ...known, nightsOff: Math.max(0, known.nightsOff - 1) });
            forget();
        },
        /** The bot lay in bed, and the night went on. Said before that night is over, the night itself is not one of those off. */
        notSkipped() {
            fresh = false;
            learn({ withoutAll: false, nightsOff: NIGHTS_OFF + (night(last?.time ?? null) ? 1 : 0) });
        },
        /** Whether it counts that the bot lies down now, as far as it knows. */
        counts: () => !names().length || known.withoutAll || known.nightsOff === 0 || someoneLies(),
        /** Whether somebody else has gone to bed while the bot is up, and after it lay there for nothing, if it did: they wait for it. */
        calls: () => names().length > 0 && fresh && someoneLies(),
        /** Who is not in bed, in words: by name where that is certain. */
        whoIsUp() {
            const others = names().filter(name => !inBed.has(name)), list = others.join(', '), missing = count ? count.of - count.asleep : null;
            if (!others.length) return 'Somebody is not.';
            if (others.length === 1 || missing === others.length) return `Not in bed: ${list}.`;
            return missing > 0 && missing < others.length ? `Not in bed: ${missing} of ${list}.` : `Not in bed, as far as you know: ${list}.`;
        },
    };
}
