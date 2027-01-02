// SPDX-License-Identifier: CC0-1.0
// What a person last asked for that took work, in their own words. The goals the Brain makes of it may be only the first
// part ("get a bed first"), so once none is open the words are brought up again, one time: a goal keeps the rest. An errand
// that is done, or that they called off, is not.
import { ago } from '../library/how_long.js';

export class Asked {
    constructor({ now = Date.now } = {}) {
        this.now = now;
        this.kept = null; // what led to work, when it was said, and whether to a goal: { who, text, at, goal }
    }

    /** The answer to what a person said, `{ who, text, at }`, is a job or a goal. Words that a goal was made of stand for more than those of a later errand. */
    led(said, { goal = false } = {}) {
        if (goal || !this.kept?.goal) this.kept = { ...said, goal };
    }

    /**
     * What was said in these words is over: the job they led to is done, or they called it off.
     * @param {{who: string, text: string}|null} said - as the job carries them
     * @param {{calledOff?: boolean}} [how] - done is done only for words that no goal was made of
     * @returns {object|null} what was kept of it, to be brought up with the job's end
     */
    over(said, { calledOff = false } = {}) {
        const { kept } = this;
        if (!kept || !said || kept.who !== said.who || kept.text !== said.text || (kept.goal && !calledOff)) return null;
        this.kept = null;
        return kept;
    }

    /** The words to bring up, which are then no longer kept, or ''. `over`: those that end now, in place of what is kept. */
    words(over = null) {
        const told = over ?? this.kept;
        if (!over) this.kept = null;
        if (!told) return '';
        const when = Number.isFinite(told.at) ? ` ${ago(this.now() - told.at)}` : '';
        return `${told.who} asked for this${when}: "${told.text}". No goal holds it, and you will not be told of it again.`;
    }

    forget() { this.kept = null; }
    restore(kept) { this.kept = typeof kept?.who === 'string' && typeof kept.text === 'string' ? kept : null; }
}
