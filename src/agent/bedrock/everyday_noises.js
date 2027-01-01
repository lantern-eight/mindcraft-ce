// SPDX-License-Identifier: CC0-1.0
// The moos and groans of mobs that are only standing about. A Java server sends them. A Bedrock server doesn't: each player's
// game makes them up by itself, for the mobs it knows of, every so often. So the bot's does too, or a mob outside a wall
// would be silent to it alone.

const LEAST_S = 8, MORE_S = 16; // seconds from one noise of a mob to its next: the game's own, when a mob's files give no other
const LOOK_MS = 500;

// The mobs with a noise of that kind, by Bedrock's names. A creeper, a slime and a golem have none.
const VOICED = new Set(`zombie husk drowned zombie_villager zombie_villager_v2 zombie_pigman zombie_horse zombie_nautilus skeleton stray bogged
    parched wither_skeleton spider cave_spider silverfish endermite enderman witch ghast blaze guardian elder_guardian shulker vex vindicator
    evocation_illager pillager ravager piglin piglin_brute hoglin zoglin warden breeze phantom wither ender_dragon camel_husk frostbite
    cow mooshroom pig sheep chicken wolf cat ocelot horse donkey mule skeleton_horse llama trader_llama parrot polar_bear panda fox goat bat
    villager villager_v2 wandering_trader dolphin strider camel sniffer armadillo frog allay happy_ghast`.split(/\s+/));

/**
 * Calls `hear(soundName, position)` for each such noise, with its Java name ("entity.cow.ambient").
 * @param {object} bot
 * @param {(name: string, position: object) => void} hear
 * @returns {() => void} stops it
 */
export function everydayNoises(bot, hear, { now = Date.now, random = Math.random } = {}) {
    const next = new Map(); // by entity id, when it is heard next
    const timer = setInterval(() => {
        const at = now(), about = new Map();
        for (const mob of Object.values(bot.entities ?? {})) if (mob.position && VOICED.has(mob.name)) about.set(mob.id, mob);
        for (const id of next.keys()) if (!about.has(id)) next.delete(id);
        for (const [id, { name, position }] of about) {
            const due = next.get(id);
            if (due === undefined) { next.set(id, at + random() * (LEAST_S + MORE_S) * 1000); continue; } // it had been at it before
            if (at < due) continue;
            next.set(id, at + (LEAST_S + random() * MORE_S) * 1000);
            hear(`entity.${name}.ambient`, position);
        }
    }, LOOK_MS);
    timer.unref?.();
    return () => clearInterval(timer);
}
