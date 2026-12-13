// SPDX-License-Identifier: CC0-1.0
// Turns chest sorting on for an agent. Called once from agent.js.
//
// Chest sorting is its own feature behind its own setting (`chest_sorting`). It needs nothing else from
// this fork to be on: with fair play off it finds and opens chests the way stock Mindcraft does, and
// with fair play on it follows the same rules as every other skill, because it asks world.js. With
// world memory on, what the bot saw in each chest is remembered as it goes, with no code here for that.
//
// What the bot was told about chests (whose each is, and whether it may be sorted unasked) is kept in
// the chest book, one file per server, world and dimension, under the bot's own folder.
import settings from '../settings.js';
import { registerCommand } from '../commands/index.js';
import { isFormerScope, scopeOf } from '../scope/scope.js';
import { log } from '../library/skills.js';
import { adoptFormerScope, scopeDir } from '../scope/files.js';
import { requestWatcher } from './asker.js';
import { loadChestBook } from './chest_book.js';
import { chestUseRefusal, ownerLabel, storageCommands } from './commands.js';
import { isSortable, SORTABLE } from './chests.js';
import { setChestOwners } from '../library/chest_owners.js';
import { goodNeighborRules } from '../neighbor/rules.js';
import { setChestRule } from '../library/chest_rule.js';
import { setRoomMaker } from '../library/bag_room.js';
import { setFetcher } from '../library/fetch_way.js';
import { setStorer } from '../library/store_way.js';
import { fetchHere, PUT_RANGE, putAwayHere, storeHere, stowCommands } from './stow_commands.js';
import { watchMadeChests } from './made_chests.js';

// A box over the whole of a world, for asking memory about everything it knows.
const WORLD_MIN = Object.freeze({ x: -3e7, y: -2048, z: -3e7 }), WORLD_MAX = Object.freeze({ x: 3e7, y: 2048, z: 3e7 });

/** Whose a chest is, in a word or two for a list: "unclaimed" when nobody has said. */
const ownerWord = owner => (owner === null ? 'unclaimed' : ownerLabel(owner));

/**
 * @param {object} agent - the agent, once it has a bot
 * @param {object} [options]
 * @param {object} [options.config] - the settings to go by
 * @param {object} [options.deps] - stand-ins for finding and reaching chests, for tests
 * @param {string} [options.bookDir] - the folder the chest books are kept in
 * @returns {{commands: string[], book: () => object, save: () => void, behind: () => object}|null} what
 *   was added, or null when the setting is off
 */
export function installStorage(agent, { config = settings, deps = {}, bookDir = null } = {}) {
    // Only an outright `true` turns it on, so a config that leaves the key out gets stock behavior.
    if (config.chest_sorting !== true) return null;
    const baseDir = bookDir ?? `./bots/${agent.name}/storage`;

    // The book for the world the bot is in now. It is opened when first asked for, and again when the
    // bot turns out to be somewhere else (the Nether has its own chests at the same coordinates), so
    // nothing here has to listen for the bot changing dimension.
    let book = null;
    const save = () => {
        if (!book?.dirty) return;
        try { book.save(scopeDir(baseDir, book.scope)); }
        catch (error) { console.warn('[chest sorting] Could not save what is known about chests:', error.message); }
    };
    const bookNow = () => {
        const scope = scopeOf(agent.bot, config);
        if (book?.scope !== scope) {
            save();
            // Chest owners kept under this world's old name (scopes once included the address) come along.
            adoptFormerScope(baseDir, scope, { isFormer: old => isFormerScope(old, scope), say: note => console.log(`[chest sorting] ${note}`) });
            book = loadChestBook(scopeDir(baseDir, scope), { scope });
        }
        return book;
    };

    // A player reads the sign on a chest to see whose it is. Where the bot remembers what a sign next
    // to a chest says (world memory keeps that), the list of chests shows it. Only shows: the bot
    // never takes an owner from a sign.
    const signNear = (bot, chest) => {
        const memory = agent.worldMemory;
        if (!memory) return null;
        const cells = [chest, chest.also].filter(Boolean);
        const edge = (axis, pick, by) => pick(...cells.map(cell => cell[axis])) + by;
        const min = { x: edge('x', Math.min, -1), y: edge('y', Math.min, -1), z: edge('z', Math.min, -1) };
        const max = { x: edge('x', Math.max, 1), y: edge('y', Math.max, 1), z: edge('z', Math.max, 1) };
        return memory.thingsWithin(min, max, { kinds: ['sign'] }).find(sign => sign.text)?.text ?? null;
    };

    // Who is behind what the bot is doing: a chest that is not the bot's own and not marked "always"
    // is sorted only when a player asks, so the bot's own ideas have to be told from a player's request.
    const watcher = requestWatcher(agent);

    // What the bot believes is in a chest: what world memory saw the last time it looked. Without
    // memory, or for a chest it never opened, nothing is believed and putting away opens it to see.
    const contentsOf = chest => {
        const seen = agent.worldMemory?.contentsAt(chest.x, chest.y, chest.z);
        return seen && Number.isFinite(seen.freeSlots) ? { items: seen.items ?? {}, free: seen.freeSlots } : null;
    };
    // Items with a name like this one that the bot remembers in chests ("iron" finds iron_ingot and raw_iron).
    const similar = name => {
        const memory = agent.worldMemory;
        if (!memory) return [];
        const feet = agent.bot.entity?.position ?? { x: 0, y: 0, z: 0 };
        const words = [name, ...name.split('_').filter(word => word.length > 3)];
        const names = new Set();
        for (const word of words) for (const hit of memory.findItem(word, feet, { limit: 10 })) Object.keys(hit.items).forEach(item => names.add(item));
        return [...names];
    };

    // The chests the bot remembers holding exactly this item, nearest first, however far: a fetch that comes up
    // short names the ones beyond its walk.
    const remembered = name => {
        const memory = agent.worldMemory;
        const feet = agent.bot.entity?.position;
        return memory && feet ? memory.findItem(name, feet, { limit: 12 }).filter(hit => hit.items?.[name] > 0) : [];
    };
    // Every chest block the bot remembers in this world, and a place it knows by name, for marking many chests
    // at once (!markRememberedChests). Null with world memory off: then it knows only the chests it sees.
    const rememberedChests = () => (agent.worldMemory?.isOpen ? agent.worldMemory.thingsWithin(WORLD_MIN, WORLD_MAX, { names: SORTABLE }) : null);
    const placeNamed = name => agent.worldMemory?.placeNamed?.(name) ?? null;
    // Whose a remembered chest is, for !recall (library/chest_owners.js): what the book was told, or "unclaimed".
    setChestOwners(agent.bot, thing => (isSortable(thing?.name) ? ownerWord(bookNow().at(thing.x, thing.y, thing.z)?.owner ?? null) : null));

    // !chests lists shelves with what the bot saw on them, so it is told what memory believes too.
    const commands = storageCommands({ book: bookNow, save, asker: () => watcher.behind(), deps: { contentsOf, signNear, rememberedChests, placeNamed, ...deps } });
    // Putting away and fetching have their own setting, and use the same chest book.
    if (config.store_and_fetch === true) {
        commands.push(...stowCommands({ book: bookNow, save, asker: () => watcher.behind(), deps: { contentsOf, similar, remembered, signNear, ...deps } }));
        // A gathering job that fills the bag (library/bag_room.js): with the bot's own or shared chests within
        // reach of a walk, it empties its bag into them the way !putAway does, keeping what it needs, and goes
        // on. With none near, the job stops and says the bag is full: a long trip home is the model's call.
        setRoomMaker(agent.bot, async () => {
            const env = { contentsOf, similar, signNear, ...deps, book: bookNow(agent), name: agent.name, ...watcher.behind() };
            try {
                const result = await putAwayHere(agent.bot, 'all', 'any', PUT_RANGE, env);
                return `Your bag was full. ${result.text}`;
            } finally { save(agent); }
        });
        // Another module short of something (smelting, an empty bucket for a lava farm: library/fetch_way.js)
        // fetches it the way !fetchItem does: the same chests and shelves, by the same rules of whose.
        setFetcher(agent.bot, async (name, count) => {
            const env = { contentsOf, similar, remembered, signNear, ...deps, book: bookNow(agent), name: agent.name, ...watcher.behind() };
            try { return await fetchHere(agent.bot, name, count, env); }
            finally { save(agent); }
        });
        // And puts things away in the chests meant for them (farming, a round's harvest: library/store_way.js),
        // by the same rules of whose. Who is behind it comes from the asking module, which knows its request.
        setStorer(agent.bot, async (items, { whose = 'any', distance = 16, asked = null } = {}) => {
            const env = { contentsOf, similar, signNear, ...deps, book: bookNow(agent), name: agent.name, ...watcher.behind() };
            if (asked !== null) env.asked = asked;
            try { return await storeHere(agent.bot, items, { whose, distance }, env); }
            finally { save(agent); }
        });
    }
    for (const { command, action } of commands) registerCommand(command, { action });

    // Good-neighbor rules over chests (good_neighbor.protect_chests): the chest skills the bot came with use the
    // nearest chest, whoever's it is, and generated code calls them directly. They ask this first, and it answers
    // from the chest book as !takeFromChestAt does. It lives here because the book does: with chest sorting off
    // nobody can say whose a chest is, and those skills stay as they came.
    if (goodNeighborRules(config).protect_chests) {
        setChestRule(agent.bot, {
            refusal: (block, way) => chestUseRefusal(agent.bot, block.position, way, { ...deps, book: bookNow(), name: agent.name, ...watcher.behind() }),
        });
    }

    // A chest the bot places itself needs nobody to say whose it is: that follows from who it was
    // placed for. What was noted goes into the result of whatever the bot is doing, so the model can
    // put it right. A chest the bot digs up is forgotten.
    watchMadeChests(agent.bot, { book: bookNow, behind: () => watcher.behind(), save, say: text => log(agent.bot, text) });
    return { commands: commands.map(({ command }) => command.name), book: bookNow, save, behind: () => watcher.behind() };
}
