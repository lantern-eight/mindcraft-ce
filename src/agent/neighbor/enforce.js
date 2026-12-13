// SPDX-License-Identifier: CC0-1.0
// Where the rules are enforced: the pathfinder's "may I break this?", the bot's own dig, and its attacks.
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
//   - The bot's dig is stood in (the `protect` band of the dig, src/agent/body/points.js), so a skill, generated
//     code, or the pathfinder digging on a plan made before the bot saw what it was digging, is refused with
//     words the model can act on. It is the outermost band: a dig that is refused turns no head and is not
//     weighed for reach.
//   - The bot's attacks are stood in the same way (the `protect` band of `ATTACK`, and of `CHASE` for the combat
//     plugin), for the rule about players and mobs (mobs.js): every swing by a skill, a reflex or generated code
//     goes through one of the two.
import pf from 'mineflayer-pathfinder';
import { ATTACK, CHASE, DIG } from '../body/points.js';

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
 * Puts a module's bot under the protection rule, for as long as the module is on: route planning and block
 * collecting leave protected blocks alone, and digging one is refused.
 * @param {object} ctx - the module's context
 * @param {{refusal: (block: object) => object|null}} protector - from protect.js
 */
export function guardBot(ctx, protector) {
    const bot = ctx.bot;
    patchSafeToBreak();
    guarded.set(bot, protector);
    ctx.own(() => { if (guarded.get(bot) === protector) guarded.delete(bot); });
    ctx.intercept(DIG, 'protect', async (next, block, ...rest) => {
        const reason = protector.refusal(block);
        if (reason) throw refusalError(block, reason);
        return next(block, ...rest);
    });
}

/** The protector guarding a bot, or null. */
export const protectorOf = bot => guarded.get(bot) ?? null;

const mobRules = new WeakMap(); // bot -> the rule for players and mobs (mobs.js)

/** The error a refused attack throws, worded for the model. */
function attackRefusal(reason) {
    return Object.assign(new Error(`Attacking ${reason.who} refused: ${reason.text}. ${reason.hint}`), { code: 'good_neighbor', reason: reason.why });
}

/**
 * Puts a module's bot's attacks under the rule for players and mobs, for as long as the module is on: a hit on
 * one it must leave alone is refused, and the combat plugin is never set on one. A target the plugin is already
 * chasing that turns out to be spared (a cow that walked into a pen) is dropped without a word: its swings come
 * from the game tick, where nothing could read a refusal.
 * @param {object} ctx - the module's context
 * @param {{refusal: (entity: object) => object|null, struck: (entity: object) => void}} rule - from mobs.js
 */
export function guardAttacks(ctx, rule) {
    const { bot } = ctx;
    mobRules.set(bot, rule);
    ctx.own(() => { if (mobRules.get(bot) === rule) mobRules.delete(bot); });
    ctx.intercept(ATTACK, 'protect', (next, entity, ...rest) => {
        const reason = rule.refusal(entity);
        if (reason && bot.pvp?.target === entity) { bot.pvp.forceStop?.(); return undefined; }
        if (reason) throw attackRefusal(reason);
        rule.struck(entity);
        return next(entity, ...rest);
    });
    ctx.intercept(CHASE, 'protect', (next, entity, ...rest) => {
        const reason = rule.refusal(entity);
        if (reason) throw attackRefusal(reason);
        return next(entity, ...rest);
    });
}

/** The rule guarding a bot's attacks, or null. */
export const mobRuleOf = bot => mobRules.get(bot) ?? null;
