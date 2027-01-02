// SPDX-License-Identifier: CC0-1.0
// The questions Mindcraft-CE's skills ask of this fork's modules: one slot each (docs/framework.md).
//
// A skill that can be done another way asks its slot first. With no module answering, the answer is the slot's
// fallback and the stock skill runs, so stock behavior is unchanged. A module answers with `ctx.provide`.
//
// The slots live here, and are answered through the kernel, on purpose: skills.js and world.js are handed to code
// the model writes, so a setter beside them would let that code change an answer back.
import { defineSlot } from '../framework/index.js';

// What world.js asks: defined beside the raw queries that are its fallback.
export { WORLD_QUERIES } from './world_queries.js';

/**
 * Whether a mob is close enough to hit without walking to it first: `(entity) => boolean`.
 *
 * attackEntity, told to land one hit, walks to the mob first only when it is more than five blocks away, the
 * reach Mindcraft has always used. Fair play holds the bot to a survival player's reach, where a swing from four
 * blocks away would be refused, and answers by that reach instead. Asked through `withinAttackReach`
 * (attack_reach.js).
 */
export const ATTACK_REACH = defineSlot({ name: 'attack_reach', about: 'Whether a mob is close enough to hit from where the bot stands' });

/**
 * A way of facing a mob before a single hit: `async (entity) => void`.
 *
 * mineflayer's attack doesn't turn the bot. Stock, the walk up to the mob left the bot facing it, near enough,
 * and a bot that sees all around needs no more. Fair play holds a hit to a mob in view, and turns the bot at a
 * player's speed, so the walk may end facing another way; it answers with a look at the mob, as a player turns
 * to it. Asked through `faceBeforeHit` (attack_reach.js).
 */
export const FACE_BEFORE_HIT = defineSlot({ name: 'face_before_hit', about: 'Turns the bot to a mob before a single hit' });

/**
 * Whether digDown digs a staircase instead of a shaft: true when it does.
 *
 * Mindcraft's digDown digs the column under the bot's feet, and before each block reads the two below it for
 * lava, water or a drop. A player standing there can't see those: they are still inside the ground. The staircase
 * is Mindcraft-CE's own, the one goToPosition digs toward a goal far below (`digDownToward` in skills.js), aimed
 * `distance` blocks down and as far ahead the way the bot faces: it sees each block before the bot stands on it.
 * Fair play answers true, unless its rules of sight see all round. With no answer, the shaft.
 */
export const DIG_DOWN_STAIRS = defineSlot({ name: 'dig_down_stairs', about: 'Whether digDown digs a staircase instead of a shaft', fallback: false });

/**
 * A way of looking for a drop that didn't come: `async (bot, cell, how) => boolean`, true when it did something
 * worth a second pickup.
 *
 * collectBlocks breaks a block and picks up the drops it can find. Usually the drop is in the bag by then. When
 * it isn't, a player who sees only what is in front of them looks where the block was, and goes over to the hole
 * if the item is still nowhere to be seen: it may lie at the bottom, hidden by the rim or below the edge of the
 * screen. And when a tall plant is cut and comes down, its upper pieces fall from higher and land farther off,
 * to any side: a player short of some looks round for them (`how.scattered`). Fair play answers under a narrowed
 * field of view (fairplay/missing_drop.js). Stock behavior sees every drop. Asked through `lookForDrop`
 * (drop_look.js).
 */
export const DROP_LOOK = defineSlot({ name: 'drop_look', about: 'Looks for the drop of a broken block that did not reach the bag' });

/**
 * A way of looking around before a search: `async (bot, nearest) => boolean`, true when it looked.
 *
 * collectBlocks, goToNearestBlock, goToNearestEntity and attackNearest each search for the nearest thing of a
 * kind and act on it. A player who can see only what is in front of them turns round before giving up, or before
 * walking off to a far one when a near one may be behind them. Fair play answers under a narrowed field of view
 * (perception/look_around.js). Asked through `lookBeforeSearch` (search_look.js).
 */
export const SEARCH_LOOK = defineSlot({ name: 'search_look', about: 'Looks around before a search acts on what it found' });

/**
 * A last look for a mob before a search for it gives up: `async (bot, kind, { fits, found }) => object|null`. It turns to
 * where one of that kind was last seen or heard, until `found()` is true, and answers the freshest of those places:
 * `{ heard: false, msAgo, x, y, z }`, or `{ heard: true, msAgo, text }` for a sound, which has a way and no place. Null when
 * there was none. `fits(entity)` says which of them the search is for.
 *
 * Looking around is done by compass heading, and not again for a while. A player who hears a sheep turns to the sound.
 * Fair play answers (perception/look_around.js). Asked through `lookWhereLast` (search_look.js).
 */
export const LAST_KNOWN = defineSlot({ name: 'last_known', about: 'Turns to where a mob was last seen or heard, and says where that was' });

/**
 * A look about while the bot waits: `(bot) => void`, asked again and again for as long as the wait lasts.
 *
 * A bot that stands by its bed, beside a player or at its furnace sees one side only, and what comes from another reaches it
 * unseen. Fair play answers with a turn of the head every few seconds (fairplay/idle_look.js). Asked through
 * `lookWhileWaiting` (search_look.js).
 */
export const WAITING_LOOK = defineSlot({ name: 'waiting_look', about: 'Looks about while the bot waits for something' });

/**
 * Where the bot remembers something, for a search or a "you have none" that came up empty: `(what, options) =>
 * string|null`, a sentence for the model, or null when it remembers none.
 *
 * A search knows what is about now, as far off as it looks. A player who sees no sheep thinks of the ones they passed, and
 * one short of iron of the chest they left some in. It is told and not walked to: whether to go is the model's to decide.
 * World memory answers. Asked through `youRemember` (search_look.js), which says what `what` and `options` are.
 */
export const LAST_SEEN = defineSlot({ name: 'last_seen', about: 'Where the bot remembers a mob, a block, a thing or an item in a chest, in words' });

/**
 * A way of going to a player who is out of view: `async (username) => entity|null`, their entity once the bot sees them.
 *
 * goToPlayer, followPlayer and giveToPlayer know a player only while they are in view. A person who sees nobody looks
 * at the locator bar, goes the way it shows and looks out for them. Finding players answers (src/agent/locator/), and
 * says why when it ends without them. It is part of whatever action asks. Asked through `findPlayer` (search_look.js),
 * after a look round. With no answer the skill gives up.
 */
export const PLAYER_SEEK = defineSlot({ name: 'player_seek', about: 'Goes to a player who is out of view until the bot sees them' });

/**
 * Another bot about to be handed something: `(username, item, count) => { near: async (blocks) => void, thrown: () => void, over: () => void } | null`.
 *
 * giveToPlayer walks up to whoever it is for and throws from three blocks off. A person sees the bot come and waits for it; a
 * bot is at work on something else, and walks on. With an answer the other one is told: `near` is called before each look at
 * them, with how far off they are, `thrown` once it is on the ground or on its way there, and `over` once all is done. The
 * `hand_overs` module answers (src/agent/hand_overs/), with null for anybody who is no bot of the same MindServer.
 */
export const HAND_OVER = defineSlot({ name: 'hand_over', about: 'Has another bot wait for what it is about to be handed' });

/**
 * Other spots to try for a way to a player: `(username, { over }) => async () => boolean`. What it returns goes on to the
 * next spot and looks round there, and answers whether the walk to them is worth another try. It has `begun` set once it
 * has gone looking, and `where()`, the spot the player is known to be at, or null. A player who is not about over or
 * under the bot, as `isAbout()` tells, is not looked for. `over` is asked all along, and true from it ends the search at once. With `over` there
 * is `along(path)` too, which walks a route of the pathfinder's.
 *
 * goToPlayer gives up where it finds no way. A person standing over a cave their friend is in walks about until they
 * come on the way down. followPlayer asks as well, where it knows where the player is and has no way to them. Finding
 * players answers (src/agent/locator/). With no answer the skill gives up.
 */
export const WAYS_TO_PLAYER = defineSlot({ name: 'ways_to_player', about: 'Other spots to look from for a way to a player' });

/**
 * The rule for which players and mobs the bot leaves alone: `{ refusal(entity) }`, answering
 * `{ who, text, hint }` for a player or mob it may not attack, or null when it may.
 *
 * Good-neighbor rules refuse the hit itself, at the bot's `attack`. The skills and modes that pick their own
 * target (attackNearest, attackEntity, defendSelf, self_defense, hunting) ask first, so "attack a cow" takes the
 * wild cow and not the calf beside it, and a refusal reads as a plain answer instead of a failed swing. The
 * good-neighbor module answers when `protect_players` or `protect_animals` is on; stock behavior attacks any
 * mob. Asked through `sparedBy` (mob_rule.js).
 */
export const MOB_RULE = defineSlot({ name: 'mob_rule', about: 'Which players and mobs the bot leaves alone' });

/**
 * The rule for which chests are the bot's to use: `{ refusal(block, way) }`, where `way` is `'take'` or `'put'`,
 * answering why the bot may not use that chest now as a sentence for the model, or null when it may.
 *
 * The chest skills the bot came with (takeFromChest, putInChest) use whichever chest is nearest and know nothing
 * of owners, and generated code calls them directly. Under good-neighbor rules (`protect_chests`) chest sorting
 * answers from its chest book, which knows whose each chest is; the good-neighbor module holds every opening's
 * window to the same answer. A name and a position are enough to ask with, so a chest the bot only remembers is judged
 * too. Stock behavior uses every chest. Asked through `chestRefusal` (chest_rule.js).
 */
export const CHEST_RULE = defineSlot({ name: 'chest_rule', about: 'Whether a chest is the bot\'s to take from or put into' });

/**
 * Which bed to sleep in: `(beds) => beds`, the free beds the bot knows of within reach, nearest first, given back with
 * the one to try first at the front.
 *
 * goToBed takes the nearest, which may be a player's or a villager's with the bot's own a few steps further. Nights
 * answers (src/agent/nights/): its own bed, then the others by distance, those in a village last. Asked through
 * `bedsToTry` (bed_choice.js), and with an answer goToBed goes on to the next bed when it can't get into one.
 */
export const BED_CHOICE = defineSlot({ name: 'bed_choice', about: 'Which of the beds near the bot it should sleep in' });

/**
 * Another way of smelting: `{ smeltItem(bot, itemName, num), clearFurnace(bot) }`, each answering true or false as
 * the skill does. Those two are all that is asked of an answer.
 *
 * Mindcraft's smeltItem stands at an open furnace until it is done, can wait for ever on one that never opens,
 * and afterwards digs up "the nearest furnace", which may not be the one it placed. Smelting answers with a way
 * that loads a free furnace, shuts it and comes back (src/agent/smelting/).
 */
export const SMELT_WAY = defineSlot({ name: 'smelt_way', about: 'Another way to smelt, and to empty a furnace, than standing at it' });

/**
 * A pickaxe for the rock a job is about to dig: `async (blocks, { wanted }) => { stop: string|null, made: boolean }`.
 *
 * A player digging stairs down sees their pickaxe wear out, makes another stone one from the stones in the bag, and
 * keeps the iron one for the ore that needs it. Asked before each step of a stair and each block of a shaft or a
 * gathering job. `blocks` are what is about to be dug. `wanted`: the job is after those very blocks, not after a way
 * through them. The answer's `stop` is why no more should be dug, in words for the model, and `made` tells that a
 * new pickaxe is in the bag and the bot may have stepped aside for it. Tool care answers (src/agent/toolcare/). Asked
 * through `readyToDig` (dig_tool.js). With no answer the job digs on with what the bag holds.
 */
export const DIG_TOOL = defineSlot({ name: 'dig_tool', about: 'A pickaxe for the rock a job is about to dig, or why to stop' });

/**
 * A way of making room in a full bag: `async () => string|null`, what it did, for the job's result.
 *
 * Asked by a gathering job before each block it breaks, when nothing more fits (bag_room.js). Chest storage
 * answers by putting things away when the bot's chests are near (src/agent/storage/).
 */
export const ROOM_MAKER = defineSlot({ name: 'room_maker', about: 'Makes room in a full bag, in the middle of a gathering job' });

/**
 * What is left to try when a walk isn't getting anywhere: `{ walk?, digPrice?, digsByHand? }`, each part optional.
 *
 * `walk(bot, goal, log, go)` makes a planned walk, where `go()` hands the goal to the pathfinder; it may call
 * `go` again after trying something else. `digPrice(bot, block)` is what digging a block the bot's tools can't
 * harvest adds to a route's price. `digsByHand(bot, goal, block)` is whether the walk to a goal digs such a block by hand
 * from its start. Stuck recovery answers all three (src/agent/recovery/). Asked through `walkWith`, `wastedDigPrice` and
 * `digsByHand` (last_resort.js).
 */
export const LAST_RESORTS = defineSlot({ name: 'last_resorts', about: 'What a walk tries when the pathfinder fails, and the price of a wasted dig' });

/**
 * Kept answers to "can the bot walk to that mob?": a cache made by `createPathVerdicts` (path_verdicts.js).
 *
 * world.isClearPath asks here before it searches. With no answer, nothing is kept and every ask searches, as in
 * Mindcraft. The threat reflexes, which ask every round, keep one.
 */
export const PATH_VERDICTS = defineSlot({ name: 'path_verdicts', about: 'Recent answers to whether the bot can walk to a mob, kept between asks' });

/**
 * A way toward a goal that the bot already knows, walked before a walk is planned:
 * `(bot, goal, log) => Promise<{followed?: boolean, noDigging?: boolean}|null>`.
 *
 * Every walk in skills.js ends in goToGoal, which asks here first (`followKnownWay`, travel_guide.js). A guide
 * only ever has to get the bot closer: goToGoal plans the rest from wherever it left the bot. It may find the
 * way blocked by someone's build (`noDigging`), and the rest of the trip then digs nothing. It rejects only for
 * a trip that was interrupted. World memory answers with the bot's trail. With no answer nothing is walked
 * first, as in Mindcraft.
 */
export const TRAVEL_GUIDE = defineSlot({ name: 'travel_guide', about: 'Walks the bot along a way it already knows, before a walk is planned' });

/**
 * How a long walk is made before goToGoal plans to the goal itself:
 * `(bot, goal, log, { between }) => Promise<{handBack?: string}|null>`.
 *
 * It only ever has to get the bot closer, and `between` asks the travel guide again on the way. It may stop short to
 * hand the trip back to whoever sent the bot, having said why (`handBack`). Routing answers for a bot on fair legs:
 * with a walk along a corridor, or a stretch at a time (legs/stretches.js) while `corridors` is off. With no answer
 * nothing is walked first, as in Mindcraft.
 */
export const LONG_WALK = defineSlot({ name: 'long_walk', about: 'Makes a long walk in parts, before a walk is planned to the goal itself' });

/**
 * A long walk routed over a map, which goes before the long walk above:
 * `(bot, goal, log, { between, longWalk }) => Promise<{handBack?: string}|null>`.
 *
 * It is handed the long walk that would have been made (`longWalk`, to call with the same arguments), and makes
 * that one where the map can't help. Routing answers with a route over Cartography's map. With no answer the
 * long walk is made as it is.
 */
export const MAP_ROUTE = defineSlot({ name: 'map_route', about: 'Routes a long walk over a map first' });

/**
 * What a trip routed over the map (route_travel.js) asks of what the bot remembers:
 * `{ enabled, placesNear(x, z, radius), lookup(name), rememberHere(name, x, y, z), logExperience(text) }`.
 *
 * `placesNear` gives the named places near the way, `{ name, x, z, visited, lastVisitTs }` each, and coming to one
 * the bot hasn't been to lately hands the trip back. `enabled`, `lookup` and `rememberHere` keep a bridge the bot
 * walked across as a place, unless it is one already. `logExperience` is told how a trip that stopped short ended.
 * World memory answers from its places and trail. With no answer no place hands a trip back and no bridge is kept.
 */
export const ROUTE_MEMORY = defineSlot({ name: 'route_memory', about: 'What a trip routed over the map asks of what the bot remembers' });

/**
 * What to eat of what the bot carries: `() => item|null`, null for nothing now.
 *
 * The skills that eat to heal (`foodItem` in skills.js) take the first good food in the bag, a golden apple as soon as
 * bread. The threat reflexes answer with one choice for every meal: plain food first, a golden apple in an emergency,
 * and poor food only for a bot that starves. With no answer the first food that does no harm is eaten, as in Mindcraft.
 */
export const MEAL_CHOICE = defineSlot({ name: 'meal_choice', about: 'What to eat of what the bot carries' });
