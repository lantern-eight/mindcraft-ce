// SPDX-License-Identifier: CC0-1.0
// A tool that broke in the bot's hand, told once in passing (NEWS, src/agent/turn/points.js).
//
// A player hears their pickaxe break. In the bag's counts it is only gone, as if it had been put away or lost, and a bot
// goes back to look for it. So the hand's slot is watched: a tool on its last use, in a hand that was just at work, and then
// nothing there.
import { ACTIVATE_BLOCK, ACTIVATE_ITEM, ATTACK } from '../body/points.js';
import { youRemember } from '../library/search_look.js';
import { NEWS } from '../turn/points.js';
import { usesLeft } from './choose.js';

const LAST_USES = 2; // a hit with an axe or a hoe takes two uses at once
const AT_WORK_MS = 3000; // how long after the work the server may take to say so
const HAND_SLOT = 36; // of the first slot of the hotbar
const KINDS = ['pickaxe', 'axe', 'shovel', 'hoe', 'sword'];

/** What kind of tool it is: "pickaxe" for an iron_pickaxe, and the name itself for a tool there is one of. */
const kindOf = name => KINDS.find(kind => name.endsWith(`_${kind}`)) ?? name;

/** What broke, in a line, with what the bag still has of the kind, or else which chests hold one. */
function lineFor(bot, name) {
    const kind = kindOf(name), isOfIt = other => kindOf(other) === kind;
    const left = [...new Set(bot.inventory.items().map(item => item.name).filter(isOfIt))];
    return `Your ${name} wore out and broke. ${left.length ? `You still have: ${left.join(', ')}.`
        : `You have no other ${kind}.${youRemember(bot, { item: Object.keys(bot.registry.itemsByName).filter(isOfIt) })}`}`;
}

/** @param {object} ctx - the module's context */
export function watchBroken(ctx) {
    const { bot } = ctx;
    const broken = []; // the names, until they are told
    let workedAt = -Infinity;
    const worked = () => { workedAt = Date.now(); };
    for (const work of [ATTACK, ACTIVATE_BLOCK, ACTIVATE_ITEM]) ctx.observe(work, worked);
    // A dig is over as the block goes, and the tool may go in the same moment. The body drops its listeners when the bot dies.
    ctx.at('spawn', life => life.listen(bot, 'diggingCompleted', worked));

    const isLastUse = item => usesLeft(item) !== null && usesLeft(item) <= LAST_USES;
    ctx.at('firstSpawn', life => {
        if (typeof bot.inventory?.on !== 'function') return;
        life.listen(bot.inventory, 'updateSlot', (slot, before, after) => {
            if (after || !before || slot !== HAND_SLOT + bot.quickBarSlot || !isLastUse(before)) return;
            if (bot.currentWindow || !(bot.targetDigBlock || Date.now() - workedAt < AT_WORK_MS)) return;
            // One that a click took is on the cursor, as soon as the click is through.
            queueMicrotask(() => { if (bot.inventory.selectedItem !== before) broken.push(before.name); });
        });
    });
    ctx.register(NEWS, { name: 'tool_care', fresh: () => broken.splice(0).map(name => lineFor(bot, name)) });
}
