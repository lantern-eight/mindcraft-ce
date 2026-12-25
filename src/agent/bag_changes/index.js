// SPDX-License-Identifier: CC0-1.0
// Bag changes, as a module of the agent (docs/tool-results.md): under the result of an action the model reads what
// that action changed in the bag.
//
// It stands at two points. Round an action (ACTION) it counts what the bot has before and after. Where a result is
// handed to the model (RESULT) it adds the line, since not every action's result is read: a mode's is thrown away. The
// result is known by its words there, so an answer to a question asked next never carries an action's line.
import { ACTION } from '../action/points.js';
import { defineModule, runAlone } from '../framework/index.js';
import { RESULT } from '../turn/points.js';
import { withLines } from '../turn/result.js';
import { everythingHad } from '../library/had.js';
import { bagLine, changesBetween, saysAll } from './changes.js';

/** The actions that are done to have something after them. Done without a change, that is worth telling. */
const BRINGS = new Set(['collectBlocks', 'craftRecipe', 'smeltItem', 'clearFurnace', 'collectFurnace', 'takeFromChest',
    'takeFromChestAt', 'fetchItem', 'getTool', 'bringItem', 'tradeWithVillager'].map(name => `action:${name}`));
/** The actions that run code the model wrote: what they answer is the code's own words, not the action's. */
const RUNS_CODE = new Set(['action:newAction', 'action:executeCode']);
/** How long after such an action ended the next result read is taken for its own. */
const RIGHT_AFTER_MS = 1000;

export const bagChanges = defineModule({
    name: 'bag_changes',
    about: 'Under an action\'s result the model reads what changed in the bag',
    enabled: config => config.bag_changes === true,
    settings: ['bag_changes'],
    setup,
});

/** Sets it up on an agent by hand (a test, a live scene). Answers null when the settings leave it off. */
export const installBagChanges = (agent, options) => runAlone(bagChanges, agent, options);

export default bagChanges;

function setup(ctx) {
    const { bot } = ctx;
    // The last action that ended, until its result is read: { label, words, failed, changes, endedAt }.
    let ended = null;

    ctx.intercept(ACTION, 'guard', async (next, label, ...rest) => {
        if (!label.startsWith('action:')) return await next(label, ...rest);
        const before = everythingHad(bot);
        ended = null;
        const result = await next(label, ...rest);
        const after = everythingHad(bot);
        if (before && after && result) ended = {
            label, words: result.text ?? result.message ?? '', failed: result.status === 'failed',
            ok: ['ok', 'partial'].includes(result.status), changes: changesBetween(before, after), endedAt: Date.now(),
        };
        return result;
    });

    const isFor = text => text === ended.words || (ended.words !== '' && text.includes(ended.words))
        || (RUNS_CODE.has(ended.label) && Date.now() - ended.endedAt <= RIGHT_AFTER_MS);

    ctx.intercept(RESULT, 'hint', (next, text) => {
        const words = next(text);
        if (!ended || !isFor(text)) return words;
        const { label, failed, ok, changes } = ended;
        ended = null;
        if (!changes.length) return failed || (ok && BRINGS.has(label)) ? withLines(words, [bagLine(changes)]) : words;
        return ok && saysAll(text, changes) ? words : withLines(words, [bagLine(changes)]);
    });
    return true;
}
