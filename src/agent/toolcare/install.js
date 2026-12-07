// SPDX-License-Identifier: CC0-1.0
// Turns tool care on for an agent. Called once from agent.js.
//
// It is behind its own setting (`tool_care`) and needs nothing else from this fork. The pathfinder asks
// `bot.pathfinder.bestHarvestTool(block)` which tool to dig a block with, both to price a dig while it plans and
// to hold the tool when it digs; this puts the choice in choose.js in its place. Everything else that asks the
// pathfinder for a tool (route rules about blocks the tools can't harvest) gets the same answer, so a route
// doesn't plan through stone that only a worn pickaxe could dig.
import settings from '../settings.js';
import { chooseDigTool, enchantsOf } from './choose.js';

/**
 * Puts the choice of a walk's dig tool in place on the bot's pathfinder.
 * @param {object} bot
 * @returns {boolean} whether it was put in place (the bot has a pathfinder, and it wasn't done already)
 */
export function careForTools(bot) {
    const pathfinder = bot?.pathfinder;
    if (!pathfinder || typeof pathfinder.bestHarvestTool !== 'function' || pathfinder.bestHarvestTool.toolCare) return false;
    // The same timing the pathfinder uses for a dig, with the item's enchantments as mineflayer's item reads them.
    const digTimeOf = (block, item) => block.digTime(item ? item.type : null, false, false, false, enchantsOf(item), bot.entity?.effects ?? {});
    // The answer for each kind of block is kept while the bag and the bot's effects stay the same: a search asks
    // it for every block it weighs digging.
    let kept = { items: null, effects: null, byType: new Map() };
    const effectsKey = () => Object.entries(bot.entity?.effects ?? {}).map(([id, e]) => `${id}:${e?.amplifier}`).join(';');
    const sameItems = (a, b) => a && b && a.length === b.length && a.every((item, i) => item === b[i]);
    const choose = block => {
        const items = bot.inventory?.items?.() ?? [];
        const effects = effectsKey();
        if (!sameItems(items, kept.items) || effects !== kept.effects) kept = { items, effects, byType: new Map() };
        if (block?.type !== undefined && kept.byType.has(block.type)) return kept.byType.get(block.type);
        const tool = chooseDigTool(block, items, digTimeOf);
        if (block?.type !== undefined) kept.byType.set(block.type, tool);
        return tool;
    };
    choose.toolCare = true;
    pathfinder.bestHarvestTool = choose;
    return true;
}

/**
 * @param {object} agent
 * @param {object} [options]
 * @param {object} [options.config] - the settings to go by
 * @returns {boolean} whether tool care is on
 */
export function installToolCare(agent, { config = settings } = {}) {
    // Only an outright `true` turns it on, so a config that leaves the key out gets stock behavior.
    if (config.tool_care !== true) return false;
    const bot = agent.bot;
    // The pathfinder plugin is in place once the bot may load plugins, which is after this is called.
    if (!careForTools(bot)) bot.once('spawn', () => careForTools(bot));
    return true;
}
