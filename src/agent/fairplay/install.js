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
//   8. Its rules of sight and what the bot perceives, answered to whoever asks (perception/points.js). The
//      routing module asks, and has the pathfinder plan its routes over what the bot has seen, not over
//      every loaded block (corridor/install.js).
//   9. Digging down, on each spawn: `digDown` digs Mindcraft-CE's staircase instead of a shaft (DIG_DOWN_STAIRS).
//  10. A wiring check on each spawn: a block buried under the bot must be unknown to world.js. If it
//      isn't, fair play is not in the way and every action is refused (wiring_check.js).
// With `fair_play: "off"` (the default when the setting is absent) nothing is installed.
import { cameraIsFair } from './vision_rule.js';
import { ask, defineModule, Refusal, run, runAlone } from '../framework/index.js';
import { resolvePolicy } from './policy.js';
import { makeChatGuard, guardChat } from './chat_guard.js';
import { createPerception } from '../perception/perception.js';
import { watchOperatorLevel } from '../told_once/index.js';
import { fairQueries, registerFairPlay, unregisterFairPlay, fairPlayOf } from './fair_queries.js';
import { WORLD_QUERIES, worldQueries } from '../library/world_queries.js';
import { checkFairWiring } from './wiring_check.js';
import { createCodeRunner } from './code_runner.js';
import { createReachGuard, guardReach } from './reach_guard.js';
import { tiltWalkingLook } from './walking_gaze.js';
import { paceLooks } from './turn_speed.js';
import { walkWhenHungry } from './hungry_legs.js';
import { aimDigs } from './dig_aim.js';
import { KEY_WALK, MODE_LOAD, MODE_SWITCH } from '../body/points.js';
import { ACTION, CODE_RUNNER } from '../action/points.js';
import { RESULT } from '../turn/points.js';
import { lookAroundCommand, lookBeforeSearching, turnToLast, watchLooks } from '../perception/look_around.js';
import { lookForMissingDrop } from './missing_drop.js';
import { createIdleLook, createWaitingLook } from './idle_look.js';
import { IN_FLIGHT, MODES } from '../tick/points.js';
import { ATTACK_REACH, DIG_DOWN_STAIRS, DROP_LOOK, FACE_BEFORE_HIT, LAST_KNOWN, SEARCH_LOOK, WAITING_LOOK } from '../library/points.js';
import { withSearchHint } from './commands.js';
import { asAction } from '../action/as_action.js';
import { WORLD_MEMORY } from '../memory/points.js';
import { HEARING, LOOK_ROUND, PERCEPTION, SIGHT_RULES } from '../perception/points.js';
import { createRound } from './round.js';
import { skyline } from '../perception/skyline.js';
import { fairLegsOf } from '../legs/points.js';
import { scopeOf } from '../scope/scope.js';
import { COMMANDS } from '../commands/points.js';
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
    let current = null;
    const check = () => {
        const reasons = [];
        if (operator.level > 0) reasons.push(`the server made the bot an operator (level ${operator.level})`);
        const mode = bot.game?.gameMode;
        if (mode && mode !== 'survival') reasons.push(`the bot is in ${mode} mode, not survival`);
        const reason = reasons.join(' and ') || null;
        if (reason && reason !== current) onViolation(reason);
        if (!reason && current) onClear();
        current = reason;
    };
    // The server gives the level once, which may have been before this was set up.
    const operator = watchOperatorLevel(bot, () => check());
    bot.on?.('game', check);
    return {
        check,
        get violation() { return current; },
        /** Stops watching. */
        stop() { operator.stop(); bot.off?.('game', check); },
    };
}

/** Fair play, as a module of the agent (docs/framework.md). */
export const fairPlay = defineModule({
    name: 'fair_play',
    about: 'The bot plays by the rules a player has: it knows only what it has seen, and reaches, turns and digs as a player can',
    enabled: (config, profile) => resolvePolicy({ ...config, ...profile }).mode !== 'off',
    // Whether the camera is fair under the settings, which the command list and the vision settings read.
    shares: ['vision_rule.js'],
    settings: ['fair_play', 'fair_play_custom'],
    // With world memory on, what the bot perceives is memory's, wired in at each spawn.
    follows: ['world_memory'],
    setup,
});

/**
 * Sets fair play up on an agent by hand, alone: a test, a live scene, a host of its own. With world memory too,
 * set the two up together (`runTogether`, docs/framework.md "By Hand"), since memory opens the world under the
 * rules of sight in force when it is set up.
 * @param {object} agent - the CE Agent, after initModes
 * @param {object} [options] - the module's options (see `setup`), and `config`, the settings to go by
 * @returns {object|null} the fair-play handle (also stored on agent.fairPlay), or null when off
 */
export const installFairPlay = (agent, options) => runAlone(fairPlay, agent, options);

/**
 * @param {object} ctx - the module's context, after initModes. Its options: `perceptionOptions`; `wiringWorld`,
 *   what the wiring check asks (world.js, or a stand-in in tests)
 * @returns {object} the fair-play handle (also stored on agent.fairPlay)
 */
function setup(ctx) {
    const { agent, config } = ctx;
    const { perceptionOptions = {}, wiringWorld = worldModule } = ctx.options;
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
    ctx.intercept(ACTION, 'guard', (next, ...args) => {
        const reason = violation ?? wiringBroken;
        if (reason) throw new Refusal(`Refused: fair play is on, but ${reason}.`, { code: 'fair_play' });
        return next(...args);
    });
    // An empty-handed search gets one sentence explaining what "not found" means under fair play.
    ctx.intercept(RESULT, 'hint', (next, text) => withSearchHint(next(text), { remembers: !!ask(bot, WORLD_MEMORY) }));
    const permissions = watchPermissions(bot, {
        onViolation: reason => {
            violation = reason;
            console.error(`[fair play] ${reason}. Refusing to act until this is fixed.`);
            say(`Fair play is on, but ${reason}. I won't act until that's fixed.`);
        },
        onClear: () => { violation = null; say('Fair play conditions are back to normal.'); },
    });
    ctx.own(permissions);

    const heardListeners = new Set(); // see handle.onHeard
    const handle = {
        policy, chatGuard,
        perception: null, scope: null,
        // World memory's, when `world_memory` is on (memory/install.js).
        get navigator() { return ask(bot, WORLD_MEMORY)?.navigator ?? null; },
        /** The legs the routing module walks the bot on: null when the policy says `route_planning: "all"`. */
        get legs() { return fairLegsOf(bot); },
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
         * The fair runner for model-written code (newAction, executeCode, augments): `{ fairBot, endowments,
         * compile, runner }`, where `runner` has CE's contract (src/agent/fairplay/code_runner.js). null when
         * policy says "raw" (CE's sandbox runs it); throws when it says "off". One per agent, made on first use;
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
    handle.reach = createReachGuard({ policy, getPerception: () => handle.perception, getRegistry: () => bot.registry,
        whereNow: entity => ctx.ask(IN_FLIGHT)?.(entity) ?? null });
    guardReach(ctx, handle.reach);
    // Through a player's screen the bot looks a little down as it walks, at the ground it is about to step on,
    // instead of level over it.
    tiltWalkingLook(ctx, { getScreen: () => handle.perception?.screenNow?.() ?? null });
    // Every turn of the head at the policy's speed, a step each game tick, so no look is a free look round. And
    // a move that walks as it turns can ask for the keys that take it the way it means to go.
    const { walkToward } = paceLooks(ctx, { getSpeed: () => policy.turn_speed });
    ctx.provide(KEY_WALK, yaw => { walkToward(yaw); return policy.turn_speed !== 'instant'; });
    // A bot too hungry to sprint walks until it has eaten, and its routes count on no sprint.
    if (!policy.sprint_when_hungry) walkWhenHungry(ctx);

    // The rules of sight in force, for whoever looks on the bot's behalf: world memory records under them.
    ctx.provide(SIGHT_RULES, policy);
    // And what the bot hears, for the reflexes and for what the model is told of its surroundings.
    ctx.provide(HEARING, { onHeard: handle.onHeard, lines: handle.heardLines });
    // What the coder and the code agents run the model's code with.
    ctx.provide(CODE_RUNNER, () => handle.codeRunner()?.runner ?? null);

    // What the stock skills and world.js ask of fair play (library/points.js), answered once, at the first spawn.
    let answered = false;
    const answerSkills = () => {
        if (answered) return;
        answered = true;
        // Every search behind world.js answers from what the bot has seen.
        ctx.provide(WORLD_QUERIES, fairQueries);
        // A skill that searches looks round before it gives up, or walks off to a far find.
        ctx.provide(SEARCH_LOOK, lookBeforeSearching);
        // And one that wants a mob turns to where it last saw or heard one.
        ctx.provide(LAST_KNOWN, (who, kind, options) => turnToLast(who, handle.perception, kind, options));
        // And one that waits looks about meanwhile.
        ctx.provide(WAITING_LOOK, createWaitingLook());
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
        if (policy.sight !== 'all') ctx.provide(DIG_DOWN_STAIRS, true);
    };

    // What the bot perceives in the world it is in. With world memory on, memory opens it for each world and
    // dimension, since it answers from what memory holds too; without it, fair play makes its own.
    ctx.at('scope', life => {
        if (ask(bot, WORLD_MEMORY)) return;
        const perception = createPerception({ bot, rules: policy, ...perceptionOptions });
        perception.start();
        life.own(() => perception.stop());
        life.provide(PERCEPTION, perception);
    });
    // Every spawn, once each module has done what a new world asks of it: the permissions are checked, and the
    // perception in force is wired in. The wiring is the spawn's: the kernel undoes it at the next spawn, which
    // wires it in again, and when fair play is taken off. A perception that is not the one of the spawn before
    // is checked too.
    const onSpawn = life => {
        permissions.check();
        const perception = ask(bot, PERCEPTION);
        // Fair play makes one at the scope unless world memory opened the world, so none means memory did, on a
        // bot already in the world, before these rules were in force: it would record what the bot can't see.
        if (!perception) throw new Error('world memory opened this world before fair play\'s rules of sight were in force: set the two up together (runTogether)');
        const fresh = perception !== handle.perception;
        handle.perception = perception;
        if (fresh) handle.scope = scopeOf(bot, config);
        life.own(perception.onHeard(sound => { for (const listener of heardListeners) listener(sound); }));
        registerFairPlay(bot, { perception, policy });
        life.own(() => { if (fairPlayOf(bot)?.perception === perception) unregisterFairPlay(bot); });
        // Which ways the bot has looked lately, for looking round before a search gives up, and when idle.
        const looks = watchLooks(bot, {
            getScreen: () => handle.perception?.screenNow?.() ?? null, takeIn: options => ask(bot, WORLD_MEMORY)?.takeInView(options),
        });
        handle.looks = looks;
        life.own(() => { looks.stop(); if (handle.looks === looks) handle.looks = null; });
        answerSkills();
        if (fresh) checkWiring();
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
            ctx.after(5000, () => { if (handle.perception === perception) checkWiring(triesLeft - 1); }).unref?.();
        } else {
            console.warn(`[fair play] Could not check the wiring: ${result.reason}.`);
        }
    };
    ctx.at('spawn', onSpawn);

    // Through a player's screen, a way for the model to have the bot turn round and look.
    if (narrowView) ctx.register(COMMANDS, lookAroundCommandSpec(skyline(bot, { getPerception: () => handle.perception })), { action: true });

    // The idle look-around in place of the stock one, in the same place and under the same name, keeping its
    // switch: it looks about the whole circle in turn, and at mobs as a person does, not at one forever.
    if (bot.modes?.exists?.('idle_staring')) {
        const idle = createIdleLook();
        idle.mode.on = bot.modes.isOn('idle_staring');
        ctx.register(MODES, idle.mode, { replace: true });
    }

    agent.fairPlay = handle;
    ctx.own(() => { if (agent.fairPlay === handle) delete agent.fairPlay; });
    console.log(`[fair play] ${policy.mode} mode is on.`);
    const profile = agent.prompter?.profile ?? {};
    if (config.allow_vision && !cameraIsFair(profile, config))
        console.warn('[fair play] The camera is off (!lookAtPlayer, !lookAtPosition and native_vision): it draws dark caves and night as if in daylight.');
    return handle;
}

// !lookAround: an action, so that it takes over from what the bot was doing, as turning round does.
const lookAroundCommandSpec = landInView => ({
    name: '!lookAround',
    description: 'Turn round and look every way: who is about, how the land lies, what stands there. You see only what is in front of you; this looks at the rest, so that searches know of it.',
    // What an action says is what it logs.
    perform: asAction('lookAround', async agent => skills.log(agent.bot, await lookAroundCommand(agent.bot, {
        round: createRound(agent.bot, landInView), more: since => run(agent, LOOK_ROUND, () => [], { since }),
    }))),
});

