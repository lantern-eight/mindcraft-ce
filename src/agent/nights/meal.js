// SPDX-License-Identifier: CC0-1.0
// What a hurt bot eats while it is shut in or waits by its bed. Health comes back by itself only at a hunger of 18 and over,
// and takes hunger for it: about one and a half for a point. So with food enough in its bag to get there it eats, and goes on
// while it heals. The last piece stays in the bag.
import { editionOf } from '../edition/index.js';
import * as skills from '../library/skills.js';

export const HEALS_FROM = 18; // hunger
const HURT = 18;              // health: a heart down
const AGAIN_MS = 20_000;      // after a meal that came to nothing

/** Whether what is in the bag brings the hunger to where health comes back, with a piece to spare. */
export function mealHeals({ health, food, pieces }) {
    if (health > HURT || food >= HEALS_FROM || !pieces.length) return false;
    return pieces.reduce((sum, points) => sum + points, 0) - Math.max(...pieces) >= HEALS_FROM - food;
}

/** How much each piece of plain food in the bag fills. No golden apple, and nothing the bot's own meals leave alone. */
function piecesIn(bot) {
    const foods = editionOf(bot.registry).foodsOf(bot.registry), leftAlone = bot.autoEat?.opts?.bannedFood ?? [];
    return bot.inventory.items().filter(({ name }) => foods[name] && !leftAlone.includes(name) && !name.endsWith('golden_apple'))
        .flatMap(({ name, count }) => new Array(count).fill(foods[name].foodPoints));
}

/**
 * The meals of one wait.
 * @param {object} bot
 * @param {(text: string) => void} say
 * @returns {{have: () => Promise<boolean>}} `have()` eats one piece when that helps, and says whether it did
 */
export function createMeals(bot, say) {
    let told = false, notBefore = 0;
    return {
        async have() {
            if (Date.now() < notBefore || !mealHeals({ health: bot.health, food: bot.food, pieces: piecesIn(bot) })) return false;
            const before = bot.food;
            await skills.eatToHeal(bot, () => true, 1);
            if (bot.food <= before) { notBefore = Date.now() + AGAIN_MS; return false; }
            if (!told) say(`You are hurt, so you eat: health comes back by itself from a hunger of ${HEALS_FROM}.`);
            told = true;
            return true;
        },
    };
}
