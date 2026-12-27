// SPDX-License-Identifier: CC0-1.0
// Finding players who are out of view, as a module of the agent. A person has two ways to: the locator bar, and the name
// tags that show through walls. This gives the bot the same.
//
//   - It tells the models of them (`OUT_OF_VIEW`, and a line with each request): which way, roughly how far, above or below.
//   - A skill that goes to a player, follows one or hands one something finds them by the bar (`PLAYER_SEEK`, seek.js).
//
// The bar is the server's to fill, and it leaves out whoever hides. What it sent is kept by src/agent/told_once/, since it
// says once that a player is on the bar. The name tags are perception's rule (perception/rules.js, `players_through_walls`):
// a player known by one is known already, and only what is said of them is this module's.
import pf from 'mineflayer-pathfinder';
import { SITUATION } from '../../models/points.js';
import { assertActionOwner } from '../action_context.js';
import { defineModule, runAlone } from '../framework/index.js';
import { PLAYER_SEEK } from '../library/points.js';
import { lookBeforeSearch } from '../library/search_look.js';
import * as skills from '../library/skills.js';
import * as world from '../library/world.js';
import { lookAround, looksOf } from '../perception/look_around.js';
import { describeDirection } from '../perception/perception.js';
import { PERCEPTION } from '../perception/points.js';
import { watchLocator } from '../told_once/index.js';
import { across, readMark } from './bar.js';
import { OUT_OF_VIEW } from './points.js';
import { seek } from './seek.js';

const TOLD = 5;                                 // players told of, the nearest first
const PITCH = { above: 0.9, below: -0.9 };      // radians: about 50 degrees up or down
const ROLES = new Set(['brain', 'task', 'conversation']);

/** Finding players, as a module of the agent (docs/framework.md). */
export const findPlayers = defineModule({
    name: 'find_players',
    about: 'Finds players out of view by the locator bar and their name tags, as a person does',
    enabled: config => config.find_players === true,
    settings: ['find_players'],
    setup,
});

/** Sets it up on an agent by hand: a test, a live scene. */
export const installFindPlayers = (agent, options) => runAlone(findPlayers, agent, options);

function setup(ctx) {
    const { bot } = ctx;
    let bar = null;
    ctx.at('plugins', life => { if (bot.registry) bar = life.own(watchLocator(bot)); });
    const marks = () => (bot.entity?.position ? bar?.marks() ?? [] : []);
    const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

    /** A player known by their tag alone: which way and how far, as a person makes it out. Null for one in plain view. */
    function byTag(entity) {
        const perception = ctx.ask(PERCEPTION);
        // One that just slipped out of view is known where it was last seen, and one seen needs no more words.
        if (!perception || entity.lastSeenAt !== undefined || perception.seesEntity(entity)) return null;
        return `${entity.username} is out of view. Their name tag shows through what is between you: ${describeDirection(bot.entity.position, entity.position).text}.`;
    }

    function lines() {
        if (!bot.entity?.position) return [];
        const here = bot.entity.position;
        const near = world.getNearbyPlayers(bot, Infinity);
        const tags = near.map(byTag).filter(Boolean);
        const out = marks().filter(mark => !near.some(player => same(player.username, mark.name))).sort((a, b) => across(a, here) - across(b, here));
        const shown = out.slice(0, TOLD).map(mark => `${mark.name} is out of view. The locator bar shows them ${readMark(mark, here)}.`);
        if (out.length > TOLD) shown.push(`${out.length - TOLD} more players are on the locator bar, farther off.`);
        return [...tags, ...shown];
    }
    ctx.provide(OUT_OF_VIEW, lines);
    ctx.intercept(SITUATION, 'facts', (next, role) => (ROLES.has(role) ? [...next(role), ...lines()] : next(role)));

    async function walk(to, close) {
        const goal = to.y === null ? new pf.goals.GoalNearXZ(to.x, to.z, close) : new pf.goals.GoalNear(to.x, to.y, to.z, close);
        // No way there, or the walk was ended for a look: what comes next goes by where the bot is now.
        try { await skills.goToGoal(bot, goal); }
        catch (error) { assertActionOwner(bot); console.log(`[locator] That walk ended: ${error.message}`); }
    }
    async function look(arrow) {
        if (looksOf(bot)?.getScreen()) await lookAround(bot, { since: Date.now(), ...(arrow ? { pitch: PITCH[arrow] } : {}) });
        else await lookBeforeSearch(bot, null);
    }
    const stopped = () => { try { assertActionOwner(bot); return Boolean(bot.interrupt_code); } catch { return true; } };
    ctx.provide(PLAYER_SEEK, async username => {
        const found = await seek(world.getPlayerEntry(bot, username)?.username ?? username, {
            mark: () => marks().find(mark => same(mark.name, username)) ?? null,
            inView: () => world.getPlayerEntity(bot, username),
            here: () => bot.entity.position,
            walk, look, stopped,
            halt: () => bot.pathfinder.setGoal(null),
            say: text => skills.log(bot, text),
        });
        assertActionOwner(bot);
        return found;
    });
    return { lines, marks };
}
