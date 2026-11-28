// SPDX-License-Identifier: CC0-1.0
// `field_tending`: a mode that tends the bot's own fields on its own idea, when it is idle.
//
// Like Mindcraft's own idle modes (hunting, collecting items) it runs only when the bot is doing nothing
// else, and its round is an action of the mode, so anything a player asks for takes over at once. It stays
// out of the way of a goal the bot is pursuing (`!goal`): the self-prompter decides what to do next then.
//
// It needs world memory: the field is chosen from what memory last saw of it (own_idea.js), and only a field
// the bot may tend unasked. The round is the same `tendField` a player asks for, with no one behind it, so
// its own rules hold: only fields it may tend, only what it sees is ripe, nothing trampled.
import pf from 'mineflayer-pathfinder';
import settings from '../settings.js';
import { editionOf } from '../edition/index.js';
import * as skills from '../library/skills.js';
import * as world from '../library/world.js';
import { cellsUnder, mayTend } from './field_book.js';
import { AGAIN_MS, OWN_IDEA_RANGE, fieldKey, fieldToTend, foodPoints } from './own_idea.js';
import { tendField } from './tend.js';

export const MODE_NAME = 'field_tending';
/** How often the mode looks at what memory says, at most. */
const LOOK_EVERY_MS = 5000;

function say(agent, message) {
    agent.bot.modes.behavior_log += message + '\n';
    if (agent.shut_up || !settings.narrate_behavior) return;
    agent.openChat(message);
}

/**
 * Makes the mode.
 * @param {object} context
 * @param {() => object} context.book - the field book for the world the bot is in now
 * @param {() => void} [context.save] - writes the book down after a round
 * @param {(agent: object) => object|null} context.memory - world memory, when on
 * @param {(cells: object[]) => () => void} [context.tending] - opens a field to good-neighbor rules for a round
 * @param {(agent: object) => Function|null} [context.store] - chest storage's way of putting things away
 * @param {() => number} [context.clock]
 * @param {Function} [context.tend] - the round (tend.js `tendField`); tests stand in for it
 * @param {Function} [context.walk] - walks to a remembered field; tests stand in for it
 */
export function fieldTendingMode({ book, save = () => {}, memory, tending = () => () => {}, store = () => null, clock = Date.now,
    tend = tendField, walk = (bot, at) => skills.goToGoal(bot, new pf.goals.GoalNear(Math.round(at.x), Math.round(at.y), Math.round(at.z), 4)) }) {
    const tried = new Map();
    let lookedAt = -Infinity;

    const mode = {
        name: MODE_NAME,
        description: 'Tend your own and shared fields when idle: when you remember one is mostly ripe, or your food is low and it has ripe crops.',
        interrupts: [],
        on: true,
        active: false,
        update: async agent => {
            const now = clock();
            if (now - lookedAt < LOOK_EVERY_MS) return;
            lookedAt = now;
            const bot = agent.bot;
            if (agent.self_prompter?.isActive?.() || !bot?.entity) return;
            const mem = memory(agent);
            if (!mem?.things?.fieldsNear) return;
            const fields = mem.things.fieldsNear(bot.entity.position, { maxDistance: OWN_IDEA_RANGE, limit: 20 });
            if (!fields.length) return;
            const theBook = book();
            const food = foodPoints(world.getInventoryCounts(bot), editionOf(bot.registry).foodsOf?.(bot.registry) ?? {});
            const choice = fieldToTend({
                fields, food, now, tried,
                mayTend: field => mayTend(theBook.whose(cellsUnder(field)), { asked: false }).ok,
            });
            if (!choice) return;
            const { field, why } = choice;
            // Forget tries old enough not to matter, so the map stays small.
            for (const [key, last] of tried) if (now - last.at > 4 * AGAIN_MS) tried.delete(key);
            tried.set(fieldKey(field), { at: now, failed: false });
            const where = `${Math.round(field.x)}, ${Math.round(field.y)}, ${Math.round(field.z)}`;
            say(agent, why === 'ripe'
                ? `Tending my field at ${where}: it was mostly ripe when I last saw it.`
                : `Tending my field at ${where}: my food is low, and it had ripe ${field.crop}.`);
            mode.active = true;
            let outcome = null;
            try {
                await agent.actions.runAction(`mode:${MODE_NAME}`, async () => {
                    await walk(bot, field);
                    outcome = await tend(bot, { book: theBook, behind: { asked: false, by: null }, name: agent.name, memory: mem,
                        tending, store: store(agent) });
                    return outcome;
                }, { timeout: 10 });
            } finally {
                mode.active = false;
                save();
            }
            // What the round did goes to the behavior log, which the model reads, but not to chat: it is long.
            if (outcome?.text) bot.modes.behavior_log += `${outcome.text}\n`;
            if (!outcome || !['ok', 'partial'].includes(outcome.status)) tried.set(fieldKey(field), { at: now, failed: true });
        },
    };
    return { mode, tried };
}
