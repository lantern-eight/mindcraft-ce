// SPDX-License-Identifier: CC0-1.0
// Which results of the action runner the model reads. Notes said once (a furnace that is done, a change world
// memory noticed, what "not found" means under fair play) go only on such a result: said on any other, they
// would be said to no one, and not said again.

/**
 * Whether the model reads the result of this run of an action: one it asked for (labelled "action:..."), and not
 * a mode's, a goal's, or one run again from idle (`resumeAction`, which passes `resumed`), whose result is
 * dropped.
 * @param {string} label - the action's label
 * @param {object} [options] - the options runAction was given
 * @returns {boolean}
 */
export function resultReadByModel(label, options) {
    return String(label ?? '').startsWith('action:') && !options?.resumed;
}
