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
//   - The bot's dig is stood in (the `protect` band of the dig, src/agent/body/points.js), so a skill, generated
//     code, or the pathfinder digging on a plan made before the bot saw what it was digging, is refused with
//     words the model can act on. It is the outermost band: a dig that is refused turns no head and is not
//     weighed for reach.
//   - The bot's attacks are stood in the same way (the `protect` band of `ATTACK`, and of `CHASE` for the combat
//     plugin), for the rule about players and mobs (mobs.js): every swing by a skill, a reflex or generated code
//     goes through one of the two. A player's leave to hunt is used up in the innermost band, `tally`, by a swing
//     that goes out: one refused for reach, or not made, uses up nothing.
//   - The bot's bow is stood in for the same rule (the `protect` band of `DEACTIVATE_ITEM`, which lets a drawn
//     arrow go): an arrow whose flight would hit a player or a mob the rule spares, before anything else on its
//     way, is not let go (line_of_fire.js). How long it was drawn is watched on `ACTIVATE_ITEM`.
//   - The gate closer (gates.js) hears of every click on a block in the innermost band of `ACTIVATE_BLOCK`,
//     `route`: a click refused for a hazard or for reach leaves the steps it planned as they were. What the bot
//     opened is noted by an observer of the same pipeline, from the clicks that went out.
//   - Placing a block, clicking one, and using the item in the hand are stood in the same way (the `protect`
//     band of each), for the rule about lava, fire and TNT (hazards.js): each asks only when one of those is in
//     the bot's hand, about the spot it would land.
//   - Opening a block with a window is stood in the same way (the `protect` band of `OPEN_BLOCK`), for the rule
//     about chests (the chest book's, asked through library/chest_rule.js): every way of opening a container
//     goes through it, and the window it hands back asks before items go out or in, as do the bot's lower calls
//     that move items in a window (a slot clicked, a transfer, a move). Opening and looking are never refused.
import pf from 'mineflayer-pathfinder';
import {
    ACTIVATE_BLOCK, ACTIVATE_ITEM, ATTACK, CHASE, CLICK_WINDOW, DEACTIVATE_ITEM, DIG, MOVE_SLOT_ITEM, OPEN_BLOCK,
    PLACE_BLOCK, PLACE_BLOCK_WITH_OPTIONS, PUT_AWAY, PUT_SELECTED_ITEM_RANGE, TRANSFER,
} from '../body/points.js';
import { takeTrust } from '../library/chest_rule.js';
import { editionOf } from '../edition/index.js';
import { hazardOf } from './hazards.js';
import { arrowSpeed, firstHit } from './line_of_fire.js';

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
 * Has a module's bot shut the gates, doors and trapdoors it opens (gates.js), for as long as the module is on and
 * `shutting()` says so: each route the pathfinder is about to walk is handed to the closer, which adds the clicks
 * that shut them, and every click of the bot's on a block goes through it (the `route` band of `ACTIVATE_BLOCK`,
 * past the bands that can refuse a click), so it can pass over a shutting click not needed. What the bot opened is
 * noted by watching its clicks (an observer of `ACTIVATE_BLOCK`): only one that went out counts, so a click
 * refused before it reaches the closer, or passed over by it, opens nothing.
 * @param {object} ctx - the module's context
 * @param {object} closer - from gates.js
 * @param {object} [options]
 * @param {() => boolean} [options.shutting] - whether the bot shuts what it opens now (its door_closing mode)
 */
export function guardGates(ctx, closer, { shutting = () => true } = {}) {
    const bot = ctx.bot;
    if (typeof bot.on === 'function') {
        ctx.listen(bot, 'path_update', results => {
            if (!shutting()) closer.endWalk();
            else if (bot.entity?.position) closer.addClosingSteps(results?.path, bot.entity.position);
        });
        // The route being walked is done with when it is reached, stopped, reset or swapped for another goal, or
        // the bot dies on it. A route that follows is handed over by its own path_update.
        for (const event of ['goal_reached', 'path_stop', 'path_reset', 'goal_updated', 'death']) {
            ctx.listen(bot, event, () => closer.endWalk());
        }
    }
    // The clicks passed over here, which the observer below is not to take for clicks made.
    const passed = new WeakSet();
    // The pipeline is sync: a click passed over answers as a made one does, with a promise.
    ctx.intercept(ACTIVATE_BLOCK, 'route', (next, block, ...rest) => {
        if (!block?.position || closer.beforeClick(block.position)) return next(block, ...rest);
        passed.add(block);
        return Promise.resolve(undefined);
    });
    // Told as the call returns, before a band that waits (fair play's look first) has passed it on: the block is
    // as the caller had it, from before the click, and the bot is where it clicked from. Whether the click went
    // out is known once its promise settles.
    ctx.observe(ACTIVATE_BLOCK, ({ outcome, args: [block], result }) => {
        if (outcome !== 'done' || !block?.position || !bot.entity?.position) return;
        const at = bot.entity.position.clone?.() ?? { ...bot.entity.position };
        Promise.resolve(result).then(() => {
            if (passed.has(block)) { passed.delete(block); return; }
            closer.noteClick(block, at);
        }, () => { passed.delete(block); });
    });
}

/**
 * Clicks shut, from where the bot stands, the gates the closer says are due (gates.js `toShut`): those it opened
 * that no walk shuts, once it is through them. Each click goes through the bot's `activateBlock`, so the bands that
 * guard a click (reach, hazards) see it too; one refused is tried again a little later.
 * @param {object} bot
 * @param {object} closer - from gates.js
 * @param {(position: {x: number, y: number, z: number}) => object|null} blockOf - the block to click at a cell
 */
export function shutBehind(bot, closer, blockOf) {
    if (!bot.entity?.position) return;
    for (const cell of closer.toShut(bot.entity.position)) {
        const block = blockOf(cell);
        if (!block) continue;
        try { bot.activateBlock(block)?.catch?.(() => {}); } catch { /* refused: tried again a little later */ }
    }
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
        return next(entity, ...rest);
    });
    // Counted where the swing goes out, past every band that could refuse it or let it not be made.
    ctx.intercept(ATTACK, 'tally', (next, entity, ...rest) => {
        const result = next(entity, ...rest);
        rule.struck(entity);
        return result;
    });
    ctx.intercept(CHASE, 'protect', (next, entity, ...rest) => {
        const reason = rule.refusal(entity);
        if (reason) throw attackRefusal(reason);
        return next(entity, ...rest);
    });
}

/**
 * Puts a module's bot's bow under the rule for players and mobs, for as long as the module is on: a drawn arrow
 * that would hit a player or a mob the rule spares, before anything else on its way, is not let go. The draw is put
 * down instead, as a player puts it down, by turning to another slot of the hotbar and back, which the game takes
 * as a stop without a shot, and the edition is told the item is no longer in use (`endItemUse`: on Bedrock the
 * flag can only be read). The bot hears of it as a `shot_held` event with the reason, since a skill drawing in a
 * loop has no refusal to read. Nothing is asked of a draw of anything but a bow in the main hand.
 *
 * The draw's start is watched on `ACTIVATE_ITEM` (a use that went out, so a draw refused is no draw), and the
 * judgment stands in the `protect` band of `DEACTIVATE_ITEM`: a draw put down never reaches the let-go, and the
 * hand's record, which watches the let-go, takes the bow as out of use all the same.
 * @param {object} ctx - the module's context: the guard is on until it stops
 * @param {{refusal: (entity: object) => object|null}} rule - from mobs.js
 * @param {object} options
 * @param {() => object[]} options.entitiesNear - the mobs and players the bot knows of round it
 * @param {(x: number, y: number, z: number) => boolean} options.solidAt - whether the bot knows a cell to be solid
 * @param {() => number} [options.now]
 */
export function guardShots(ctx, rule, { entitiesNear, solidAt, now = Date.now }) {
    const { bot } = ctx;
    let drawnAt = null;
    const bowInHand = () => bot.heldItem?.name === 'bow';
    ctx.observe(ACTIVATE_ITEM, ({ outcome, args }) => {
        if (outcome === 'done' && !args[0] && bowInHand()) drawnAt = now();
    });
    ctx.intercept(DEACTIVATE_ITEM, 'protect', (next, ...args) => {
        const since = drawnAt;
        drawnAt = null;
        if (since === null || !bowInHand() || !bot.entity) return next(...args);
        const me = bot.entity;
        const target = firstHit({
            from: { x: me.position.x, y: me.position.y + (me.eyeHeight ?? 1.62) - 0.1, z: me.position.z },
            yaw: me.yaw, pitch: me.pitch, speed: arrowSpeed(now() - since),
            entities: entitiesNear().filter(entity => entity !== me && entity.id !== me.id), solidAt,
        });
        const reason = target ? rule.refusal(target) : null;
        if (!reason) return next(...args);
        const slot = bot.quickBarSlot;
        bot.setQuickBarSlot((slot + 1) % 9);
        bot.setQuickBarSlot(slot);
        editionOf(bot.registry).endItemUse(bot);
        bot.emit?.('shot_held', { entity: target, reason });
        return undefined;
    });
}

/** The rule guarding a bot's attacks, or null. */
export const mobRuleOf = bot => mobRules.get(bot) ?? null;

const hazardRules = new WeakMap(); // bot -> the rule for lava, fire and TNT (hazards.js)

/**
 * Puts one bot's use of lava, fire and TNT under the rule: placing or using one where it would endanger what
 * is someone's is refused. Nothing is asked while the bot holds anything else, nor for a click on a block that
 * takes the click itself (a chest, a table, a bed, a door), which uses nothing in the hand.
 *
 * A refusal is thrown at once, before the call starts, never handed back as a rejected promise (the pipelines
 * answer at once, src/agent/body/points.js): mineflayer opens a block, crafts at a table and goes to bed by
 * clicking without waiting for the click, and fair play passes `activateItem` on without waiting either. Thrown
 * at once, the refusal ends the caller there, with the reason; handed back later, nobody would catch it, and an
 * opening would wait for a window that never opens. Each method stays as it was otherwise: `activateItem`
 * returns at once, as mineflayer's does.
 * @param {object} ctx - the module's context: the guard is on until it stops
 * @param {{refusal: (itemName: string, position: object) => object|null, takesClick?: (block: object) => boolean}} rule -
 *   from hazards.js
 */
export function guardHazards(ctx, rule) {
    const { bot } = ctx;
    hazardRules.set(bot, rule);
    ctx.own(() => { if (hazardRules.get(bot) === rule) hazardRules.delete(bot); });
    const check = (item, position) => {
        if (!hazardOf(item) || !position) return;
        const reason = rule.refusal(item, position);
        if (!reason) return;
        const where = `${Math.floor(position.x)}, ${Math.floor(position.y)}, ${Math.floor(position.z)}`;
        throw Object.assign(new Error(`Using ${item} at ${where} refused: ${reason.text}. ${reason.hint}`), { code: 'good_neighbor', reason: reason.why });
    };
    // Stands in one of the bot's methods: `spot` says, from its arguments, which item is used and where it would
    // land, or nothing when no item is used.
    const guard = (point, spot) => ctx.intercept(point, 'protect', (next, ...args) => {
        check(...(spot(...args) ?? []));
        return next(...args);
    });
    const held = () => bot.heldItem?.name;
    // A block goes in the cell beside the one it is placed against.
    const beside = (reference, face) => (reference?.position && face
        ? { x: reference.position.x + face.x, y: reference.position.y + face.y, z: reference.position.z + face.z } : reference?.position);
    guard(PLACE_BLOCK, (reference, face) => [held(), beside(reference, face)]);
    guard(PLACE_BLOCK_WITH_OPTIONS, (reference, face) => [held(), beside(reference, face)]);
    // A click on a chest, a table or a door goes to the block, unless the bot is crouching.
    const crouching = () => bot.getControlState?.('sneak') === true || bot.controlState?.sneak === true;
    guard(ACTIVATE_BLOCK, block => (rule.takesClick?.(block) && !crouching() ? null : [held(), block?.position]));
    // A bucket is emptied where the bot looks, or where it stands when it looks at nothing.
    guard(ACTIVATE_ITEM, offHand => [offHand ? bot.inventory?.slots?.[bot.getEquipmentDestSlot?.('off-hand')]?.name : held(),
        bot.blockAtCursor?.(5)?.position ?? bot.entity?.position]);
}

/**
 * Puts what one bot moves in and out of chests under the chest rule: taking from or putting into a chest that
 * isn't the bot's to use is refused, whatever opened it. An opening chest sorting says is its own
 * (library/chest_rule.js) is not asked about: it goes by the chest book already.
 *
 * Items move out of an open window by the window's `withdraw` and `deposit`, and by the bot's lower calls too:
 * a click on a slot, a transfer between ranges, a move from slot to slot, a shift-click out, putting down what
 * the cursor holds. Mineflayer's own calls reach each other inside the plugin, past the bot, so each is stood in
 * by itself (the `protect` band of each, src/agent/body/points.js). A window numbers the chest's slots first, up
 * to `inventoryStart`: a move out of one is taking, a move into one putting. Like the hazard guard's, these
 * refusals are thrown at once, so code that doesn't wait for the call still gets them. A chest in a minecart or
 * a boat is no block, and the chest book has nothing to say of it.
 * @param {object} ctx - the module's context: the guard is on until it stops
 * @param {{refusal: (block: object, way: 'take'|'put') => string|null}} rule - why the bot may not use this
 *   chest now, as a sentence, or null when it may, or the block is no chest
 */
export function guardChests(ctx, rule) {
    const { bot } = ctx;
    // The chest each window stands open on, or null when nothing is asked about it. A window is wrapped once,
    // and follows whichever chest it was last handed out for.
    const windows = new WeakMap();
    const refused = (way, text) => Object.assign(
        new Error(`${way === 'take' ? 'Taking from' : 'Putting into'} the chest refused: ${text}`), { code: 'good_neighbor', reason: 'chest' });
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
    // Each lower call, and what it reads as: the window it moves items in, and the ways it moves them.
    const lowerCalls = [
        [CLICK_WINDOW, (slot, button, mode) => [bot.currentWindow, clickWays(bot.currentWindow, slot, mode)]],
        [TRANSFER, (options = {}) => {
            const window = options.window ?? bot.currentWindow;
            return [window, ways(window, { from: options.sourceStart, to: options.destStart })];
        }],
        [MOVE_SLOT_ITEM, (from, to) => [bot.currentWindow, ways(bot.currentWindow, { from, to })]],
        [PUT_AWAY, slot => [bot.currentWindow, ways(bot.currentWindow, { from: slot })]],
        [PUT_SELECTED_ITEM_RANGE, (start, end, window) => [window ?? bot.currentWindow, ways(window ?? bot.currentWindow, { to: start })]],
    ];
    for (const [point, read] of lowerCalls) {
        ctx.intercept(point, 'protect', (next, ...args) => {
            check(...read(...args));
            return next(...args);
        });
    }
    ctx.intercept(OPEN_BLOCK, 'protect', async (next, block, ...rest) => {
        const own = takeTrust(block);
        const window = await next(block, ...rest);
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
    });
}
