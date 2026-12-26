// SPDX-License-Identifier: CC0-1.0
// Tool care, as a module of the agent (docs/framework.md).
//
// It is behind its own setting (`tool_care`) and needs nothing else from this fork. The pathfinder asks
// `bot.pathfinder.bestHarvestTool(block)` which tool to dig a block with, both to price a dig while it plans and
// to hold the tool when it digs; this answers with the choice in choose.js instead. Everything else that asks the
// pathfinder for a tool (route rules about blocks the tools can't harvest) gets the same answer, so a route
// doesn't plan through stone that only a worn pickaxe could dig.
import { defineModule, runAlone } from '../framework/index.js';
import { HARVEST_TOOL } from '../body/points.js';
import { chooseDigTool, enchantsOf } from './choose.js';

export const toolCare = defineModule({
    name: 'tool_care',
    about: 'A walk digs with a plain tool before an enchanted one, and never with the last uses of a tool',
    // Only an outright `true` turns it on, so settings that leave the key out get stock behavior.
    enabled: config => config.tool_care === true,
    settings: ['tool_care'],
    shares: ['choose.js'],
    setup,
});

/**
 * Sets tool care up on an agent by hand: a test, a live scene, a host of its own.
 * @param {object} agent
 * @param {object} [options]
 * @param {object} [options.config] - the settings to go by
 * @returns {true|null} null when the settings leave it off
 */
export const installToolCare = (agent, options) => runAlone(toolCare, agent, options);

function setup(ctx) {
    const choose = toolChooser(ctx.bot);
    // The pathfinder's own choice, the fastest tool, is never asked for.
    ctx.intercept(HARVEST_TOOL, 'choose', (_fastest, block) => choose(block));
    return true;
}

/**
 * The choice of a walk's dig tool for a bot: `(block) => item|null`.
 * @param {object} bot
 */
export function toolChooser(bot) {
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
    return choose;
}
