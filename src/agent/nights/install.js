// SPDX-License-Identifier: CC0-1.0
// Nights as a module of the agent: what gets the bot through one with nobody watching.
//
//   - Two commands (commands.js): `!shelter`, and `!goToBed` that also uses a bed the bot carries.
//   - The mode `nights`: at nightfall in the open the Brain is told once, and when it decides nothing, or the bot has
//     come back from a death at night with nothing, the bot sleeps or shelters by itself (dusk.js).
//   - A shelter (shelter.js) the bot is shut in is opened before it walks anywhere, whoever sends it.
//   - While it is shut in for the night, a request to a model says so, so that nobody sends it out for want of knowing.
//
// Everything it decides by it knows as a player does: what it has seen, what it carries, the time of day.
import { defineModule, runAlone } from '../framework/index.js';
import { SITUATION } from '../../models/points.js';
import { holdActions } from '../action_hold.js';
import { GOTO } from '../body/points.js';
import { COMMANDS } from '../commands/points.js';
import { RESPAWN_BED } from '../death_recovery/points.js';
import { isAlive } from '../library/alive.js';
import { foodCarried } from '../library/had.js';
import { DUSK, isNight, msToMorning, timeOfDay } from '../library/night.js';
import * as skills from '../library/skills.js';
import * as world from '../library/world.js';
import { execute } from '../modes.js';
import { PROTECTOR } from '../neighbor/points.js';
import { savedPlacesOf } from '../points.js';
import { MODES } from '../tick/points.js';
import { askerOf } from '../turn/asker.js';
import { isHostile } from '../../utils/mcdata.js';
import { bedNear, carriedBed, pickUp, sleepInCarried } from './bed.js';
import { closedRoom, closerCount, lampNear, underOpenSky } from './cells.js';
import { nightCommands } from './commands.js';
import { createDusk, duskNews } from './dusk.js';
import { SHUT_IN } from './points.js';
import { cellOf, createShelter } from './shelter.js';

export const MODE_NAME = 'nights';
const BED_NEAR = 32;        // how far the bot looks for a bed
const BED_FAR = 48;         // how far it walks to one it knows, at night
const LOOK_MS = 1000;       // how often the night is looked at
const SETTLED_MS = 1000;    // after a respawn, before anything is done about it
const CLOSING_MS = 7000;    // the longest a shelter being closed holds off the fight
const HURT = 10, DIRE = 7;  // health
const NEAR = 8, ABOUT = 16; // blocks to a hostile: close, and about

/** Nights, as a module of the agent (docs/framework.md). */
export const nights = defineModule({
    name: 'nights',
    about: 'Gets the bot through the night: a bed, a shelter, and a word to the Brain at dusk',
    enabled: config => config.nights === true,
    settings: ['nights'],
    setup,
});

/** Sets nights up on an agent by hand: a test, a live scene, a host of its own. */
export const installNights = (agent, options) => runAlone(nights, agent, options);

function setup(ctx) {
    const { agent, bot } = ctx;
    const say = text => skills.log(bot, text);
    const mark = cell => ctx.ask(PROTECTOR)?.temporary?.(cell);
    // What still cuts in on a shelter being closed: what kills in there too.
    const URGENT = new Set(['mode:lava_safety', 'mode:drowning_safety', 'mode:self_preservation', 'mode:creeper_safety']);
    const hold = () => {
        const whole = bot.health;
        const held = holdActions(agent, {
            // Hit in there, something has come in with it, and is fought.
            lets: label => URGENT.has(label) || label.startsWith('action:') || bot.health < whole,
            reason: 'the bot is closing its shelter', maxMs: CLOSING_MS,
        });
        return () => held.release();
    };
    const shelter = createShelter(bot, { mark, say, hold });
    const dusk = createDusk();
    ctx.provide(SHUT_IN, () => Boolean(shelter.now?.closed || shelter.holds));
    askerOf(agent); // who is being answered is kept from the first ask on

    // ---- The two things a bot can do about a night ----

    let standing = null; // the bed the bot put down, while it stands
    const bedOptions = { mark, say, left: bed => { standing = bed; } };

    async function sleep() {
        if (bedNear(bot, BED_NEAR) || !carriedBed(bot)) return await skills.goToBed(bot);
        if (!/overworld/.test(bot.game?.dimension ?? 'overworld')) { say('A bed blows up when you sleep here. Put it down in the overworld only.'); return false; }
        if (!isNight(bot) && !bot.thunderState) { say('It is not night yet: a bed takes you only at night, or in a thunderstorm.'); return false; }
        return await sleepInCarried(bot, cellOf(bot), bedOptions);
    }

    let opened = false; // the bot had to open its shelter again before morning

    async function takeShelter() {
        const time = timeOfDay(bot);
        if (time !== null && time < DUSK) { say('It is day: there is no night to shelter from yet.'); return false; }
        if (closedRoom(bot)) { say('You are in a closed room: it is as safe as a shelter. Stay in it until morning, or sleep if there is a bed.'); return true; }
        if (!await shelter.make()) return false;
        opened = !await shelter.stay();
        return !opened;
    }
    for (const { command, options } of nightCommands({ shelter: takeShelter, sleep })) ctx.register(COMMANDS, command, options);

    /** What the bot does by itself: a bed when one will take it, a shelter otherwise. Whether it got through. */
    async function getThrough() {
        const bed = ctx.ask(RESPAWN_BED)?.() ?? null;
        // A bed it carries is no longer where it woke up.
        const far = bed && !carriedBed(bot) && blocksTo(bed) <= BED_FAR && blocksTo(bed) > 3 ? bed : null;
        if ((far || carriedBed(bot) || bedNear(bot, BED_NEAR)) && isNight(bot) && !hostiles(NEAR).length) {
            try {
                if (far && !bedNear(bot, BED_NEAR)) await skills.goToPosition(bot, far.x, far.y, far.z, 2);
                if (await sleep()) return true;
            } catch (error) {
                if (bot.interrupt_code) throw error;
                say(`You could not sleep: ${error.message}.`);
            }
        }
        return await takeShelter();
    }

    // ---- How the bot stands ----

    const blocksTo = p => Math.hypot(p.x - bot.entity.position.x, p.y - bot.entity.position.y, p.z - bot.entity.position.z);
    const hostiles = within => world.getNearbyEntities(bot, within)
        .filter(entity => isHostile(entity) && isAlive(bot, entity) && entity.lastSeenAt === undefined)
        .map(entity => ({ name: entity.name, blocks: blocksTo(entity.position) })).sort((a, b) => a.blocks - b.blocks);
    const playerNear = () => world.getNearbyPlayers(bot, 24).some(player => player !== bot.entity && player.username !== bot.username);
    // The Brain, while it has work of its own to decide about: a bot with no job and no goal asks no model anything, and
    // neither does one a player stopped or one whose budget is spent.
    const brain = () => {
        const system = agent.agentSystem;
        if (!agent.prompter?.use_brain || !system?.wake || system.held || agent.prompter.usage?.available?.() === false) return null;
        return system.currentDirective || system.brain?.goals?.active().length ? system : null;
    };
    const plays = () => (bot.game?.gameMode ?? 'survival') === 'survival' && bot.game?.difficulty !== 'peaceful' && /overworld/.test(bot.game?.dimension ?? 'overworld');

    function view() {
        const time = timeOfDay(bot);
        if (time === null || time < DUSK || !plays()) return { time, plays: plays(), open: false };
        const about = hostiles(ABOUT);
        const working = !agent.isIdle?.();
        return {
            time, plays: true, asks: Boolean(brain()),
            open: underOpenSky(bot) && !skills.isSheltered(bot) && !bot.isSleeping,
            danger: (bot.health <= HURT && about.length > 0) || (about[0]?.blocks ?? Infinity) <= NEAR,
            dire: bot.health <= DIRE && about.length > 0,
            // Who asked can't always be told: the MindServer page's user is no player. Only the bot's own idea is not a job.
            forPlayer: working && askerOf(agent).behind().asked !== false,
            atSomething: working && Boolean(agent.actions?.currentActionLabel?.startsWith('mode:')),
            company: playerNear() || lampNear(bot),
        };
    }

    function facts() {
        const known = place => (Array.isArray(place) ? { x: place[0], y: place[1], z: place[2] } : null);
        const away = place => place && { x: place.x, y: place.y, z: place.z, blocks: blocksTo(place) };
        return {
            carriesBed: Boolean(carriedBed(bot)), bed: away(bedNear(bot, BED_NEAR)?.position ?? ctx.ask(RESPAWN_BED)?.()),
            home: away(known(savedPlacesOf(agent)?.recallPlace?.('home'))), blocks: closerCount(bot),
            food: foodCarried(bot),
            hostiles: hostiles(ABOUT), player: playerNear(), byItself: mode.on,
        };
    }

    // ---- The mode ----

    let lookedAt = 0;
    const mode = {
        name: MODE_NAME,
        description: 'At night in the open, sleep or shut yourself in when nobody has decided what to do. Interrupts actions, but not a job a player asked for unless it is dangerous.',
        interrupts: ['all'],
        on: true,
        active: false,
        update: () => {
            const now = Date.now();
            if (now - lookedAt < LOOK_MS || !bot.entity || !(bot.health > 0)) return;
            lookedAt = now;
            const morning = timeOfDay(bot) !== null && timeOfDay(bot) < DUSK;
            if (morning && agent.isIdle?.()) {
                // Left shut in, or with its bed still standing, by something that has ended since.
                if (shelter.holds) return void run(() => shelter.leave());
                if (standing && blocksTo(standing) <= ABOUT) return void run(() => pickUp(bot, standing, bedOptions));
            }
            // At something for the night already.
            if (/^action:(shelter|goToBed)$/.test(agent.actions?.currentActionLabel ?? '')) { dusk.decided(); return; }
            const due = dusk.due(view());
            if (due === 'tell') brain()?.wake('system', duskNews(facts()), { kind: 'dusk' });
            if (due === 'act') {
                let safe = false, ended = false;
                opened = false;
                void run(async () => { safe = await getThrough(); ended = true; })
                    .finally(() => dusk.tried({ safe, cutShort: !ended || opened }));
            }
        },
    };
    const run = work => execute(mode, agent, work).catch(error => console.warn(`[nights] ${error.stack ?? error}`));
    // After the fights and the runs: those come first.
    ctx.register(MODES, mode, { after: 'aggression' });

    // Whoever decides has decided: a job given, or a wait chosen.
    ctx.at('firstSpawn', life => {
        const events = agent.agentSystem?.events;
        if (!events) return;
        life.listen(events, 'brain_tool', () => dusk.decided());
        life.listen(events, 'directive', () => dusk.decided());
    });

    // Back from a death at night with nothing: that bot shelters first and asks later, each time it happens.
    let died = false;
    ctx.listen(bot, 'death', () => { died = true; standing = null; shelter.forget(); });
    ctx.at('spawn', life => {
        if (!died) return;
        died = false;
        life.after(SETTLED_MS, () => { if (isNight(bot) && !bot.inventory.items().length) dusk.cameBackBare(); });
    });

    // ---- Shut in ----

    // A walk begins with the way out opened. A walk set going without `goto` (following a player) opens it as it starts.
    ctx.intercept(GOTO, 'leave', async (next, ...args) => {
        if (shelter.holds) await shelter.open();
        return next(...args);
    });
    ctx.listen(bot, 'goal_updated', goal => {
        if (goal && shelter.holds) shelter.open().catch(error => console.warn('[nights] The shelter would not open:', error.message));
    });

    ctx.intercept(SITUATION, 'facts', (next, role) => {
        const lines = next(role);
        if (!bot.entity || !isNight(bot) || !(shelter.holds || shelter.now?.closed || mode.active)) return lines;
        const minutes = Math.max(1, Math.round(msToMorning(bot) / 60000));
        const how = shelter.now?.closed ? 'You are shut in a shelter for the night, and safe there.' : 'You are making yourself safe for the night.';
        return [...lines, `${how} It is morning in about ${minutes} min. Any job that needs a walk opens it: give one before morning only if it can't wait.`];
    });
    return { shelter, dusk, mode, getThrough, view, facts };
}
