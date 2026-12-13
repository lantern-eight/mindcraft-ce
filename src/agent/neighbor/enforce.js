// SPDX-License-Identifier: CC0-1.0
// Where the protection rule is enforced: the pathfinder's "may I break this?" and the bot's own dig.
//
// Rules in code can't be talked out of in chat, so the rule sits under everything that breaks a block,
// not in the prompt:
//   - The pathfinder asks `Movements.safeToBreak(block)` about every block a route would dig through, and
//     Mindcraft's block collecting asks it about every block it might collect. This module replaces that
//     method on the class once, at run time, and for a guarded bot adds the protection rule after the
//     library's own answer. No file of the pathfinder or of Mindcraft-CE is edited; a bot that isn't
//     guarded gets the library's own answer. (The same arrangement as legs/fair_legs.js; patching
//     the class rather than one Movements object is nengoxx's, and it reaches the Movements objects that
//     skills make for themselves.)
//   - `bot.dig` is wrapped, so a skill, generated code, or the pathfinder digging on a plan made before the
//     bot saw what it was digging, is refused with words the model can act on. The bot gets its `dig` when
//     mineflayer's plugins load, a moment after it is made, so the wrap goes on then.
import pf from 'mineflayer-pathfinder';

const guarded = new WeakMap(); // bot -> protector
let patched = false;

function patchSafeToBreak() {
    if (patched) return;
    patched = true;
    const proto = pf.Movements.prototype;
    const librarySafeToBreak = proto.safeToBreak;
    proto.safeToBreak = function (block) {
        if (!librarySafeToBreak.call(this, block)) return false;
        const protector = guarded.get(this.bot);
        return !protector || !protector.refusal(block);
    };
}

/** The error a refused dig throws. `code` lets callers tell it from a dig that failed. */
export function refusalError(block, reason) {
    const p = block.position;
    const where = `${Math.floor(p.x)}, ${Math.floor(p.y)}, ${Math.floor(p.z)}`;
    return Object.assign(new Error(`Breaking ${block.name} at ${where} refused: ${reason.text}. ${reason.hint ?? adviceFor(reason, where)}`),
        { code: 'good_neighbor', reason: reason.why });
}

/** What the model can do about a refusal: whose word lets the bot break the block, or another way. */
function adviceFor(reason, where) {
    if (reason.why === 'kept' && reason.owner)
        return `It is ${reason.owner}'s: leave it standing, or ask them (they can let you break it by typing !allowBreak ${where}), or go another way.`;
    if (reason.why === 'kept')
        return `Leave what you built standing: a player can let you break it by typing !allowBreak ${where}, or go another way.`;
    return `Leave other players' builds alone: ask them (a player can let you break it by typing !allowBreak ${where}), or go another way.`;
}

/**
 * Runs `attach` once the bot has the methods mineflayer's plugins give it (`dig`, `attack`, `placeBlock`): at once
 * when they are loaded, else as soon as they are. A bot is made a moment before its plugins load, and the
 * rules are installed on it in between.
 * @param {object} bot - the mineflayer bot
 * @param {() => void} attach
 * @returns {() => void} calls it off, when it hasn't run yet
 */
export function oncePluginsLoad(bot, attach) {
    if (typeof bot.dig === 'function' || typeof bot.once !== 'function') { attach(); return () => {}; }
    bot.once('inject_allowed', attach);
    return () => bot.off?.('inject_allowed', attach);
}

/**
 * Puts one bot under the protection rule: route planning and block collecting leave protected blocks alone,
 * and digging one is refused.
 * @param {object} bot - the mineflayer bot
 * @param {{refusal: (block: object) => object|null}} protector - from protect.js
 * @returns {() => void} undoes it
 */
export function guardBot(bot, protector) {
    patchSafeToBreak();
    guarded.set(bot, protector);
    let dig = null, guardedDig = null;
    const cancel = oncePluginsLoad(bot, () => {
        if (typeof bot.dig !== 'function') return;
        dig = bot.dig;
        guardedDig = bot.dig = async function (block, ...rest) {
            const reason = guarded.get(bot)?.refusal(block);
            if (reason) throw refusalError(block, reason);
            return dig.call(this, block, ...rest);
        };
    });
    return () => {
        cancel();
        guarded.delete(bot);
        if (dig && bot.dig === guardedDig) bot.dig = dig;
    };
}

/** The protector guarding a bot, or null. */
export const protectorOf = bot => guarded.get(bot) ?? null;
