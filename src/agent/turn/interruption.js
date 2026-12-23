// SPDX-License-Identifier: CC0-1.0
// The model's action was cut short by something the bot did unasked (a mode, a reflex): whether the model is
// told, and in what words.
import convoManager from '../conversation.js';
import { selfPrompterOf } from '../self_prompting/points.js';

/**
 * Tells the model that what it was doing was interrupted, so that it can take things up from there. It is not
 * told when:
 * - nothing of its own was interrupted (the bot was idle);
 * - the action interrupted is one that resumes by itself (`agent.actions.resume_func`);
 * - the bot is prompting itself, and goes on by itself;
 * - a command is waiting to take over (`agent.actions.waitingToStart`): the model has already chosen what comes
 *   next;
 * - the interrupting action was cut short in its turn, by something that will tell of it. Its own timeout
 *   does not count: nothing else is coming, and the bot would stand still with nobody told.
 * @param {object} agent
 * @param {object} what
 * @param {string|null} what.action - the action interrupted: `agent.actions.currentActionLabel`, read before
 *   the interrupting action started
 * @param {string} what.by - the mode that interrupted it
 * @param {string} [what.why] - what happened, in a line
 * @param {{interrupted?: boolean, timedout?: boolean}|null} [what.result] - the interrupting action's result
 * @returns {boolean} whether the model was told. It is handed the behavior log then; otherwise the log is left
 *   as it was
 */
export function tellOfInterruption(agent, { action, by, why = '', result = null }) {
    const cutShort = Boolean(result?.interrupted) && !result.timedout;
    if (!action || agent.actions.resume_func || selfPrompterOf(agent).isActive() || agent.actions.waitingToStart || cutShort) return false;
    // In a conversation whose other bot hasn't said a word yet, there is no last sender.
    const role = (convoManager.inConversation() ? agent.last_sender : null) ?? 'system';
    const logs = agent.bot.modes.flushBehaviorLog();
    // Not waited for, so the modes go on meanwhile.
    Promise.resolve(agent.handleMessage(role, `(AUTO MESSAGE)Your previous action '${action}' was interrupted by ${by}${why ? `: ${why}` : '.'}`
        + `\nYour behavior log: ${logs}\nRespond accordingly.`)).catch(error => console.error(`Failed to prompt after ${by}:`, error));
    return true;
}
