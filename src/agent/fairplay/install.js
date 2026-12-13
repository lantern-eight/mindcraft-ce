// SPDX-License-Identifier: CC0-1.0
// Fair play as a module of the agent: when it is on, and what it sets up, right after the modes are.
//
// What it installs, in order:
//   1. Mode lock: cheat mode can't be switched on by the model (!setMode), a player in chat, a profile,
//      or generated code. The server would refuse a non-operator's /tp anyway; the lock keeps the commands
//      from being sent at all.
//   2. Chat guard (chat_guard.js): a message that would run a slash command other than a short allowlist
//      (whispers), in any of the pieces mineflayer sends it in, is dropped before it reaches the server.
//      This also catches CE's login-time /skin command and any cheat branch a port forgets.
//   3. Permission watch: if the server makes the bot an operator or puts it outside survival, strict fair
//      play stops acting and says why, instead of quietly playing with powers a survival player lacks.
//   4. On spawn (and on every respawn, since the dimension may change): the perception service, and the
//      fair query provider for world.js. With world memory on, memory opens it and the two share it.
//   5. Reach guard, on the first spawn: the bot's click, dig, place and hit methods only work on targets
//      within a player's reach and in view.
//   6. For the model: a sentence added to an empty-handed search explaining that "not found" now means
//      "not seen".
//   7. World memory, when `world_memory` is on, opened first so that it records with fair play's eyes
//      (src/agent/memory/install.js, which also runs with fair play off). With it off, the bot knows only
//      what it touches and sees now.
//   8. Fair legs, on the first spawn: the pathfinder plans its routes over what the bot has seen, not
//      over every loaded block (legs/fair_legs.js).
//   9. Digging down, on each spawn: `digDown` digs a staircase instead of a shaft (stairs_down.js).
//  10. A wiring check on each spawn: a block buried under the bot must be unknown to world.js. If it
//      isn't, fair play is not in the way and every action is refused (wiring_check.js).
// With `fair_play: "off"` (the default when the setting is absent) nothing is installed.
import { cameraIsFair } from './vision_rule.js';
import { defineModule, Refusal, runAlone } from '../framework/index.js';
import { resolvePolicy } from './policy.js';
import { makeChatGuard, guardChat } from './chat_guard.js';
import { createPerception } from '../perception/perception.js';
import { editionOf } from '../edition/index.js';
import { fairQueries, registerFairPlay } from './fair_queries.js';
import { WORLD_QUERIES, worldQueries } from '../library/world_queries.js';
import { checkFairWiring } from './wiring_check.js';
import { createCodeRunner } from './code_runner.js';
import { createReachGuard, guardReach } from './reach_guard.js';
import { tiltWalkingLook } from './walking_gaze.js';
import { paceLooks } from './turn_speed.js';
import { aimDigs } from './dig_aim.js';
import { KEY_WALK, MODE_LOAD, MODE_SWITCH } from '../body/points.js';
import { lookAround, lookAroundCommand, lookBeforeSearching, watchLooks } from '../perception/look_around.js';
import { lookForMissingDrop } from './missing_drop.js';
import { createIdleLook } from './idle_look.js';
import { registerMode } from '../modes.js';
import { ATTACK_REACH, DIG_DOWN_WAY, DROP_LOOK, FACE_BEFORE_HIT, SEARCH_LOOK } from '../library/points.js';
import { digStairsDown } from '../library/stairs_down.js';
import { installFairLegs, lookOnWalks } from '../legs/fair_legs.js';
import { installCorridors } from '../corridor/install.js';
import { stuckHolder } from '../recovery/install.js';
import { farView } from '../perception/skyline.js';
import { withSearchHint } from './commands.js';
import { asAction, installWorldMemory } from '../memory/index.js';
import { scopeOf } from '../scope/scope.js';
import { memoryLinks } from '../library/memory_links.js';
import { registerCommand } from '../commands/index.js';
import * as skills from '../library/skills.js';
import * as worldModule from '../library/world.js';
import Vec3 from 'vec3';

/**
 * Locks cheat mode off: whoever asks for it (the profile, the model, a player, code) is turned down, and
 * `setOn` answers false, so callers like !setMode can say so honestly.
 * @param {object} ctx - the module's context, after initModes
 * @param {object} policy
 * @param {(text: string) => void} [warn]
 */
export function lockModes(ctx, policy, warn = console.warn) {
    if (policy.cheat_mode === true) return;
    const modes = ctx.bot.modes;
    ctx.intercept(MODE_SWITCH, 'lock', (next, name, on) => {
        if (name === 'cheat' && on) {
            warn('[fair play] Refused to turn on cheat mode.');
            throw new Refusal('cheat mode is locked off by fair play');
        }
        return next(name, on);
    });
    ctx.intercept(MODE_LOAD, 'lock', (next, json) => next(json?.cheat ? { ...json, cheat: false } : json));
    if (modes.isOn('cheat')) {
        warn('[fair play] The profile turned cheat mode on; fair play turned it back off.');
        modes.setOn('cheat', false);
    }
}

/**
 * Watches for the server granting operator rights or a non-survival game mode. `onViolation(reason)`
 * runs once per new reason; `onClear()` runs when things are back to normal.
 */
export function watchPermissions(bot, { onViolation, onClear }) {
    let opLevel = 0;
    let current = null;
    const check = () => {
        const reasons = [];
        if (opLevel > 0) reasons.push(`the server made the bot an operator (level ${opLevel})`);
        const mode = bot.game?.gameMode;
        if (mode && mode !== 'survival') reasons.push(`the bot is in ${mode} mode, not survival`);
        const reason = reasons.join(' and ') || null;
        if (reason && reason !== current) onViolation(reason);
        if (!reason && current) onClear();
        current = reason;
    };
    // How the server tells the bot its operator level depends on the edition of the game (src/agent/edition/).
    editionOf(bot.registry).onOperatorLevel(bot, level => {
        opLevel = level;
        check();
    });
    bot.on?.('game', check);
    return { check, get violation() { return current; } };
}

/** Fair play, as a module of the agent (docs/framework.md). */
export const fairPlay = defineModule({
    name: 'fair_play',
    about: 'The bot plays by the rules a player has: it knows only what it has seen, and reaches, turns and digs as a player can',
    enabled: (config, profile) => resolvePolicy({ ...config, ...profile }).mode !== 'off',
    setup,
});

/**
 * Sets fair play up on an agent by hand: a test, a live scene, a host of its own.
 * @param {object} agent - the CE Agent, after initModes
 * @param {object} [options] - the module's options (see `setup`), and `config`, the settings to go by
 * @returns {object|null} the fair-play handle (also stored on agent.fairPlay), or null when off
 */
export const installFairPlay = (agent, options) => runAlone(fairPlay, agent, options);

/**
 * @param {object} ctx - the module's context, after initModes. Its options: `saveEveryMs` and `memoryDir`, for
 *   world memory; `perceptionOptions`; `wiringWorld`, what the wiring check asks (world.js, or a stand-in in
 *   tests)
 * @returns {object} the fair-play handle (also stored on agent.fairPlay)
 */
function setup(ctx) {
    const { agent, config } = ctx;
    const { saveEveryMs = 60_000, memoryDir = null, perceptionOptions = {}, wiringWorld = worldModule } = ctx.options;
    const policy = resolvePolicy({ ...config, ...ctx.profile });
    const narrowView = (policy.fov_degrees ?? 360) < 360 && policy.sight !== 'all';
    const bot = agent.bot;
    const chatGuard = makeChatGuard(policy);
    const say = message => { try { agent.openChat?.(message); } catch { /* chat may not be ready yet */ } };

    lockModes(ctx, policy);
    guardChat(ctx, chatGuard);

    // While fair play is broken (operator, creative, or a task harness that needs operator rights),
    // every action is refused with a reason the model can read.
    let violation = config.task ? "CE's task harness needs an operator bot; fair play uses the server console as director instead" : null;
    // Kept apart from `violation`, which the permission watch clears when the bot is deopped: a broken
    // wiring stays broken until a spawn's check passes.
    let wiringBroken = null;
    if (agent.actions?.runAction) {
        const runAction = agent.actions.runAction.bind(agent.actions);
        agent.actions.runAction = async (label, fn, options) => {
            // An empty-handed search gets one sentence explaining what "not found" means under fair play.
            // And, with world memory on, any change the bot noticed along the way, once.
            const reason = violation ?? wiringBroken;
            if (!reason) {
                const result = withSearchHint(await runAction(label, fn, options), { remembers: !!agent.worldMemory });
                return agent.worldMemory ? agent.worldMemory.withNotes(result) : result;
            }
            const text = `Refused: fair play is on, but ${reason}.`;
            return { status: 'blocked', text, code: 'fair_play', success: false, message: text, interrupted: false, timedout: false };
        };
    }
    const permissions = watchPermissions(bot, {
        onViolation: reason => {
            violation = reason;
            console.error(`[fair play] ${reason}. Refusing to act until this is fixed.`);
            say(`Fair play is on, but ${reason}. I won't act until that's fixed.`);
        },
        onClear: () => { violation = null; say('Fair play conditions are back to normal.'); },
    });

    const heardListeners = new Set(); // see handle.onHeard
    const handle = {
        policy, chatGuard,
        perception: null, scope: null,
        // World memory, when `world_memory` is on: its own handle is agent.worldMemory (memory/install.js).
        get navigator() { return agent.worldMemory?.navigator ?? null; },
        get waypoints() { return agent.worldMemory?.waypoints ?? null; },
        legs: null, // route planning over what the bot has seen, unless the policy says `route_planning: "all"`
        get violation() { return violation ?? wiringBroken; },
        wiring: null, // the last wiring check's result: { status: 'ok' | 'broken' | 'skipped', reason }
        // The reach guard stands in the bot's own methods (see reach_guard.js), so it covers skills and
        // generated code alike. This hook is where good-neighbor rules will plug in; the code runner calls it.
        guard: () => {},
        reach: null,
        /**
         * Lines for the !entities report: what the bot heard lately but can't see, as "zombie (east,
         * close)" or "door (opened) (north, near)". Direction and rough distance only, never coordinates.
         * A hissing creeper or an explosion is listed even when it's in view, because the sound is the news.
         */
        /**
         * Calls `listener(sound)` for each sound the bot hears from now on, as perception's onHeard gives
         * it (direction and distance band, never a position). It keeps working after a respawn swaps
         * perception for a new one.
         * @returns {() => void} stops listening
         */
        onHeard(listener) {
            heardListeners.add(listener);
            return () => heardListeners.delete(listener);
        },
        heardLines() {
            // Through a player's screen, a word that the list is only what is in front, and how to see more.
            const view = narrowView ? ['view: only what is in front of you is listed; !lookAround to turn round and look'] : [];
            return view.concat((handle.perception?.heard() ?? [])
                .filter(sound => !sound.seen || sound.news)
                .map(sound => `heard: ${sound.subject} (${sound.text})`));
        },
        /**
         * The runner for model-written code (newAction, executeCode, augments). null when policy says
         * "raw" (stock behavior); throws when it says "off". One runner per agent, created on first use;
         * it looks perception up on each call, so it keeps working after a respawn swaps perception.
         */
        codeRunner() {
            if (policy.generated_code === 'raw') return null;
            if (policy.generated_code === 'off') throw new Error('Writing code is turned off by fair play.');
            if (!runner) {
                // Generated code asks the same provider world.js does, so a custom switch (say
                // ores_through_walls) means the same thing for `bot.findBlocks` in code as it does
                // for a command. Before the bot has spawned there is no perception yet, and the
                // answer is "nothing" rather than whatever the raw bot would say.
                const perception = {
                    blockAt: pos => (handle.perception ? fairQueries.blockAt(bot, pos) : null),
                    findBlocks: options => (handle.perception ? fairQueries.findBlocks(bot, options) : []),
                    entities: () => (handle.perception ? fairQueries.entities(bot).filter(e => e !== bot.entity) : []),
                };
                runner = createCodeRunner({
                    realBot: bot, skills, world: worldModule, log: skills.log, Vec3, perception,
                    guard: (...args) => handle.guard(...args), chatGuard,
                    isCheatOn: () => Boolean(bot.modes?.isOn('cheat')),
                });
            }
            return runner;
        },
    };
    let runner = null;

    // What the bot's body does goes through fair play (body/points.js). The bot's own methods are there from
    // its first spawn; these stand in their pipelines from the start.
    // A dig the pathfinder asks for aims at the nearest part of the block, as a player does, not its middle.
    aimDigs(ctx);
    // The bot clicks, digs, places against and hits only what a player standing in its place could.
    handle.reach = createReachGuard({ policy, getPerception: () => handle.perception, getRegistry: () => bot.registry });
    guardReach(ctx, handle.reach);
    // Through a player's screen the bot looks a little down as it walks, at the ground it is about to step on,
    // instead of level over it.
    tiltWalkingLook(ctx, { getScreen: () => handle.perception?.screenNow?.() ?? null });
    // Every turn of the head at the policy's speed, a step each game tick, so no look is a free look round. And
    // a move that walks as it turns can ask for the keys that take it the way it means to go.
    ctx.provide(KEY_WALK, paceLooks(ctx, { getSpeed: () => policy.turn_speed }).walkToward);

    // A walk by the pathfinder's goto goes by the legs, once the bot has them (at its spawn, below).
    if (policy.route_planning === 'seen') lookOnWalks(ctx);

    // World memory opens first, so that its spawn comes before fair play's and both see with one perception.
    const memoryHandle = installWorldMemory(agent, { config, rules: policy, memoryDir, perceptionOptions, wrapActions: false, saveEveryMs, links: memoryLinks });

    // What the stock skills and world.js ask of fair play (library/points.js), answered once, at the first spawn.
    let answered = false;
    const answerSkills = () => {
        if (answered) return;
        answered = true;
        // Every search behind world.js answers from what the bot has seen.
        ctx.provide(WORLD_QUERIES, fairQueries);
        // A skill that searches looks round before it gives up, or walks off to a far find.
        ctx.provide(SEARCH_LOOK, lookBeforeSearching);
        // And gathering looks where a block was when its drop didn't come, stepping over to the hole if need be:
        // a drop out of view is never picked up.
        ctx.provide(DROP_LOOK, lookForMissingDrop);
        // A single hit walks within the reach the guard allows first, instead of swinging from where the
        // stock skill would and being refused.
        ctx.provide(ATTACK_REACH, entity => handle.reach.withinReach(entity));
        // And faces the mob before it swings, as a player does: the hit needs it in view.
        ctx.provide(FACE_BEFORE_HIT, entity => bot.lookAt(entity.position.offset(0, (entity.height ?? 1) * 0.6, 0), true));
        // Digging down goes as a staircase, so each block the bot stands on next is in view first. The
        // stock way reads the blocks under the floor, which only a bot that sees everything could.
        if (policy.sight !== 'all') ctx.provide(DIG_DOWN_WAY, (b, distance) => digStairsDown(b, distance, { breakBlockAt: skills.breakBlockAt, log: skills.log }));
    };

    // Each spawn may be a new dimension (or a new world identity). With world memory on, memory has opened this
    // one's perception; without it, fair play makes its own.
    const onSpawn = () => {
        permissions.check();
        if (memoryHandle) {
            if (handle.perception === memoryHandle.perception) return;
            handle.perception = memoryHandle.perception;
            handle.scope = memoryHandle.scope;
        } else {
            const scope = scopeOf(bot, config);
            if (handle.scope === scope && handle.perception) return;
            handle.perception?.stop();
            handle.scope = scope;
            handle.perception = createPerception({ bot, rules: policy, ...perceptionOptions });
            handle.perception.start();
        }
        handle.perception.onHeard(sound => { for (const listener of heardListeners) listener(sound); });
        registerFairPlay(bot, { perception: handle.perception, policy });
        // Which ways the bot has looked lately, for looking round before a search gives up, and when idle.
        handle.looks = watchLooks(bot, { getScreen: () => handle.perception?.screenNow?.() ?? null });
        answerSkills();
        // And the pathfinder is there to be told what the bot has seen. The legs ask for perception each
        // time they need it, so they keep working when a new dimension brings a new one.
        if (policy.route_planning === 'seen' && bot.pathfinder) {
            handle.legs ??= installFairLegs(bot, { getPerception: () => handle.perception, getEntities: () => fairQueries.entities(bot) });
            // A long walk on those legs is planned along a corridor, when `corridors` is on.
            handle.corridors ??= installCorridors(bot, {
                config, profile: agent.prompter?.profile, getMemory: () => agent.worldMemory ?? null, farView: farView(bot, { getPerception: () => handle.perception }),
                // Every way afresh: a way the bot faced a moment ago was not looked at for the land far off.
                lookRound: (b, each) => lookAround(b, { since: Date.now(), each }),
                holdStuck: stuckHolder(agent),
            });
        }
        checkWiring();
    };

    // With every rule loosened to "see everything" there is nothing to check. Otherwise a check that
    // found no buried block to test with (the ground under the bot not loaded yet) is tried again, a few
    // times, five seconds apart.
    const checkWiring = (triesLeft = 6) => {
        if (policy.sight === 'all') return;
        const perception = handle.perception;
        const result = checkFairWiring({ bot, perception, world: wiringWorld, queries: worldQueries(bot) });
        handle.wiring = result;
        if (result.status === 'broken') {
            wiringBroken = `its wiring is broken: ${result.reason}`;
            console.error(`[fair play] The wiring check failed: ${result.reason}. Refusing to act until this is fixed.`);
            say(`Fair play is on, but its wiring is broken, so I could see through walls. I won't act until that's fixed.`);
        } else if (result.status === 'ok') {
            wiringBroken = null;
        } else if (triesLeft > 1) {
            setTimeout(() => { if (handle.perception === perception) checkWiring(triesLeft - 1); }, 5000).unref?.();
        } else {
            console.warn(`[fair play] Could not check the wiring: ${result.reason}.`);
        }
    };
    bot.on('spawn', onSpawn);
    if (bot.entity?.position && bot.registry) onSpawn(); // already spawned (tests, late install)

    // Memory stops its own perception and saves itself at the end.
    bot.on('end', () => { handle.legs?.stop(); if (!memoryHandle) handle.perception?.stop(); });

    // Through a player's screen, a way for the model to have the bot turn round and look.
    if (narrowView) registerCommand(lookAroundCommandSpec, { action: true });

    // The idle look-around in place of the stock one, in the same place and under the same name, keeping its
    // switch: it looks about the whole circle in turn, and at mobs as a person does, not at one forever.
    if (bot.modes?.exists?.('idle_staring')) {
        const idle = createIdleLook();
        idle.mode.on = bot.modes.isOn('idle_staring');
        const names = Object.keys(bot.modes.getJson());
        registerMode(idle.mode, { before: names[names.indexOf('idle_staring') + 1] ?? null });
    }

    agent.fairPlay = handle;
    console.log(`[fair play] ${policy.mode} mode is on.`);
    const profile = agent.prompter?.profile ?? {};
    if (config.allow_vision && !cameraIsFair(profile, config))
        console.warn('[fair play] The camera is off (!lookAtPlayer, !lookAtPosition and native_vision): it draws dark caves and night as if in daylight.');
    return handle;
}

// !lookAround: an action, so that it takes over from what the bot was doing, as turning round does.
const lookAroundCommandSpec = {
    name: '!lookAround',
    description: 'Turn round and look every way. You see only what is in front of you; this looks at the rest, so it is known in !entities, !nearbyBlocks and searches.',
    // What an action says is what it logs.
    perform: asAction('lookAround', async agent => skills.log(agent.bot, await lookAroundCommand(agent.bot))),
};

