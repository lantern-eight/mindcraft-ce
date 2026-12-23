// SPDX-License-Identifier: CC0-1.0
// What the ice of an ice cave did round a bot on a trip: the brittle ice that cracked or gave way under it, and
// the icicles that came down near it. The harness reads the world to measure a trip; the bot decides nothing by it.
//
// It listens to the block changes the server sends, which both editions tell the same way, so it costs a glance at
// each. Brittle ice goes a stage up in `age` as it cracks and becomes water or air as it gives way; an icicle that
// falls leaves the cells it hung in.

const UNDER = { across: 2, down: 3 };     // how far from the bot's feet ice still counts as under it: a change comes a moment late, and the bot is at a run
const NEAR = { across: 8, up: 24 };       // an icicle this near came down by the bot, not somewhere in the cave
const DUG_MS = 3000;                      // a block the bot was digging this lately was dug, and didn't give way

const keyOf = p => `${p.x},${p.y},${p.z}`;
const ageOf = block => { try { return Number(block.getProperties?.().age ?? 0); } catch { return 0; } };

/**
 * Watches a bot's ice until `stop` is called.
 * @param {object} bot - joined, with mineflayer's blockUpdate and diggingStarted events
 * @returns {{counts: () => {cracked: number, broke: number, icicles: number}, stop: () => void}} `cracked` is how
 *   many blocks of brittle ice cracked under the bot, `broke` how many gave way, `icicles` how many came down
 */
export function watchIce(bot) {
    const cracked = new Set(), broke = new Set(), fallen = new Set(), dug = new Map();
    const onDig = block => { if (block?.position) dug.set(keyOf(block.position), Date.now()); };
    const onBlock = (before, now) => {
        const name = before?.name;
        if (name !== 'brittle_ice' && name !== 'icicle') return;
        const at = now?.position ?? before.position, me = bot.entity?.position;
        if (!at || !me || Date.now() - (dug.get(keyOf(at)) ?? -Infinity) < DUG_MS) return;
        const across = Math.hypot(at.x + 0.5 - me.x, at.z + 0.5 - me.z), up = at.y - me.y;
        if (name === 'icicle') {
            // One icicle hangs in one column, a piece to a cell.
            if (now?.name !== 'icicle' && across <= NEAR.across && up >= -1 && up <= NEAR.up) fallen.add(`${at.x},${at.z}`);
            return;
        }
        if (across > UNDER.across || up > 0 || up < -UNDER.down) return;
        if (now?.name !== 'brittle_ice') broke.add(keyOf(at));
        else if (ageOf(now) > ageOf(before)) cracked.add(keyOf(at));
    };
    bot.on('blockUpdate', onBlock); bot.on('diggingStarted', onDig);
    return {
        counts: () => ({ cracked: cracked.size, broke: broke.size, icicles: fallen.size }),
        stop: () => { bot.off('blockUpdate', onBlock); bot.off('diggingStarted', onDig); },
    };
}
