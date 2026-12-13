// SPDX-License-Identifier: CC0-1.0
// What a module is: a manifest, checked when it is defined so a mistake in one is found at load.

/**
 * What a module's `index.js` exports.
 * @typedef {object} Manifest
 * @property {string} name - lower case with underscores; where a setting turns the module on, the setting's name
 * @property {string} [about] - one line on what it does, for the listing
 * @property {(config: object, profile: object) => boolean} [enabled] - whether it runs for this agent. Left out,
 *   it always runs
 * @property {(ctx: object) => any} setup - attaches the module through `ctx`. Not async: an agent's modules are
 *   all set up before its bot's first tick. What it returns is kept as the module's handle
 */

const KEYS = new Set(['name', 'about', 'enabled', 'setup']);
const checked = new WeakSet();

/**
 * Checks a manifest and freezes it.
 * @param {Manifest} manifest
 * @returns {Readonly<Manifest>}
 */
export function defineModule(manifest) {
    if (checked.has(manifest)) return manifest;
    if (!manifest || typeof manifest !== 'object') throw new TypeError('a module is an object: { name, enabled, setup }');
    const { name } = manifest;
    if (typeof name !== 'string' || !/^[a-z][a-z0-9_]*$/.test(name))
        throw new TypeError(`a module's name is lower case letters, digits and underscores, starting with a letter: got ${JSON.stringify(name)}`);
    const stray = Object.keys(manifest).filter(key => !KEYS.has(key));
    if (stray.length) throw new TypeError(`module "${name}" has ${stray.map(key => `"${key}"`).join(', ')}, which no module has (it may have: ${[...KEYS].join(', ')})`);
    if (typeof manifest.setup !== 'function') throw new TypeError(`module "${name}" needs a setup(ctx) function`);
    if (manifest.enabled !== undefined && typeof manifest.enabled !== 'function') throw new TypeError(`module "${name}": enabled is a function of the settings and the profile`);
    if (manifest.about !== undefined && typeof manifest.about !== 'string') throw new TypeError(`module "${name}": about is a line of text`);
    const frozen = Object.freeze({ ...manifest });
    checked.add(frozen);
    return frozen;
}
