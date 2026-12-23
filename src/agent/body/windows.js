// SPDX-License-Identifier: CC0-1.0
// A container's own withdraw and deposit, run through their pipelines (`WITHDRAW`, `DEPOSIT` in points.js).
//
// They are methods of the window a container opens as, a new object at every opening, so the kernel can't wrap them as
// it wraps the bot's. Whoever stands in those pipelines hands each window the bot opens to `runWindowMoves` (from the
// `OPEN_BLOCK` pipeline, which every opening goes through).
import { run } from '../framework/index.js';
import { DEPOSIT, WITHDRAW } from './points.js';

const wrapped = new WeakSet(); // the windows whose moves run through the pipelines

/**
 * Has a window's `withdraw` and `deposit` run through the pipelines from now on. A window handed in again is left as it
 * is, and one that lacks a method (a crafting table's) goes without.
 * @param {object} bot
 * @param {object} window - as the bot's openBlock answers it
 */
export function runWindowMoves(bot, window) {
    if (wrapped.has(window)) return;
    wrapped.add(window);
    for (const [method, pipeline] of [['withdraw', WITHDRAW], ['deposit', DEPOSIT]]) {
        const move = window[method];
        if (typeof move !== 'function') continue;
        const base = (_window, ...args) => move.apply(window, args);
        window[method] = (...args) => run(bot, pipeline, base, window, ...args);
    }
}
