// SPDX-License-Identifier: CC0-1.0
// What a person last asked for that took work, in their own words. The goals the Brain makes of it may be only the first
// part ("get a bed first"), so once none is open the words are brought up again, one time: a goal keeps the rest.

const LENGTH = 300;

export class Asked {
    constructor() {
        this.said = null; // what is being answered: { who, text }
        this.kept = null; // what led to work, and whether to a goal: { who, text, goal }
    }

    /** A person has said something, which the Brain is about to answer. */
    heard(who, text) { this.said = { who, text: String(text).trim().slice(0, LENGTH) }; }

    /** The answer to it is a job or a goal. Words that a goal was made of stand for more than those of a later errand. */
    led({ goal = false } = {}) {
        if (this.said && (goal || !this.kept?.goal)) this.kept = { ...this.said, goal };
    }

    /** The words to bring up, which are then no longer kept, or ''. */
    words() {
        const { kept } = this;
        this.kept = null;
        return kept ? `${kept.who} asked for this: "${kept.text}". No goal holds it, and you will not be told of it again.` : '';
    }

    forget() { this.said = this.kept = null; }
    restore(kept) { this.kept = typeof kept?.who === 'string' && typeof kept.text === 'string' ? kept : null; }
}
