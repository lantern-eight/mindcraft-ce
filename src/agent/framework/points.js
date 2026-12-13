// SPDX-License-Identifier: CC0-1.0
// The kinds of point modules meet at. A point is an object, made once by the code that owns it and imported by
// the code that uses it: a mistyped point fails where it is imported, not quietly at run time.

const NAME = /^[a-z][a-z0-9_]*$/;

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
    if (typeof name !== 'string' || !NAME.test(name))
        throw new TypeError(`a slot's name is lower case letters, digits and underscores, starting with a letter: got ${JSON.stringify(name)}`);
    if (typeof about !== 'string' || !about) throw new TypeError(`slot "${name}" needs a line that says what it asks (about)`);
    if (merge !== null && typeof merge !== 'function') throw new TypeError(`slot "${name}": merge is a function of the fallback and what was provided`);
    if (Object.keys(stray).length) throw new TypeError(`slot "${name}" has ${Object.keys(stray).map(key => `"${key}"`).join(', ')}, which no slot has`);
    return Object.freeze({ kind: 'slot', name, about, fallback, merge });
}

/**
 * A pipeline: something done, that modules stand in the way of. Each interceptor is handed the rest of the
 * pipeline as `next` and decides what becomes of the call: pass it on, change what goes in or comes out, call
 * `next` more than once, or refuse.
 * @typedef {object} Pipeline
 * @property {'pipeline'} kind
 * @property {string} name
 * @property {string} about
 * @property {readonly string[]} bands - where an interceptor stands, outermost first
 * @property {boolean} sync - whether a call answers at once. Otherwise it answers with a promise
 * @property {((refusal: Refusal, ...args: any[]) => any)|null} refused - what a refused call gives: its caller,
 *   and every interceptor outside the one that refused. Null: the refusal is thrown
 * @property {{of: (agent: object) => object, name: string, at: string|null}|null} method - for a pipeline that
 *   runs as a method of the agent's or the bot's: where the method is, and the lifetime it is there from
 */

/**
 * Defines a pipeline.
 *
 * Order never depends on when an interceptor was attached. The owner names the bands, outermost first; a module
 * attaches to a band and never names another module; within a band the order is the modules' order.
 *
 * A pipeline with a `method` runs whenever that method is called, by anyone: the kernel puts one wrapper on the
 * method, at the lifetime given, once any module intercepts it. One without is run by the code that owns the
 * call, with `run`.
 * @param {object} definition
 * @param {string} definition.name - lower case with underscores, and the only point of that name in an agent
 * @param {string} definition.about - what is being done, in a line
 * @param {string[]} definition.bands - at least one, outermost first
 * @param {boolean} [definition.sync]
 * @param {(refusal: Refusal, ...args: any[]) => any} [definition.refused]
 * @param {{of: (agent: object) => object, name: string, at?: string}} [definition.method] - `at` left out, the
 *   method is there when the agent's modules are set up
 * @returns {Readonly<Pipeline>}
 */
export function definePipeline({ name, about, bands, sync = false, refused = null, method = null, ...stray }) {
    if (typeof name !== 'string' || !NAME.test(name))
        throw new TypeError(`a pipeline's name is lower case letters, digits and underscores, starting with a letter: got ${JSON.stringify(name)}`);
    if (typeof about !== 'string' || !about) throw new TypeError(`pipeline "${name}" needs a line that says what is done (about)`);
    if (!Array.isArray(bands) || !bands.length || bands.some(band => typeof band !== 'string' || !NAME.test(band)) || new Set(bands).size !== bands.length)
        throw new TypeError(`pipeline "${name}" needs its bands: one name or more, each different, outermost first`);
    if (refused !== null && typeof refused !== 'function') throw new TypeError(`pipeline "${name}": refused is a function of the refusal and the call's arguments`);
    if (method !== null && (typeof method?.of !== 'function' || typeof method.name !== 'string'))
        throw new TypeError(`pipeline "${name}": method is { of: agent => object, name, at }`);
    if (Object.keys(stray).length) throw new TypeError(`pipeline "${name}" has ${Object.keys(stray).map(key => `"${key}"`).join(', ')}, which no pipeline has`);
    return Object.freeze({
        kind: 'pipeline', name, about, bands: Object.freeze([...bands]), sync: !!sync, refused,
        method: method && Object.freeze({ of: method.of, name: method.name, at: method.at ?? null }),
    });
}

/**
 * What an interceptor throws to refuse a call. The pipeline's owner decides what the caller sees of it (the
 * pipeline's `refused`): an error, a message dropped, a `false`.
 */
export class Refusal extends Error {
    /**
     * @param {string} reason - why, in words the caller (often the model) can act on
     * @param {object} [details] - set on the refusal as its own properties: a `code`, say
     */
    constructor(reason, details = {}) {
        super(reason);
        this.name = 'Refusal';
        Object.assign(this, details);
    }
}
