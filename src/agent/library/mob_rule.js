// SPDX-License-Identifier: CC0-1.0
// Where the skills that attack ask which mobs are left alone.
//
// Good-neighbor rules (src/agent/neighbor/) say which players and mobs the bot may not attack, and refuse the
// hit itself. A skill that picks its own target asks here first, so "attack a cow" takes the wild cow and not
// the calf beside it, and a refusal reads as a plain answer instead of a failed swing. With the rules off
// nothing is installed, and every mob is fair game as in stock Mindcraft.
//
// The setter lives here, not in skills.js, because that file is handed to generated code.

const mobRules = new WeakMap(); // bot -> { refusal(entity) }

/** Installs the rule for a bot's attacks (null removes it). */
export function setMobRule(bot, rule) {
    if (rule) mobRules.set(bot, rule);
    else mobRules.delete(bot);
}

/**
 * Why the bot leaves this player or mob alone, as a sentence for the model, or null when it may attack it.
 * @param {object} bot
 * @param {object} entity
 * @returns {string|null}
 */
export function sparedBy(bot, entity) {
    const reason = mobRules.get(bot)?.refusal(entity);
    if (!reason) return null;
    const who = String(reason.who);
    return `${who.charAt(0).toUpperCase()}${who.slice(1)} is left alone: ${reason.text}. ${reason.hint}`;
}
