// SPDX-License-Identifier: CC0-1.0
// The threat reflexes as a module of the agent: when they are on, and what they set up.
//
// The threat reflexes are their own feature behind their own setting (`threat_reflexes`). They need
// nothing else from this fork: with fair play off they see the way every stock reflex does, and with it on
// they see only what the bot sees, because they ask world.js. Fair play adds one thing, hearing: a creeper's
// hiss or an explosion reaches the reflex the moment the server sends it. (Without it, only the shots of archers
// are listened for, for the shield.)
//
// In the order of the mode list, which is their priority:
//   - the lava reflex, `lava_safety` (lava_escape.js), and the drowning reflex, `drowning_safety` (breath.js),
//     just before `self_preservation`: climbing straight out of lava, and swimming for air before it runs out,
//     where self_preservation's own steps (a walk the pathfinder can't plan out of lava, a jump under a roof)
//     leave the bot where it is;
//   - with the lava reflex, and on when it is, lava let in by a dig (lava_shut.js): the hole is shut before the lava
//     reaches the bot;
//   - the freezing reflex, `freezing_safety` (frost.js), with them: a carried piece of leather armor goes on when
//     the bot starts to freeze, and the model is told when there is none;
//   - out of the water, `out_of_water` (shore.js), after the fights: an idle bot that floats swims ashore;
//   - the creeper reflex, `creeper_safety` (creeper_reflex.js), right after `self_preservation`;
//   - the mob reflex, `mob_safety` (mob_reflex.js), right after it: low health, mobs aiming, crowds, hits
//     from something unseen;
//   - the fight (fight_reflex.js), which takes over Mindcraft's `self_defense` in its own place.
// The mob reflex and the fight share one set of claims (claims.js), one owner per threat. And every look
// the bot makes keeps clear of an enderman's eyes (gaze.js).
//
// A carried shield goes in the off-hand, and the moves raise it where a player would (shield.js): when an
// archer draws its bow, or, backing out of its range where the game shows no bow drawn (Bedrock), when the beat
// of its shots heard says the next is due (shot_beat.js). The
// shield, eating and the swing share the bot's one record of its hand (src/agent/hand.js), one use at a time,
// so a meal doesn't drop the shield mid-block and the shield doesn't cut a meal short. Mindcraft-CE's arrow
// watch stands aside for this shield (SHIELD_BEARER).
//
// What the bot carries for an emergency is used there (emergency.js): a totem goes in the off-hand when it is hurt, a golden
// apple is kept for that, and poor food is eaten only when it starves. And no meal is eaten in a fight, or with one about
// to start (meal_time.js).
//
// Beside the reflexes, danger zones: the danger watch (danger_watch.js) remembers where the bot met
// danger for a while (danger_zones.js), and every route the bot plans pays to go deeper into one
// (src/agent/library/route_search.js), so its walks bend round them. The edges it fell off (fall_places.js) are such
// places too, and never forgotten.
//
// And standing orders (orders.js): what a player told the bot to do about a kind of mob, fight, flee or
// ignore, which all three reflexes apply. They start from the profile's `threat_rules`, and the model adds
// to them by command (order_commands.js), kept in the bot's own folder.
import path from 'node:path';
import { defineModule, runAlone } from '../framework/index.js';
import { COMBAT_TAKEN, MODES, SHIELD_BEARER } from '../tick/points.js';
import { ACTION } from '../action/points.js';
import { COMMANDS } from '../commands/points.js';
import { createStandingOrders } from './orders.js';
import { loadSavedOrders, orderCommands, saveOrders } from './order_commands.js';
import { createPathVerdicts } from '../library/path_verdicts.js';
import { PATH_VERDICTS } from '../library/points.js';
import { HEARING } from '../perception/points.js';
import { describeDirection, soundSubject } from '../perception/perception.js';
import { editionOf } from '../edition/index.js';
import { createCreeperReflex } from './creeper_reflex.js';
import { createMobReflex } from './mob_reflex.js';
import { createFightReflex } from './fight_reflex.js';
import { createLavaEscape } from './lava_escape.js';
import { installLavaShut } from './lava_shut.js';
import { createBreath } from './breath.js';
import { createFrost } from './frost.js';
import { createShore } from './shore.js';
import { createClaims } from './claims.js';
import { createShield, shareEating } from './shield.js';
import { createShotBeat } from './shot_beat.js';
import { mobsAround } from './mobs.js';
import { guardGaze } from './gaze.js';
import { createGlance } from './glance.js';
import { installEmergency } from './emergency.js';
import { installMealTime } from './meal_time.js';
import { createDangerZones } from './danger_zones.js';
import { createDangerWatch } from './danger_watch.js';
import { createFallPlaces } from './fall_places.js';
import { addPlaceCosts } from '../library/route_search.js';
import { scopeDir } from '../scope/files.js';

/** Threat reflexes, as a module of the agent (docs/framework.md). */
export const threatReflexes = defineModule({
    name: 'threat_reflexes',
    about: 'Reflexes for what kills fast: creepers, lava, drowning and freezing, and the shield',
    enabled: config => config.threat_reflexes === true,
    settings: ['threat_reflexes', 'threat_rules'],
    // The reflexes listen to what fair play has the bot hear.
    follows: ['fair_play'],
    shares: ['mob_decide.js'], // what is known of each kind of mob, and what to do about them: it keeps nothing
    setup,
});

/**
 * Sets threat reflexes up on an agent by hand: a test, a live scene, a host of its own.
 * @param {object} agent
 * @param {object} [options] - the module's options (see `setup`), and `config`, the settings to go by
 * @returns {object|null} what `setup` returns, or null when the settings leave it off
 */
export const installThreatReflexes = (agent, options) => runAlone(threatReflexes, agent, options);

/**
 * @param {object} ctx - the module's context, once the agent's modes are set up. Its options: `ordersDir`, the
 *   folder the standing orders set by command and the edges the bot fell off are kept in
 * @returns {{lava: object, lavaShut: object, breath: object, frost: object, shore: object, creeper: object, mob: object, fight: object, zones: object, falls: object, orders: object}} what was
 *     set up
 */
function setup(ctx) {
    const { agent } = ctx;
    const dir = ctx.options.ordersDir ?? `./bots/${agent.name}`;
    // What the reflexes hear of the bot, for as long as they are on it. A stand-in bot may have no events.
    const listen = (event, fn) => { if (typeof agent.bot.on === 'function') ctx.listen(agent.bot, event, fn); };
    // The reflexes ask whether they can walk to a mob every round; an answer found a moment ago is kept.
    ctx.provide(PATH_VERDICTS, createPathVerdicts());
    const orders = installOrders(ctx, dir);
    // One use of the hand at a time: the eating plugin's meals wait while the shield is up.
    shareEating(ctx);
    const shield = createShield(agent.bot);
    ctx.provide(SHIELD_BEARER, true);
    // A totem in the off-hand and a golden apple when it goes badly, and what is eaten when (emergency.js).
    installEmergency(ctx, shield);
    // Lava and water first: they kill sooner than any mob, and self_preservation keeps its turn for a water
    // bucket and for what these leave to it.
    const lava = createLavaEscape();
    ctx.register(MODES, lava.mode, { before: 'self_preservation' });
    const lavaShut = installLavaShut(ctx, { on: () => lava.mode.on });
    const breath = createBreath();
    ctx.register(MODES, breath.mode, { before: 'self_preservation' });
    const frost = createFrost();
    ctx.register(MODES, frost.mode, { before: 'self_preservation' });
    listen('respawn', () => frost.clear());
    const shore = createShore();
    ctx.register(MODES, shore.mode, { before: 'hunting' });
    ctx.observe(ACTION, shore.actionOver);
    listen('goal_updated', goal => shore.goalSet(agent, goal));
    listen('respawn', () => shore.clear());
    const creeper = createCreeperReflex({ orders, shield });
    ctx.register(MODES, creeper.mode, { after: 'self_preservation' });
    // A new life, or a new world, starts with nothing known about creepers.
    listen('respawn', () => creeper.picture.clear());
    creeper.watch(agent.bot, listen);
    // Under fair play the bot hears, and a hiss reaches the reflex the moment it arrives. Without fair play
    // there is no hearing, and the creeper reflex goes by sight alone.
    const zones = createDangerZones();
    const watch = createDangerWatch({ zones });
    const beat = createShotBeat();
    // Through a player's screen, a sound or a hit from what the bot can't see turns its head (glance.js).
    const glance = createGlance();
    // A shot heard, matched to the archer seen on that side (only shots: the rest pass at once).
    const hearShot = sound => {
        if (/ \(shooting\)$/.test(sound.subject) && agent.bot?.entity) beat.hear(sound, mobsAround(agent.bot), agent.bot.entity.position);
    };
    const hear = sound => {
        creeper.hear(agent, sound);
        glance.hear(agent, sound);
        watch.hear(agent, sound);
        mealTime.hear(sound, agent.bot.registry?.entitiesByName?.[sound.subject.replace(/ \(.*$/, '')]?.type === 'hostile');
        hearShot(sound);
    };
    // With fair play off nobody answers for hearing, and the bot knows of every mob around without it. But when an
    // archer that shows no bow drawn shoots next is told by its shots alone, so those are taken from the sounds the
    // server sends.
    const hearShotsSent = () => editionOf(agent.bot.registry).onSound(agent.bot, (name, position) => {
        const subject = soundSubject(name), here = agent.bot.entity?.position;
        if (subject && position && here) hearShot({ subject, ...describeDirection(here, position) });
    });
    // Asked once the bot is in the world, when every module has been set up, whichever comes first in the list.
    ctx.at('firstSpawn', life => {
        const hearing = ctx.ask(HEARING);
        life.own(hearing ? hearing.onHeard(hear) : hearShotsSent());
    });
    const claims = createClaims();
    let fight = null;
    // A mob the fight gave up on is the mob reflex's again, whatever the orders said (ordersAfterGivingUp).
    const mob = createMobReflex({ claims, orders, shield, beat, gaveUp: id => fight?.gaveUpOn(id) ?? false });
    ctx.register(MODES, mob.mode, { after: creeper.mode.name });
    mob.watch(agent.bot, listen);
    // The fight keeps the stock switch's state: on unless the profile or a command said otherwise.
    fight = createFightReflex({ claims, orders, shield, noCover: mob.noCover });
    fight.mode.on = agent.bot.modes.exists('self_defense') ? agent.bot.modes.isOn('self_defense') : true;
    ctx.register(MODES, fight.mode, { after: 'cowardice', replace: true });
    // The fight is the mode named self_defense, and the mob and creeper reflexes get the bot away: Mindcraft-CE's
    // combat decision leaves those to them, and plans for aggression alone.
    ctx.provide(COMBAT_TAKEN, { defend: true, flee: true, creepers: true });
    fight.watch(agent.bot, listen);
    const mealTime = installMealTime(ctx, {
        mobs: () => [...mob.around(agent.bot), ...creeper.around(agent.bot)],
        busy: () => [creeper, mob, fight].some(reflex => reflex.mode.active),
    });
    listen('entityHurt', entity => mealTime.struck(entity.id));
    listen('respawn', () => { mob.clear(); fight.clear(); claims.clear(); beat.clear(); glance.clear(); mealTime.clear(); });
    // A hit from the unseen, and the end of a back-off, reach the glance through the reflexes' own reports.
    let ranFromStart = null;
    listen('threat_reflex', event => {
        if (event.event === 'felt' && event.unseen) glance.felt(agent, event.direction);
        if (event.event === 'felt' && event.direction) mealTime.felt(); // a mob's hit comes from a side, a fire's or hunger's from none
        // A hit from where a lit creeper was, its fuse run out: the blast. The creeper is gone.
        if (event.event === 'felt' && event.direction && agent.bot?.entity) creeper.picture.felt(event.direction, { position: agent.bot.entity.position });
        if (event.event === 'decided' && /flee|retreat|cover|back|leave/.test(String(event.stance))) ranFromStart = agent.bot.entity?.position?.clone?.() ?? null;
        if (event.event === 'done' && ranFromStart) { glance.ranFrom(agent, ranFromStart); ranFromStart = null; }
    });
    // A glance waiting for a break in the work is looked at a few times a second.
    ctx.every(200, () => { try { glance.tick(agent); } catch (error) { console.warn('[threat reflexes] The glance failed:', error.message); } }).unref?.();
    // No look the bot makes, whoever asks for it, meets an enderman's eyes.
    guardGaze(ctx);
    // Where the bot met danger, its routes go round for a while. The zones outlive a respawn: the places
    // are as dangerous as they were. The watch forgets them when the dimension changes.
    watch.watch(agent, listen);
    ctx.own(() => watch.stop());
    addPlaceCosts(ctx, zones);
    // And round an edge it fell off, for good.
    const falls = createFallPlaces();
    listen('physicsTick', () => falls.tick(agent.bot));
    listen('death', () => falls.died(agent.bot));
    ctx.at('scope', (_life, scope) => falls.open(path.join(scopeDir(`${dir}/threat_reflexes`, scope), 'falls.json')));
    addPlaceCosts(ctx, falls.zones);
    return { lava, lavaShut, breath, frost, shore, creeper, mob, fight, claims, zones, falls, watch, orders, shield, beat, glance };
}

// The standing orders: the profile's `threat_rules` (the built-in ones when the profile has none), with
// what the model set by command on top, and the two commands that read and give them.
function installOrders(ctx, dir) {
    const { agent } = ctx;
    const warn = text => console.warn(`[threat reflexes] ${text}`);
    // A name is checked against the game's list of mobs once the bot knows its game; before, any is taken.
    const isMob = name => { const known = agent.bot?.registry?.entitiesByName; return known ? Boolean(known[name]) : true; };
    const orders = createStandingOrders({
        profile: agent.prompter?.profile?.threat_rules,
        saved: loadSavedOrders(dir, { warn }),
        save: saved => saveOrders(dir, saved, { warn }),
        isMob, warn,
    });
    for (const { command, action } of orderCommands(orders)) ctx.register(COMMANDS, command, { action });
    return orders;
}
