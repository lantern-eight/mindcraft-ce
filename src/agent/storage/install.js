// SPDX-License-Identifier: CC0-1.0
// Chest sorting as a module of the agent: when it is on, and what it sets up.
//
// Chest sorting is its own feature behind its own setting (`chest_sorting`). It needs nothing else from
// this fork to be on: with fair play off it finds and opens chests the way stock Mindcraft does, and
// with fair play on it follows the same rules as every other skill, because it asks world.js. With
// world memory on, what the bot saw in each chest is remembered as it goes, with no code here for that.
//
// What the bot was told about chests (whose each is, and whether it may be sorted unasked) is kept in
// the chest book, one file per server, world and dimension, under the bot's own folder.
import { defineModule, runAlone } from '../framework/index.js';
import { COMMANDS } from '../commands/points.js';
import { isFormerScope, scopeOf } from '../scope/scope.js';
import { log } from '../library/skills.js';
import { adoptFormerScope, scopeDir } from '../scope/files.js';
import { askerOf } from '../turn/asker.js';
import { onlyBotsPlay, originOf } from '../turn/origin.js';
import { loadChestBook } from './chest_book.js';
import { createMates, shareChests } from './mates.js';
import { chestUseRefusal, ownerLabel, storageCommands } from './commands.js';
import { isSortable, SORTABLE } from './chests.js';
import { goodNeighborRules } from '../neighbor/rules.js';
import { CHEST_RULE, ROOM_MAKER } from '../library/points.js';
import { isMates, ME, nameOf, SHARED } from './chest_book.js';
import { FETCHER, OWN_CHESTS, STORER } from './points.js';
import { CHEST_OWNERS, WORLD_MEMORY } from '../memory/points.js';
import { fetchHere, holdersBeyondWalk, PUT_RANGE, putAwayHere, storeHere, stowCommands } from './stow_commands.js';
import { watchMadeChests } from './made_chests.js';
import { serverProxy } from '../mindserver_proxy.js';

// A box over the whole of a world, for asking memory about everything it knows.
const WORLD_MIN = Object.freeze({ x: -3e7, y: -2048, z: -3e7 }), WORLD_MAX = Object.freeze({ x: 3e7, y: 2048, z: 3e7 });

/** Whose a chest is, in a word or two for a list: "unclaimed" when nobody has said. */
const ownerWord = owner => (owner === null ? 'unclaimed' : ownerLabel(owner));

/** Chest sorting, as a module of the agent (docs/framework.md). */
export const chestSorting = defineModule({
    name: 'chest_sorting',
    about: 'Puts things away in chests by kind, and remembers whose each chest is',
    enabled: config => config.chest_sorting === true,
    settings: ['chest_sorting', 'store_and_fetch', 'share_chests', 'good_neighbor', 'fair_play'],
    shares: ['tool_kit.js', 'craft_tool.js'], // what a tool takes, and making one from the bag: neither keeps anything
    setup,
});

/**
 * Sets chest sorting up on an agent by hand: a test, a live scene, a host of its own.
 * @param {object} agent
 * @param {object} [options] - the module's options (see `setup`), and `config`, the settings to go by
 * @returns {object|null} what `setup` returns, or null when the settings leave it off
 */
export const installStorage = (agent, options) => runAlone(chestSorting, agent, options);

/**
 * @param {object} ctx - the module's context. Its options: `deps`, stand-ins for finding and reaching chests, for
 *   tests; `bookDir`, the folder the chest books are kept in; `socket`, in place of the one to the MindServer
 * @returns {{commands: string[], book: () => object, save: () => void, behind: () => object}} what was added
 */
function setup(ctx) {
    const { agent, config } = ctx;
    const { deps = {}, bookDir = null } = ctx.options;
    const baseDir = bookDir ?? `./bots/${agent.name}/storage`;

    // The book for the world the bot is in now. It is opened when first asked for, and again when the
    // bot turns out to be somewhere else (the Nether has its own chests at the same coordinates), so
    // nothing here has to listen for the bot changing dimension.
    let book = null;
    const socket = ctx.options.socket ?? serverProxy.getSocket(), mates = config.share_chests === true && socket?.on ? createMates() : null;
    let sharing = null;
    const save = () => {
        if (!book?.dirty) return;
        try { book.save(scopeDir(baseDir, book.scope)); }
        catch (error) { console.warn('[chest sorting] Could not save what is known about chests:', error.message); }
        sharing?.tell();
    };
    const bookNow = () => {
        const scope = scopeOf(agent.bot, config);
        if (book?.scope !== scope) {
            save();
            // Chest owners kept under this world's old name (scopes once included the address) come along.
            adoptFormerScope(baseDir, scope, { isFormer: old => isFormerScope(old, scope), say: note => console.log(`[chest sorting] ${note}`) });
            book = loadChestBook(scopeDir(baseDir, scope), { scope, ...(mates ? { mates: mates.in(scope) } : {}) });
        }
        return book;
    };

    // A player reads the sign on a chest to see whose it is. Where the bot remembers what a sign next
    // to a chest says (world memory keeps that), the list of chests shows it. Only shows: the bot
    // never takes an owner from a sign.
    const signNear = (bot, chest) => {
        const memory = ctx.ask(WORLD_MEMORY);
        if (!memory) return null;
        const cells = [chest, chest.also].filter(Boolean);
        const edge = (axis, pick, by) => pick(...cells.map(cell => cell[axis])) + by;
        const min = { x: edge('x', Math.min, -1), y: edge('y', Math.min, -1), z: edge('z', Math.min, -1) };
        const max = { x: edge('x', Math.max, 1), y: edge('y', Math.max, 1), z: edge('z', Math.max, 1) };
        return memory.thingsWithin(min, max, { kinds: ['sign'] }).find(sign => sign.text)?.text ?? null;
    };

    // Who is behind what the bot is doing: a chest that is not the bot's own and not marked "always"
    // is sorted only when a player asks, so the bot's own ideas have to be told from a player's request.
    askerOf(agent);
    const behind = () => askerOf(agent).behind();

    // What the bot believes is in a chest: what world memory saw the last time it looked. Without
    // memory, or for a chest it never opened, nothing is believed and putting away opens it to see.
    const contentsOf = chest => {
        const seen = ctx.ask(WORLD_MEMORY)?.contentsAt(chest.x, chest.y, chest.z);
        return seen && Number.isFinite(seen.freeSlots) ? { items: seen.items ?? {}, free: seen.freeSlots, at: seen.at ?? null } : null;
    };
    // Items with a name like this one that the bot remembers in chests ("iron" finds iron_ingot and raw_iron).
    const similar = name => {
        const memory = ctx.ask(WORLD_MEMORY);
        if (!memory) return [];
        const feet = agent.bot.entity?.position ?? { x: 0, y: 0, z: 0 };
        const words = [name, ...name.split('_').filter(word => word.length > 3)];
        const names = new Set();
        for (const word of words) for (const hit of memory.findItem(word, feet, { limit: 10 })) Object.keys(hit.items).forEach(item => names.add(item));
        return [...names];
    };

    // The chests the bot remembers holding exactly this item beyond a fetch's walk, nearest first: a fetch that
    // comes up short names them.
    const remembered = name => holdersBeyondWalk(ctx.ask(WORLD_MEMORY), name, agent.bot.entity?.position ?? null);
    // Every chest block the bot remembers in this world, and a place it knows by name, for marking many chests
    // at once (!markRememberedChests). Null with world memory off: then it knows only the chests it sees.
    const rememberedChests = () => {
        const memory = ctx.ask(WORLD_MEMORY);
        return memory?.isOpen ? memory.thingsWithin(WORLD_MIN, WORLD_MAX, { names: SORTABLE }) : null;
    };
    const placeNamed = name => ctx.ask(WORLD_MEMORY)?.placeNamed?.(name) ?? null;
    // Whose a remembered chest is, for !recall (the CHEST_OWNERS slot): what the book was told, or "unclaimed".
    ctx.provide(CHEST_OWNERS, thing => (isSortable(thing?.name) ? ownerWord(bookNow().at(thing.x, thing.y, thing.z)?.owner ?? null) : null));

    // !chests lists shelves with what the bot saw on them, so it is told what memory believes too.
    const commands = storageCommands({ book: bookNow, save, asker: behind, deps: { contentsOf, signNear, rememberedChests, placeNamed, ...deps } });
    // Putting away and fetching have their own setting, and use the same chest book.
    if (config.store_and_fetch === true) {
        commands.push(...stowCommands({ book: bookNow, save, asker: behind, deps: { contentsOf, similar, remembered, signNear, ...deps } }));
        // A gathering job that fills the bag (library/bag_room.js, the ROOM_MAKER slot): with the bot's own or shared chests within
        // reach of a walk, it empties its bag into them the way !putAway does, keeping what it needs, and goes
        // on. With none near, the job stops and says the bag is full: a long trip home is the model's call.
        ctx.provide(ROOM_MAKER, async () => {
            const env = { contentsOf, similar, signNear, ...deps, book: bookNow(agent), name: agent.name, ...behind() };
            try {
                const result = await putAwayHere(agent.bot, 'all', 'any', PUT_RANGE, env);
                return `Your bag was full. ${result.text}`;
            } finally { save(agent); }
        });
        // Another module short of something (smelting, an empty bucket for a lava farm: the FETCHER slot)
        // fetches it the way !fetchItem does: the same chests and shelves, by the same rules of whose.
        ctx.provide(FETCHER, async (name, count) => {
            const env = { contentsOf, similar, remembered, signNear, ...deps, book: bookNow(agent), name: agent.name, ...behind() };
            try { return await fetchHere(agent.bot, name, count, env); }
            finally { save(agent); }
        });
        // And puts things away in the chests meant for them (farming, a round's harvest: the STORER slot),
        // by the same rules of whose. Who is behind it comes from the asking module, which knows its request.
        ctx.provide(STORER, async (items, { whose = 'any', distance = 16, asked = null } = {}) => {
            const env = { contentsOf, similar, signNear, ...deps, book: bookNow(agent), name: agent.name, ...behind() };
            if (asked !== null) env.asked = asked;
            try { return await storeHere(agent.bot, items, { whose, distance }, env); }
            finally { save(agent); }
        });
        // On the bot's own idea: no player is behind it, whatever else the bot is answering.
        const byItself = async work => {
            try { return await work({ contentsOf, similar, signNear, ...deps, book: bookNow(), name: agent.name, asked: false, by: null }); }
            finally { save(); }
        };
        ctx.provide(OWN_CHESTS, {
            list: () => [...[ME, SHARED].flatMap(owner => bookNow().list({ owner })), ...bookNow().matesChests()].map(chest => {
                const seen = contentsOf(chest);
                return { x: chest.x, y: chest.y, z: chest.z, name: chest.name, own: chest.owner === ME, by: isMates(chest.owner) ? nameOf(chest.owner) : null,
                    items: seen?.items ?? null, free: seen?.free ?? null, at: seen?.at ?? null };
            }),
            put: (items, distance) => byItself(env => storeHere(agent.bot, items, { distance, anywhere: true }, env)),
            putAll: (keep, distance) => byItself(env => putAwayHere(agent.bot, 'all', 'any', distance, { ...env, keep })),
            take: (name, count, distance) => byItself(env => fetchHere(agent.bot, name, count, { ...env, range: distance })),
            claim(pos) {
                bookNow().mark({ name: 'chest', ...pos }, { owner: ME, madeBy: ME });
                save();
            },
        });
    }
    for (const { command, action } of commands) ctx.register(COMMANDS, command, { action });

    // Good-neighbor rules over chests (good_neighbor.protect_chests): the chest skills the bot came with use the
    // nearest chest, whoever's it is, and generated code calls them directly. They ask this first, and it answers
    // from the chest book as !takeFromChestAt does. It lives here because the book does: with chest sorting off
    // nobody can say whose a chest is, and those skills stay as they came.
    if (goodNeighborRules(config).protect_chests) {
        ctx.provide(CHEST_RULE, {
            refusal: ({ name, position: { x, y, z } }, way) => chestUseRefusal(agent.bot, { x, y, z, name }, way, { ...deps, book: bookNow(), name: agent.name, ...behind() }),
        });
    }

    // A chest the bot places itself needs nobody to say whose it is: that follows from who it was
    // placed for. What was noted goes into the result of whatever the bot is doing, so the model can
    // put it right. A chest the bot digs up is forgotten.
    const placingFor = () => {
        const { asked, by } = behind();
        return { asked, by, onlyBots: !(asked && originOf(agent, by) === 'player') && onlyBotsPlay(agent) };
    };
    watchMadeChests(ctx, { book: bookNow, behind: placingFor, save, say: text => log(agent.bot, text) });
    // Last, since in a bot that plays already the others are told at once.
    if (mates) sharing = shareChests(ctx, { book: bookNow, mates, socket });
    return { commands: commands.map(({ command }) => command.name), book: bookNow, save, behind };
}
