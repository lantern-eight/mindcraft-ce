// SPDX-License-Identifier: CC0-1.0
// Grants: a player lets the bot break exact blocks that good-neighbor rules protect.
//
// The rules keep the bot off whatever someone built, and that includes the owner's own wishes: "take that
// plank out, it's in the way" was refused with no way round it. A grant is how a player says yes. It is kept
// as narrow as it can be:
//   - exact cells, a block or a small box of them (at most 64), never "anything round here";
//   - each cell once: breaking it uses the grant up;
//   - for a while only (ten minutes), so a grant forgotten about doesn't stay open.
// A bigger box, up to 32 blocks a side, is how a player takes down a whole build the bot made for them: it lets
// go only of the blocks the bot built for that player (protect.js), and leaves everything else in it as it was.
//
// Only a player can grant, by typing it in chat themselves: `!allowBreak x y z`, or two corners for a box.
// It is read here, from the player's own message, before any model sees it, and it is not a command the
// model has. So the model can never let the bot break someone's build on its own say-so, whatever a player
// asks it. (The shape is nengoxx's grant, one cell at a time, and luv2crawl's `allow_dig_once`.)

const TTL_MS = 10 * 60 * 1000;
const MAX_CELLS = 64;      // a box of any protected blocks
const MAX_OWN_SIDE = 32;   // a side of a bigger box, of the blocks the bot built for the player who drew it
const MAX_HELD_CELLS = 256; // cells of small boxes a player may hold granted at once
const MAX_BIG_BOXES = 4;   // big boxes a player may hold at once
const WORD = /^\s*!?allowBreak\b/i;

const key = (x, y, z) => `${x},${y},${z}`;

/**
 * Reads a grant out of a player's message: `!allowBreak x y z` or `!allowBreak x1 y1 z1 x2 y2 z2`, with or
 * without brackets and commas.
 * @param {string} message
 * @returns {null|{error: string}|{min: {x,y,z}, max: {x,y,z}, count: number, ownOnly?: true}} null when the
 *   message isn't a grant at all; `error` when it is one that can't be used, said back to the player. `ownOnly`
 *   for a box over 64 blocks: it covers only what the bot built for the player who drew it
 */
export function parseGrant(message) {
    const text = String(message ?? '');
    if (!WORD.test(text)) return null;
    const numbers = (text.replace(WORD, '').match(/-?\d+(?:\.\d+)?/g) ?? []).map(n => Math.floor(Number(n)));
    if (numbers.length !== 3 && numbers.length !== 6) return { error: 'Say which block: !allowBreak x y z, or two corners for a box: !allowBreak x1 y1 z1 x2 y2 z2.' };
    const [x1, y1, z1, x2 = x1, y2 = y1, z2 = z1] = numbers;
    const min = { x: Math.min(x1, x2), y: Math.min(y1, y2), z: Math.min(z1, z2) };
    const max = { x: Math.max(x1, x2), y: Math.max(y1, y2), z: Math.max(z1, z2) };
    const sides = [max.x - min.x + 1, max.y - min.y + 1, max.z - min.z + 1];
    const count = sides[0] * sides[1] * sides[2];
    if (count <= MAX_CELLS) return { min, max, count };
    const widest = Math.max(...sides);
    if (widest > MAX_OWN_SIDE) return { error: `That box is ${widest} blocks across. A box over ${MAX_CELLS} blocks may be at most ${MAX_OWN_SIDE} a side, and covers only what I built for you: give a smaller box.` };
    return { min, max, count, ownOnly: true };
}

/**
 * The grants a bot holds. Each player's are their own: one player's grant never takes the place of another's,
 * since a block built for a player is let go only by theirs. What a player may hold at once is bounded, so a
 * player typing grants over and over costs no more than a few:
 *   - small boxes, cell by cell: up to MAX_HELD_CELLS cells, the oldest let go first past that;
 *   - big boxes, as the box itself with the cells broken in it so far, so drawing one costs the same at any size:
 *     up to MAX_BIG_BOXES, the oldest let go first past that.
 * @param {object} [options]
 * @param {() => number} [options.now]
 * @param {number} [options.ttlMs] - how long a grant lasts unused
 */
export function createGrants({ now = Date.now, ttlMs = TTL_MS } = {}) {
    const players = new Map(); // player -> { cells: Map("x,y,z" -> until), oldest first; boxes: [{min, max, until, used}] }

    const inside = ({ min, max }, x, y, z) => x >= min.x && x <= max.x && y >= min.y && y <= max.y && z >= min.z && z <= max.z;
    /** A player's grants that still hold, with those that ran out cleared. */
    const heldBy = (by) => {
        const held = players.get(by);
        if (!held) return null;
        const t = now();
        for (const [cellKey, until] of held.cells) if (until <= t) held.cells.delete(cellKey);
        held.boxes = held.boxes.filter(box => box.until > t);
        if (held.cells.size === 0 && held.boxes.length === 0) { players.delete(by); return null; }
        return held;
    };

    return {
        /**
         * Grants every cell of a box to the bot, once each.
         * @param {{min: {x,y,z}, max: {x,y,z}, ownOnly?: boolean}} box - from parseGrant
         * @param {string} by - the player who granted it
         */
        grant({ min, max, ownOnly = false }, by) {
            const held = heldBy(by) ?? { cells: new Map(), boxes: [] };
            players.set(by, held);
            const until = now() + ttlMs;
            if (ownOnly) {
                held.boxes.push({ min: { ...min }, max: { ...max }, until, used: new Set() });
                if (held.boxes.length > MAX_BIG_BOXES) held.boxes.shift();
                return;
            }
            for (let x = min.x; x <= max.x; x++) for (let y = min.y; y <= max.y; y++) for (let z = min.z; z <= max.z; z++) {
                const cellKey = key(x, y, z);
                held.cells.delete(cellKey); // to the back of the line: granted again, it is the newest
                held.cells.set(cellKey, until);
            }
            for (const cellKey of held.cells.keys()) {
                if (held.cells.size <= MAX_HELD_CELLS) break;
                held.cells.delete(cellKey);
            }
        },

        /**
         * Every grant of this cell that holds now, one for each player who granted it: `ownOnly` when only a big
         * box of theirs covers it, which lets go only of what the bot built for them.
         * @returns {{by: string, ownOnly: boolean}[]}
         */
        grantsAt(x, y, z) {
            const cellKey = key(x, y, z), found = [];
            for (const by of [...players.keys()]) {
                const held = heldBy(by);
                if (!held) continue;
                if (held.cells.has(cellKey)) found.push({ by, ownOnly: false });
                else if (held.boxes.some(box => inside(box, x, y, z) && !box.used.has(cellKey))) found.push({ by, ownOnly: true });
            }
            return found;
        },

        /** The cell was broken: every grant of it is used up. */
        use(x, y, z) {
            const cellKey = key(x, y, z);
            for (const held of players.values()) {
                held.cells.delete(cellKey);
                for (const box of held.boxes) if (inside(box, x, y, z)) box.used.add(cellKey);
            }
        },

        /** How many grants hold now: cells granted in small boxes, and big boxes. */
        get size() {
            let n = 0;
            for (const by of [...players.keys()]) { const held = heldBy(by); if (held) n += held.cells.size + held.boxes.length; }
            return n;
        },
    };
}

/**
 * Listens for grants in the chat. Wraps the agent's `handleMessage` (no inherited file is edited): a
 * player's own message that is a grant is taken here and answered, and never reaches the model. Messages
 * from the bot itself, from the system, or from another bot are passed on untouched: none of them can grant.
 * @param {object} agent
 * @param {object} options
 * @param {object} options.grants - from createGrants
 * @param {(name: string) => boolean} [options.isBot] - is this the name of another bot?
 * @param {(text: string) => void} [options.say] - how the bot answers
 * @param {() => boolean} [options.ownersKnown] - whether the bot knows whom it built each kept block for (world
 *   memory is on). Without that a big box would free nothing, so it is turned down, said plainly
 * @returns {{stop: () => void}}
 */
export function grantListener(agent, { grants, isBot = () => false, say = text => agent.openChat?.(text), ownersKnown = () => true }) {
    const original = agent.handleMessage;
    if (typeof original !== 'function') return { stop() {} };
    const isPlayer = source => typeof source === 'string' && source && source !== 'system' && source !== agent.name && !isBot(source);
    agent.handleMessage = function (source, message, ...rest) {
        const asked = isPlayer(source) ? parseGrant(message) : null;
        if (asked) {
            try {
                if (asked.error) say(asked.error);
                else if (asked.ownOnly && !ownersKnown()) say(`I can't tell what I built for whom without my world memory, so a box over ${MAX_CELLS} blocks would let go of nothing: give a smaller box.`);
                else {
                    grants.grant(asked, source);
                    const { min, max, count } = asked;
                    const where = count === 1 ? `the block at ${min.x}, ${min.y}, ${min.z}`
                        : asked.ownOnly ? `what I built for you from ${min.x}, ${min.y}, ${min.z} to ${max.x}, ${max.y}, ${max.z}`
                        : `the ${count} blocks from ${min.x}, ${min.y}, ${min.z} to ${max.x}, ${max.y}, ${max.z}`;
                    say(`Okay, ${source}: I may break ${where}, once each, in the next 10 minutes.`);
                }
            } catch (error) { console.warn('[good neighbor] a grant could not be taken:', error?.message ?? error); }
            return Promise.resolve(true);
        }
        return original.call(this, source, message, ...rest);
    };
    return { stop() { agent.handleMessage = original; } };
}
