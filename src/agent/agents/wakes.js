// SPDX-License-Identifier: CC0-1.0
// What wakes the Brain of a bot with no job and no goal, each told by the module that does it (WAKES, points.js). By these the
// Brain is told what it can wait for: with nothing of the kind, a bot that waits stands there until someone speaks to it.
import { kernelOf } from '../framework/index.js';

const wakers = new WeakMap(); // kernel -> [{ name, when }]

/** Adds one of an agent's, and answers what takes it out again. */
export function addWaker(kernel, waker) {
    if (typeof waker?.when !== 'function') throw new TypeError('What wakes the Brain is { name, when }, with a function as `when`');
    wakers.set(kernel, [...(wakers.get(kernel) ?? []), waker]);
    return () => wakers.set(kernel, wakers.get(kernel).filter(other => other !== waker));
}

/** What will wake it as things are, in words: "another night is over". */
export const wakesOf = agent => (wakers.get(kernelOf(agent)) ?? []).map(({ when }) => when()).filter(Boolean);
