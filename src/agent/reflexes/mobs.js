// SPDX-License-Identifier: CC0-1.0
// What the mob reflex and the fight know about the hostile mobs around the bot, read the fair way.
//
// Mobs come from world.js, like every reflex's: what is in view under fair play, everything the server
// tracks without it. A mob that just slipped out of view is handed out as a stand-in where it was last
// seen; it is kept as a place to keep away from, and nothing is read from it (its aim or its target would
// be read from the live mob behind the wall). Whether a mob is aiming or has a target is asked of the
// edition seam: a player sees a bow raised, arms out.
//
// Whether a mob is one the bot leaves alone (someone's: named, tamed, on a lead) is asked where the attack
// skills ask it (library/mob_rule.js), of a mob in view. Such a mob is never fought: the bot backs away from it
// when it comes, as under a standing order to.
//
// Whom a mob is after, when it isn't the bot, is asked of the module that looks out for the people around (AFTER_WHOM,
// the `defend_friends` setting). With none, no mob is after anyone else.
//
// Creepers are left out: the creeper reflex owns them.
import Vec3 from 'vec3';
import * as world from '../library/world.js';
import { worldQueries } from '../library/world_queries.js';
import * as mc from '../../utils/mcdata.js';
import { ask } from '../framework/index.js';
import { sparedBy } from '../library/mob_rule.js';
import { AFTER_WHOM } from '../tick/points.js';
import settings from '../settings.js';
import { editionOf } from '../edition/index.js';
import { bestWeapon } from './decide.js';
import { RETREAT_TO } from './mob_decide.js';
import { lineBlocked } from '../perception/solid_line.js';
import { hiddenFrom } from './moves.js';
import { createCrossbowWatch } from './loaded_crossbow.js';
import { offHandOf, shieldTuning } from './shield.js';
import { canShoot, archersInSight, flyersInSight } from '../library/skills.js';

const LOOK_WITHIN = 24;
const crossbows = new WeakMap(); // bot -> what each crossbow in view was last seen doing (loaded_crossbow.js)

// Neutral mobs, which isHostile leaves out: they let a player be until provoked, and then attack. One in
// view that has turned on someone, arms raised as a player sees it, counts with the hostile mobs, unless others are about
// and it has no eye for the bot: they gave it cause, and it lets everyone else be.
const PROVOKABLE = new Set(['enderman', 'zombified_piglin']);
const provoked = (bot, edition, entity) => PROVOKABLE.has(entity.name) && entity.lastSeenAt === undefined
    && edition.isAggressive(bot.registry, entity);

/**
 * The hostile mobs within 24 blocks, nearest first, as plain objects for the decisions.
 * @param {object} bot
 * @param {Set<number>} [dying] - mobs seen dying, which can't fight any more
 * @param {object} [beat] - the beat of shots heard (shot_beat.js): an archer whose next shot is due counts as
 *     drawing, where the game shows no bow drawn
 * @returns {{id:number, name:string, position:object, distance:number, seenNow:boolean, aiming:boolean, canHit:boolean,
 *     drawing:boolean, aggressive:boolean, spared:boolean, after:{name:string, position:object}|null, height:number}[]} canHit:
 *     whether a shot from one aiming would reach the bot, by the blocks it knows of: an archer seen through leaves or a
 *     window aims all the same. drawing: about to loose a
 *     shot (a bow drawn, a crossbow loaded a while ago), the moment to raise a shield. spared: one the bot may not attack. after: the player in view it
 *     is after, when that isn't the bot
 */
export function mobsAround(bot, dying = new Set(), beat = null) {
    const edition = editionOf(bot.registry);
    const here = bot.entity.position;
    const eye = { x: here.x, y: here.y + (bot.entity.eyeHeight ?? 1.62), z: here.z };
    if (!crossbows.has(bot)) crossbows.set(bot, createCrossbowWatch());
    // A crossbow shows its shot a second or two ahead: loaded, but only about to shoot at the end of that.
    const aboutToShoot = entity => {
        const drawing = edition.isDrawing(bot.registry, entity, eye), wait = edition.loadedWaitMs(entity.name);
        return wait ? crossbows.get(bot).due(entity.id, drawing, wait) : drawing;
    };
    const after = ask(bot, AFTER_WHOM) ?? { of: () => null, forBot: () => true };
    const blockAt = pos => worldQueries(bot).believedAt(bot, pos);
    return world.getNearbyEntities(bot, LOOK_WITHIN)
        .filter(entity => (mc.isHostile(entity) || (provoked(bot, edition, entity) && after.forBot(entity))) && entity.name !== 'creeper' && !dying.has(entity.id))
        .map(entity => {
            const seenNow = entity.lastSeenAt === undefined;
            const aiming = seenNow && edition.isAiming(bot.registry, entity, eye);
            return {
                id: entity.id, name: entity.name, height: entity.height ?? 1.8,
                position: { x: entity.position.x, y: entity.position.y, z: entity.position.z },
                distance: entity.position.distanceTo(here), seenNow,
                aiming, canHit: aiming && !hiddenFrom(blockAt, headOf(entity), here),
                drawing: seenNow && (aboutToShoot(entity)
                    || (shieldTuning.beat && Boolean(beat?.due(entity.id, edition.shotBeatMs(entity.name, bot.game?.difficulty))))),
                aggressive: seenNow && edition.isAggressive(bot.registry, entity),
                spared: seenNow && Boolean(sparedBy(bot, entity)),
                after: seenNow ? after.of(entity) : null,
            };
        });
}

/** Where a mob sees and shoots from. */
export const headOf = mob => ({ x: mob.position.x, y: mob.position.y + (mob.height ?? 1.8) * 0.9, z: mob.position.z });

/** The mob with this id as the bot sees it now, live and in view, or null. */
export function mobInView(bot, id) {
    return world.getNearbyEntities(bot, LOOK_WITHIN).find(entity => entity.id === id && entity.lastSeenAt === undefined) ?? null;
}

// How the decisions take a mob the bot leaves alone: as one it was told to back away from.
const SPARED = Object.freeze({ stance: 'flee', distance: RETREAT_TO, spared: true });

/**
 * The standing order that applies to each mob now, as the decisions ask for it. A mob the bot leaves alone is
 * backed away from, whatever the orders say of its kind.
 * @param {object|null} orders - the standing orders (orders.js), or none
 * @param {object} self - from selfOf
 */
export function ordersFor(orders, self) {
    return mob => (mob.spared ? SPARED : orders?.orderFor(mob.name, self) ?? null);
}

// What the reflexes say goes to chat at most once every 2 seconds, and the same line at most once every 30
// seconds, the pace the modes' narration keeps: a fight decides again and again, and a server kicks a client
// that talks faster than about one message a second. The behavior log keeps every line.
const SAY_INTERVAL_MS = 2000;
const SAY_REPEAT_MS = 30000;
const lastSaid = new WeakMap(); // agent -> { at, message }: the line last said in chat

/** Notes a line in the behavior log, and says it in chat when the bot narrates what it does, at a pace chat takes. */
export function say(agent, message) {
    agent.bot.modes.behavior_log += message + '\n';
    if (agent.shut_up || !settings.narrate_behavior) return;
    const now = Date.now();
    const last = lastSaid.get(agent);
    if (last && (now - last.at < SAY_INTERVAL_MS || (last.message === message && now - last.at < SAY_REPEAT_MS))) return;
    lastSaid.set(agent, { at: now, message });
    agent.openChat(message);
}

// Armor points of each piece, the same on both editions: what the armor bar shows a player.
const PIECE_POINTS = { helmet: 0, chestplate: 1, leggings: 2, boots: 3 };
const ARMOR_POINTS = {
    leather: [1, 3, 2, 1], copper: [2, 4, 3, 1], golden: [2, 5, 3, 1], chainmail: [2, 5, 4, 1],
    iron: [2, 6, 5, 2], diamond: [3, 8, 6, 3], netherite: [3, 8, 6, 3],
};
const pointsOf = name => {
    if (name === 'turtle_helmet') return 2;
    const [, material, piece] = /^([a-z]+)_(helmet|chestplate|leggings|boots)$/.exec(name ?? '') ?? [];
    return ARMOR_POINTS[material]?.[PIECE_POINTS[piece]] ?? 0;
};

/** The armor points of what the bot wears, as its armor bar shows them. */
export function armorOf(bot) {
    if (typeof bot.getEquipmentDestSlot !== 'function') return 0;
    return ['head', 'torso', 'legs', 'feet']
        .map(part => bot.inventory?.slots?.[bot.getEquipmentDestSlot(part)]?.name)
        .reduce((sum, name) => sum + pointsOf(name), 0);
}

/** What the bot knows about itself, for the decisions: where it is, its health and food, whether it carries
 *  a sword or an axe (for an order to fight when armed), and the armor it wears and whether it has a shield
 *  (for how much it takes on). */
export function selfOf(bot) {
    const position = bot.entity.position;
    return {
        position: { x: position.x, y: position.y, z: position.z },
        health: bot.health ?? 20, food: bot.food ?? 20, gameMode: bot.game?.gameMode,
        armed: bestWeapon(bot.inventory?.items?.().map(item => item.name) ?? [], editionOf(bot.registry).meleeOf) !== null,
        armor: armorOf(bot),
        // In the off-hand already, or carried: the fight puts a carried one there as it starts.
        shielded: offHandOf(bot)?.name === 'shield' || Boolean(bot.inventory?.items?.().some(item => item.name === 'shield')),
        shoots: canShoot(bot), // a bow and arrows
    };
}

// The mobs an arrow from where the bot stands would reach by Mindcraft-CE's own tests for its shots, an archer with
// a line to the bot and a flyer in the open (skills.js), each asking what the bot knows of the blocks between.
const inClearShot = bot => new Set([...archersInSight(bot, 40), ...flyersInSight(bot, 48)].map(entity => entity.id));

/**
 * Whether the bot would shoot at a mob in view from where it stands: with a clear line to it, or with no block it
 * knows of in the way. A mob at the edge of a player's screen shows its feet and not its head, and the air up to
 * the head is then air the bot isn't looking at; a player turns to the mob to shoot, and has the line (faceForShot).
 * Worked out once, for the mobs round the bot now.
 * @returns {(mob: {id: number, position: object, height: number}) => boolean}
 */
export function inBowShot(bot) {
    const clear = inClearShot(bot);
    const here = bot.entity.position, eye = { x: here.x, y: here.y + (bot.entity.eyeHeight ?? 1.62), z: here.z };
    const blockAt = pos => worldQueries(bot).believedAt(bot, pos);
    return mob => clear.has(mob.id) || !lineBlocked(blockAt, eye, headOf(mob));
}

/**
 * Turns to a mob the bot is about to shoot, when it hasn't the whole line to it in view yet.
 * @param {object} bot
 * @param {number} id
 * @returns {Promise<boolean>} whether the line is clear, facing it
 */
export async function faceForShot(bot, id) {
    if (inClearShot(bot).has(id)) return true;
    const mob = mobInView(bot, id);
    if (!mob) return false;
    const head = headOf(mob);
    await bot.lookAt(new Vec3(head.x, head.y, head.z), true);
    return inClearShot(bot).has(id);
}
