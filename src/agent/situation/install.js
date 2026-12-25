// SPDX-License-Identifier: CC0-1.0
// How things stand, told with each request of a model that decides or acts (lines.js). It reads only what the bot
// knows of itself: its bag, the time, and a place it saved as its home.
import { defineModule, runAlone } from '../framework/index.js';
import { SITUATION } from '../../models/points.js';
import { editionOf } from '../edition/index.js';
import { isWorn, usesLeft } from '../toolcare/choose.js';
import { savedPlacesOf } from '../points.js';
import { situationLines } from './lines.js';

const ROLES = new Set(['brain', 'task', 'conversation']);
const HOMES = ['home', 'base'];

/** How things stand, as a module of the agent (docs/framework.md). */
export const situation = defineModule({
    name: 'situation',
    about: 'Tells the models what is worth acting on: a full bag, little food, nightfall, worn tools, the way home',
    enabled: config => config.situation === true,
    setup,
});

/** Sets it up on an agent by hand: a test, a live scene. Its option `foods(bot)` answers the food table in the edition's place. */
export const installSituation = (agent, options) => runAlone(situation, agent, options);

function setup(ctx) {
    const foods = ctx.options.foods ?? (bot => editionOf(bot.registry).foodsOf(bot.registry));
    ctx.intercept(SITUATION, 'facts', (next, role) => {
        const lines = next(role);
        if (!ROLES.has(role) || !ctx.bot.inventory?.items || !ctx.bot.entity?.position) return lines;
        return [...lines, ...situationLines(lookAt(ctx, foods))];
    });
}

function lookAt({ agent, bot }, foods) {
    const items = bot.inventory.items(), edible = foods(bot), uneaten = bot.autoEat?.opts?.bannedFood ?? [];
    const dimension = String(bot.game?.dimension ?? '').replace('minecraft:', '');
    return {
        freeSlots: bot.inventory.emptySlotCount?.() ?? null,
        food: items.filter(item => edible[item.name] && !uneaten.includes(item.name)).reduce((total, item) => total + item.count, 0),
        timeOfDay: bot.time?.timeOfDay,
        dimension,
        worn: items.filter(isWorn).map(item => ({ name: item.name, left: usesLeft(item) })),
        here: bot.entity.position,
        // A place saved by name doesn't say which dimension it is in, and a home is nearly always here.
        home: dimension === 'overworld' ? homeOf(agent) : null,
    };
}

function homeOf(agent) {
    for (const name of HOMES) {
        const place = savedPlacesOf(agent)?.recallPlace(name);
        if (place) return { name, x: place[0], y: place[1], z: place[2] };
    }
    return null;
}
