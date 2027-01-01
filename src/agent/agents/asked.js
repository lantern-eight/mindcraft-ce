// SPDX-License-Identifier: CC0-1.0
// What a person last asked for that took work, in their own words. The goals the Brain makes of it may be only the first
// part ("get a bed first"), so once none is open the words are brought up again, one time: a goal keeps the rest.

export class Asked {
    constructor() { this.kept = null; } // what led to work, and whether to a goal: { who, text, goal }

    /** The answer to what a person said, `{ who, text }`, is a job or a goal. Words that a goal was made of stand for more than those of a later errand. */
    led(said, { goal = false } = {}) {
        if (goal || !this.kept?.goal) this.kept = { ...said, goal };
    }

    /** The words to bring up, which are then no longer kept, or ''. */
    words() {
        const { kept } = this;
        this.kept = null;
        return kept ? `${kept.who} asked for this: "${kept.text}". No goal holds it, and you will not be told of it again.` : '';
    }

    forget() { this.kept = null; }
    restore(kept) { this.kept = typeof kept?.who === 'string' && typeof kept.text === 'string' ? kept : null; }
}
