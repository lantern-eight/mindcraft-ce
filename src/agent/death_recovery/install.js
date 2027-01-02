// SPDX-License-Identifier: CC0-1.0
// Death recovery as a module of the agent: what each death took and where, and what to do about it.
//
// It keeps what the bot itself saw: its bag as it was just before a death, where it stood, what the server said killed
// it, and the bed it last slept in. Once the bot is back, whoever decides what comes next is told what happened (the
// AFTER_DEATH slot, src/agent/agents/points.js), and this answers with what was lost, what fetching it takes and what
// speaks against it (decide.js). Until it is there, or the things are gone, each request to a model says how far they
// are and how long they lie there (trip.js). It starts nothing itself: the words are for the Brain.
import path from 'node:path';
import { defineModule, runAlone } from '../framework/index.js';
import { ownDeath } from '../agents/deaths.js';
import { AFTER_DEATH } from '../agents/points.js';
import { shownHealth } from '../library/health.js';
import { SITUATION } from '../../models/points.js';
import { isNight, msToMorning } from '../library/night.js';
import * as world from '../library/world.js';
import { readJsonFile, scopeDir, writeJsonFile } from '../scope/files.js';
import { scopeOf } from '../scope/scope.js';
import { advice, decide, inWords, lostItems, REPEAT_MS, worthTheWay } from './decide.js';
import { mobIn } from './killer.js';
import { LOST_THINGS, RECENT_DEATHS, RESPAWN_BED } from './points.js';
import { TripBack } from './trip.js';

/** Death recovery, as a module of the agent (docs/framework.md). */
export const deathRecovery = defineModule({
    name: 'death_recovery',
    about: 'What a death took, and what fetching it takes',
    enabled: config => config.death_recovery === true,
    settings: ['death_recovery'],
    shares: ['decide.js'], // what a death took, worked out the same way for the run log
    setup,
});

/** Sets death recovery up on an agent by hand: a test, a live scene, a host of its own. */
export const installDeathRecovery = (agent, options) => runAlone(deathRecovery, agent, options);

const BAG_MS = 250;     // how often the bag is looked at while the bot lives
const KEPT = 12;        // deaths remembered
const NEAR_BED = 6;     // blocks from its bed a player comes back at, at most
const BED_REACH = 6;    // blocks from which a bed is slept in or clicked
const MESSAGE_MS = 3000; // the server says what killed the bot this soon before or after it dies
const LANDED_MS = 1000; // how long after a respawn the bot is where the server put it
const FILE = 'respawn_bed.json';
const isBed = thing => Boolean(thing?.name) && (thing.name === 'bed' || thing.name.endsWith('_bed'));
const ROLES = new Set(['brain', 'task', 'conversation']); // who decides what the bot does, and who does it
const WEAPON = /(sword|_axe|trident|mace|spear|bow)$/;
// What the server says as it takes a bed for the player's respawn point, by key, on either edition.
const BED_SET = new Set(['block.minecraft.set_spawn', 'tile.bed.respawnSet']);

function setup(ctx) {
    const { bot, agent, options } = ctx;
    const now = options.now ?? Date.now;
    const dimension = () => String(bot.game?.dimension ?? 'overworld').replace('minecraft:', '');
    const baseDir = options.dir ?? `./bots/${agent.name}/death_recovery`;

    // Everything the bot carries, by name: the bag, what it wears and its other hand.
    const carried = () => {
        const items = {};
        for (const item of bot.inventory?.slots?.slice(5) ?? []) if (item) items[item.name] = (items[item.name] ?? 0) + item.count;
        return items;
    };
    const total = items => Object.values(items).reduce((sum, n) => sum + n, 0);

    const deaths = [];      // newest last
    let dying = null;       // the death whose bot is not back yet
    let open = [];          // the deaths nobody has been told of yet
    let back = null;        // the way back to its things, when nothing speaks against it (trip.js), until that is over
    let diedGoingBack = false;
    let said = null;        // the last death message: { mob, at }
    let missed = null;      // the bed a respawn missed, until it is told
    let bed = null;         // the bed of this world and dimension

    // The bag as it was at the last two looks. A server can empty the bag a moment before it says the bot is dead, so
    // the fuller of the two is what the bot died with.
    let bags = [];
    const alive = () => bot.isAlive !== false && bot.health > 0;
    ctx.every(BAG_MS, () => { if (alive() && !dying) bags = [carried(), ...bags].slice(0, 2); });

    // What a death took is known once its bot has a bag again, or dies once more.
    const settle = () => { for (const death of open) if (!death.lost) death.lost = lostItems(death.bag, carried()); };

    ctx.listen(bot, 'death', () => {
        const p = bot.entity?.position;
        if (!p) return;
        settle();
        const bag = [carried(), ...bags].reduce((best, items) => (total(items) > total(best) ? items : best), {});
        bags = [];
        dying = { at: now(), spot: { x: p.x, y: p.y, z: p.z }, dimension: dimension(), mob: said && now() - said.at < MESSAGE_MS ? said.mob : null, bag, lost: null };
        if (back?.diesOnTheWay(p, dying.dimension, now())) diedGoingBack = true;
        back = null;
        deaths.push(dying);
        if (deaths.length > KEPT) deaths.shift();
        open.push(dying);
    });

    const isMob = name => {
        const entity = bot.registry?.entitiesByName?.[name];
        return Boolean(entity) && !['player', 'projectile', 'other'].includes(entity.type);
    };
    ctx.listen(bot, 'messagestr', (message, _position, json) => {
        const key = json?.translate ?? json?.json?.translate ?? '';
        if (BED_SET.has(key)) { rememberBed(); return; }
        // What killed the bot can be told before its health runs out here, or after.
        if (ownDeath({ name: bot.username ?? agent.name, bot }, message, { translate: key })) {
            said = { mob: mobIn(message, isMob), at: now() };
            const last = deaths.at(-1);
            if (last && said.at - last.at < MESSAGE_MS) last.mob ??= said.mob;
        }
    });
    ctx.provide(RECENT_DEATHS, () => deaths.map(({ at, spot, dimension, mob }) => ({ at, spot, dimension, mob })));

    // ---- The bed ----

    const file = () => path.join(scopeDir(baseDir, scopeOf(bot, ctx.config)), FILE);
    const keep = next => {
        bed = next;
        try { writeJsonFile(file(), () => ({ bed })); } catch (error) { console.warn('[death recovery] The bed could not be saved:', error.message); }
    };
    function rememberBed() {
        const found = world.getNearestBlocksWhere(bot, isBed, BED_REACH, 1)[0]?.position ?? (bot.isSleeping ? bot.entity?.position : null);
        if (found) keep({ x: Math.floor(found.x), y: Math.floor(found.y), z: Math.floor(found.z) });
    }
    ctx.listen(bot, 'sleep', rememberBed);
    ctx.at('scope', () => {
        const saved = readJsonFile(file(), { warn: console.warn, check: data => (data && 'bed' in data ? null : 'no bed in it') });
        bed = saved?.bed ?? null;
    });
    ctx.provide(RESPAWN_BED, () => bed);

    // ---- Back from a death ----

    ctx.at('spawn', life => {
        if (!dying) return;
        dying = null;
        life.after(LANDED_MS, () => {
            const p = bot.entity?.position;
            if (!bed || !p) return;
            if (Math.hypot(p.x - bed.x - 0.5, p.y - bed.y, p.z - bed.z - 0.5) <= NEAR_BED) return;
            missed = { bed, at: { x: p.x, y: p.y, z: p.z } };
            keep(null);
        });
    });
    // ---- On the way back to its things ----

    ctx.every(1000, () => {
        if (!back || !bot.entity?.position) return;
        back.look(bot.entity.position, dimension(), now());
        if (back.over(now())) back = null;
    });
    ctx.provide(LOST_THINGS, () => back && now() < back.until ? { spot: back.spot, going: back.going(now()) } : null);
    ctx.intercept(SITUATION, 'facts', (next, role) => {
        const lines = next(role);
        const line = ROLES.has(role) && bot.entity?.position && back?.line(bot.entity.position, dimension(), now());
        return line ? [...lines, line] : lines;
    });

    /** How the bot stands, for whoever decides. */
    function standing(night) {
        const items = carried();
        return [
            total(items) ? `You have ${total(items)} ${total(items) === 1 ? 'thing' : 'things'} on you.` : 'You have nothing on you.',
            `Health ${shownHealth(bot.health)}, food ${Math.round(bot.food)}.`,
            night ? `It is night for ${inWords(msToMorning(bot))} more.` : 'It is day.',
        ].join(' ');
    }

    ctx.provide(AFTER_DEATH, () => {
        settle();
        const told = open;
        open = [];
        if (!told.length || !bot.entity?.position) return null;
        // Of a run of deaths, the one that took the most is the one worth going back for.
        const death = told.reduce((best, next) => (total(next.lost) > total(best.lost) ? next : best));
        const night = isNight(bot);
        const here = bot.entity.position;
        const answer = decide({
            death, others: deaths.filter(other => now() - other.at <= REPEAT_MS), diedGoingBack, now: now(), night, here, dimension: dimension(),
            emptyHanded: !Object.keys(carried()).some(name => WEAPON.test(name)),
        });
        back = answer.go && worthTheWay(death.lost)
            ? new TripBack({ spot: death.spot, dimension: death.dimension, until: now() + answer.leftMs, bed: Object.keys(death.lost).some(name => isBed({ name })), here, now: now() })
            : null;
        diedGoingBack = false;
        const text = advice(death, answer, { missedBed: missed, now: standing(night) });
        missed = null;
        return text;
    });
    return { deaths, bed: () => bed };
}
