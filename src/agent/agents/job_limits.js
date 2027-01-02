// SPDX-License-Identifier: CC0-1.0
// Whose the limits of a job are. The Brain that gives a job and the Task that does it are one bot, but the Task and the
// memory read only the job's words: "stay within 60 blocks" looks like an order from someone who can be asked to lift it.

const LENGTH = 1000;

/** What someone said, as a job they led to carries it: `{ who, text }`. */
export const saidBy = (who, text) => ({ who, text: String(text).length > LENGTH ? `${String(text).slice(0, LENGTH)}...` : String(text) });

const GUESS = 'your own first guess, made before you saw what is there';

/**
 * What the Task is told of the limits in its job, right after them: further down it reads on past them.
 * @param {{asked?: {who: string, text: string}|null}} directive - `asked`: who the job is for and what they said, if anyone
 */
export function whoseLimits({ asked }) {
    if (!asked) return `You gave yourself this job. Its limits are ${GUESS}, so they give way when what you need lies past them. Only a limit with a player's name on it holds. Nobody is waiting to approve anything.`;
    const words = asked.text ? 'in those words' : `${asked.who} gave you`;
    return `This job is for ${asked.who}${asked.text ? `, who said: "${asked.text}"` : '.'} Every limit ${words} is theirs, and holds. One that is not, and has no player's name on it, is ${GUESS}, and gives way when what you need lies past it.`;
}

/**
 * A job as it goes into the conversation the memory is made of, before what came of it. Without its limits: read there,
 * they get into the memory, and stay when the job is long over.
 */
export const jobInMemory = ({ objective, asked }) => `New job, ${asked ? `for ${asked.who}` : 'your own idea'}: ${objective}`;
