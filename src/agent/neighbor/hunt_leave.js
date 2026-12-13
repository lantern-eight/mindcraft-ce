// SPDX-License-Identifier: CC0-1.0
// Leave to hunt: a player lets the bot take animals from a pen.
//
// Good-neighbor rules keep the bot off fenced-in animals, and that includes their owner's own wishes: "get
// some beef from my pen" would be refused with no way round it. Leave to hunt is how a player says yes. It is
// kept narrow, as a grant to break a block is (grants.js):
//   - a kind of animal and a number of them (one unless said, at most 16), never "whatever is in there";
//   - each animal the bot starts on counts once, and it may be hit until it falls;
//   - for a while only (ten minutes).
// It frees only what the fence protects. An animal with a name tag, a tamed one, one on a lead and a young
// one stay as they are, pen or no pen, and so does every player.
//
// Only a player can give it, by typing it in chat themselves: `!allowHunt cow 2`. It is read from the
// player's own message, before any model sees it, and it is not a command the model has.
import { listenToPlayers } from './player_words.js';

const TTL_MS = 10 * 60 * 1000;
const MAX_COUNT = 16;   // animals in one leave
const MAX_HELD = 32;    // leaves kept at once; past that the oldest lapse first
const WORD = /^\s*!?allowHunt\b/i;

/**
 * Reads leave to hunt out of a player's message: `!allowHunt cow`, `!allowHunt cow 3`, with or without
 * brackets, quotes and commas.
 * @param {string} message
 * @returns {null|{error: string}|{kind: string, count: number}} null when the message isn't one at all;
 *   `error` when it is one that can't be used, said back to the player
 */
export function parseHuntLeave(message) {
    const text = String(message ?? '');
    if (!WORD.test(text)) return null;
    const words = text.replace(WORD, '').replace(/[()"',]/g, ' ').trim().split(/\s+/).filter(Boolean);
    const kind = words.find(word => /^[a-z_]+$/i.test(word))?.toLowerCase();
    const number = words.find(word => /^-?\d+$/.test(word));
    if (!kind) return { error: 'Which animal? Say its kind, and how many if more than one: !allowHunt cow 2.' };
    const count = number === undefined ? 1 : Number(number);
    if (count < 1) return { error: 'At least one: !allowHunt cow 2.' };
    if (count > MAX_COUNT) return { error: `That is a lot of them. Leave to hunt covers at most ${MAX_COUNT} at a time.` };
    return { kind, count };
}

/**
 * The leave a bot holds.
 * @param {object} [options]
 * @param {() => number} [options.now]
 * @param {number} [options.ttlMs] - how long leave lasts
 */
export function createHuntLeave({ now = Date.now, ttlMs = TTL_MS } = {}) {
    let held = [];              // { kind, left, until, by }, oldest first
    const started = new Map();  // mob id -> until when the animal the bot started on stays covered
    const current = () => {
        const t = now();
        held = held.filter(entry => entry.until > t);
        for (const [id, until] of started) if (until <= t) started.delete(id);
        return held;
    };

    return {
        /**
         * @param {{kind: string, count: number}} asked - from parseHuntLeave
         * @param {string} by - the player who gave it
         */
        give({ kind, count }, by) {
            current().push({ kind, left: count, until: now() + ttlMs, by });
            if (held.length > MAX_HELD) held.shift();
        },
        /** May the bot hit this animal: one it has started on, or one more of a kind it has leave for. */
        covers(kind, id) {
            const entries = current();
            return started.has(id) || entries.some(entry => entry.kind === kind && entry.left > 0);
        },
        /** The bot hit this animal: the first hit on it uses one of the leave up. */
        took(kind, id) {
            const entries = current();
            if (started.has(id)) return;
            const entry = entries.find(candidate => candidate.kind === kind && candidate.left > 0);
            if (!entry) return;
            entry.left--;
            started.set(id, entry.until);
        },
        /** How many more animals of a kind the bot may start on. */
        left: kind => current().filter(entry => entry.kind === kind).reduce((n, entry) => n + entry.left, 0),
    };
}

/**
 * Listens for leave to hunt in the chat (player_words.js): a player's own message that gives it is taken here
 * and answered, and never reaches the model, for as long as the module is on.
 * @param {object} ctx - the module's context
 * @param {object} options
 * @param {object} options.leave - from createHuntLeave
 * @param {(source: any) => string} [options.origin] - who a message is from (turn/origin.js)
 * @param {(text: string) => void} [options.say] - how the bot answers
 */
export function takeHuntLeave(ctx, { leave, origin, say = text => ctx.agent.openChat?.(text) }) {
    listenToPlayers(ctx, { origin, take(source, message) {
        const asked = parseHuntLeave(message);
        if (!asked) return false;
        if (asked.error) say(asked.error);
        else {
            leave.give(asked, source);
            const kind = asked.kind.replace(/_/g, ' ');
            const them = asked.count === 1 || /(s|sh|ch|x|sheep|fish|cod|salmon)$/.test(kind) ? kind : `${kind}s`;
            say(`Okay, ${source}: I may hunt ${asked.count} fenced-in ${them} in the next 10 minutes. Named, tamed, tied and young ones I still leave alone.`);
        }
        return true;
    } });
}
