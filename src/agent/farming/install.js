// SPDX-License-Identifier: CC0-1.0
// Turns farming on for an agent. Called once from agent.js.
//
// Farming is its own feature behind its own setting (`farming`). It needs nothing else from this fork to be
// on: with fair play off it sees the world the way stock Mindcraft does, and with fair play on it follows
// the same rules as every other skill, because it asks world.js. With world memory on, `!tendField` can
// walk to a field the bot remembers when none is in view.
//
// What the bot was told about fields (whose each is, and whether it may be tended unasked) is kept in the
// field book, one file per world and dimension, under the bot's own folder.
//
// With chest storage's putting away on, a round ends by taking the harvest to a chest by the field that is
// meant for it (library/store_way.js), keeping seed and food (harvest_plan.js).
//
// With world memory on, the `field_tending` mode (mode.js) tends the bot's own fields when it is idle: when
// memory says one is mostly ripe, or its food is low and one has ripe crops.
//
// With good-neighbor rules on, the field book also answers them about crops (neighborly.js): the bot may cut
// the crops of a field it is tending, or of one it may always tend. good-neighbor rules are installed first
// (agent.js), so their protector is there to answer.
import settings from '../settings.js';
import { registerCommand } from '../commands/index.js';
import { scopeOf } from '../scope/scope.js';
import { scopeDir } from '../scope/files.js';
import { requestWatcher } from '../storage/asker.js';
import { farmingCommands } from './commands.js';
import { fieldOwnerWords, loadFieldBook } from './field_book.js';
import { setFieldOwners } from '../library/field_owners.js';
import { storerOf } from '../library/store_way.js';
import { cropPermits } from './neighborly.js';
import { protectorOf } from '../neighbor/enforce.js';
import { registerMode } from '../modes.js';
import { fieldTendingMode } from './mode.js';

/**
 * @param {object} agent - the agent, once it has a bot
 * @param {object} [options]
 * @param {object} [options.config] - the settings to go by
 * @param {string} [options.bookDir] - the folder the field books are kept in
 * @returns {{commands: string[], book: () => object, save: () => void, stop: () => void}|null} what was added,
 *   or null when the setting is off
 */
export function installFarming(agent, { config = settings, bookDir = null } = {}) {
    // Only an outright `true` turns it on, so a config that leaves the key out gets stock behavior.
    if (config.farming !== true) return null;
    const baseDir = bookDir ?? `./bots/${agent.name}/farming`;

    // The book for the world the bot is in now, opened when first asked for and again when the bot turns
    // out to be somewhere else (the Nether's farmland at the same coordinates is another field).
    let book = null;
    const save = () => {
        if (!book?.dirty) return;
        try { book.save(scopeDir(baseDir, book.scope)); }
        catch (error) { console.warn('[farming] Could not save what is known about fields:', error.message); }
    };
    const bookNow = () => {
        const scope = scopeOf(agent.bot, config);
        if (book?.scope !== scope) {
            save();
            book = loadFieldBook(scopeDir(baseDir, scope), { scope });
        }
        return book;
    };

    // Who is behind what the bot is doing: on its own idea it tends only fields it may always tend.
    const watcher = requestWatcher(agent);

    // The field book's say over crops, when good-neighbor rules guard the bot.
    const permits = cropPermits({ book: bookNow, behind: () => watcher.behind() });
    const unpermit = protectorOf(agent.bot)?.permit(permits.permit) ?? (() => {});

    // Soil is free to till unless good-neighbor rules say it is someone's (a protected area, a block seen
    // built), or, with those rules off, world memory knows it is someone's (seen put there, or built by the
    // bot to stay).
    const mayTill = a => (x, y, z, name) => {
        const protector = protectorOf(a.bot);
        if (protector) return !protector.refusal({ name, position: { x, y, z } });
        return !a.worldMemory?.memory?.cells?.belongsToSomeone?.(x, y, z);
    };

    const commands = farmingCommands({
        book: bookNow, save, asker: () => watcher.behind(),
        memory: a => a.worldMemory?.memory ?? null, tending: permits.tending, mayTill,
        // With chest storage's putting away on, a round takes its harvest to the field's chest. Asked for when
        // the round runs, so it doesn't matter which of the two was installed first.
        store: a => storerOf(a.bot),
    });
    for (const { command, action } of commands) registerCommand(command, { action });
    // Tending its own fields on its own idea, among the idle modes, before the idle look around.
    const own = fieldTendingMode({
        book: bookNow, save, memory: a => a.worldMemory?.memory ?? null, tending: permits.tending, store: a => storerOf(a.bot),
    });
    registerMode(own.mode, { before: 'idle_staring' });
    // !recall names whose a remembered field is, from the book.
    setFieldOwners(agent.bot, field => fieldOwnerWords(bookNow(), field, agent.name));
    const stop = () => { unpermit(); setFieldOwners(agent.bot, null); own.mode.on = false; };
    return { commands: commands.map(({ command }) => command.name), book: bookNow, save, stop, mode: own.mode };
}
