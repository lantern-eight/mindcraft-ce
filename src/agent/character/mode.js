// SPDX-License-Identifier: CC0-1.0
// What kind of bot this is, read from the settings and the profile. The modules that make a companion of it ask here.
//
// A companion is a player with a life of its own: it knows people, keeps a diary and has ideas when it is idle. A
// helper does what it is asked and starts nothing by itself. The profile's `agent_mode` wins over the setting, so one
// bot can be a helper among companions; false leaves the bot as Mindcraft-CE makes it.
const MODES = ['companion', 'helper'];
export const CHATTINESS = ['quiet', 'normal', 'chatty'];

const oneOf = (allowed, value, what) => {
    if (allowed.includes(value)) return value;
    throw new Error(`${what} is one of ${allowed.join(', ')}, not ${JSON.stringify(value)}`);
};

/** `'companion'`, `'helper'`, or null for neither. */
export function modeOf(config, profile) {
    const mode = profile?.agent_mode ?? config?.agent_mode;
    return mode ? oneOf(MODES, mode, 'agent_mode') : null;
}
export const isCompanion = (config, profile) => modeOf(config, profile) === 'companion';
export const isHelper = (config, profile) => modeOf(config, profile) === 'helper';

/** How much the bot talks: what its profile says, or else a helper is quiet and any other bot is not. */
export function chattinessOf(config, profile) {
    return oneOf(CHATTINESS, profile?.chattiness ?? (isHelper(config, profile) ? 'quiet' : 'normal'), 'The profile\'s chattiness');
}
export const talksLittle = (config, profile) => chattinessOf(config, profile) === 'quiet';

/** The bot that a helper helps, by the name its profile gives as `lead`; null for none, and for a bot that is no helper. */
export function leadOf(config, profile) {
    const lead = profile?.lead ?? '';
    if (typeof lead !== 'string') throw new Error(`The profile's lead is the name of a bot, not ${JSON.stringify(lead)}`);
    return (isHelper(config, profile) && lead.trim()) || null;
}
