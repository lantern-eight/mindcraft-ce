// SPDX-License-Identifier: CC0-1.0
// The way back to what a death took: how far it is, how long the things lie there, and whether the bot is on its way.
// Plain code over where the bot is and the clock, no game.
import { whereFrom } from '../library/where.js';
import { apart, cell, inWords, onFoot, wayMs } from './decide.js';

const AT_DROPS = 8;      // blocks from where it died: near enough to have picked the drops up, or seen them gone
const ASIDE = 8;         // blocks farther from its drops than it was when it was told of them: still on its way
const GOING_MS = 60_000; // no nearer to them for this long, it has gone to do something else
const GONE_MS = 60_000;  // how long a bot that was on its way is told that they are gone

export class TripBack {
    /**
     * @param {object} options
     * @param {{x: number, y: number, z: number}} options.spot - where the things lie
     * @param {string} options.dimension
     * @param {number} options.until - when they are gone, in milliseconds
     * @param {boolean} [options.bed] - whether the bot's bed is among them
     * @param {{x: number, y: number, z: number}} options.here - where the bot sets out from
     * @param {number} options.now
     */
    constructor({ spot, dimension, until, bed = false, here, now }) {
        Object.assign(this, { spot, dimension, until, bed, nearerAt: now, there: false });
        this.blocks = this.nearest = apart(here, spot);
    }

    /** Where the bot is now, as often as that is looked at. In another dimension it is nowhere near them. */
    look(here, dimension, now) {
        if (dimension !== this.dimension) return;
        const blocks = apart(here, this.spot), arrived = !this.there && blocks <= AT_DROPS;
        if (blocks < this.nearest - 1 || arrived) this.nearerAt = now;
        this.nearest = Math.min(this.nearest, blocks);
        this.there ||= arrived;
    }

    /** Whether the bot is on its way, just told of them, or at the spot picking its things up. */
    going(now) { return now < this.until && now - this.nearerAt <= GOING_MS; }

    /** Whether a bot that dies here now died on its way. One that went off somewhere else did not. */
    diesOnTheWay(here, dimension, now) {
        return !this.there && dimension === this.dimension && now < this.until && apart(here, this.spot) <= this.blocks + ASIDE;
    }

    /** Whether there is nothing more to say about it. */
    over(now) { return this.there ? !this.going(now) : now >= this.until + GONE_MS; }

    /** How it stands, in a sentence, or null when there is nothing to say. */
    line(here, dimension, now) {
        if (this.there || dimension !== this.dimension) return null;
        if (now >= this.until) {
            return this.until - this.nearerAt <= GOING_MS ? `What you lost at ${cell(this.spot)} is gone by now: what is dropped lies there for 5 minutes.` : null;
        }
        const blocks = apart(here, this.spot), left = this.until - now, late = wayMs(blocks) > left;
        if (late && !this.going(now)) return null;
        return `The things you lost lie ${whereFrom(here, this.spot)}, at ${cell(this.spot)}${this.bed ? ', your bed among them' : ''}: `
            + `${onFoot(blocks)}, and ${late ? `gone in ${inWords(left)}` : `they lie there for ${inWords(left)} more`}.`;
    }
}
