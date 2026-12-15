// SPDX-License-Identifier: CC0-1.0
// Where the skills that use the nearest chest ask whether that chest is the bot's to use.
//
// Chest sorting (src/agent/storage/) keeps whose each chest is, and its own commands follow that. The chest
// skills the bot came with (takeFromChest, putInChest) use whichever chest is nearest and know nothing of
// owners, and generated code calls them directly. Under good-neighbor rules they ask here first, so on the
// bot's own idea a player's chest, and one nobody has said anything about, stay shut. With no rule installed
// every chest is used as in stock Mindcraft.
//
// Good-neighbor rules also hold the bot's hands at any chest it opens (guardChests in neighbor/enforce.js), so
// code that opens one with the bot's own `openContainer` is held to the rule too. Chest sorting decides whose
// chests it uses by its own rules (a player's chest marked "always" is sorted unasked), so it says which
// openings are its own (trustOpen), and those are not asked about again.
//
// The setter lives here, not in skills.js, because that file is handed to generated code.

const chestRules = new WeakMap(); // bot -> { refusal(block, way) }

/** Installs the rule for a bot's chest skills (null removes it). */
export function setChestRule(bot, rule) {
    if (rule) chestRules.set(bot, rule);
    else chestRules.delete(bot);
}

/**
 * Why the bot may not use this chest now, as a sentence for the model, or null when it may.
 * @param {object} bot
 * @param {{name: string, position: {x: number, y: number, z: number}}} block - the chest or barrel
 * @param {'take'|'put'} way
 * @returns {string|null}
 */
export function chestRefusal(bot, block, way) {
    return chestRules.get(bot)?.refusal(block, way) ?? null;
}

const trusted = new WeakSet(); // chest blocks chest sorting is about to open by its own rules

/** Chest sorting says the opening of this block that follows is its own: the block object it then opens. */
export function trustOpen(block) {
    if (block && typeof block === 'object') trusted.add(block);
}

/** Whether the opening of this block was chest sorting's own. Asking uses the word up. */
export function takeTrust(block) {
    return Boolean(block) && typeof block === 'object' && trusted.delete(block);
}
