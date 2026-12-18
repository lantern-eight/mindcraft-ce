// SPDX-License-Identifier: CC0-1.0
// Where the rules are enforced: the pathfinder's "may I break this?", the bot's own dig, its attacks, its
// use of lava, fire and TNT, and what it moves in and out of chests.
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
//   - `bot.attack` is wrapped the same way, and the combat plugin's `attack`, for the rule about players and
//     mobs (mobs.js): every swing by a skill, a reflex or generated code goes through one of the two.
//   - `bot.deactivateItem`, which lets go a drawn bow, is wrapped for the same rule: an arrow whose flight
//     would hit a player or a mob the rule spares before anything else is not let go (line_of_fire.js).
//   - `bot.placeBlock`, `bot.activateBlock` and `bot.activateItem` are wrapped for the rule about lava, fire
//     and TNT (hazards.js): each asks only when one of those is in the bot's hand, about the spot it would land.
//   - `bot.openBlock` is wrapped for the rule about chests (the chest book's, asked through
//     library/chest_rule.js): every way of opening a container goes through it, and the window it hands back
//     asks before items go out or in. Opening and looking are never refused.
import pf from 'mineflayer-pathfinder';
import { takeTrust } from '../library/chest_rule.js';
import { hazardOf } from './hazards.js';
import { arrowSpeed, firstHit } from './line_of_fire.js';
import { editionOf } from '../edition/index.js';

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
 * @param {() => boolean} [loaded] - whether the plugins are loaded: by default, whether the bot has its `dig`
 * @returns {() => void} calls it off, when it hasn't run yet
 */
export function oncePluginsLoad(bot, attach, loaded = () => typeof bot.dig === 'function') {
    if (loaded() || typeof bot.once !== 'function') { attach(); return () => {}; }
    bot.once('inject_allowed', attach);
    return () => bot.off?.('inject_allowed', attach);
}

/**
 * Has the bot shut the gates and doors it opens to walk through (gates.js): each route the pathfinder is about
 * to walk is handed to the closer, which adds the clicks that shut them, and every click of the bot's on a block
 * goes through it, so it learns which gates the bot opened and can pass over a shutting click not needed.
 * @param {object} bot - the mineflayer bot
 * @param {object} closer - from gates.js
 * @returns {() => void} undoes it
 */
export function guardGates(bot, closer) {
    const onPath = results => {
        if (bot.entity?.position) closer.addClosingSteps(results?.path, bot.entity.position);
    };
    bot.on?.('path_update', onPath);
    // The route being walked is done with when it is reached, stopped, reset or swapped for another goal, or the
    // bot dies on it. A route that follows is handed over by its own path_update.
    const WALK_ENDS = ['goal_reached', 'path_stop', 'path_reset', 'goal_updated', 'death'];
    const onWalkEnd = () => closer.endWalk();
    for (const event of WALK_ENDS) bot.on?.(event, onWalkEnd);
    let activate = null, guardedActivate = null;
    const cancel = oncePluginsLoad(bot, () => {
        if (typeof bot.activateBlock !== 'function') return;
        activate = bot.activateBlock;
        guardedActivate = bot.activateBlock = async function (block, ...rest) {
            const position = block?.position;
            const way = position ? closer.beforeClick(position) : { click: true, opening: false };
            if (!way.click) return undefined;
            const result = await activate.call(this, block, ...rest);
            if (position) closer.afterClick(position, way);
            return result;
        };
    }, () => typeof bot.activateBlock === 'function');
    return () => {
        cancel();
        bot.off?.('path_update', onPath);
        for (const event of WALK_ENDS) bot.off?.(event, onWalkEnd);
        if (activate && bot.activateBlock === guardedActivate) bot.activateBlock = activate;
    };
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

const mobRules = new WeakMap(); // bot -> the rule for players and mobs (mobs.js)

/** The error a refused attack throws, worded for the model. */
function attackRefusal(reason) {
    return Object.assign(new Error(`Attacking ${reason.who} refused: ${reason.text}. ${reason.hint}`), { code: 'good_neighbor', reason: reason.why });
}

/**
 * Puts one bot's attacks under the rule for players and mobs: a hit on one it must leave alone is refused, and
 * the combat plugin is never set on one. A target the plugin is already chasing that turns out to be spared (a
 * cow that walked into a pen) is dropped without a word: its swings come from the game tick, where nothing
 * could read a refusal.
 * @param {object} bot - the mineflayer bot
 * @param {{refusal: (entity: object) => object|null, struck: (entity: object) => void}} rule - from mobs.js
 * @returns {() => void} undoes it
 */
export function guardAttacks(bot, rule) {
    mobRules.set(bot, rule);
    let attack = null, guardedAttack = null, pvp = null, chase = null, guardedChase = null;
    const cancel = oncePluginsLoad(bot, () => {
        if (typeof bot.attack === 'function') {
            attack = bot.attack;
            guardedAttack = bot.attack = function (entity, ...rest) {
                const now = mobRules.get(bot);
                const reason = now?.refusal(entity);
                if (reason && bot.pvp?.target === entity) { bot.pvp.forceStop?.(); return undefined; }
                if (reason) throw attackRefusal(reason);
                now?.struck(entity);
                return attack.call(this, entity, ...rest);
            };
        }
        pvp = bot.pvp;
        if (typeof pvp?.attack === 'function') {
            chase = pvp.attack;
            guardedChase = pvp.attack = function (entity, ...rest) {
                const reason = mobRules.get(bot)?.refusal(entity);
                if (reason) throw attackRefusal(reason);
                return chase.call(this, entity, ...rest);
            };
        }
    }, () => typeof bot.attack === 'function');
    return () => {
        cancel();
        mobRules.delete(bot);
        if (attack && bot.attack === guardedAttack) bot.attack = attack;
        if (chase && pvp.attack === guardedChase) pvp.attack = chase;
    };
}

/**
 * Puts one bot's bow under the rule for players and mobs: a drawn arrow that would hit a player or a mob the
 * rule spares, before anything else on its way, is not let go. The draw is put down instead, as a player
 * puts it down, by turning to another slot of the hotbar and back, which the game takes as a stop without a
 * shot. The bot hears of it as a `shot_held` event with the reason, since a skill drawing in a loop has no
 * refusal to read. Nothing is asked of a draw of anything but a bow in the main hand.
 * @param {object} bot - the mineflayer bot
 * @param {{refusal: (entity: object) => object|null}} rule - from mobs.js
 * @param {object} options
 * @param {() => object[]} options.entitiesNear - the mobs and players the bot knows of round it
 * @param {(x: number, y: number, z: number) => boolean} options.solidAt - whether the bot knows a cell to be solid
 * @param {() => number} [options.now]
 * @returns {() => void} undoes it
 */
export function guardShots(bot, rule, { entitiesNear, solidAt, now = Date.now }) {
    let drawnAt = null;
    let activate = null, guardedActivate = null, deactivate = null, guardedDeactivate = null;
    const bowInHand = () => bot.heldItem?.name === 'bow';
    const cancel = oncePluginsLoad(bot, () => {
        activate = bot.activateItem;
        guardedActivate = bot.activateItem = function (offHand = false, ...rest) {
            if (!offHand && bowInHand()) drawnAt = now();
            return activate.call(this, offHand, ...rest);
        };
        deactivate = bot.deactivateItem;
        guardedDeactivate = bot.deactivateItem = function (...args) {
            const since = drawnAt;
            drawnAt = null;
            if (since === null || !bowInHand() || !bot.entity) return deactivate.apply(this, args);
            const me = bot.entity;
            const target = firstHit({
                from: { x: me.position.x, y: me.position.y + (me.eyeHeight ?? 1.62) - 0.1, z: me.position.z },
                yaw: me.yaw, pitch: me.pitch, speed: arrowSpeed(now() - since),
                entities: entitiesNear().filter(entity => entity !== me && entity.id !== me.id), solidAt,
            });
            const reason = target ? rule.refusal(target) : null;
            if (!reason) return deactivate.apply(this, args);
            const slot = bot.quickBarSlot;
            bot.setQuickBarSlot((slot + 1) % 9);
            bot.setQuickBarSlot(slot);
            editionOf(bot.registry).endItemUse(bot);
            bot.emit?.('shot_held', { entity: target, reason });
            return undefined;
        };
    }, () => typeof bot.deactivateItem === 'function' && typeof bot.activateItem === 'function');
    return () => {
        cancel();
        if (activate && bot.activateItem === guardedActivate) bot.activateItem = activate;
        if (deactivate && bot.deactivateItem === guardedDeactivate) bot.deactivateItem = deactivate;
    };
}

/** The rule guarding a bot's attacks, or null. */
export const mobRuleOf = bot => mobRules.get(bot) ?? null;

const hazardRules = new WeakMap(); // bot -> the rule for lava, fire and TNT (hazards.js)

/**
 * Puts one bot's use of lava, fire and TNT under the rule: placing or using one where it would endanger what
 * is someone's is refused. Nothing is asked while the bot holds anything else, nor for a click on a block that
 * takes the click itself (a chest, a table, a bed, a door), which uses nothing in the hand.
 *
 * A refusal is thrown at once, before the call starts, never handed back as a rejected promise: mineflayer
 * opens a block, crafts at a table and goes to bed by clicking without waiting for the click, and fair play
 * passes `activateItem` on without waiting either. Thrown at once, the refusal ends the caller there, with the
 * reason; handed back later, nobody would catch it, and an opening would wait for a window that never opens.
 * Each method stays as it was otherwise: `activateItem` returns at once, as mineflayer's does.
 * @param {object} bot - the mineflayer bot
 * @param {{refusal: (itemName: string, position: object) => object|null, takesClick?: (block: object) => boolean}} rule -
 *   from hazards.js
 * @returns {() => void} undoes it
 */
export function guardHazards(bot, rule) {
    hazardRules.set(bot, rule);
    const undo = [];
    const check = (item, position) => {
        if (!hazardOf(item) || !position) return;
        const reason = hazardRules.get(bot)?.refusal(item, position);
        if (!reason) return;
        const where = `${Math.floor(position.x)}, ${Math.floor(position.y)}, ${Math.floor(position.z)}`;
        throw Object.assign(new Error(`Using ${item} at ${where} refused: ${reason.text}. ${reason.hint}`), { code: 'good_neighbor', reason: reason.why });
    };
    // Wraps a method of the bot's: `spot` says, from its arguments, which item is used and where it would land,
    // or nothing when no item is used.
    const wrap = (name, spot) => {
        const original = bot[name];
        if (typeof original !== 'function') return;
        const guarded = bot[name] = function (...args) {
            check(...(spot(...args) ?? []));
            return original.apply(this, args);
        };
        undo.push(() => { if (bot[name] === guarded) bot[name] = original; });
    };
    const held = () => bot.heldItem?.name;
    // A block goes in the cell beside the one it is placed against.
    const beside = (reference, face) => (reference?.position && face
        ? { x: reference.position.x + face.x, y: reference.position.y + face.y, z: reference.position.z + face.z } : reference?.position);
    const cancel = oncePluginsLoad(bot, () => {
        wrap('placeBlock', (reference, face) => [held(), beside(reference, face)]);
        wrap('_placeBlockWithOptions', (reference, face) => [held(), beside(reference, face)]);
        // A click on a chest, a table or a door goes to the block, unless the bot is crouching.
        const crouching = () => bot.getControlState?.('sneak') === true || bot.controlState?.sneak === true;
        wrap('activateBlock', block => (hazardRules.get(bot)?.takesClick?.(block) && !crouching() ? null : [held(), block?.position]));
        // A bucket is emptied where the bot looks, or where it stands when it looks at nothing.
        wrap('activateItem', offHand => [offHand ? bot.inventory?.slots?.[bot.getEquipmentDestSlot?.('off-hand')]?.name : held(),
            bot.blockAtCursor?.(5)?.position ?? bot.entity?.position]);
    }, () => typeof bot.activateItem === 'function' || typeof bot.placeBlock === 'function');
    return () => {
        cancel();
        hazardRules.delete(bot);
        for (const restore of undo) restore();
    };
}

/**
 * Puts what one bot moves in and out of chests under the chest rule: taking from or putting into a chest that
 * isn't the bot's to use is refused, whatever opened it. An opening chest sorting says is its own
 * (library/chest_rule.js) is not asked about: it goes by the chest book already.
 *
 * Items move out of an open window by the window's `withdraw` and `deposit`, and by the bot's lower calls too:
 * a click on a slot, a transfer between ranges, a move from slot to slot, a shift-click out, putting down what
 * the cursor holds. Mineflayer's own calls reach each other inside the plugin, past the bot, so each is guarded
 * by itself. A window numbers the chest's slots first, up to `inventoryStart`: a move out of one is taking, a
 * move into one putting. Like the hazard guard's, these refusals are thrown at once, so code that doesn't wait
 * for the call still gets them. A chest in a minecart or a boat is no block, and the chest book has nothing to
 * say of it.
 * @param {object} bot - the mineflayer bot
 * @param {{refusal: (block: object, way: 'take'|'put') => string|null}} rule - why the bot may not use this
 *   chest now, as a sentence, or null when it may, or the block is no chest
 * @returns {() => void} undoes it
 */
export function guardChests(bot, rule) {
    // The chest each window stands open on, or null when nothing is asked about it. A window is wrapped once,
    // and follows whichever chest it was last handed out for.
    const windows = new WeakMap();
    const refused = (way, text) => Object.assign(
        new Error(`${way === 'take' ? 'Taking from' : 'Putting into'} the chest refused: ${text}`), { code: 'good_neighbor', reason: 'chest' });
    let openBlock = null, guardedOpen = null;
    const lower = [];
    // Refuses a move in an open window that takes from or puts into a chest the bot may not use.
    const check = (window, ways) => {
        const chest = window ? windows.get(window) : null;
        if (!chest) return;
        for (const way of ways) {
            const text = rule.refusal(chest, way);
            if (text) throw refused(way, text);
        }
    };
    const inChest = (window, slot) => Number.isInteger(slot) && slot >= 0 && Number.isInteger(window?.inventoryStart) && slot < window.inventoryStart;
    const ways = (window, { from = null, to = null } = {}) => [
        ...(inChest(window, from) ? ['take'] : []), ...(inChest(window, to) ? ['put'] : [])];
    // What a click on a slot does, by mineflayer's modes: 0 a plain click, 1 a shift-click, 6 a double-click
    // that gathers a kind from every slot; the rest (a number key, a drop, a drag) may go either way.
    const clickWays = (window, slot, mode) => {
        if (mode === 6) return ['take'];
        if (!inChest(window, slot)) return mode === 1 ? ['put'] : [];
        if (mode === 1 || mode === 4) return ['take'];
        if (mode !== 0) return ['take', 'put'];
        const held = window.selectedItem, there = window.slots?.[slot];
        if (!held) return ['take'];
        return there && there.type !== held.type ? ['take', 'put'] : ['put'];
    };
    const lowerCalls = {
        clickWindow: (slot, button, mode) => [bot.currentWindow, clickWays(bot.currentWindow, slot, mode)],
        transfer: (options = {}) => {
            const window = options.window ?? bot.currentWindow;
            return [window, ways(window, { from: options.sourceStart, to: options.destStart })];
        },
        moveSlotItem: (from, to) => [bot.currentWindow, ways(bot.currentWindow, { from, to })],
        putAway: slot => [bot.currentWindow, ways(bot.currentWindow, { from: slot })],
        putSelectedItemRange: (start, end, window) => [window ?? bot.currentWindow, ways(window ?? bot.currentWindow, { to: start })],
    };
    const cancel = oncePluginsLoad(bot, () => {
        for (const [name, read] of Object.entries(lowerCalls)) {
            const original = bot[name];
            if (typeof original !== 'function') continue;
            const guarded = bot[name] = function (...args) {
                check(...read(...args));
                return original.apply(this, args);
            };
            lower.push(() => { if (bot[name] === guarded) bot[name] = original; });
        }
        if (typeof bot.openBlock !== 'function') return;
        openBlock = bot.openBlock;
        guardedOpen = bot.openBlock = async function (block, ...rest) {
            const own = takeTrust(block);
            const window = await openBlock.call(this, block, ...rest);
            if (!window || typeof window !== 'object') return window;
            const wrapped = windows.has(window);
            windows.set(window, own ? null : block);
            if (wrapped) return window;
            for (const [method, way] of [['withdraw', 'take'], ['deposit', 'put']]) {
                const move = window[method];
                if (typeof move !== 'function') continue;
                window[method] = async function (...args) {
                    const chest = windows.get(window);
                    const text = chest ? rule.refusal(chest, way) : null;
                    if (text) throw refused(way, text);
                    return move.apply(this, args);
                };
            }
            return window;
        };
    }, () => typeof bot.openBlock === 'function');
    return () => {
        cancel();
        if (openBlock && bot.openBlock === guardedOpen) bot.openBlock = openBlock;
        for (const restore of lower.splice(0)) restore();
    };
}
