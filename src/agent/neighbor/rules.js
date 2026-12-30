// SPDX-License-Identifier: CC0-1.0
// Good-neighbor rules: turns the `good_neighbor` setting into the rules the installer reads.
//
// With the setting given, every rule it leaves out is on. With it left out, the rules follow `fair_play`: on
// when fair play is, off when it is off, so a setup that names neither keeps stock Mindcraft behavior.

const DEFAULTS = Object.freeze({
    protect_builds: true, protect_chests: true, protect_animals: true, protect_players: true, close_gates: true, break_out: true,
    protected_areas: Object.freeze([]),
});

/**
 * @param {object} settings - the settings, with `good_neighbor` and `fair_play` as they were given
 * @returns {{protect_builds: boolean, protect_chests: boolean, protect_animals: boolean, protect_players: boolean,
 *   close_gates: boolean, break_out: boolean, protected_areas: object[]}}
 */
export function goodNeighborRules(settings = {}) {
    const fairPlayOff = (settings.fair_play ?? 'off') === 'off';
    return fairPlayOff && !settings.good_neighbor
        ? { protect_builds: false, protect_chests: false, protect_animals: false, protect_players: false, close_gates: false, break_out: false, protected_areas: [] }
        : { ...DEFAULTS, ...(settings.good_neighbor ?? {}) };
}
