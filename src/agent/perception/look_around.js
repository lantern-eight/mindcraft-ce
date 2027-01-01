// SPDX-License-Identifier: CC0-1.0
// Looking around: which ways the bot has looked lately, and turning to the ones it hasn't.
//
// Through a player's screen the bot sees one side at a time. A player who wants to know what is about turns
// round, and so does the bot: before giving up a search, when the model asks (!lookAround), before it picks
// the way of a long walk (corridor/walker.js), and while it stands idle. Each turn is an ordinary look, so it is paced like any other (fair play's turn_speed.js), the enderman
// gaze guard has every step, and perception and world memory see what each step faces.
//
// The circle is kept as eight headings (north, north-east, ...). A heading counts as looked at when the
// screen faced it, from about where the bot stands now, within the last little while. Turning to the ones
// left over covers the circle in three or four looks. Seeing all around, there is nothing to turn for.
import Vec3 from 'vec3';

const HEADINGS = 8;
const STEP = 2 * Math.PI / HEADINGS;
const NEAR = 4;            // blocks: a look from farther away than this saw other ground
const FRESH_MS = 15_000;   // a heading looked at this recently need not be looked at again
const PITCH = -0.35;       // about 20 degrees down: the ground near the bot and the land beyond both on screen
const UP_PITCH = 0.6;      // about 35 degrees up: the walls round a bot down in a hole, up to where they end
const HOLD_MS = 250;       // each look is held this long, and for as long as world memory takes over it
const LAST_PLACES = 3;     // places one mob may have been, each turned to before a search for it gives up
const memories = new WeakMap(); // bot -> what it has looked at

const headingOf = yaw => ((Math.round(yaw / STEP) % HEADINGS) + HEADINGS) % HEADINGS;
const yawOf = heading => heading * STEP;
const angleBetween = (a, b) => ((b - a) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;

/**
 * What the bot has looked at, per heading: when, and from where. Kept up by watching the bot's facing each
 * game tick, so every look counts, whoever made it.
 * @param {object} bot
 * @param {object} [options]
 * @param {() => object|null} [options.getScreen] - the screen it sees through (perception's screenNow), null all around
 * @param {(options: {stop?: () => boolean, afresh?: boolean}) => Promise} [options.takeIn] - has world memory take in what
 *   is in view (`takeInView` of its handle), when there is one
 * @param {() => number} [options.now]
 */
export function watchLooks(bot, { getScreen = () => null, takeIn = async () => {}, now = Date.now } = {}) {
    let memory = memories.get(bot);
    if (memory) return Object.assign(memory, { getScreen, takeIn });
    const seenAt = new Array(HEADINGS).fill(-Infinity);
    const seenFrom = new Array(HEADINGS).fill(null);
    memory = {
        getScreen, takeIn,
        /** Notes the headings the screen covers now. */
        note() {
            const screen = memory.getScreen();
            const entity = bot.entity;
            if (!screen || !entity?.position || !Number.isFinite(entity.yaw)) return;
            const halfWidth = (screen.widthDegrees / 2) * Math.PI / 180;
            const t = now(), from = { x: entity.position.x, z: entity.position.z };
            for (let h = 0; h < HEADINGS; h++) {
                if (Math.abs(angleBetween(entity.yaw, yawOf(h))) <= halfWidth) { seenAt[h] = t; seenFrom[h] = from; }
            }
        },
        /** The headings not looked at lately from about here, nearest turn first. Empty seeing all around. */
        unseen({ freshMs = FRESH_MS, since = -Infinity } = {}) {
            const entity = bot.entity;
            if (!memory.getScreen() || !entity?.position) return [];
            memory.note();
            const t = now(), here = entity.position;
            const stale = [];
            for (let h = 0; h < HEADINGS; h++) {
                const from = seenFrom[h];
                const fresh = t - seenAt[h] <= freshMs && seenAt[h] >= since && from && Math.hypot(from.x - here.x, from.z - here.z) <= NEAR;
                if (!fresh) stale.push(h);
            }
            return stale.sort((a, b) => Math.abs(angleBetween(entity.yaw, yawOf(a))) - Math.abs(angleBetween(entity.yaw, yawOf(b))));
        },
        /** When a heading was last looked at, from anywhere: the idle look-around turns to the stalest. */
        lastSeen: heading => seenAt[heading],
        stop() { bot.off?.('physicsTick', memory.note); memories.delete(bot); },
    };
    bot.on?.('physicsTick', memory.note);
    memories.set(bot, memory);
    return memory;
}

/** The look memory of a bot, if it has one. */
export const looksOf = bot => memories.get(bot) ?? null;

const interrupted = bot => () => Boolean(bot.interrupt_code);
/** Holds a look: for `holdMs` at the least, and until world memory has taken in what is in view. */
const hold = (bot, holdMs, stop) => Promise.all([new Promise(resolve => setTimeout(resolve, holdMs)), looksOf(bot)?.takeIn({ stop })]);

/**
 * Turns the bot through the headings it hasn't looked at lately from about here, a look at a time, holding
 * each until world memory has taken it in. Does nothing seeing all around, or when every way is fresh.
 * @param {object} bot
 * @param {object} [options]
 * @param {number} [options.freshMs] - a heading looked at more recently than this is skipped
 * @param {number} [options.since] - and only if looked at since this time: the start of a look round asked for
 * @param {number} [options.holdMs] - how long each look is held at the least
 * @param {number} [options.pitch] - how far up it looks each way (radians over level); a little down if left out
 * @param {() => boolean} [options.stop] - true to stop part way (an interrupted action)
 * @param {() => void} [options.each] - called at every look, once it has been held
 * @returns {Promise<number>} how many looks it took
 */
export async function lookAround(bot, { freshMs = FRESH_MS, since = -Infinity, holdMs = HOLD_MS, pitch = PITCH, stop = interrupted(bot), each = null } = {}) {
    const memory = looksOf(bot);
    if (!memory) return 0;
    let looks = 0;
    for (let stale = memory.unseen({ freshMs, since }); stale.length && looks < HEADINGS; stale = memory.unseen({ freshMs, since })) {
        if (stop()) break;
        // The farthest stale heading within one turn of the screen's width would leave a gap; the nearest one
        // turned to brings its neighbours on screen with it.
        await bot.look(yawOf(stale[0]), pitch);
        memory.note();
        looks++;
        await hold(bot, holdMs, stop);
        each?.();
    }
    return looks;
}

/**
 * Looks all round and then up all round, as a player down in a hole looks for a way out of it: at the floor and what
 * leads off it, and at the walls and where they end. Does nothing seeing all around.
 */
export async function lookUpAround(bot, { holdMs = HOLD_MS } = {}) {
    if (!looksOf(bot)?.getScreen()) return 0;
    const level = await lookAround(bot, { since: Date.now(), holdMs });
    if (bot.interrupt_code) return level;
    // The way it faces counts as looked at whatever the pitch, so the look up begins there.
    await bot.look(bot.entity.yaw, UP_PITCH);
    await hold(bot, holdMs, interrupted(bot));
    return level + 1 + await lookAround(bot, { since: Date.now(), pitch: UP_PITCH, holdMs });
}

// A find this close needs no look round first: nothing unseen can be nearer than the cells about the feet.
const NEAR_ENOUGH = 3;

/**
 * Before a search decides (library/search_look.js): looks around when the bot hasn't looked every way from
 * about here lately, and the search found nothing, or only something farther than a step or two. World
 * memory answers for what the bot saw before, nearest first, so a tree it passed a minute ago already wins
 * without a turn; what memory can't know is a way the bot never looked.
 * @returns {Promise<boolean>} whether it looked around
 */
export async function lookBeforeSearching(bot, nearest) {
    const memory = looksOf(bot);
    if (!memory?.unseen().length) return false;
    const here = bot.entity?.position;
    if (nearest && here && Math.hypot(nearest.x + 0.5 - here.x, nearest.y + 0.5 - here.y, nearest.z + 0.5 - here.z) <= NEAR_ENOUGH) return false;
    return (await lookAround(bot)) > 0;
}

/**
 * Turns to where a mob of a kind was last seen or heard (perception's lastKnown), the freshest place first, until the bot
 * sees it. Looking round goes by headings, and lately looked at is not looked at again, where a mob that calls or has
 * just slipped out of view stands at one spot, above or below the level look too. Seeing all around, it turns nowhere.
 * @param {object} bot
 * @param {object} perception - perception.js `createPerception`
 * @param {string} kind - the mob's name
 * @param {object} [options]
 * @param {(entity: object) => boolean} [options.fits] - which of them it is looking for
 * @param {() => boolean} [options.found] - whether the bot sees one now
 * @returns {Promise<object|null>} the freshest place, as it may be told (lastKnown's `told`), or null when there is none
 */
export async function turnToLast(bot, perception, kind, { fits, found = () => false, holdMs = HOLD_MS } = {}) {
    const places = perception?.lastKnown(kind, fits) ?? [];
    const narrow = Boolean(looksOf(bot)?.getScreen());
    for (const { x, y, z } of narrow ? places.slice(0, LAST_PLACES) : []) {
        if (bot.interrupt_code || found()) break;
        await bot.lookAt(new Vec3(x, y + 0.5, z));
        await new Promise(resolve => setTimeout(resolve, holdMs));
    }
    return places[0]?.told ?? null;
}

/**
 * The model's !lookAround, as an action: turns round, and says what it saw.
 * @param {object} bot
 * @param {object} [options]
 * @param {{look: () => void, lines: () => string[]}} [options.round] - takes in what is on screen at each look (fairplay/round.js)
 * @param {(since: number) => string[]} [options.more] - what else there is to tell, a line each, of a look begun then
 * @returns {Promise<string>}
 */
export async function lookAroundCommand(bot, { round = null, more = () => [] } = {}) {
    if (!looksOf(bot)?.getScreen()) return 'You see all around you already.';
    const since = Date.now();
    round?.look(); // the way it faces already
    await looksOf(bot).takeIn({ stop: interrupted(bot), afresh: true });
    // Every way afresh, whatever was looked at before: the model asked.
    await lookAround(bot, { since, each: round?.look });
    return ['Looked around.', ...round?.lines() ?? [], ...more(since)].join('\n');
}

/** The heading looked at least lately: where an idle look goes next. */
export function stalestHeading(bot) {
    const memory = looksOf(bot);
    if (!memory) return null;
    memory.note(); // what is on screen now is looked at now
    let best = 0;
    for (let h = 1; h < HEADINGS; h++) if (memory.lastSeen(h) < memory.lastSeen(best)) best = h;
    return { heading: best, yaw: yawOf(best) };
}

export { headingOf, yawOf };
