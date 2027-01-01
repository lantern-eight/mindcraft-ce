// SPDX-License-Identifier: CC0-1.0
// How things stand, told with each request of a model that decides or acts (lines.js). It reads only what the bot
// knows of itself: its bag, the time, a place it saved as its home, and where it remembers food.
import { defineModule, runAlone } from '../framework/index.js';
import { SITUATION } from '../../models/points.js';
import { foodCarried, foodNames } from '../library/had.js';
import { timeOfDay } from '../library/night.js';
import { youRemember } from '../library/search_look.js';
import { isWorn, usesLeft } from '../toolcare/choose.js';
import { savedPlacesOf } from '../points.js';
import { situationLines } from './lines.js';

const ROLES = new Set(['brain', 'task', 'conversation']);
const HOMES = ['home', 'base'];
const FOOD_CROPS = ['wheat', 'carrots', 'potatoes', 'beetroots', 'sweet_berry_bush']; // what a player picks to eat, or to bake

/** How things stand, as a module of the agent (docs/framework.md). */
export const situation = defineModule({
    name: 'situation',
    about: 'Tells the models what is worth acting on: a full bag, little food, nightfall, worn tools, the way home',
    enabled: config => config.situation === true,
    settings: ['situation'],
    setup,
});

/** Sets it up on an agent by hand: a test, a live scene. Its option `foods(bot)` answers the food table in the edition's place. */
export const installSituation = (agent, options) => runAlone(situation, agent, options);

function setup(ctx) {
    ctx.intercept(SITUATION, 'facts', (next, role) => {
        const lines = next(role);
        if (!ROLES.has(role) || !ctx.bot.inventory?.items || !ctx.bot.entity?.position) return lines;
        return [...lines, ...situationLines(lookAt(ctx, ctx.options.foods?.(ctx.bot)))];
    });
}

function lookAt({ agent, bot }, foods) {
    const items = bot.inventory.items();
    const dimension = String(bot.game?.dimension ?? '').replace('minecraft:', '');
    const food = foodCarried(bot, foods);
    return {
        freeSlots: bot.inventory.emptySlotCount?.() ?? null,
        food,
        foodKnown: food === 0 ? foodElsewhere(bot, foods) : '',
        timeOfDay: timeOfDay(bot),
        dimension,
        worn: items.filter(isWorn).map(item => ({ name: item.name, left: usesLeft(item) })),
        here: bot.entity.position,
        // A place saved by name doesn't say which dimension it is in, and a home is nearly always here.
        home: dimension === 'overworld' ? homeOf(agent) : null,
    };
}

/** Where the bot remembers food it may take: in the chests it looked into, and ripe in a field. */
const foodElsewhere = (bot, foods) => youRemember(bot, { item: foodNames(bot, foods) }, { limit: 2 }) + youRemember(bot, { crop: FOOD_CROPS }, { limit: 1 });

function homeOf(agent) {
    for (const name of HOMES) {
        const place = savedPlacesOf(agent)?.recallPlace(name);
        if (place) return { name, x: place[0], y: place[1], z: place[2] };
    }
    return null;
}
