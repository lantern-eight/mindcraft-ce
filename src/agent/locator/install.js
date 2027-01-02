// SPDX-License-Identifier: CC0-1.0
// Finding players who are out of view, as a module of the agent. A person has two ways to: the locator bar, and the name
// tags that show through walls. This gives the bot the same.
//
//   - It tells the models of them (`OUT_OF_VIEW`, and a line with each request): which way, roughly how far, above or below.
//   - A skill that goes to a player, follows one or hands one something finds them by the bar (`PLAYER_SEEK`, seek.js),
//     and with them right over or under the bot and no way there it walks about to look for one (`WAYS_TO_PLAYER`).
//
// The bar is the server's to fill, and it leaves out whoever hides. What it sent is kept by src/agent/told_once/, since it
// says once that a player is on the bar. The name tags are perception's rule (perception/rules.js, `players_through_walls`):
// a player known by one is known already, and only what is said of them is this module's.
import pf from 'mineflayer-pathfinder';
import Vec3 from 'vec3';
import { SITUATION } from '../../models/points.js';
import { assertActionOwner } from '../action_context.js';
import { defineModule, runAlone } from '../framework/index.js';
import { PLAYER_SEEK, WAYS_TO_PLAYER } from '../library/points.js';
import { lookBeforeSearch } from '../library/search_look.js';
import * as skills from '../library/skills.js';
import * as world from '../library/world.js';
import { worldQueries } from '../library/world_queries.js';
import { lookAround, looksOf } from '../perception/look_around.js';
import { describeDirection } from '../perception/perception.js';
import { PERCEPTION } from '../perception/points.js';
import { watchLocator } from '../told_once/index.js';
import { across, readMark } from './bar.js';
import { openings } from './openings.js';
import { OUT_OF_VIEW } from './points.js';
import { seek } from './seek.js';
import { waysRound } from './ways_round.js';

const TOLD = 5;                                 // players told of, the nearest first
const PITCH = { above: 0.9, below: -0.9 };      // radians: about 50 degrees up or down
const LEG = 16;                                 // steps of a route walked at a time
const WATCH_MS = 250;
const GONE_MS = 1000;                           // off the bar and out of view this long is gone
const AWAY_MS = 6000;                           // and of one never on it: a tag is only on the screen while the bot looks their way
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
    async function look(arrow, { stop = () => Boolean(bot.interrupt_code), each = null } = {}) {
        if (looksOf(bot)?.getScreen()) await lookAround(bot, { since: Date.now(), stop, each, ...(arrow ? { pitch: PITCH[arrow] } : {}) });
        else await lookBeforeSearch(bot, null);
    }
    const stopped = () => { try { assertActionOwner(bot); return Boolean(bot.interrupt_code); } catch { return true; } };
    ctx.provide(PLAYER_SEEK, async username => {
        const found = await seek(world.getPlayerEntry(bot, username)?.username ?? username, {
            mark: () => marks().find(mark => same(mark.name, username)) ?? null,
            inView: () => world.getPlayerEntity(bot, username),
            here: () => bot.entity.position,
            walk, look: arrow => look(arrow), stopped,
            halt: () => bot.pathfinder.setGoal(null),
            say: text => skills.log(bot, text),
        });
        assertActionOwner(bot);
        return found;
    });
    ctx.provide(WAYS_TO_PLAYER, (username, { over = null } = {}) => {
        const target = () => {
            const mark = marks().find(one => same(one.name, username));
            return world.getPlayerEntity(bot, username)?.position ?? (Number.isFinite(mark?.y) ? mark : null);
        };
        const ended = () => stopped() || Boolean(over?.());
        const seen = to => openings(({ x, y, z }) => worldQueries(bot).believedAt(bot, new Vec3(x, y, z)), bot.entity.position, to);
        // A hole shows by the air in it, which is known only while it is on the screen: noted at each look.
        let edges = [];
        const note = () => { const to = target(); if (to) edges.push(...seen(to).filter(way => way.edge)); };
        const next = waysRound({
            target, stopped: ended, walk, here: () => bot.entity.position, say: text => skills.log(bot, text),
            look: arrow => { edges = []; return look(arrow, { stop: ended, each: note }); },
            openings: to => [...seen(to), ...edges],
        });
        next.where = target;
        if (!over) return next;
        // What `each` walks ends as soon as it is over, or they are gone from the bar and from view.
        let onBar = false, gone = null;
        const watching = async each => {
            gone = null;
            const watch = setInterval(() => {
                if (stopped()) return; // the next walk is whoever stopped it's
                onBar ||= marks().some(one => same(one.name, username));
                gone = target() ? null : gone ?? Date.now();
                if (over() || (gone && Date.now() - gone >= (onBar ? GONE_MS : AWAY_MS))) { gone = null; bot.pathfinder.setGoal(null); }
            }, WATCH_MS);
            try { return await each(); } finally { clearInterval(watch); }
        };
        const watched = async () => { const more = await watching(next); watched.begun = next.begun; return more; };
        Object.assign(watched, { where: target, isAbout: next.isAbout });
        // Along a route that is known, a leg at a time.
        watched.along = path => watching(async () => {
            for (let i = Math.min(LEG, path.length) - 1; ; i = Math.min(i + LEG, path.length - 1)) {
                const { x, y, z } = path[i];
                await walk({ x, y, z }, 1);
                if (ended() || i === path.length - 1 || bot.entity.position.distanceTo(new Vec3(x, y, z)) > LEG / 2) return;
            }
        });
        return watched;
    });
    return { lines, marks };
}
