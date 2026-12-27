// SPDX-License-Identifier: CC0-1.0
// What is said to a bot without a Brain while it is at work. One model both works and talks there, so what a player or
// another bot says is handed to the work under way (task.js, runLoop), which reads it at its next step: it can answer and
// go on, or do something else. What the work ended without reading gets an answer of its own afterwards (system.js).
import { MessageQueue } from '../message_queue.js';
import { isOwnPrompting, isPerson, originOf } from '../turn/origin.js';

const HEARD = 'That was said to you while you are at work. Answer in words, in this reply, whatever asks for an answer. Make your next calls in '
    + 'the same reply: those of what you were doing, or of what you are asked for now if it is something else.';
/** For a model that answered in words alone, which would end its work. */
export const GO_ON = 'If what you were doing before is not finished and is still wanted, go on with it now: make its next call. Otherwise say nothing more.';
export const SPOKEN_TO = 'This call was NOT executed: someone spoke to you first. Read what they said, then make the call again if it is still right.';

/**
 * What an action that takes one after another of something asks between two of them: why it should end there, since a person
 * spoke to the bot and the work under way has yet to read it, or null.
 */
export const spokenToWhile = agent => (agent.agentSystem?.hearing?.personUnread ? { text: 'someone spoke to you', code: 'spoken_to' } : null);

/** One piece of work, and who speaks to the bot while it lasts. */
export class Hearing {
    constructor(agent) {
        this.agent = agent;
        this.queue = new MessageQueue(); // said, and not read yet
        this.reading = [];               // in the request the model is answering
        this.heard = [];                 // in a request it has answered
        this.waiting = [];               // those of them who have had no words since
    }

    /**
     * Takes in what someone says.
     * @param {{source: string, message: string}} said - it is in the bot's history already
     * @returns {Promise<any>} what `close` makes of it, once the work is over
     */
    add(said) {
        return new Promise(settle => this.queue.enqueue({ ...said, settle }));
    }

    fromPerson({ source }) { return isPerson(originOf(this.agent, source)); }

    /** Whether something said has not been read yet. */
    get unread() { return this.queue.hasItems(); }

    /** Whether some of that is from a person, for whom the calls still to come wait. Another bot's words wait for them. */
    get personUnread() { return this.queue.queue.some(said => this.fromPerson(said)); }

    /** What was said since the last step, as a turn for the model, or null. */
    read() {
        const said = this.queue.drain();
        this.reading.push(...said);
        return said.length ? { words: `${said.map(({ source, message }) => `${source}: ${message}`).join('\n')}\n\n${HEARD}`, byPerson: said.some(one => this.fromPerson(one)) } : null;
    }

    /** The model has answered a request. Whether something new was in it. */
    answered() {
        const said = this.reading;
        this.reading = [];
        this.heard.push(...said);
        this.waiting.push(...said);
        return said.length > 0;
    }

    /**
     * Who the model's words are for, when they are for those who spoke and had none yet: an empty list when nobody did.
     * People read the same chat, so they get them once.
     * @param {string|null} [asker] - who the work is for, when the words are not said right after what was heard: they may
     *   as well be about the work
     */
    listeners(asker = null) {
        const waiting = this.waiting;
        this.waiting = [];
        if (waiting.length && asker && !isOwnPrompting(originOf(this.agent, asker))) waiting.unshift({ source: asker });
        const person = waiting.findLast(said => this.fromPerson(said));
        return [...new Set([...waiting.filter(said => !this.fromPerson(said)), ...(person ? [person] : [])].map(({ source }) => source))];
    }

    /**
     * The work is over. What it read is settled with `outcome`. What it didn't goes to `answer`, once for all the people who
     * spoke and once for each bot, and is settled with what that comes to.
     * @param {any} outcome
     * @param {((said: object) => Promise<any>)|null} answer - null when the work was stopped, and what was said with it
     */
    close(outcome, answer) {
        for (const { settle } of this.heard) settle(outcome);
        const left = new Map();
        for (const said of [...this.reading, ...this.queue.drain()]) {
            const key = this.fromPerson(said) ? '' : said.source;
            left.set(key, [...(left.get(key) ?? []), said]);
        }
        for (const group of left.values()) {
            const done = answer ? answer(group.at(-1)) : outcome;
            for (const { settle } of group) settle(done);
        }
    }
}
