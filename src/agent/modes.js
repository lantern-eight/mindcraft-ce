import * as skills from './library/skills.js';
import * as world from './library/world.js';
import * as mc from '../utils/mcdata.js';
import settings from './settings.js'
import { heldFrom } from './action_hold.js'; // fork hook (docs/core-hooks.md)
import { editionOf } from './edition/index.js'; // fork hook (docs/core-hooks.md)
import { tellOfInterruption } from './turn/interruption.js'; // fork hook (docs/core-hooks.md)
import { sparedBy } from './library/mob_rule.js'; // fork hook (docs/core-hooks.md)

// What modes say goes to game chat at most once every 2 seconds, and the same line at most once every
// 30 seconds. Modes update every 300 ms and a reflex that keeps failing fires again on each update, while
// a server kicks a client for spam at about ten messages faster than one a second. The behavior log
// keeps every line.
const NARRATION_INTERVAL_MS = 2000;
import { selfPrompterOf } from './self_prompting/points.js';
const NARRATION_REPEAT_MS = 30000;
const narrationByAgent = new WeakMap();

async function say(agent, message) {
    agent.bot.modes.behavior_log += message + '\n';
    if (agent.shut_up || !settings.narrate_behavior) return;
    const now = Date.now();
    let narration = narrationByAgent.get(agent);
    if (!narration) {
        narration = { lastSent: -Infinity, sentAt: new Map() };
        narrationByAgent.set(agent, narration);
    }
    if (now - narration.lastSent < NARRATION_INTERVAL_MS) return;
    for (const [line, sentAt] of narration.sentAt) {
        if (now - sentAt >= NARRATION_REPEAT_MS) narration.sentAt.delete(line);
    }
    if (narration.sentAt.has(message)) return;
    narration.lastSent = now;
    narration.sentAt.set(message, now);
    agent.openChat(message);
}

// a mode is a function that is called every tick to respond immediately to the world
// it has the following fields:
// on: whether 'update' is called every tick
// active: whether an action has been triggered by the mode and hasn't yet finished
// paused: whether the mode is paused by another action that overrides the behavior (eg followplayer implements its own self defense)
// update: the function that is called every tick (if on is true)
// when a mode is active, it will trigger an action to be performed but won't wait for it to return output

// the order of this list matters! first modes will be prioritized
// while update functions are async, they should *not* be awaited longer than ~100ms as it will block the update loop
// to perform longer actions, use the execute function which won't block the update loop
const modes_list = [
    {
        name: 'self_preservation',
        description: 'Respond to drowning, burning, and damage at low health. Interrupts all actions.',
        interrupts: ['all'],
        on: true,
        active: false,
        fall_blocks: ['sand', 'gravel', 'concrete_powder'], // includes matching substrings like 'sandstone' and 'red_sand'
        update: async function (agent) {
            const bot = agent.bot;
            let block = bot.blockAt(bot.entity.position);
            let blockAbove = bot.blockAt(bot.entity.position.offset(0, 1, 0));
            if (!block) block = {name: 'air'}; // hacky fix when blocks are not loaded
            if (!blockAbove) blockAbove = {name: 'air'};
            // Water, lava and fire by their Java names (edition seam): Bedrock's spreading water is "flowing_water".
            const here = mc.javaNameOf(block.name), above = mc.javaNameOf(blockAbove.name);
            if (above === 'water') {
                // does not call execute so does not interrupt other actions
                if (!bot.pathfinder.goal) {
                    bot.setControlState('jump', true);
                }
            }
            else if (this.fall_blocks.some(name => blockAbove.name.includes(name))) {
                execute(this, agent, async () => {
                    // Sand or gravel in the bot's head smothers it, and stepping away needs a way out it may not
                    // have. A player digs it out of their face first (by hand it's quick), then steps out from
                    // under whatever more may fall.
                    const head = blockAbove.position;
                    if (head && blockAbove.boundingBox === 'block') {
                        try {
                            await skills.breakBlockAt(bot, head.x, head.y, head.z);
                        } catch (error) {
                            if (bot.interrupt_code) throw error;
                        }
                    }
                    await skills.moveAway(bot, 2);
                });
            }
            else if (here === 'lava' || here === 'fire' ||
                above === 'lava' || above === 'fire') {
                say(agent, 'I\'m on fire!');
                // if you have a water bucket, use it
                let waterBucket = bot.inventory.findInventoryItem('water_bucket');
                if (waterBucket) {
                    execute(this, agent, async () => {
                        let success = await skills.placeBlock(bot, 'water_bucket', block.position.x, block.position.y, block.position.z);
                        if (success) say(agent, 'Placed some water, ahhhh that\'s better!');
                    });
                }
                else {
                    execute(this, agent, async () => {
                        let waterBucket = bot.inventory.findInventoryItem('water_bucket');
                        if (waterBucket) {
                            let success = await skills.placeBlock(bot, 'water_bucket', block.position.x, block.position.y, block.position.z);
                            if (success) say(agent, 'Placed some water, ahhhh that\'s better!');
                            return;
                        }
                        let nearestWater = world.getNearestBlock(bot, 'water', 20);
                        if (nearestWater) {
                            const pos = nearestWater.position;
                            let success = await skills.goToPosition(bot, pos.x, pos.y, pos.z, 0.2);
                            if (success) say(agent, 'Found some water, ahhhh that\'s better!');
                            return;
                        }
                        await skills.moveAway(bot, 5);
                    });
                }
            }
            else if (!skills.isFleeing(bot) && Date.now() - bot.lastDamageTime < 3000 &&
                (bot.health < 5 || bot.lastDamageTaken >= bot.health)) {
                say(agent, 'I\'m dying!');
                execute(this, agent, async () => {
                    await skills.moveAway(bot, 20);
                });
            }
            else if (agent.isIdle()) {
                bot.clearControlStates(); // clear jump if not in danger or doing anything else
            }
        }
    },
    {
        name: 'unstuck',
        description: 'Attempt to get unstuck when in the same place for a while. Interrupts some actions.',
        interrupts: ['all'],
        on: true,
        active: false,
        max_stuck_time: 20,
        update: async function (agent) {
            if (agent.isIdle() || !agent.actions.executing || agent.actions.handlesStuck) return;
            // These actions handle their own stuck detection without teleporting.
            if (['action:walkToCoordinates', 'action:observeFrom'].includes(agent.actions.currentActionLabel)) return;
            const bot = agent.bot;
            agent.actions.progress?.observe(bot);
            if (!agent.actions.progress || agent.actions.progress.healthy(this.max_stuck_time*1000)) return;
            say(agent, 'I\'m stuck!');
            execute(this, agent, async () => {
                await skills.moveAway(bot, 3);
                say(agent, 'Trying another approach.');
            }, 0.25).catch(error => console.warn('Recovery failed:', error.message));
        }
    },
    {
        name: 'cowardice',
        description: 'Run away from enemies. Interrupts all actions.',
        interrupts: ['all'],
        on: true,
        active: false,
        update: async function (agent) {
            const enemy = world.getNearestEntityWhere(agent.bot, entity => mc.isHostile(entity), 16);
            if (enemy && await world.isClearPath(agent.bot, enemy)) {
                say(agent, `Aaa! A ${enemy.name.replace("_", " ")}!`);
                execute(this, agent, async () => {
                    await skills.avoidEnemies(agent.bot, 24);
                });
            }
        }
    },
    {
        name: 'self_defense',
        description: 'Attack nearby enemies and retreat from creepers. Interrupts all actions.',
        interrupts: ['all'],
        on: true,
        active: false,
        update: async function (agent) {
            // Fork hook (docs/core-hooks.md, 72): a hostile mob that is someone's is passed over for the nearest one
            // that isn't, and backed away from when every one near is.
            const nearest = world.getNearestEntityWhere(agent.bot, entity => mc.isHostile(entity), 8);
            const enemy = !nearest || nearest.name === 'creeper' || !sparedBy(agent.bot, nearest) ? nearest
                : world.getNearestEntityWhere(agent.bot, entity => mc.isHostile(entity) && !sparedBy(agent.bot, entity), 8) ?? nearest;
            if (enemy && await world.isClearPath(agent.bot, enemy)) {
                const creeper = enemy.name === 'creeper';
                const spared = !creeper && Boolean(sparedBy(agent.bot, enemy));
                say(agent, creeper ? 'Backing away from a creeper!' : spared ? `Backing away from a ${enemy.name} I leave alone!` : `Fighting ${enemy.name}!`);
                execute(this, agent, async () => {
                    if (creeper || spared) await skills.avoidEnemies(agent.bot, 8);
                    else await skills.defendSelf(agent.bot, 8);
                });
            }
        }
    },
    {
        name: 'hunting',
        description: 'Hunt nearby animals when idle.',
        interrupts: ['action:followPlayer'],
        on: true,
        active: false,
        update: async function (agent) {
            // Fork hook (docs/core-hooks.md, 72): an animal that is someone's is not hunted.
            const huntable = world.getNearestEntityWhere(agent.bot, entity => mc.isHuntable(entity) && !sparedBy(agent.bot, entity), 8);
            if (huntable && await world.isClearPath(agent.bot, huntable)) {
                execute(this, agent, async () => {
                    say(agent, `Hunting ${huntable.name}!`);
                    await skills.attackEntity(agent.bot, huntable);
                });
            }
        }
    },
    {
        name: 'item_collecting',
        description: 'Collect nearby items when idle.',
        interrupts: ['action:followPlayer'],
        on: true,
        active: false,

        wait: 2, // number of seconds to wait after noticing an item to pick it up
        prev_item: null,
        noticed_at: -1,
        update: async function (agent) {
            let item = world.getNearestEntityWhere(agent.bot, entity => entity.name === 'item', 8);
            let empty_inv_slots = agent.bot.inventory.emptySlotCount();
            if (item && item !== this.prev_item && await world.isClearPath(agent.bot, item) && empty_inv_slots > 1) {
                if (this.noticed_at === -1) {
                    this.noticed_at = Date.now();
                }
                if (Date.now() - this.noticed_at > this.wait * 1000) {
                    say(agent, `Picking up item!`);
                    this.prev_item = item;
                    execute(this, agent, async () => {
                        await skills.pickupNearbyItems(agent.bot);
                    });
                    this.noticed_at = -1;
                }
            }
            else {
                this.noticed_at = -1;
            }
        }
    },
    {
        name: 'torch_placing',
        description: 'Place torches when idle and there are no torches nearby.',
        interrupts: ['action:followPlayer'],
        on: true,
        active: false,
        cooldown: 5,
        last_place: Date.now(),
        update: function (agent) {
            if (world.shouldPlaceTorch(agent.bot)) {
                if (Date.now() - this.last_place < this.cooldown * 1000) return;
                execute(this, agent, async () => {
                    const pos = agent.bot.entity.position;
                    await skills.placeBlock(agent.bot, 'torch', pos.x, pos.y, pos.z, 'bottom', true);
                });
                this.last_place = Date.now();
            }
        }
    },
    {
        name: 'elbow_room',
        description: 'Move away from nearby players when idle.',
        interrupts: ['action:followPlayer'],
        on: true,
        active: false,
        distance: 0.5,
        update: async function (agent) {
            const player = world.getNearestEntityWhere(agent.bot, entity => entity.type === 'player', this.distance);
            if (player) {
                execute(this, agent, async () => {
                    // wait a random amount of time to avoid identical movements with other bots
                    const wait_time = Math.random() * 1000;
                    await new Promise(resolve => setTimeout(resolve, wait_time));
                    if (player.position.distanceTo(agent.bot.entity.position) < this.distance) {
                        await skills.moveAwayFromEntity(agent.bot, player, this.distance);
                    }
                });
            }
        }
    },
    {
        name: 'idle_staring',
        description: 'Animation to look around at entities when idle.',
        interrupts: [],
        on: true,
        active: false,

        staring: false,
        last_entity: null,
        next_change: 0,
        update: function (agent) {
            const entity = world.getNearestEntityWhere(agent.bot, () => true, 10);
            let entity_in_view = entity && entity.position.distanceTo(agent.bot.entity.position) < 10 && entity.name !== 'enderman';
            if (entity_in_view && entity !== this.last_entity) {
                this.staring = true;
                this.last_entity = entity;
                this.next_change = Date.now() + Math.random() * 1000 + 4000;
            }
            if (entity_in_view && this.staring) {
                // Fork hook: a baby's age as the edition keeps it, not Java's metadata entry 16 (docs/core-hooks.md, 13)
                let isbaby = entity.type !== 'player' && editionOf(agent.bot.registry).isBaby(entity, agent.bot.registry);
                let height = isbaby ? entity.height/2 : entity.height;
                agent.bot.lookAt(entity.position.offset(0, height, 0));
            }
            if (!entity_in_view)
                this.last_entity = null;
            if (Date.now() > this.next_change) {
                // look in random direction
                this.staring = Math.random() < 0.3;
                if (!this.staring) {
                    const yaw = Math.random() * Math.PI * 2;
                    const pitch = (Math.random() * Math.PI/2) - Math.PI/4;
                    agent.bot.look(yaw, pitch, false);
                }
                this.next_change = Date.now() + Math.random() * 10000 + 2000;
            }
        }
    },
    {
        name: 'cheat',
        description: 'Use cheats to instantly place blocks and teleport.',
        interrupts: [],
        on: false,
        active: false,
        update: function (agent) { /* do nothing */ }
    }
];

// Whether the bot is dead, or respawning with no health yet. A dead bot has nothing for a mode to answer:
// the danger that killed it is gone, and an action started now would only run once it respawns.
function isDead(bot) {
    return bot.isAlive === false || bot.health <= 0;
}

async function execute(mode, agent, func, timeout=-1) {
    // A mode's update may have been waiting on something when the bot died.
    if (isDead(agent.bot)) return;
    if (selfPrompterOf(agent).isActive())
        selfPrompterOf(agent).stopLoop();
    let interrupted_action = agent.actions.currentActionLabel;
    mode.active = true;
    let code_return = await agent.actions.runAction(`mode:${mode.name}`, async () => {
        await func();
    }, { timeout });
    mode.active = false;
    console.log(`Mode ${mode.name} finished executing, code_return: ${code_return.message}`);

    // Fork hook (docs/core-hooks.md): whether the model is prompted to respond to the interruption, and in what
    // words, is decided in one place for the modes and the reflexes.
    tellOfInterruption(agent, { action: interrupted_action, by: mode.name, result: code_return });
}

// Fork hook (docs/core-hooks.md, 69): each agent has its own modes. modes_list above is Mindcraft-CE's, the
// pattern: an agent's mode controller starts with a copy of each, so a mode's state (on, paused, active, and
// what its update keeps) is that agent's, and what a module adds goes into that agent's list alone. What the
// controller keeps is out of reach of the controller object itself, which generated code is handed: the
// agent, the list and the profile's word on each mode live here, by controller.
/** Controller -> { agent, list, byName, replaced, loaded }. */
const states = new WeakMap();
const stateOf = controller => {
    const state = states.get(controller);
    if (!state) throw new Error('These are not an agent\'s modes (initModes makes them)');
    return state;
};

/**
 * Fork hook (docs/core-hooks.md): adds a mode from a module of its own to an agent's modes, at a chosen place in
 * the list. The place is its priority, as for the modes above: `before` or `after` names the mode it goes next
 * to; with neither, or a name that isn't there, it goes last. A mode of the same name is replaced, and with no
 * place given the new one takes the old one's. A profile that already named it decides whether it is on;
 * otherwise it keeps the `on` it was given.
 * @param {object} modes - the agent's mode controller (`agent.bot.modes`)
 * @param {object} mode - shaped like the modes in modes_list
 * @param {{before?: string, after?: string}} [where]
 */
export function registerMode(modes, mode, { before = null, after = null } = {}) {
    const { list, byName, replaced, loaded } = stateOf(modes);
    const old = list.findIndex(m => m.name === mode.name);
    if (old >= 0) {
        if (list[old] !== mode) replaced.set(mode, list[old]);
        list.splice(old, 1);
    }
    const next_to = list.findIndex(m => m.name === (before ?? after));
    const at = next_to < 0 ? (old >= 0 && !before && !after ? old : list.length) : before ? next_to : next_to + 1;
    mode.active = false;
    mode.paused = false;
    if (loaded[mode.name] !== undefined) mode.on = loaded[mode.name];
    list.splice(at, 0, mode);
    byName.set(mode.name, mode);
}

/**
 * Fork hook (docs/core-hooks.md): takes a mode out that registerMode added, and puts the mode it replaced back
 * in its place. A mode another has replaced is taken out from under that one, so it does not come back when that
 * one goes. A mode that is not there (any more) is left alone.
 * @param {object} modes - the agent's mode controller
 * @param {object} mode
 * @returns {boolean} whether it was taken out
 */
export function unregisterMode(modes, mode) {
    const { list, byName, replaced } = stateOf(modes);
    const at = list.indexOf(mode);
    if (at < 0) {
        for (let above = byName.get(mode?.name); above; above = replaced.get(above)) {
            if (replaced.get(above) !== mode) continue;
            if (replaced.has(mode)) replaced.set(above, replaced.get(mode));
            else replaced.delete(above);
            replaced.delete(mode);
            return true;
        }
        return false;
    }
    list.splice(at, 1);
    byName.delete(mode.name);
    const before = replaced.get(mode);
    if (before) {
        replaced.delete(mode);
        list.splice(at, 0, before);
        byName.set(before.name, before);
    }
    return true;
}

/** Fork hook (docs/core-hooks.md): the mode of an agent's that has a name, or null: for the code that keeps the list. */
export function modeNamed(modes, name) {
    return stateOf(modes).byName.get(name) ?? null;
}

class ModeController {
    /*
    SECURITY WARNING:
    ModesController must be reference isolated. Do not store references to external objects like `agent`.
    This object is accessible by LLM generated code, so any stored references are also accessible.
    This can be used to expose sensitive information by malicious prompters.
    */
    constructor() {
        this.behavior_log = '';
    }

    exists(mode_name) {
        return stateOf(this).byName.get(mode_name) != null;
    }

    setOn(mode_name, on) {
        stateOf(this).byName.get(mode_name).on = on;
    }

    isOn(mode_name) {
        return stateOf(this).byName.get(mode_name).on;
    }

    pause(mode_name) {
        stateOf(this).byName.get(mode_name).paused = true;
    }

    unpause(mode_name) {
        const mode = stateOf(this).byName.get(mode_name);
        //if  unpause func is defined and mode is currently paused
        if (mode.unpause && mode.paused) {
            mode.unpause();
        }
        mode.paused = false;
    }

    unPauseAll() {
        for (let mode of stateOf(this).list) {
            if (mode.paused) console.log(`Unpausing mode ${mode.name}`);
            this.unpause(mode.name);
        }
    }

    getMiniDocs() { // no descriptions
        let res = 'Agent Modes:';
        for (let mode of stateOf(this).list) {
            let on = mode.on ? 'ON' : 'OFF';
            res += `\n- ${mode.name}(${on})`;
        }
        return res;
    }

    getDocs() {
        let res = 'Agent Modes:';
        for (let mode of stateOf(this).list) {
            let on = mode.on ? 'ON' : 'OFF';
            res += `\n- ${mode.name}(${on}): ${mode.description}`;
        }
        return res;
    }

    async update() {
        const { agent, list } = stateOf(this);
        if (isDead(agent.bot)) return;
        if (agent.isIdle()) {
            this.unPauseAll();
        }
        for (let mode of list) {
            if (heldFrom(agent, `mode:${mode.name}`)) continue; // fork hook: a reflex is holding starts (action_hold.js)
            let interruptible = mode.interrupts.some(i => i === 'all') || mode.interrupts.some(i => i === agent.actions.currentActionLabel);
            if (mode.on && !mode.paused && !mode.active && (agent.isIdle() || interruptible)) {
                await mode.update(agent);
            }
            if (mode.active) break;
        }
    }

    flushBehaviorLog() {
        const log = this.behavior_log;
        this.behavior_log = '';
        return log;
    }

    getJson() {
        let res = {};
        for (let mode of stateOf(this).list) {
            res[mode.name] = mode.on;
        }
        return res;
    }

    loadJson(json) {
        const state = stateOf(this);
        state.loaded = { ...state.loaded, ...json }; // fork hook: kept for modes registered later
        for (let mode of state.list) {
            if (json[mode.name] != undefined) {
                mode.on = json[mode.name];
            }
        }
    }
}

export function initModes(agent) {
    // the mode controller is added to the bot object so it is accessible from anywhere the bot is used
    const modes = new ModeController();
    // Fork hook (docs/core-hooks.md, 69): the agent's own copies of the stock modes.
    const list = modes_list.map(mode => ({ ...mode }));
    states.set(modes, { agent, list, byName: new Map(list.map(mode => [mode.name, mode])), replaced: new WeakMap(), loaded: {} });
    agent.bot.modes = modes;
    if (agent.task) {
        agent.bot.restrict_to_inventory = agent.task.restrict_to_inventory;
    }
    let modes_json = agent.prompter.getInitModes();
    if (modes_json) {
        agent.bot.modes.loadJson(modes_json);
    }
}
