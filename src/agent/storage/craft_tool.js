// SPDX-License-Identifier: CC0-1.0
// Crafting a tool from what the bag holds: planks from logs, sticks from planks, a table from planks, then the tool, as
// a player does at the table. What a tool takes, and whether the bag has it, is in tool_kit.js (`craftPlan`). The
// crafting itself is Mindcraft's own (`craftRecipe`), which finds a table nearby or puts down one the bot carries.
//
// `!getTool` ends here (stow_commands.js), and so does a dig whose pickaxe is nearly worn out (src/agent/toolcare/).
import { craftRecipe } from '../library/skills.js';
import * as world from '../library/world.js';
import { isLog, isPlanks, planksOf, SHAPES } from './tool_kit.js';

const TABLE_RANGE = 16; // how far off `craftRecipe` looks for a table
const TRIES = 10, TRY_MS = 200; // the server's copy of the bag comes a moment after a craft

/** The bag's counts by name: the bot's own slots, 9 to 44. */
export function countsOf(bot) {
    const counts = {};
    for (const item of (bot.inventory?.slots ?? []).slice(9, 45)) {
        if (item?.name && item.count > 0) counts[item.name] = (counts[item.name] ?? 0) + item.count;
    }
    return counts;
}

/** Whether a crafting table is near enough to be used. */
export const tableNear = bot => Boolean(world.getNearestBlock(bot, 'crafting_table', TABLE_RANGE));

/** The crafts a tool takes from here on, in order: `[name, times, made]`, where `made()` tells that one came out. */
function stepsTo(bot, kind, material, isTableNear) {
    const now = () => countsOf(bot), planks = () => Object.entries(now()).reduce((n, [name, count]) => n + (isPlanks(name) ? count : 0), 0);
    const [headCount, stickCount] = SHAPES[kind];
    const tool = `${material}_${kind}`, had = now();
    const sticksShort = (had.stick ?? 0) < stickCount;
    const tableShort = !isTableNear(bot) && !(had.crafting_table > 0);
    const steps = [];
    let enough = planks();
    let planksShort = (material === 'wooden' ? headCount : 0) + (sticksShort ? 2 : 0) + (tableShort ? 4 : 0) - enough;
    for (const [log, n] of Object.entries(had).filter(([name]) => isLog(name))) {
        if (planksShort <= 0) break;
        const times = Math.min(n, Math.ceil(planksShort / 4)), after = enough + 4 * times;
        enough = after;
        planksShort -= 4 * times;
        steps.push([planksOf(log), times, () => planks() >= after]);
    }
    if (sticksShort) steps.push(['stick', 1, () => (now().stick ?? 0) >= stickCount]);
    if (tableShort) steps.push(['crafting_table', 1, () => now().crafting_table > 0 || isTableNear(bot)]);
    steps.push([tool, 1, () => (now()[tool] ?? 0) > (had[tool] ?? 0)]);
    return steps;
}

/**
 * Crafts a tool from what the bag holds, which has to be enough (`craftPlan`).
 * @param {object} bot
 * @param {string} kind - pickaxe, axe, shovel, hoe or sword
 * @param {string} material - wooden, stone, golden, iron or diamond
 * @param {object} [env] - `craft(bot, name, times)` and `tableNear(bot)`, to stand in for the game
 * @returns {Promise<string|null>} null when the tool is in the bag, else which craft didn't come out, and why
 */
export async function craftTool(bot, kind, material, { craft = craftRecipe, tableNear: isTableNear = tableNear } = {}) {
    // Each step must come out, or the next has nothing to work with: the first that doesn't is the answer.
    for (const [name, times, made] of stepsTo(bot, kind, material, isTableNear)) {
        const mark = String(bot.output ?? '').length;
        await craft(bot, name, times);
        for (let tries = 0; tries < TRIES && !made(); tries++) await new Promise(resolve => setTimeout(resolve, TRY_MS));
        if (made()) continue;
        const said = String(bot.output ?? '').slice(mark).trim().split('\n').filter(Boolean).at(-1);
        return `Could not craft ${name}${said ? `: ${said.replace(/\.+$/, '')}` : ''}.`;
    }
    return null;
}
