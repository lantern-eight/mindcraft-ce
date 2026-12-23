// Which mobs the bot hunts, and which it fights: a hostile one always, a neutral one only once it has turned on
// the bot. That takes remembering what each has done, which is kept here for the life of the process (one bot).
import minecraftData from 'minecraft-data';
import settings from '../../../settings.js';
import { editionOf } from '../edition/index.js';

// Fork hook (docs/core-hooks.md, 72): what a mob shows (its age, its anger, a lit fuse, its health) is asked of the
// edition seam, which reads it where the bot's edition keeps it: on Java by the field's name in the game data
// (src/agent/edition/java.js), on Bedrock in its own flags.
let watched = null; // the bot watchAggro was given
let configured_data; // the game data of the configured version, for before there is a bot

function gameData() {
    if (watched?.registry) return watched.registry;
    if (configured_data === undefined) {
        try { configured_data = minecraftData(settings.minecraft_version) ?? null; } catch (err) { configured_data = null; }
    }
    return configured_data;
}
const seam = () => editionOf(gameData());

export function isHuntable(mob) {
    if (!mob || !mob.name) return false;
    const animals = ['chicken', 'cow', 'llama', 'mooshroom', 'pig', 'rabbit', 'sheep'];
    return animals.includes(mob.name.toLowerCase()) && !seam().isBaby(mob, gameData());
}

/** A creeper that has begun to swell: it blows up in a second and a half. */
export function isLitCreeper(mob) {
    return mob?.name === 'creeper' && seam().isFusing(gameData(), mob);
}

// ---- neutral mobs ----
// A neutral mob is no enemy until this bot has given it cause: a zombified piglin that is struck brings its whole
// group, a wolf bites back, a piglin attacks a bot with no gold on. Striking one that is calm is how most bots
// died in the nether, and striking one that is busy with something else (a tame wolf fighting a skeleton, a
// zombified piglin chasing another player) starts a fight that was never the bot's. What the server tells the
// client:
//   - who hurt whom ("entityHurt" with its source, on 1.20 and later): exact. A mob that hurt the bot, and a mob
//     the bot hurt, have turned on the bot
//   - that a mob is angry (the edition seam's isAngered): on Java the "aggressive" bit of its flags, on while it
//     goes at its target and off again between its swings, and an enderman's "creepy" field; Bedrock has a flag
//   - never whom a mob is after
// So a neutral mob counts as the bot's enemy when it hurt the bot, when the bot hit it or set out to fight it, or
// when it turned angry soon after the bot hit one of its kind: the group a struck zombified piglin or bee
// calls in. Angry at anything else, it is left alone.
// Fork hook (docs/core-hooks.md): also by Bedrock's name for the zombified piglin, `zombie_pigman`.
const NEUTRAL = new Set(['zombified_piglin', 'zombie_pigman', 'enderman', 'piglin', 'wolf', 'bee', 'polar_bear', 'llama', 'trader_llama', 'panda', 'dolphin', 'goat']);
const angry_until = new Map(); // entity id -> the time until which it counts as after the bot
const kind_angered_until = new Map(); // mob name -> the time until which that kind's angry ones count as after the bot
let wearing_gold = false; // piglins leave a bot with gold on alone

/**
 * Marks a mob as after the bot for a while: it hurt the bot, the bot hit it, or the bot set out to fight it. A
 * passive mob is never marked: hitting a cow does not make it fight back.
 */
export function noteAggro(entity, ms = 45000) {
    if (entity?.id === undefined || isHarmless(entity)) return;
    angry_until.set(entity.id, Math.max(angry_until.get(entity.id) ?? 0, Date.now() + ms));
}

function provoked(mob) {
    return (angry_until.get(mob.id) ?? 0) > Date.now();
}

/** True for a mob that only fights when provoked. A piglin is one for a bot that wears gold. */
export function isNeutral(mob) {
    if (!mob || !NEUTRAL.has(mob.name)) return false;
    return mob.name !== 'piglin' || wearing_gold;
}

/** Keeps track of which mobs have turned on the bot. Called once, right after initBot. */
export function watchAggro(bot) {
    watched = bot;
    bot.on?.('entityHurt', (entity, source) => {
        if (!source || !entity) return;
        if (entity === bot.entity && source !== bot.entity && source.type !== 'player') noteAggro(source);
        else if (source === bot.entity && entity !== bot.entity && entity.type !== 'player') {
            noteAggro(entity);
            if (NEUTRAL.has(entity.name)) kind_angered_until.set(entity.name, Date.now() + 30000);
        }
    });
    bot.on?.('entityUpdate', (entity) => {
        if (!NEUTRAL.has(entity?.name) || (kind_angered_until.get(entity.name) ?? 0) <= Date.now()) return;
        if (seam().isAngered(bot.registry, entity)) noteAggro(entity, 15000);
    });
    bot.on?.('entityGone', (entity) => angry_until.delete(entity?.id));
    const gold = setInterval(() => {
        const slots = bot.inventory?.slots;
        wearing_gold = !!slots && [5, 6, 7, 8].some(slot => slots[slot]?.name?.startsWith('golden_'));
    }, 2000);
    gold.unref?.();
    bot.once?.('end', () => clearInterval(gold));
}

// The mobs and players seen to die, by id, with when: the server tells of a death (mineflayer's entityDead) a
// moment before it takes the body away. A record is kept a minute, long enough for a fight to read it after the
// body is gone.
const died_at = new Map();
const DEATH_KEPT_MS = 60000;

/** Keeps track of which entities have died, for hasDied. Called once, right after initBot. */
export function watchDeaths(bot) {
    bot.on?.('entityDead', (entity) => {
        if (entity?.id === undefined) return;
        const now = Date.now();
        for (const [id, at] of died_at) if (now - at >= DEATH_KEPT_MS) died_at.delete(id);
        died_at.set(entity.id, now);
    });
}

/**
 * True for an entity that has died: the server told of its death, or its health is at nothing (a mob is dead at
 * the blow that takes it there, and the server takes it away a second later, when it has fallen over). Not for
 * one the server just took away: a mob that despawns or goes out of the bot's tracking range is gone, not dead.
 */
export function hasDied(entity) {
    if (entity?.id === undefined) return false;
    const at = died_at.get(entity.id);
    if (at !== undefined && Date.now() - at < DEATH_KEPT_MS) return true;
    const health = entity.type === 'player' ? null : seam().healthOf(gameData(), entity);
    return typeof health === 'number' && health <= 0;
}

/**
 * True for a mob that can do the bot no harm whatever is done to it: the animals that run when hit, and the
 * like. Not the neutral ones (a wolf, a bee, a llama).
 */
const HARMLESS_TYPES = new Set(['animal', 'passive', 'water_creature', 'ambient']);
const HARMFUL_ANIMALS = new Set(['hoglin', 'pufferfish']);
// Animals Bedrock's game data types as hostile, since the game counts them among a world's monsters.
const HARMLESS_MONSTERS = new Set(['sulfur_cube', 'camel_husk', 'zombie_horse']);
export function isHarmless(mob) {
    if (!mob || !mob.name || mob.type === 'player') return false;
    if (NEUTRAL.has(mob.name) || HARMFUL_ANIMALS.has(mob.name)) return false;
    return HARMLESS_TYPES.has(mob.type) || HARMLESS_MONSTERS.has(mob.name);
}

/** A baby piglin: it plays, takes gold and never fights. */
export function isBabyPiglin(mob) {
    return mob?.name === 'piglin' && seam().isBaby(mob, gameData());
}

// Mobs the game data types as "mob" or "hostile" that never attack a player who leaves them alone: the
// golems, the allay, fish and tadpoles. Kept from Mindcraft-CE's rules so calm mobs stay calm.
const NOT_HOSTILE = new Set(['iron_golem', 'snow_golem', 'copper_golem', 'allay',
    'cod', 'salmon', 'pufferfish', 'tropical_fish', 'tadpole']);

/**
 * True for a mob the bot treats as an enemy: one that attacks on sight, or one that has turned on this bot (see
 * watchAggro). A passive mob never is, whatever was done to it.
 */
export function isHostile(mob) {
    if (!mob || !mob.name || mob.type === 'player') return false;
    if (isBabyPiglin(mob) || isHarmless(mob)) return false; // they do no harm, whatever was done to them
    // whatever has turned on the bot is an enemy, a wolf, a llama or a hoglin too. not a golem: that fight is not won
    if (provoked(mob) && mob.name !== 'iron_golem') return true;
    if (NOT_HOSTILE.has(mob.name) || isNeutral(mob)) return false;
    return mob.type === 'mob' || mob.type === 'hostile';
}
