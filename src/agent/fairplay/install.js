// SPDX-License-Identifier: CC0-1.0
// Turns fair play on for one agent. Called once from agent.js, right after the modes are set up.
//
// What it installs, in order:
//   1. Mode lock: cheat mode can't be switched on by the model (!setMode), a player in chat, a profile,
//      or generated code. The server would refuse a non-operator's /tp anyway; the lock keeps the commands
//      from being sent at all.
//   2. Chat guard: slash commands other than a short allowlist (whispers) are dropped before they reach
//      the server. This also catches CE's login-time /skin command and any cheat branch a port forgets.
//   3. Permission watch: if the server makes the bot an operator or puts it outside survival, strict fair
//      play stops acting and says why, instead of quietly playing with powers a survival player lacks.
//   4. On spawn (and on every respawn, since the dimension may change): the perception service, with
//      world memory for this world and dimension when it is on, and the fair query provider for world.js.
//   5. Reach guard, on the first spawn: the bot's click, dig, place and hit methods only work on targets
//      within a player's reach and in view.
//   6. For the model: a sentence added to an empty-handed search explaining that "not found" now means
//      "not seen".
//   7. World memory, when `world_memory` is on: the bot remembers every block it has seen, things,
//      places, a trail and changes (src/agent/memory/). It adds !recall, !places and !namePlace, and
//      saved places move into it. With it off, the bot knows only what it touches and sees now.
//   8. Fair legs, on the first spawn: the pathfinder plans its routes over what the bot has seen, not
//      over every loaded block (fair_legs.js).
//   9. Digging down, on each spawn: `digDown` digs a staircase instead of a shaft (stairs_down.js).
//  10. A wiring check on each spawn: a block buried under the bot must be unknown to world.js. If it
//      isn't, fair play is not in the way and every action is refused (wiring_check.js).
// With `fair_play: "off"` (the default when the setting is absent) nothing is installed.
import settings from '../settings.js';
import { resolvePolicy } from './policy.js';
import { createPerception } from './perception.js';
import { editionOf } from '../edition/index.js';
import { fairQueries, registerFairPlay } from './fair_queries.js';
import { setWorldQueries, worldQueries } from '../library/world_queries.js';
import { checkFairWiring } from './wiring_check.js';
import { createCodeRunner } from './code_runner.js';
import { createReachGuard, installReachGuard } from './reach_guard.js';
import { installWalkingGaze } from './walking_gaze.js';
import { installTurnSpeed } from './turn_speed.js';
import { installDigAim } from './dig_aim.js';
import { lookAround, lookAroundCommand, lookBeforeSearching, watchLooks } from './look_around.js';
import { setSearchLook } from '../library/search_look.js';
import { setDropLook } from '../library/drop_look.js';
import { lookForMissingDrop } from './missing_drop.js';
import { createIdleLook } from './idle_look.js';
import { registerMode } from '../modes.js';
import { setAttackReach, setFaceBeforeHit } from '../library/attack_reach.js';
import { setDigDownWay } from '../library/dig_down_way.js';
import { digStairsDown } from '../library/stairs_down.js';
import { installFairLegs } from './fair_legs.js';
import { installCorridors } from '../corridor/install.js';
import { farView } from './skyline.js';
import { withSearchHint } from './commands.js';
import { attachWorldMemory, placeBank } from '../memory/install.js';
import { adoptFormerScope } from '../memory/files.js';
import { forgetPlaceCommand, goToPlace, namePlaceCommand, placesCommand, recallCommand, rememberToldPlaceCommand, tellWaypoint, withNotes } from '../memory/commands.js';
import { waypointListener } from '../memory/waypoints.js';
import { requestWatcher } from '../storage/asker.js';
import { blacklistCommands, getCommand, registerCommand } from '../commands/index.js';
import * as skills from '../library/skills.js';
import * as worldModule from '../library/world.js';
import Vec3 from 'vec3';
import pf from 'mineflayer-pathfinder';

/**
 * Locks cheat mode off on a ModeController instance (bot.modes). Returns false from setOn when it
 * refuses, so callers like !setMode can say so honestly.
 */
export function lockModes(modes, policy, warn = console.warn) {
    if (policy.cheat_mode === true) return;
    const setOn = modes.setOn.bind(modes);
    const loadJson = modes.loadJson.bind(modes);
    modes.setOn = (name, on) => {
        if (name === 'cheat' && on) {
            warn('[fair play] Refused to turn on cheat mode.');
            return false;
        }
        return setOn(name, on);
    };
    modes.loadJson = json => loadJson(json?.cheat ? { ...json, cheat: false } : json);
    if (modes.isOn('cheat')) {
        warn('[fair play] The profile turned cheat mode on; fair play turned it back off.');
        setOn('cheat', false);
    }
}

/** Decides whether a chat message may be sent: plain chat always, slash commands only from the allowlist. */
export function makeChatGuard(policy) {
    const allowed = new Set(policy.slash_allowlist.map(c => c.toLowerCase()));
    return message => {
        const text = String(message);
        // mineflayer sends a message as a command only when its very first character is '/'.
        if (policy.slash_commands === true || !text.startsWith('/')) return { allowed: true };
        const command = text.slice(1).split(/\s+/)[0].toLowerCase().replace(/^minecraft:/, '');
        if (allowed.has(command)) return { allowed: true };
        return { allowed: false, reason: `Slash commands are off in fair play (/${command} was not sent).` };
    };
}

/** Wraps the real bot.chat with the chat guard. Blocked messages are dropped with a warning. */
export function guardChat(bot, chatGuard, warn = console.warn) {
    const chat = bot.chat;
    bot.chat = function (message, ...rest) {
        const verdict = chatGuard(message);
        if (!verdict.allowed) { warn(`[fair play] ${verdict.reason}`); return; }
        return chat.call(this, message, ...rest);
    };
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

/**
 * The memory scope: which world, and which dimension of it, the bot is in. Memory and the chest book are kept
 * one per scope.
 *
 * A world is named by the `world_id` setting, or else by its seed as the server shares it (hashed). Not by
 * the server's address: a world opened to LAN gets a new port every session, and memory keyed by the address
 * started empty each time, losing chest owners players had told the bot about, which it can't see again for
 * itself. Only when there is no seed to go by (some servers hide it by sending zero) is the address used, as
 * the one thing that tells worlds apart.
 */
export function scopeOf(bot, config = settings) {
    const dimension = bot.game?.dimension || 'unknown';
    const seed = bot.worldIdentity && !/^[0,]+$/.test(String(bot.worldIdentity)) ? String(bot.worldIdentity) : null;
    const world = config.world_id || seed;
    return world ? `world:${world}/${dimension}` : `${config.host}:${config.port}/unknown/${dimension}`;
}

/**
 * Whether `old` is how `scope` used to be written, before scopes left out the address:
 * `host:port/<world>/<dimension>` for the same world and dimension, at any address.
 */
export function isFormerScope(old, scope) {
    const match = /^world:(.+)\/([^/]+)$/.exec(scope);
    if (!match || old.startsWith('world:')) return false;
    const [, world, dimension] = match;
    return old.endsWith(`/${world}/${dimension}`) && old.slice(0, -(world.length + dimension.length + 2)).includes(':');
}

/**
 * @param {object} agent - the CE Agent, after initModes
 * @param {object} [options.wiringWorld] - what the wiring check asks; world.js, or a stand-in in tests
 * @returns {object|null} the fair-play handle (also stored on agent.fairPlay), or null when off
 */
export function installFairPlay(agent, { config = settings, saveEveryMs = 60_000, memoryDir = null, perceptionOptions = {},
    wiringWorld = worldModule } = {}) {
    const policy = resolvePolicy({ ...config, ...(agent.prompter?.profile ?? {}) });
    const narrowView = (policy.fov_degrees ?? 360) < 360 && policy.sight !== 'all';
    if (policy.mode === 'off') return null;
    const bot = agent.bot;
    const chatGuard = makeChatGuard(policy);
    const say = message => { try { agent.openChat?.(message); } catch { /* chat may not be ready yet */ } };

    lockModes(bot.modes, policy);
    // mineflayer injects its plugins (bot.chat included) on 'inject_allowed', a tick after createBot
    // returns, and that injection would overwrite a wrapper installed earlier. So guard chat once the
    // plugins are in; our listener runs after mineflayer's own because it was registered later.
    if (typeof bot.chat === 'function') guardChat(bot, chatGuard);
    else bot.once('inject_allowed', () => guardChat(bot, chatGuard));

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
            if (!reason) return withNotes(withSearchHint(await runAction(label, fn, options), { remembers: worldMemory }), handle.memory);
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
        perception: null,
        memory: null, recorder: null, navigator: null, scope: null, // world memory, when `world_memory` is on
        legs: null, // route planning over what the bot has seen, unless the policy says `route_planning: "all"`
        get violation() { return violation ?? wiringBroken; },
        wiring: null, // the last wiring check's result: { status: 'ok' | 'broken' | 'skipped', reason }
        // The reach guard wraps the bot's own methods (see reach_guard.js), so it covers skills and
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

    // The shipped settings turn world memory on. A config that leaves the key out gets none, the same
    // way a config that leaves `fair_play` out gets no fair play: the bot then knows only what is in view.
    const worldMemory = config.world_memory === true;
    const worldDir = memoryDir ?? `./bots/${agent.name}/memory`;
    // Saving on the timer gets a few milliseconds and carries on next time; the save at the end takes all it needs.
    const saveMap = ({ budgetMs = 8 } = {}) => {
        try {
            handle.memory?.save({ budgetMs });
        } catch (error) { console.warn('[fair play] Could not save what the bot remembers:', error.message); }
    };

    // Each spawn may be a new dimension (or a new world identity), and each scope has its own memory.
    const onSpawn = () => {
        permissions.check();
        const scope = scopeOf(bot, config);
        if (handle.scope === scope && handle.perception) return;
        saveMap({ budgetMs: Infinity });
        handle.recorder?.stop();
        handle.perception?.stop();
        handle.scope = scope;
        if (worldMemory) {
            // Memory kept under this world's old name (scopes once included the address) is brought along.
            adoptFormerScope(worldDir, scope, { isFormer: old => isFormerScope(old, scope), say: note => console.log(`[world memory] ${note}`) });
            // Perception answers from world memory for what is out of sight.
            Object.assign(handle, attachWorldMemory({ bot, policy, scope, baseDir: worldDir, perceptionOptions }));
            handle.recorder.start();
        } else {
            handle.perception = createPerception({ bot, policy, ...perceptionOptions });
        }
        handle.perception.onHeard(sound => { for (const listener of heardListeners) listener(sound); });
        handle.perception.start();
        registerFairPlay(bot, { perception: handle.perception, policy });
        setWorldQueries(fairQueries);
        // By the first spawn the bot's plugins are loaded, so its methods exist to be wrapped.
        // A dig the pathfinder asks for aims at the nearest part of the block, as a player does, not its middle.
        // Before the reach guard wraps dig, so the guard's checks come first.
        installDigAim(bot);
        handle.reach ??= createReachGuard({ policy, getPerception: () => handle.perception, getRegistry: () => bot.registry });
        installReachGuard(bot, handle.reach);
        // Through a player's screen the bot looks a little down as it walks, at the ground it is about to
        // step on, instead of level over it.
        installWalkingGaze(bot, { getScreen: () => handle.perception?.screenNow?.() ?? null });
        // Every turn of the head at the policy's speed, a step each game tick, so no look is a free look round.
        installTurnSpeed(bot, { getSpeed: () => policy.turn_speed });
        // Which ways the bot has looked lately, for looking round before a search gives up, and when idle.
        handle.looks = watchLooks(bot, { getScreen: () => handle.perception?.screenNow?.() ?? null });
        // And a skill that searches looks round before it gives up, or walks off to a far find.
        setSearchLook(bot, lookBeforeSearching);
        // And gathering looks where a block was when its drop didn't come, stepping over to the hole if need be:
        // a drop out of view is never picked up.
        setDropLook(bot, lookForMissingDrop);
        // A single hit walks within the reach the guard allows first, instead of swinging from where the
        // stock skill would and being refused.
        setAttackReach(bot, entity => handle.reach.withinReach(entity));
        // And faces the mob before it swings, as a player does: the hit needs it in view.
        setFaceBeforeHit(bot, entity => bot.lookAt(entity.position.offset(0, (entity.height ?? 1) * 0.6, 0), true));
        // Digging down goes as a staircase, so each block the bot stands on next is in view first. The
        // stock way reads the blocks under the floor, which only a bot that sees everything could.
        if (policy.sight !== 'all') setDigDownWay(bot, (b, distance) => digStairsDown(b, distance, { breakBlockAt: skills.breakBlockAt, log: skills.log }));
        // And the pathfinder is there to be told what the bot has seen. The legs ask for perception each
        // time they need it, so they keep working when a new dimension brings a new one.
        if (policy.route_planning === 'seen' && bot.pathfinder) {
            handle.legs ??= installFairLegs(bot, { getPerception: () => handle.perception, getEntities: () => fairQueries.entities(bot) });
            // A long walk on those legs is planned along a corridor, when `corridors` is on.
            handle.corridors ??= installCorridors(bot, {
                config, getMemory: () => handle.memory, farView: farView(bot, { getPerception: () => handle.perception }),
                // Every way afresh: a way the bot faced a moment ago was not looked at for the land far off.
                lookRound: (b, each) => lookAround(b, { since: Date.now(), each }),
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
        const result = checkFairWiring({ bot, perception, world: wiringWorld, queries: worldQueries() });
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

    const saveTimer = setInterval(saveMap, saveEveryMs);
    saveTimer.unref?.();
    bot.on('end', () => { clearInterval(saveTimer); handle.legs?.stop(); handle.recorder?.stop(); handle.perception?.stop(); saveMap({ budgetMs: Infinity }); });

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

    // The model's ways to ask what the bot remembers.
    if (worldMemory) {
        // The map's !recall gives way to memory's, which passes it the questions put as a spot.
        if (getCommand('!recall') && getCommand('!recall') !== recallCommand) blacklistCommands(['!recall']);
        registerCommand(recallCommand);
        registerCommand(placesCommand);
        registerCommand(namePlaceCommand);
        // Places a player told the bot of. Who is behind each request is kept, so only a player can tell
        // (the model acting on its own idea can't make one up) and the place records who said so.
        const watcher = requestWatcher(agent);
        handle.asker = () => watcher.behind();
        registerCommand(rememberToldPlaceCommand);
        registerCommand(forgetPlaceCommand);
        registerCommand(goToPlaceCommandSpec, { action: true });
        // A waypoint a player shares from a map mod is them telling where a place is: saved at once, answered
        // in a line of chat, and noted for the model, with no model call to read it.
        handle.waypoints = waypointListener(agent, (player, waypoint) => {
            const reply = tellWaypoint({ memory: handle.memory, here: agent.bot?.entity?.position, scope: handle.scope,
                baseDir: worldDir, player, waypoint });
            if (!reply) return false;
            try { agent.openChat?.(reply); } catch { /* chat may not be ready yet */ }
            return true;
        });
        // Saved places (!rememberHere, !goToRememberedPlace) now live in world memory, as places.
        if (agent.memory_bank) agent.memory_bank = placeBank(() => handle.memory, agent.memory_bank);
    }
    agent.fairPlay = handle;
    console.log(`[fair play] ${policy.mode} mode is on.`);
    return handle;
}

// !lookAround: an action, so that it takes over from what the bot was doing, as turning round does.
const lookAroundCommandSpec = {
    name: '!lookAround',
    description: 'Turn round and look every way. You see only what is in front of you; this looks at the rest, so it is known in !entities, !nearbyBlocks and searches.',
    // What an action says is what it logs.
    perform: asAction('lookAround', async agent => skills.log(agent.bot, await lookAroundCommand(agent.bot))),
};

/**
 * Walks to a place's spot. A told place may have no height: then anywhere at that x and z will do, and
 * the pathfinder finds the ground. Ordinary travel plans the way, through the trail where it leads there.
 */
async function walkToSpot(bot, spot) {
    if (spot.y !== null) return skills.goToPosition(bot, spot.x, spot.y, spot.z, 2);
    try {
        await skills.goToGoal(bot, new pf.goals.GoalNearXZ(spot.x, spot.z, 2));
    } catch (error) {
        skills.log(bot, `Pathfinding stopped: ${error.message}.`);
        return false;
    }
    const p = bot.entity.position;
    return Math.hypot(p.x - spot.x, p.z - spot.z) <= 3;
}

// !goToPlace: an action, as walking is. After arriving at a told spot it lets the look-around the arrival
// started finish, so the place is checked against what the bot saw there.
const goToPlaceCommandSpec = {
    name: '!goToPlace',
    description: 'Go to a place you know by name: one you found, named, or were told of (see !places). A told place is confirmed once you see it.',
    params: { 'name': { type: 'string', description: 'The name of the place.' } },
    perform: asAction('goToPlace', async (agent, name) => skills.log(agent.bot, await goToPlace(agent, name, {
        goTo: walkToSpot,
        settle: async () => {
            // The look-around starts on the recorder's next slice after the bot stops; give it that, then let it finish.
            await new Promise(r => setTimeout(r, 400));
            const recorder = agent.fairPlay?.recorder;
            for (let waited = 0; recorder?.busy && waited < 5000 && !agent.bot.interrupt_code; waited += 100) await new Promise(r => setTimeout(r, 100));
        },
    }))),
};

/** Runs a command's work as one of the bot's actions, as the built-in action commands do. */
function asAction(label, fn) {
    const run = async (agent, args, structured) => {
        const result = await agent.actions.runAction(`action:${label}`, () => fn(agent, ...args), { timeout: -1 });
        if (structured) return result;
        if (result.interrupted && !result.timedout) return;
        return result.message;
    };
    const perform = (agent, ...args) => run(agent, args, false);
    perform.structured = (agent, ...args) => run(agent, args, true);
    return perform;
}
