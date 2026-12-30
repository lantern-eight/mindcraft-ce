// SPDX-License-Identifier: CC0-1.0
// Where a player looks as they speak, as a module of the agent. "Dig here", "take that one" and "it's over there" mean nothing
// without it: a person who hears them looks at whoever said them, and then where they look.
//
//   - The look is noted as their words come in, since they turn away a moment later, and told with each request to a model
//     for a minute after (SITUATION).
//   - What it is based on is what a person beside them sees: a player in plain view, how their head is turned, and the first
//     thing on that line. A block is named only when the bot knows it, by its own eyes or its memory; past a spot it has
//     never seen, the way they look is all there is.
import Vec3 from 'vec3';
import { SITUATION } from '../../models/points.js';
import { defineModule, runAlone } from '../framework/index.js';
import * as world from '../library/world.js';
import { worldQueries } from '../library/world_queries.js';
import { PERCEPTION } from '../perception/points.js';
import { originOf } from '../turn/origin.js';
import { MESSAGE } from '../turn/points.js';
import { blockLookedAt, entityLookedAt, GAZE_REACH, gazeOf, isLookedAt, wayLooked } from './gaze.js';
import { PLAYER_LOOK } from './points.js';

const TOLD_MS = 60_000;     // how long after their words
const LATE_MS = 10_000;     // the bot may only turn to a speaker once they have spoken: a look this late still belongs to the words
const SPEAKERS = 3;
const ROLES = new Set(['brain', 'task', 'conversation']);

/** Where players look, as a module of the agent (docs/framework.md). */
export const playerLooks = defineModule({
    name: 'player_looks',
    about: 'Tells the models where a player who speaks stands, which way they look, and at what',
    enabled: config => config.player_looks === true,
    settings: ['player_looks'],
    setup,
});

/** Sets it up on an agent by hand: a test, a live scene. */
export const installPlayerLooks = (agent, options) => runAlone(playerLooks, agent, options);

function setup(ctx) {
    const { agent, bot } = ctx;
    const now = ctx.options.now ?? (() => Date.now());
    const spoke = new Map(); // speaker -> { at, look, late }

    /** A player in plain view now, or null: one known by their name tag alone, or seen a moment ago, isn't. */
    function inView(username) {
        const entity = world.getPlayerEntity(bot, username);
        if (!entity || entity === bot.entity || entity.lastSeenAt !== undefined) return null;
        const perception = ctx.ask(PERCEPTION);
        return !perception || perception.seesEntity(entity) ? entity : null;
    }

    function lookOf(username) {
        const entity = bot.entity?.position ? inView(username) : null;
        const gaze = gazeOf(entity);
        if (!gaze) return null;
        const queries = worldQueries(bot);
        const block = blockLookedAt(gaze, (x, y, z) => queries.believedAt(bot, new Vec3(x, y, z)));
        const others = [bot.entity, ...world.getNearbyEntities(bot, GAZE_REACH * 2).filter(other => other.id !== bot.entity.id
            && other.lastSeenAt === undefined && isLookedAt(other, entity))];
        // Behind a block they can't see it. Behind a spot the bot doesn't know, it may still be what they look at.
        const met = entityLookedAt(gaze, others, block?.distance);
        const { x, y, z } = entity.position.floored();
        const at = met ? (met.entity.id === bot.entity.id ? 'you' : `${met.entity.username ?? met.entity.name} ${cell(met.entity.position.floored())}`)
            : block ? `${block.block.name} ${cell(block)}` : null;
        return `at ${cell({ x, y, z })}, looking ${wayLooked(gaze)}${at ? `, at ${at}` : ''}`;
    }

    ctx.provide(PLAYER_LOOK, lookOf);
    ctx.observe(MESSAGE, ({ args: [source] }) => {
        if (originOf(agent, source) !== 'player') return;
        spoke.delete(source); // the latest to speak goes last
        spoke.set(source, { at: now(), look: lookOf(source), late: false });
        if (spoke.size > SPEAKERS) spoke.delete(spoke.keys().next().value);
    });
    ctx.intercept(SITUATION, 'facts', (next, role) => {
        const lines = next(role);
        if (!ROLES.has(role)) return lines;
        const told = [];
        for (const [speaker, said] of spoke) {
            const ago = now() - said.at;
            if (ago > TOLD_MS) { spoke.delete(speaker); continue; }
            if (!said.look && ago <= LATE_MS) { said.look = lookOf(speaker); said.late = Boolean(said.look); }
            if (said.look) told.push(`${said.late ? 'Just after' : 'When'} ${speaker} last spoke to you, ${seconds(ago)} ago, they stood ${said.look}.`);
        }
        return [...lines, ...told];
    });
    return { lookOf };
}

const cell = ({ x, y, z }) => `(${x}, ${y}, ${z})`;
const seconds = ms => { const count = Math.max(1, Math.round(ms / 1000)); return `${count} second${count === 1 ? '' : 's'}`; };
