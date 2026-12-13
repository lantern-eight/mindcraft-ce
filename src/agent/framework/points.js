// SPDX-License-Identifier: CC0-1.0
// The kinds of point modules meet at. A point is an object, made once by the code that owns it and imported by
// the code that uses it: a mistyped point fails where it is imported, not quietly at run time.

/**
 * A slot: a question with one answer. Whoever owns the question defines it, with the answer that stands when
 * no module gives one; one module at most provides another.
 * @template T
 * @typedef {object} Slot
 * @property {'slot'} kind
 * @property {string} name
 * @property {string} about
 * @property {T} fallback - the answer when no module provides one: stock behavior
 * @property {((fallback: T, provided: Partial<T>) => T)|null} merge - for a slot whose provider may answer only
 *   part: makes the whole answer from the fallback and what was provided
 */

/**
 * Defines a slot.
 * @template T
 * @param {object} definition
 * @param {string} definition.name - lower case with underscores, and the only slot of that name in an agent
 * @param {string} definition.about - the question, in a line
 * @param {T} [definition.fallback] - the answer with no provider. Left out, null
 * @param {(fallback: T, provided: Partial<T>) => T} [definition.merge]
 * @returns {Readonly<Slot<T>>}
 */
export function defineSlot({ name, about, fallback = null, merge = null, ...stray }) {
    if (typeof name !== 'string' || !/^[a-z][a-z0-9_]*$/.test(name))
        throw new TypeError(`a slot's name is lower case letters, digits and underscores, starting with a letter: got ${JSON.stringify(name)}`);
    if (typeof about !== 'string' || !about) throw new TypeError(`slot "${name}" needs a line that says what it asks (about)`);
    if (merge !== null && typeof merge !== 'function') throw new TypeError(`slot "${name}": merge is a function of the fallback and what was provided`);
    if (Object.keys(stray).length) throw new TypeError(`slot "${name}" has ${Object.keys(stray).map(key => `"${key}"`).join(', ')}, which no slot has`);
    return Object.freeze({ kind: 'slot', name, about, fallback, merge });
}
