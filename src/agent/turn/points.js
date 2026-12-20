// SPDX-License-Identifier: CC0-1.0
// The turn: a message becomes a reply and actions (docs/framework.md). What the agent's modules can stand in of
// it, each as a pipeline, and what is asked about it, each as a slot.
import { definePipeline, defineSlot } from '../framework/index.js';

/**
 * A message that has come in for the agent, offered to its modules once, where it comes in: a player's chat in
 * `agent.receiveMessage` (translated, before it goes into history or waits on the listen cooldown), and anything
 * else in `agent.handleMessage` (the system, the bot itself, another bot). Run with `(source, message)`; it
 * answers `true` when a module took the message, and anything else when none did (message.js, `offerMessage`).
 * - `answer`: a module that answers a message itself, in place of the model. It answers `true` without calling
 *   `next`, and the message never reaches history or the model.
 *
 * What a module only watches (every message that came in, and whether it was taken) it observes here.
 */
export const MESSAGE = definePipeline({ name: 'message', about: 'A message that has come in for the agent, which a module may take', bands: ['answer'] });

/**
 * The agent's turn at a message: the model answering one that is in history (`agent.answerMessage`, run with
 * `(source, message, ...)`), or a command a player typed or ran from the MindServer page being run
 * (`agent.runUserCommand`, run with `(source, commandName, ...)`). It lasts until whatever it led to is done.
 * - `turn`: what lasts for as long as the turn (who is being answered, asker.js).
 */
export const TURN = definePipeline({ name: 'turn', about: 'The agent answering a message or running a player\'s command', bands: ['turn'] });

/**
 * Who is behind what the bot is doing now: `{ behind(), soleAsker() }`, each answering
 * `{ asked: boolean|null, by: string|null }` (asker.js, which also starts the keeping of it: ask through its
 * `askerOf`, not here).
 */
export const ASKER = defineSlot({ name: 'asker', about: 'Who is behind what the bot is doing: a player who asked, or the bot\'s own idea' });

/**
 * The words of a result as the model is about to read them: `(text) => text`. Run by `readByModel` (result.js)
 * where a command's result goes into the conversation, and where a tool's result becomes the message the model
 * gets.
 *
 * What a module has to tell the model in passing is added here and nowhere else. An action's result is not
 * always read: a mode's or a reflex's is thrown away, and an action cut short hands the model nothing. A note
 * that is told once waits here until something is read.
 * - `news`: what has happened meanwhile that the model should hear of (a furnace left working is done).
 * - `notes`: what the bot noticed along the way.
 * - `hint`: what the result means, in a sentence, where its own words would mislead (a search that found
 *   nothing, under fair play). Innermost, so it comes right after the result's own words.
 */
export const RESULT = definePipeline({ name: 'result', about: 'The words of a result the model is about to read', bands: ['news', 'notes', 'hint'], sync: true });
