// SPDX-License-Identifier: CC0-1.0
// The turn: a message becomes a reply and actions (docs/framework.md). What the agent's modules can stand in of
// it, each as a pipeline, and what is asked about it, each as a slot.
import { definePipeline, defineSlot } from '../framework/index.js';

/**
 * `agent.handleMessage(source, message, max_responses)`: a message the agent is handed to answer, whoever it is
 * from (origin.js): a player, another bot, the system, or the bot prompting itself. It answers with a promise.
 * - `turn`: what lasts for as long as the message is being handled (who is being answered, asker.js).
 * - `answer`: a module that answers a message itself, in place of the model. It answers `true` without calling
 *   `next`, and the model never reads the message.
 */
export const MESSAGE = definePipeline({
    name: 'message', about: 'A message the agent is handed to answer', bands: ['turn', 'answer'],
    method: { of: agent => agent, name: 'handleMessage' },
});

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
