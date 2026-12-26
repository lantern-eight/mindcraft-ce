// SPDX-License-Identifier: CC0-1.0
// How the bot stands, as plain data for a record: a whole look for the regular samples, and a short one for each second
// before a death.
//
// This is for whoever runs the bot and reaches no model, so the mobs near it are the ones there are, each marked with
// whether the bot could know of it: a death by something it never saw is told apart from one it walked into.
import * as world from '../library/world.js';

const NEAR = 16;      // blocks round the bot whose mobs are listed
const NEAR_KEPT = 6;  // and how many of them, the nearest first
const FULL_AIR = 20;
const LITTER = new Set(['item', 'experience_orb', 'item_frame', 'glow_item_frame', 'painting', 'armor_stand']);

const round = n => Math.round(n * 10) / 10;
const triple = p => [round(p.x), round(p.y), round(p.z)];

/** Where the bot is, or null before it is anywhere. */
export const positionOf = bot => (bot.entity?.position ? triple(bot.entity.position) : null);

/** Everything the bot carries, by name: the bag, what it wears and its other hand. */
export function carried(bot) {
    const items = {};
    for (const item of bot.inventory?.slots?.slice(5) ?? []) if (item) items[item.name] = (items[item.name] ?? 0) + item.count;
    return items;
}

/** The mobs and players round the bot: `[name, blocks]`, and `'unseen'` third for one the bot does not know of. */
export function near(bot) {
    const here = bot.entity.position;
    const known = new Set(world.getNearbyEntities(bot, NEAR + 1).filter(entity => entity.lastSeenAt === undefined).map(entity => entity.id));
    return Object.values(bot.entities ?? {})
        .filter(entity => entity !== bot.entity && entity.position && entity.name && !LITTER.has(entity.name))
        .map(entity => ({ entity, blocks: entity.position.distanceTo(here) }))
        .filter(({ blocks }) => blocks <= NEAR)
        .sort((a, b) => a.blocks - b.blocks).slice(0, NEAR_KEPT)
        .map(({ entity, blocks }) => [entity.name, round(blocks), ...(known.has(entity.id) ? [] : ['unseen'])]);
}

/** The biome round the bot, or null where the land isn't there yet. */
function biomeOf(bot) {
    try { return world.getBiomeName(bot); } catch { return null; }
}

/** One second of the black box. */
export function moment(bot, { activity, action }) {
    const { entity } = bot, air = bot.oxygenLevel;
    return {
        pos: positionOf(bot), health: round(bot.health ?? 0), food: bot.food ?? null, activity,
        ...(action ? { action } : {}),
        ...(bot.heldItem ? { held: bot.heldItem.name } : {}),
        ...(Number.isFinite(air) && air < FULL_AIR ? { air } : {}),
        ...(entity.isInLava ? { in: 'lava' } : entity.isInWater ? { in: 'water' } : {}),
        ...(entity.onGround ? {} : { falling: round(entity.velocity?.y ?? 0) }),
        near: near(bot),
    };
}

/** One regular sample. */
export function sample(bot, { activity, action, asking, job, usd }) {
    const worn = bot.inventory?.slots?.slice(5, 9).filter(Boolean).map(item => item.name) ?? [];
    return {
        pos: positionOf(bot), dim: bot.game?.dimension ?? null, biome: biomeOf(bot),
        health: round(bot.health ?? 0), food: bot.food ?? null, timeOfDay: bot.time?.timeOfDay ?? null, day: bot.time?.day ?? null,
        bag: carried(bot), ...(worn.length ? { worn } : {}), ...(bot.heldItem ? { held: bot.heldItem.name } : {}),
        activity, ...(action ? { action } : {}), ...(asking.length ? { asking } : {}), job, usd,
    };
}
