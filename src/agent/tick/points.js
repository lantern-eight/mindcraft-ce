// SPDX-License-Identifier: CC0-1.0
// The tick loop: what the bot does unasked (docs/framework.md). Its modes, as a registry modules add to.
//
// The list and its controller are Mindcraft-CE's (src/agent/modes.js): an ordered list, tried from the top at
// every tick, where an earlier mode that is acting keeps the later ones from their turn. A mode's place in the
// list is its priority. Each agent has its own list, a copy of the stock modes; what is added here is that a
// module's modes are its own: they go into its agent's list, leave it with the module, and never take a name
// from another by accident.
import { defineRegistry, defineSlot } from '../framework/index.js';
import { modeNamed, registerMode, unregisterMode } from '../modes.js';

/**
 * The modes: `ctx.register(MODES, mode, { before, after, replace })`. A mode is shaped like Mindcraft-CE's own
 * (`name`, `description`, `interrupts`, `on`, `update(agent)`).
 * - `before` or `after` names the mode it goes next to. With neither, it goes last.
 * - `replace: true` takes the name over from the mode that has it, and its place when none is given (fair
 *   play's idle look for `idle_staring`). Without it, a name that is taken is an error. The mode replaced is
 *   back when the module is taken off the agent.
 * A profile that names the mode decides whether it is on. The agent's modes must be made first (`initModes`).
 */
export const MODES = defineRegistry({
    name: 'modes', about: 'What the bot does unasked, in the order it is tried',
    put({ agent }, mode, { before = null, after = null, replace = false } = {}) {
        if (!mode?.name || typeof mode.update !== 'function') throw new Error('a mode needs a name and an update function');
        const modes = agent?.bot?.modes;
        if (!modes) throw new Error(`the mode ${mode.name} is an agent's, and this agent has no modes yet (initModes makes them)`);
        const holder = modeNamed(modes, mode.name);
        if (holder && holder !== mode && !replace)
            throw new Error(`the mode ${mode.name} is another's already (to take its place, register with replace: true)`);
        registerMode(modes, mode, { before, after });
        return () => unregisterMode(modes, mode);
    },
});

/**
 * Which of Mindcraft-CE's combat answers a module gives instead: `{ defend, flee, creepers }`, each true for a part
 * the module takes (src/agent/combat.js).
 *
 * CE works out once a round of the modes what to do about the enemies around the bot, and hands it to
 * `self_defense` (the fight), `self_preservation` (getting away) or `aggression` (going further). A module whose own
 * fight, retreat or creeper answer runs instead takes that part, and CE plans the rest. The threat reflexes answer
 * all three: their fight is the mode named `self_defense`, and their mob and creeper reflexes get the bot away, so
 * CE plans for `aggression` alone. With no answer CE plans every part.
 */
export const COMBAT_TAKEN = defineSlot({ name: 'combat_taken', about: 'Which of Mindcraft-CE\'s combat answers a module gives instead' });

/**
 * Whether a module raises the bot's shield: true when one does.
 *
 * Mindcraft-CE's arrow watch (the tick reflexes) raises the shield in the off hand against what is shot at the bot
 * and turns it to it. A module with its own shield (the threat reflexes') answers, and the arrow watch stands aside,
 * so the one shield has one owner. With no answer the arrow watch has it.
 */
export const SHIELD_BEARER = defineSlot({ name: 'shield_bearer', about: 'Whether a module raises the bot\'s shield, so Mindcraft-CE\'s arrow watch stands aside' });

/**
 * Whether now is a time for a hurt bot to eat: `(eating) => boolean`. `eating`: it has the food at its mouth already, and is
 * asked whether to go on.
 *
 * Mindcraft-CE's `self_preservation` eats to get health back, unless a hostile mob is within 3.5 blocks or an archer has a
 * line to the bot. The threat reflexes know more of a fight (their own moves, what was heard, which mob never comes) and
 * answer instead (reflexes/meal_time.js). With no answer Mindcraft-CE's rule holds.
 */
export const MEAL_TIME = defineSlot({ name: 'meal_time', about: 'Whether now is a time for a hurt bot to eat' });

/**
 * Whether a module holds sneak itself where the bot stands at an edge: true when it does.
 *
 * Mindcraft-CE's edge guard presses sneak again when it is let go with the bot's middle over a drop. A module that
 * holds the bot at an edge, and lets go once it stands, would have each of its own sneaks taken for one dropped by
 * mistake: the guard's press looks like one a walk asked for, no walk lets go of it, and the next jump goes out
 * sneaking and falls short. Fair play answers (fairplay/holds.js). With no answer the guard works as it did.
 */
export const EDGE_HOLDER = defineSlot({ name: 'edge_holder', about: 'Whether a module holds the bot at an edge, so Mindcraft-CE\'s edge guard stands aside' });

/**
 * Where something shot at the bot is by now: `(entity) => {x, y, z} | null`, null for one not followed.
 *
 * A server says where a ghast's fireball is about twice a second, and in between it flies on. Mindcraft-CE's tick
 * reflexes work out where it is at every tick, from how a fireball flies, and answer. Fair play's reach guard asks, so
 * a swing at one is judged by where the ball is and not by where it was half a second ago. With no answer a thing is
 * where the server last put it.
 */
export const IN_FLIGHT = defineSlot({ name: 'in_flight', about: 'Where something shot at the bot is by now, between the server\'s words of it' });

/**
 * Whom a mob in view is after: `{ of, forBot }`. `of(entity)` answers `{name, position}`, a player in view other than
 * the bot and where they were last seen, or null. `forBot(entity)` answers whether one that is angry has it in for the bot.
 *
 * The threat reflexes fight what has come for the bot. A bot that stands up for the people around it (`defend_friends`)
 * answers from what it sees the mob do, and the fight takes such a mob on as well, a little farther off, by the rules it has
 * for its own. An angry mob that keeps the peace with whoever leaves it alone counts against the bot only when it is
 * the bot's. With no answer every mob is after the bot or after nobody.
 */
export const AFTER_WHOM = defineSlot({ name: 'after_whom', about: 'Whom a mob in view is after, the bot or someone else' });
