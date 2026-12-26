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
// meant for it (chest storage's STORER slot), keeping seed and food (harvest_plan.js).
//
// With world memory on, the `field_tending` mode (mode.js) tends the bot's own fields when it is idle: when
// memory says one is mostly ripe, or its food is low and one has ripe crops.
//
// With good-neighbor rules on, the field book also answers them about crops (neighborly.js): the bot may cut
// the crops of a field it is tending, or of one it may always tend. good-neighbor rules are installed first
// (agent.js), so their protector is there to answer.
import { ask, defineModule, runAlone } from '../framework/index.js';
import { COMMANDS } from '../commands/points.js';
import { scopeOf } from '../scope/scope.js';
import { scopeDir } from '../scope/files.js';
import { askerOf } from '../turn/asker.js';
import { farmingCommands } from './commands.js';
import { fieldOwnerWords, loadFieldBook } from './field_book.js';
import { STORER } from '../storage/points.js';
import { FIELD_OWNERS, WORLD_MEMORY } from '../memory/points.js';
import { cropPermits, soilTiller } from './neighborly.js';
import { PROTECTOR } from '../neighbor/points.js';
import { MODES } from '../tick/points.js';
import { fieldTendingMode } from './mode.js';
import { holdJump, priceFields } from './tend.js';

/** Farming, as a module of the agent (docs/framework.md). */
export const farming = defineModule({
    name: 'farming',
    about: 'Tends fields: tills, plants, waters and harvests',
    enabled: config => config.farming === true,
    settings: ['farming'],
    // The field book has a say in good neighbor's rule over crops.
    follows: ['good_neighbor'],
    setup,
});

/**
 * Sets farming up on an agent by hand: a test, a live scene, a host of its own.
 * @param {object} agent
 * @param {object} [options] - the module's options (see `setup`), and `config`, the settings to go by
 * @returns {object|null} what `setup` returns, or null when the settings leave it off
 */
export const installFarming = (agent, options) => runAlone(farming, agent, options);

/**
 * @param {object} ctx - the module's context. Its options: `bookDir`, the folder the field books are kept in
 * @returns {{commands: string[], book: () => object, save: () => void, stop: () => void, mode: object}} what was
 *   added; `stop` takes farming off the agent again
 */
function setup(ctx) {
    const { agent, config } = ctx;
    const { bookDir = null } = ctx.options;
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
    askerOf(agent);
    const behind = () => askerOf(agent).behind();

    // The field book's say over crops, when good-neighbor rules guard the bot: looked for once every module is set
    // up, so that it does not matter which of the two was set up first.
    const permits = cropPermits({ book: bookNow, behind });
    ctx.at('plugins', life => {
        const protector = ctx.ask(PROTECTOR);
        if (protector) life.own(protector.permit(permits.permit));
    });

    // Soil is free to till unless it is someone's (neighborly.js), save what the bot laid for the player asking.
    const mayTill = (a, behind) => soilTiller({ refusal: ask(a, PROTECTOR)?.refusal ?? null,
        memory: ask(a, WORLD_MEMORY) ?? null, behind });

    // World memory, while a world is open: the rounds ask it for fields the bot remembers.
    const memory = a => { const held = ask(a, WORLD_MEMORY); return held?.isOpen ? held : null; };
    const commands = farmingCommands({
        book: bookNow, save, asker: behind,
        memory, tending: permits.tending, mayTill,
        // With chest storage's putting away on, a round takes its harvest to the field's chest. Asked for when
        // the round runs, so it doesn't matter which of the two was installed first.
        store: a => ask(a.bot, STORER),
    });
    for (const { command, action } of commands) ctx.register(COMMANDS, command, { action });
    // Tending its own fields on its own idea, among the idle modes, before the idle look around.
    const own = fieldTendingMode({
        book: bookNow, save, memory, tending: permits.tending, store: a => ask(a.bot, STORER),
    });
    ctx.register(MODES, own.mode, { before: 'idle_staring' });
    // A walk among the crops holds jump off (tend.js); here the hold is put in the way of the bot's keys.
    holdJump(ctx);
    // And while the harvest goes to the chests, every route pays to go back over the field.
    priceFields(ctx);
    // !recall names whose a remembered field is, from the book.
    ctx.provide(FIELD_OWNERS, field => fieldOwnerWords(bookNow(), field, agent.name));
    ctx.own(() => { own.mode.on = false; });
    return { commands: commands.map(({ command }) => command.name), book: bookNow, save, stop: ctx.stop, mode: own.mode };
}
