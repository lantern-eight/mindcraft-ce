// SPDX-License-Identifier: CC0-1.0
// Nights as a module of the agent: what gets the bot through one with nobody watching.
//
//   - Commands (commands.js): `!shelter`, `!goToBed` that also uses a bed the bot carries, and `!stay` that at night
//     closes the pocket the bot stands in first.
//   - The mode `nights`: at nightfall in the open the Brain is told once, and when it decides nothing, or the bot has
//     come back from a death at night with nothing, the bot sleeps or shelters by itself (dusk.js).
//   - With `sleep_by_itself` a bot that has a bed is in it as the night falls, whoever decides for it otherwise
//     (bedtime.js): the night is over in seconds then. The mode sees to that as well.
//   - In the morning the Brain is told that the night is over, when nothing else would (morning.js).
//   - A shelter (shelter.js) the bot is shut in is opened before it walks anywhere, whoever sends it.
//   - By day a bot that decides for itself reads that it has no bed, and what is missing for one, until it has one
//     (bed_need.js). In the afternoon it is told once, in the middle of a job of its own too. A helper reads that it has none
//     where others play, since a night is skipped only with everybody in bed.
//   - When a night isn't skipped, it says who is not in bed, as far as it can know. What its nights showed of the others is kept
//     per world, in a small file (company.js).
//   - While it is shut in for the night, a request to a model says so, so that nobody sends it out for want of knowing.
//
// Everything it decides by it knows as a player does: what it has seen, what it carries, the time of day.
import path from 'node:path';
import { defineModule, runAlone } from '../framework/index.js';
import { SITUATION } from '../../models/points.js';
import { assertActionOwner } from '../action_context.js';
import { spokenToWhile } from '../agents/hearing.js';
import { holdActions, holdKind } from '../action_hold.js';
import { WAKES } from '../agents/points.js';
import { GOTO } from '../body/points.js';
import { isCompanion, isHelper } from '../character/mode.js';
import { COMMANDS } from '../commands/points.js';
import { LOST_THINGS } from '../death_recovery/points.js';
import { editionOf } from '../edition/index.js';
import { homeOf } from '../home.js';
import { isAlive } from '../library/alive.js';
import { foodCarried, rawChickenCarried } from '../library/had.js';
import { CLEAR_MORNING, DUSK, EVENING, NIGHT_ENDS, NIGHT_NEARS, isNight, msToMorning, timeOfDay } from '../library/night.js';
import { whereFrom } from '../library/where.js';
import { lookWhileWaiting, youRemember } from '../library/search_look.js';
import * as skills from '../library/skills.js';
import * as world from '../library/world.js';
import { execute } from '../modes.js';
import { PROTECTOR } from '../neighbor/points.js';
import { BED_CHOICE } from '../library/points.js';
import { WORLD_MEMORY } from '../memory/points.js';
import { HEARING } from '../perception/points.js';
import { readJsonFile, scopeDir, writeJsonFile } from '../scope/files.js';
import { scopeOf } from '../scope/scope.js';
import { MODES } from '../tick/points.js';
import { askerOf } from '../turn/asker.js';
import { isPerson, originOf } from '../turn/origin.js';
import { isHostile } from '../../utils/mcdata.js';
import { HELPER_NEED, LATE, WOOL, bedNeed, mostWool } from './bed_need.js';
import { bedNear, carriedBed, goToSpot, halvesOf, isBed, isTaken, lastWord, lieIn, pickUp, sleepInCarried, takeAlong } from './bed.js';
import { BED_NEAR, VIEW, createBeds } from './beds.js';
import { createBedtime } from './bedtime.js';
import { closedRoom, closerCount, gapsOf, inTheOpen, lampNear, openWays, underOpenSky } from './cells.js';
import { nightCommands } from './commands.js';
import { createCompany } from './company.js';
import { createDusk, duskNews } from './dusk.js';
import { kindAt, known, lookInto } from './hands.js';
import { createMeals } from './meal.js';
import { createMorning } from './morning.js';
import { createOutside } from './outside.js';
import { stoodUp, watchLying } from './lying.js';
import { ASKER_RESTS, HAS_BED, SAFE_PLACE, SHUT_AGAIN, SHUT_IN } from './points.js';
import { cellOf, createShelter } from './shelter.js';

export const MODE_NAME = 'nights';
const BED_FAR = 48;         // blocks: how far it walks to a bed it knows by itself, at night
const BED_WALK = 100;       // and when it is told to go to bed
const BED_KNOWN = 400;      // how far off its own bed is one it has for the night: farther, and the night is over before it is there
const LOOK_MS = 1000;       // how often the night is looked at
const BED_LOOK_MS = 5000;   // and for a bed to go to by itself
const MORNING_LOOK_MS = 5000;
const TO_BED_MS = 5 * 60_000; // the longest what others start waits while it goes to bed by itself and lies there
const HEAR_MS = 250;        // and how often it is looked whether somebody speaks to it meanwhile
const SHEEP_FAR = 200;     // how far off a sheep it remembers is worth telling of
const SETTLED_MS = 1000;    // after a respawn, before anything is done about it
const CLOSING_MS = 7000;    // the longest a shelter being closed holds off the fight
const LOOKING_MS = 15_000;  // and one being opened for a look out, with the time it takes to dig through a stone by hand
const LONG_STAY_S = 30;    // a stay shorter than this is a wait for something, and no place to spend the night
const KEPT_IN_MS = 60_000;  // how long lesser reflexes are kept from leaving a safe place, each time it is said
const FOR_THE_NIGHT = /^action:(shelter|goToBed)$/;
const READ_BY = new Set(['brain', 'task', 'conversation']); // who decides what the bot does, and who does it
const HURT = 10, DIRE = 7;  // health
const NEAR = 8, ABOUT = 16; // blocks to a hostile: close, and about

/** Nights, as a module of the agent (docs/framework.md). */
export const nights = defineModule({
    name: 'nights',
    about: 'Gets the bot through the night: a bed, a shelter, and a word to the Brain at dusk',
    enabled: config => config.nights === true,
    settings: ['nights', 'sleep_by_itself', 'agent_mode'],
    follows: ['fair_play'],
    setup,
});

/** Sets nights up on an agent by hand: a test, a live scene, a host of its own. */
export const installNights = (agent, options) => runAlone(nights, agent, options);

function setup(ctx) {
    const { agent, bot } = ctx;
    const say = text => { skills.log(bot, text); return text; };
    const mark = cell => ctx.ask(PROTECTOR)?.temporary?.(cell);
    // What still cuts in on a shelter being closed: what kills in there too.
    const URGENT = new Set(['mode:lava_safety', 'mode:drowning_safety', 'mode:self_preservation', 'mode:creeper_safety']);
    // And while it looks out of one. From a lit creeper, as from any mob, the hole shut again is the best cover there is.
    const INSIDE = new Set(['mode:lava_safety', 'mode:drowning_safety']);
    const hold = ({ looking = false } = {}) => {
        const whole = bot.health;
        const held = holdActions(agent, {
            // Hit in there, something has come in with it, and is fought.
            lets: label => (looking ? INSIDE : URGENT).has(label) || label.startsWith('action:') || bot.health < whole,
            reason: `the bot is ${looking ? 'looking out of' : 'closing'} its shelter`, maxMs: looking ? LOOKING_MS : CLOSING_MS,
        });
        return () => held.release();
    };
    // By what the game says it is: a cow lowing, a villager or a door outside is nothing to hide from.
    const outside = createOutside({ hostile: name => isHostile({ name, type: bot.registry?.entitiesByName?.[name]?.type }) });
    const shelter = createShelter(bot, { mark, say, hold, outside });
    const dusk = createDusk(), bedtime = createBedtime();
    ctx.provide(SHUT_IN, () => Boolean(shelter.now?.closed || shelter.holds));
    ctx.provide(SHUT_AGAIN, () => shelter.shutAgain());
    askerOf(agent); // who is being answered is kept from the first ask on

    // ---- The two things a bot can do about a night ----

    let standing = null; // the bed the bot put down, while it stands
    let sleptIn = null;  // the bed it last lay down in
    let notSkipped = false; // it lay in a bed tonight, and the night went on
    ctx.listen(bot, 'sleep', () => { sleptIn = bedNear(bot, 3); });

    const others = () => Object.keys(bot.players ?? {}).filter(name => name !== bot.username);
    const companyFile = () => path.join(scopeDir(ctx.options.dir ?? `./bots/${agent.name}/nights`, scopeOf(bot, ctx.config)), 'company.json');
    const company = createCompany({ names: others, lies: () => bot.isSleeping === true, learned(known) {
        try { writeJsonFile(companyFile(), () => known); } catch (error) { console.warn('[nights] What the night showed could not be saved:', error.message); }
    } });
    ctx.at('scope', () => company.recall(readJsonFile(companyFile())));
    ctx.listen(bot, 'time', () => company.clock(bot));
    ctx.own(editionOf(bot.registry).onSleepers(bot, company.counted));
    const beds = createBeds(ctx);
    ctx.provide(BED_CHOICE, beds.inOrder);
    for (const [event, asleep] of [['entitySleep', true], ['entityWake', false]]) {
        ctx.listen(bot, event, entity => {
            if (!world.getNearbyPlayers(bot, VIEW).includes(entity)) return;
            company.seen(entity.username, asleep);
            if (asleep) beds.seenIn(entity);
        });
    }
    ctx.provide(HAS_BED, () => Boolean(carriedBed(bot)) || beds.own()?.blocks <= BED_KNOWN);
    const bedOptions = { mark, say, left: bed => { standing = bed; } };

    /** How long until the evening, when a night can be seen to: never so short that asking again then is too soon. */
    const untilEvening = () => {
        const seconds = Math.ceil((EVENING - timeOfDay(bot)) / 20);
        return seconds < 90 ? `${Math.max(5, Math.ceil(seconds / 5) * 5)} seconds` : `${Math.ceil(seconds / 60)} minutes`;
    };
    /** Whether a bed takes the bot by now: at night, and in a thunderstorm, which is thunder with rain. */
    const bedTakesIt = () => timeOfDay(bot) === null || isNight(bot) || Boolean(bot.isRaining && bot.thunderState > 0);
    /** What makes now no time to go to bed, such as how long it is until then. Null when it is one. */
    function notNow() {
        if (!/overworld/.test(bot.game?.dimension ?? 'overworld')) return 'A bed blows up when you sleep here. Put it down in the overworld only.';
        const time = timeOfDay(bot);
        if (bedTakesIt() || (time >= EVENING && time < NIGHT_ENDS)) return null;
        return `A bed takes you only at night, or in a thunderstorm. ${time < EVENING ? `In ${untilEvening()} it is evening, and you can wait by a bed for the night.` : 'It is morning.'}`;
    }
    /** Waits by the bed, or by the place for it, for the last minutes of the day, and eats there when it is hurt. False when it is stopped. */
    async function untilItTakesIt() {
        const meals = createMeals(bot, say);
        bot.modes?.pause?.('unstuck');
        for (;;) {
            const ate = !hostiles(ABOUT).length && await meals.have();
            assertActionOwner(bot);
            if (bot.interrupt_code) return false;
            if (ate) continue;
            if (bedTakesIt()) return true;
            lookWhileWaiting(bot);
            await new Promise(resolve => setTimeout(resolve, 500));
        }
    }

    const placeOf = ({ x, y, z }) => `${Math.floor(x)}, ${Math.floor(y)}, ${Math.floor(z)}`;
    /** Goes to a bed that stands, and says whose it is. Its cells, or null when it can't be reached, is no longer there or has somebody in it. */
    async function goTo(bed) {
        if (blocksTo(bed) > BED_NEAR || !isBed(known(bot, bed)) || (!bedTakesIt() && blocksTo(bed) > 3)) {
            const arrived = await skills.goToPosition(bot, bed.x, bed.y, bed.z, 2);
            assertActionOwner(bot);
            if (!arrived || bot.interrupt_code) return null;
        }
        const block = known(bot, bed), cells = isBed(block) ? halvesOf(block) : null;
        if (!cells || isTaken(bot, cells)) { say(cells ? `Somebody lies in the bed at ${placeOf(bed)}.` : `The bed at ${placeOf(bed)} is gone.`); return null; }
        if (beds.whoseOf(bed)) say(beds.words(bed));
        return cells;
    }

    /**
     * @param {object} [how]
     * @param {number} [how.reach] - how far it walks to a bed of its own
     * @param {boolean} [how.unasked] - it does so by itself, and then not in a bed that it knows for a player's
     * @returns {Promise<import('./bed.js').Night>} with no `why` for a sleep that was stopped
     */
    async function sleep({ reach = BED_WALK, unasked = false } = {}) {
        const not = notNow();
        if (not) return { slept: false, why: say(not) };
        const choices = beds.choices(reach, { unasked });
        if (!choices.length) {
            return { slept: false, why: say(`Could not find a bed to sleep in: you know of none ${bedNear(bot, BED_NEAR) ? 'that is free ' : ''}within ${BED_NEAR} blocks, and carry none.${youRemember(bot, { thing: 'bed' }, { range: BED_NEAR, first: beds.isOwn, note: beds.ownerOf })}`) };
        }
        let why = null; // what the bed it wanted most said, or what goes for all of them
        for (const bed of choices) {
            const night = await sleepIn(bed);
            if (night.slept) return night;
            if (bot.interrupt_code) return { slept: false };
            why = night.over ? night.why : why ?? night.why;
            if (night.over) break;
        }
        return { slept: false, why };
    }

    /** Goes to one of its choices, waits there for the night where it has to, and lies in it until morning. @returns {Promise<import('./bed.js').Night>} */
    async function sleepIn(bed) {
        // The bed first, and the place for one it carries: without them there is nothing to wait for.
        const isCarried = bed.kind === 'bag', place = await (isCarried ? goToSpot(bot, cellOf(bot), say) : goTo(bed));
        if (!place) return { slept: false, why: lastWord(bot) };
        if (!await untilItTakesIt()) return { slept: false };
        let up = null; // who was up when the bot had lain there for a while, and when it would be morning
        const night = watchLying(bot, { exposed: liesExposed, goesOn: () => { if (onItsWay) { onItsWay.long = true; onItsWay.held.release(); } if (isNight(bot)) up = { who: company.whoIsUp(), morning: Date.now() + msToMorning(bot) }; } });
        let came;
        sleptIn = null;
        try { came = await (isCarried ? sleepInCarried(bot, place, bedOptions) : lieIn(bot, place, say)); }
        finally { night.over(); }
        if (!came.slept) return came;
        if (up && (night.gotUp || Date.now() > up.morning - 30_000)) {
            notSkipped = true;
            company.notSkipped();
            say(`The night was not skipped: that takes everybody in the world lying in a bed. ${up.who}`);
        }
        if (night.gotUp) {
            say('You lay out in the open, so you got up again to shut yourself in until morning.');
            await stoodUp(() => ['solid', 'other'].includes(kindAt(bot, cellOf(bot))));
            assertActionOwner(bot);
            if (!await takeShelter()) return { slept: false, why: lastWord(bot), over: true };
        }
        if (!isCarried) await takeAlong(bot, sleptIn, { ...bedOptions, protector: ctx.ask(PROTECTOR) });
        return { slept: true };
    }

    /** Whether mobs can come at the bot where it lies. Beside a player who told it to sleep, it lies there as it was told. */
    const liesExposed = () => isNight(bot) && plays() && !closedRoom(bot) && inTheOpen(bot) && !(askerOf(agent).behind().asked === true && playerNear());

    let opened = false; // the bot had to open its shelter again before morning

    async function takeShelter() {
        const time = timeOfDay(bot);
        const byDay = time !== null && time < EVENING;
        if (byDay && bot.health > HURT && !hostiles(ABOUT).length && !outside.near()) {
            say(`It is day, no hostile mob is near and you are not badly hurt. Shelter for the night from the evening on, in ${untilEvening()}, or by day when a mob is close or your health is ${HURT} or less.`);
            return false;
        }
        if (closedRoom(bot)) { say('You are in a closed room: it is as safe as a shelter. Stay in it until morning, or sleep if there is a bed.'); return true; }
        if (!await shelter.make()) return false;
        opened = !await shelter.stay({ hiding: byDay, called: isCalled });
        return !opened;
    }

    let offered = false; // tonight a bed was named in place of the shelter asked for
    /**
     * A shelter somebody asks for. In it the bot waits until morning, and only then the answer comes: so with a bed to be
     * had, that is said first, and the shelter is for when it is asked for again. Not where waiting to ask costs something,
     * nor to a player, whose word it is.
     */
    async function shelterAsked() {
        const time = timeOfDay(bot), evening = time !== null && time >= EVENING && time < NIGHT_ENDS;
        const free = evening && !offered && !notSkipped && plays() && bot.health > HURT && !hostiles(ABOUT).length && askerOf(agent).behind().asked !== true;
        const bed = free ? bedTonight(BED_FAR) : null;
        if (!bed) return await takeShelter();
        offered = true;
        say(`${bed} With goToBed you wait by it until dark and sleep until morning, and in a shelter you wait the whole night. You are not shut in yet: use shelter again for that.`);
        return false;
    }

    /**
     * Whether the bot stands in the open, after a look out of each side of a pocket it stands in: over it for the sky, then
     * at the ground there, which a block is to stand on. Neither is on a screen that looks straight ahead.
     */
    async function seenOpen() {
        let open = inTheOpen(bot);
        for (const cell of gapsOf(bot) ?? []) {
            if (cell.y !== cellOf(bot).y) continue;
            await lookInto(bot, cell, { y: 2.4 });
            open ||= inTheOpen(bot);
            await lookInto(bot, cell, { y: 0 });
            open ||= inTheOpen(bot);
        }
        return open;
    }

    /**
     * A stay at night in a spot that is open: a pocket the bot stands in is closed first, and of anything else it is said
     * which ways it is open. Where a player sent it to stay out in the open, or is with it, it stays as it was told.
     */
    async function closeFirst(seconds) {
        const time = timeOfDay(bot);
        if ((seconds >= 0 && seconds < LONG_STAY_S) || time === null || time < DUSK || time >= NIGHT_ENDS || !plays()) return;
        if (bot.isSleeping || skills.isSheltered(bot) || !await seenOpen()) return;
        const gaps = gapsOf(bot), have = closerCount(bot), outside = underOpenSky(bot) && !gaps;
        if (askerOf(agent).behind().asked === true && (outside || playerNear())) return;
        if (gaps && have >= gaps.length && await shelter.make({ here: true })) return;
        const few = gaps && have < gaps.length ? ` Closing it takes ${gaps.length} ${gaps.length === 1 ? 'block' : 'blocks'}, and you have ${have}.` : '';
        say(`${outside ? 'You are out in the open' : `This spot is open (${openWays(bot).join(', ') || 'a few steps away'})`}, and it is night: mobs can get at you here.${few} To be safe until morning, use shelter instead of stay.`);
    }
    async function stay(_bot, seconds = 30, strict = false) {
        await closeFirst(seconds);
        if (bot.interrupt_code) return false;
        return await skills.stay(bot, seconds, strict);
    }

    for (const { command, options } of nightCommands({ shelter: shelterAsked, sleep: async () => (await sleep()).slept, stay })) ctx.register(COMMANDS, command, options);

    /** Whether a bed is the way through this night: one takes the bot, and with others in the world it does some good. */
    const hasBedNow = () => isNight(bot) && !isStopped() && !hostiles(NEAR).length && company.counts() && beds.choices(BED_FAR).length > 0;
    /** What the bot does by itself: a bed when one will take it, a shelter otherwise. Whether it got through. */
    async function getThrough() {
        if (hasBedNow()) {
            try { if ((await sleep({ reach: BED_FAR })).slept) return true; }
            catch (error) {
                if (bot.interrupt_code) throw error;
                say(`You could not sleep: ${error.message}.`);
            }
        }
        return await takeShelter();
    }

    // ---- To bed by itself, as the night falls ----

    const goesByItself = () => ctx.config.sleep_by_itself === true && mode.on;
    let bedSeen = { at: -Infinity, bed: null };
    /** The bed it would go to by itself, looked for every few seconds. */
    function bedByItself() {
        if (Date.now() - bedSeen.at > BED_LOOK_MS) bedSeen = { at: Date.now(), bed: beds.choices(BED_FAR, { unasked: true })[0] ?? null };
        return bedSeen.bed;
    }
    /** Whether somebody else has gone to bed and the bot can lie down for that, out of its shelter too. */
    const isCalled = () => goesByItself() && company.calls() && !bedtime.isSpent && !forPlayer() && Boolean(bedByItself());
    const atWork = () => !agent.isIdle?.();
    const atSomething = () => atWork() && Boolean(agent.actions?.currentActionLabel?.startsWith('mode:'));
    // Who asked can't always be told: the MindServer page's user is no player. Only the bot's own idea is not a job, nor what a mode is at.
    // Whoever asked and has gone to rest for the night themselves misses nothing until the morning.
    const isAsked = () => { const { asked, by } = askerOf(agent).behind(); return asked !== false && !ctx.ask(ASKER_RESTS)(by); };
    const forPlayer = () => atWork() && !atSomething() && isAsked();
    /** Whether it goes to bed by itself now, or will in a while: 'go', 'soon' or null. */
    function toBed() {
        const time = timeOfDay(bot);
        if (!goesByItself() || isStopped() || time === null || time < EVENING || time >= NIGHT_ENDS || !plays() || bot.isSleeping) return null;
        const [mob] = hostiles(inTheOpen(bot) ? ABOUT : NEAR);
        const due = bedtime.due({ time, bed: bedByItself(), counts: company.counts(), called: company.calls(), forPlayer: forPlayer(), busy: atSomething(),
            near: Boolean(mob || (shelter.holds && outside.near())), shutIn: Boolean(shelter.now || shelter.holds) });
        if (mob && bedtime.isHeldUp) whyAwake ??= `You could not go to sleep with a ${mob.name.replaceAll('_', ' ')} ${Math.round(mob.blocks)} blocks away.`;
        return due;
    }
    let whyAwake = null; // why it is not in the bed it has, tonight
    let stopped = false; // a player stopped it on its way to bed, or in it
    /** Whether that stop still stands. It is over when somebody asks for something, and with the night. */
    const isStopped = () => stopped && agent.agentSystem?.held === true;
    let onItsWay = null; // to bed by itself, or in it: the hold on what is started meanwhile, whether it lies there `long`, whether a player spoke to it
    /**
     * Goes to bed by itself. What a model starts meanwhile waits until it is up again, or has lain there for so long that the night
     * must be going on for others. What a player asks for doesn't wait.
     */
    async function goToBed() {
        const held = holdActions(agent, { lets: label => label.startsWith('mode:') || FOR_THE_NIGHT.test(label) || Boolean(onItsWay?.isSpokenTo) || isAsked(),
            reason: 'the bot is on its way to bed by itself, or in it', maxMs: TO_BED_MS, kind: 'to bed', lasts: true });
        const way = onItsWay = { held, long: false, isSpokenTo: false };
        let night = null; // none when it was cut short
        await run(async () => { const came = await sleep({ reach: BED_FAR, unasked: true }); if (!bot.interrupt_code) night = came; },
            'the night falls, and you go to bed by yourself. What you start waits until you are up again');
        // A call that waited is not to cut in on what the bot was called away for.
        if (!night && !way.long) held.turnDown('something else came first');
        held.release();
        onItsWay = null;
        stopped = !night && Boolean(agent.agentSystem?.held);
        const layLong = !night && way.long;
        if (layLong) company.notSkipped();
        bedtime.tried({ cutShort: !night && !layLong });
        whyAwake = night && !night.slept ? night.why ?? 'You could not get to your bed.' : null;
        if (night) dusk.tried({ safe: night.slept });
    }
    /** Whether it goes to take down the bed it has left standing: in the morning, and from close by once it goes to bed no more tonight. */
    const fetchesBed = morning => Boolean(standing) && (morning || bedtime.isOver) && blocksTo(standing) <= (morning ? BED_FAR : ABOUT) && !shelter.holds && !hostiles(ABOUT).length;
    /** The bed the bot has for tonight within `reach`, in words, and that it goes there by itself where it does. */
    function bedTonight(reach) {
        const bed = goesByItself() && (!bedtime.isOver || isCalled()) && !forPlayer() ? bedByItself() : null;
        if (whyAwake || !bed) return [beds.tonight(reach), whyAwake].filter(Boolean).join(' ') || null;
        return `${beds.words(bed)} ${company.counts() ? `You lie down in it by yourself ${isNight(bot) ? 'as soon as you can' : 'as the night falls'}.`
            : 'The last time you lay down with others in the world the night was not skipped, so you lie down by yourself once one of them does. goToBed is for going first.'}`;
    }

    // ---- With no model to decide ----

    let stays = false; // it is to stay where it is safe, or to get there
    let keptIn = null; // the hold on what would lead it out meanwhile
    const isSafe = () => Boolean(bot.isSleeping || shelter.holds || skills.isSheltered(bot) || closedRoom(bot));
    /** Home when that is near, then a bed at night, or else a shelter it stays shut in. */
    async function getSafe() {
        const home = homeOf(agent);
        if (home && blocksTo(home) > 3 && blocksTo(home) <= BED_FAR && !hostiles(NEAR).length) {
            try { await skills.goToPosition(bot, home.x, home.y, home.z, 2); } catch (error) { if (bot.interrupt_code) throw error; }
        }
        if (hasBedNow()) {
            try { if ((await sleep({ reach: BED_FAR })).slept) return; } catch (error) { if (bot.interrupt_code) throw error; }
        }
        if (!isSafe()) await shelter.make();
    }
    ctx.provide(SAFE_PLACE, {
        needed: () => plays() && mode.on,
        safe() {
            if (!isSafe()) return false;
            stays = true;
            // What it picks up, hunts or lights would lead it out. A player's word still does, and what kills in there.
            if ([null, 'kept in'].includes(holdKind(agent))) {
                const whole = bot.health;
                keptIn = holdActions(agent, { lets: label => URGENT.has(label) || label.startsWith('action:') || label === `mode:${MODE_NAME}` || bot.health < whole,
                    reason: 'the bot waits in a safe place', maxMs: KEPT_IN_MS, kind: 'kept in' });
            }
            return true;
        },
        go() { stays = true; if (!mode.active) void run(getSafe); },
        over() { stays = false; keptIn?.release(); keptIn = null; },
    });

    // ---- How the bot stands ----

    const blocksTo = p => Math.hypot(p.x - bot.entity.position.x, p.y - bot.entity.position.y, p.z - bot.entity.position.z);
    const hostiles = within => world.getNearbyEntities(bot, within)
        .filter(entity => isHostile(entity) && isAlive(bot, entity) && entity.lastSeenAt === undefined)
        .map(entity => ({ name: entity.name, blocks: blocksTo(entity.position), up: entity.position.y - bot.entity.position.y })).sort((a, b) => a.blocks - b.blocks);
    /** Whether a person is near, who would say what to do. Another bot sees to its own night. */
    const playerNear = () => world.getNearbyPlayers(bot, 24).some(player => player !== bot.entity && isPerson(originOf(agent, player.username)));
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
        return {
            time, plays: true, asks: Boolean(brain()), toBed: Boolean(toBed()),
            open: !skills.isSheltered(bot) && !bot.isSleeping && inTheOpen(bot),
            danger: (bot.health <= HURT && about.length > 0) || (about[0]?.blocks ?? Infinity) <= NEAR,
            dire: bot.health <= DIRE && about.length > 0,
            forPlayer: forPlayer(), atSomething: atSomething(),
            company: playerNear() || lampNear(bot),
        };
    }

    function facts() {
        const home = homeOf(agent);
        return {
            bed: bedTonight(BED_KNOWN), home: home && { ...home, blocks: blocksTo(home) }, blocks: closerCount(bot),
            food: foodCarried(bot), rawChicken: rawChickenCarried(bot),
            hostiles: hostiles(ABOUT), player: playerNear(), byItself: mode.on,
            openTo: underOpenSky(bot) ? [] : openWays(bot),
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
            if (shelter.now) outside.saw(hostiles(NEAR).map(mob => ({ name: mob.name, up: mob.up })));
            const time = timeOfDay(bot), morning = time !== null && time >= CLEAR_MORNING && time < EVENING;
            if (morning) { company.forget(); bedtime.forget(); notSkipped = offered = stopped = false; whyAwake = null; }
            if (agent.isIdle?.()) {
                // Left shut in, or with its bed still standing, by something that has ended since.
                if (morning && shelter.holds && !stays && !outside.near()) return void run(() => shelter.leave());
                if (fetchesBed(morning)) return void run(() => pickUp(bot, standing, bedOptions));
            }
            // At something for the night already.
            if (FOR_THE_NIGHT.test(agent.actions?.currentActionLabel ?? '')) { dusk.decided(); return; }
            if (lateWithNoBed()) brain()?.wake('system', noBed(), { kind: 'bed' });
            if (toBed() === 'go') return void goToBed();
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
    const run = (work, why = null) => { mode.why = why; return execute(mode, agent, work).catch(error => console.warn(`[nights] ${error.stack ?? error}`)); };
    // A bot with no Brain reads what is said to it between two calls, so the one that waits is ended for that.
    ctx.every(HEAR_MS, () => {
        if (!onItsWay || !spokenToWhile(agent)) return;
        onItsWay.isSpokenTo = true;
        onItsWay.held.turnDown();
    });
    ctx.own(() => onItsWay?.held.release());
    // After the fights and the runs: those come first.
    ctx.register(MODES, mode, { after: 'aggression' });

    // Whoever decides has decided: a job given, or a wait chosen.
    ctx.at('firstSpawn', life => {
        const hearing = ctx.ask(HEARING);
        if (hearing) life.own(hearing.onHeard(sound => outside.heard(sound)));
        const events = agent.agentSystem?.events;
        if (!events) return;
        life.listen(events, 'brain_tool', () => { dusk.decided(); morning.asked(); });
        // Short steps of its own (`own`) are the Brain's through a tool, which tells of itself, or work that goes on by itself.
        life.listen(events, 'directive', ({ current }) => { if (current && !current.own) dusk.decided(); });
    });

    const morning = createMorning();
    /** Whether the bot has had a job or a goal: one nobody ever gave anything to do isn't told of the morning. */
    const hasWorked = () => Boolean(agent.agentSystem.lastDirective || agent.agentSystem.brain.goals.listGoals().length);
    if (agent.agentSystem) ctx.register(WAKES, { name: 'morning', when: () => (!helper() && hasWorked() ? 'another night is over' : null) });
    ctx.every(MORNING_LOOK_MS, () => {
        const system = agent.agentSystem;
        if (!agent.prompter?.use_brain || !system?.isFree) return;
        const { currentDirective: now, lastDirective: last } = system;
        const due = morning.due({ time: timeOfDay(bot), free: system.isFree() && agent.isIdle() && !shelter.holds, job: Boolean(now && !now.steps), order: now?.steps ? now.id : null,
            last: last?.id ?? null, worked: hasWorked(), helper: helper() });
        if (due) system.wake('system', `The night is over, it is morning. ${system.nothingUnderWay()}`, { kind: 'morning' });
    });

    // Back from a death at night with nothing: that bot shelters first and asks later, each time it happens.
    let died = false;
    ctx.listen(bot, 'death', () => { died = true; standing = whyAwake = null; bedSeen = { at: -Infinity, bed: null }; bedtime.forget(); shelter.forget(); outside.forget(); });
    ctx.at('spawn', life => {
        if (!died) return;
        died = false;
        life.after(SETTLED_MS, () => { if (isNight(bot) && !bot.inventory.items().length) dusk.cameBackBare(); });
    });

    // ---- No bed ----

    // Told as long as there is day left to get one, and only to a bot that decides for itself: a companion's Brain or one with
    // goals, as it chooses what comes next, or a bot that prompts itself. Someone who has the bot do something didn't ask for
    // that. A helper only reads that it has none, and where nobody else plays nobody misses it.
    const helper = () => isHelper(ctx.config, ctx.profile);
    function lacksBed() {
        const time = timeOfDay(bot);
        if (time === null || time >= DUSK || !plays() || carriedBed(bot)) return false;
        // What it lost is gone in minutes, and sheep are not.
        if (ctx.ask(LOST_THINGS)?.()?.going) return false;
        // Too late to go looking for sheep, though not to craft one.
        if (time >= EVENING && !helper() && (mostWool(bot.inventory.items())?.count ?? 0) < WOOL) return false;
        return !(beds.own()?.blocks <= BED_NEAR);
    }
    function wantsBed(role) {
        if (!lacksBed()) return false;
        if (helper()) return others().length > 0 && (agent.prompter?.use_brain ? role === 'brain' : ['task', 'conversation'].includes(role));
        const { asked } = askerOf(agent).behind(), system = agent.agentSystem;
        const decides = agent.prompter?.use_brain
            ? role === 'brain' && !asked && !system?.currentDirective && (isCompanion(ctx.config, ctx.profile) || system?.brain?.goals?.active().length > 0)
            : ['task', 'conversation'].includes(role) && asked === false;
        return decides;
    }
    /** Once in an afternoon, for a bot in the middle of a job of its own: it chooses nothing until that is over, and by then it may be dark. */
    let lateOn = null;
    function lateWithNoBed() {
        const day = bot.time?.day ?? 0;
        if (lateOn === day || helper() || (timeOfDay(bot) ?? 0) < LATE || !agent.agentSystem?.currentDirective || !brain() || askerOf(agent).behind().asked || !lacksBed()) return false;
        lateOn = day;
        return !(beds.own()?.blocks <= BED_KNOWN);
    }
    /** What a bot with no bed at hand reads: where its own stands, or what it takes to have one. */
    function noBed() {
        const has = beds.own();
        if (has && (helper() || has.blocks <= BED_KNOWN)) return beds.words(has);
        if (helper()) return HELPER_NEED;
        const here = bot.entity.position, near = world.getNearbyEntities(bot, 48).find(entity => entity.name === 'sheep' && isAlive(bot, entity));
        const herd = near ? null : ctx.ask(WORLD_MEMORY)?.herdsNear(here, { kind: 'sheep', limit: 1 })[0];
        const spot = near?.position ?? (herd && blocksTo(herd) <= SHEEP_FAR ? herd : null);
        return bedNeed({
            items: bot.inventory.items(), time: timeOfDay(bot),
            sheep: spot && `${near ? '' : 'last seen '}near ${Math.floor(spot.x)}, ${Math.floor(spot.y)}, ${Math.floor(spot.z)}, ${whereFrom(here, spot)}`,
            company: others().length > 0, has: has && beds.words(has),
        });
    }

    /** The bed the bot has for the night, for whoever decides, from when the night is near: or, by day, that it has none. */
    function bedLine(role) {
        const time = timeOfDay(bot), nears = time !== null && time >= NIGHT_NEARS && time < NIGHT_ENDS;
        const tonight = nears && READ_BY.has(role) && plays() && !bot.isSleeping && !notSkipped ? bedTonight(BED_KNOWN) : null;
        return tonight ?? (wantsBed(role) ? noBed() : null);
    }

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
        if (!bot.entity) return next(role);
        const bed = bedLine(role), lines = [...next(role), ...bed ? [bed] : []];
        if (onItsWay && !onItsWay.long) return [...lines, `${bot.isSleeping ? 'You lie in bed for the night.' : 'You are on your way to bed for the night, by yourself.'} What you start waits until you are up again.`];
        if (!(shelter.holds || shelter.now?.closed || (mode.active && isNight(bot)))) return lines;
        const minutes = Math.max(1, Math.round(msToMorning(bot) / 60000));
        if (!msToMorning(bot)) {
            const about = outside.near(), time = timeOfDay(bot);
            if (!about && (time >= NIGHT_ENDS || time < CLEAR_MORNING)) return [...lines, 'You are shut in a shelter. It is getting light, and you come out by yourself within a minute: at sunrise most of the night\'s mobs are still about.'];
            return [...lines, about
                ? `You are shut in, out of reach of the ${about.name.replaceAll('_', ' ')} close outside, and come out by yourself once it is gone. A job that needs a walk opens the shelter at once.`
                : 'You are shut in for a moment, out of reach of the mobs outside.'];
        }
        const how = shelter.now?.closed ? 'You are shut in a shelter for the night, and safe there.' : 'You are making yourself safe for the night.';
        return [...lines, `${how} It is morning in about ${minutes} min. Any job that needs a walk opens it: give one before morning only if it can't wait.`];
    });
    return { shelter, outside, company, dusk, mode, getThrough, view, facts, bedLeft: bedOptions.left };
}
