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
 * Whether a line of the game's open chat is for this bot: `(speaker, text) => Promise<boolean>`, answered in the order the
 * lines came in. Asked by the agent's chat listener for each line, before anything else is done with it; a line that is
 * not for it goes no further. A whisper
 * is always for it, and is not asked about. With no answer the bot takes every line as said to it, and none at all
 * when the MindServer has other bots.
 */
export const OPEN_CHAT = defineSlot({ name: 'open_chat', about: 'Whether a line of open chat is for this bot' });

/**
 * The agent's turn at a message: the model answering one that is in history (`agent.answerMessage`, run with
 * `(source, message, ...)`), or a command a player typed or ran from the MindServer page being run
 * (`agent.runUserCommand`, run with `(source, commandName, ...)`). It lasts until whatever it led to is done.
 * - `turn`: what lasts for as long as the turn (who is being answered, asker.js).
 */
export const TURN = definePipeline({ name: 'turn', about: 'The agent answering a message or running a player\'s command', bands: ['turn'] });

/**
 * Words the bot says: an answer routed to whoever it is for (`agent.routeResponse`, run with `(to, message)`), or
 * words said in open chat with no one named (`agent.openChat`, run with `(null, message)`). It answers where the
 * words went: `'chat'` (open chat, or whispered to the players `only_chat_with` names), `'bot'` (another bot's
 * conversation, which never reaches the game's chat), or null when nothing was said (the bot was told to be
 * quiet). A reply to another bot shown in open chat as well (`chat_bot_messages`) is said again there, as words
 * of its own. A refusal keeps the words back, and answers null.
 * - `words`: what the bot says, and whether it says it.
 *
 * What a module only watches (everything the bot said, and to whom) it observes here. `CHAT` (body/points.js) is
 * the game's own chat, which a reply to another bot never reaches.
 */
export const REPLY = definePipeline({ name: 'reply', about: 'Words the bot says, to someone or to everyone', bands: ['words'], refused: () => null });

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
 * - `hint`: what belongs to the result itself: what it means, in a sentence, where its own words would mislead (a
 *   search that found nothing, under fair play), and what the action changed in the bag. Innermost, so it comes
 *   right after the result's own words.
 */
export const RESULT = definePipeline({ name: 'result', about: 'The words of a result the model is about to read', bands: ['news', 'notes', 'hint'], sync: true });
