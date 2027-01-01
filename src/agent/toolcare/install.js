// SPDX-License-Identifier: CC0-1.0
// Tool care, as a module of the agent (docs/framework.md).
//
// It is behind its own setting (`tool_care`) and needs nothing else from this fork. The pathfinder asks
// `bot.pathfinder.bestHarvestTool(block)` which tool to dig a block with, both to price a dig while it plans and
// to hold the tool when it digs; this answers with the choice in choose.js instead. Everything else that asks the
// pathfinder for a tool (route rules about blocks the tools can't harvest) gets the same answer, so a route
// doesn't plan through stone that only a worn pickaxe could dig.
//
// Every other dig (a block to collect, a stair down, a box cleared) takes its tool in hand through
// `bot.tool.equipForBlock(block)`, which picks the fastest too. The same choice answers there, but for ore with an
// enchanted tool in the bag: that is what Fortune and Silk Touch are kept for. These digs are made in any case, so they
// get a tool even when all that would do are nearly worn.
//
// A stair, a shaft or a gathering job asks before each step whether there is a pickaxe to spare for it (new_pickaxe.js).
import { defineModule, runAlone } from '../framework/index.js';
import { ACTION } from '../action/points.js';
import { EQUIP_FOR_BLOCK, HARVEST_TOOL } from '../body/points.js';
import { DIG_TOOL } from '../library/points.js';
import { chooseDigTool, chooseForDig, enchantsOf, isWorn, usesLeft } from './choose.js';
import { pickaxeKeeper } from './new_pickaxe.js';
import { watchBroken } from './broke.js';

export const toolCare = defineModule({
    name: 'tool_care',
    about: 'Digs with a plain, cheap tool before an enchanted or a dear one, and never with the last uses of a tool',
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
    let over = 0;
    ctx.observe(ACTION, () => { over++; });
    ctx.provide(DIG_TOOL, pickaxeKeeper(ctx.bot, { actions: () => over, ...ctx.options.deps }));
    watchBroken(ctx);
    // The pathfinder's own choice, the fastest tool, is never asked for.
    ctx.intercept(HARVEST_TOOL, 'choose', (_fastest, block) => choose(block));
    ctx.intercept(EQUIP_FOR_BLOCK, 'choose', async (fastest, block, ...options) => {
        const { bot } = ctx;
        const forOre = /_ore$/.test(block?.name ?? '') && bot.inventory.items().some(item => enchantsOf(item).length && !isWorn(item) && block.canHarvest?.(item.type));
        const tool = forOre || !block ? null : chooseForDig(block, bot.inventory.items(), (...dig) => digTimeWith(bot, ...dig));
        // No tool to choose between, or one that is no better than the bare hand: as it was.
        if (!tool || usesLeft(tool) === null || digTimeWith(bot, block, tool) >= digTimeWith(bot, block, null)) return await fastest(block, ...options);
        if (bot.heldItem?.slot !== tool.slot || bot.heldItem?.type !== tool.type) await bot.equip(tool, 'hand');
    });
    return true;
}

// The same timing the pathfinder uses for a dig, with the item's enchantments as mineflayer's item reads them.
const digTimeWith = (bot, block, item) => block.digTime(item ? item.type : null, false, false, false, enchantsOf(item), bot.entity?.effects ?? {});

/**
 * The choice of a walk's dig tool for a bot: `(block) => item|null`.
 * @param {object} bot
 */
export function toolChooser(bot) {
    const digTimeOf = (block, item) => digTimeWith(bot, block, item);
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
