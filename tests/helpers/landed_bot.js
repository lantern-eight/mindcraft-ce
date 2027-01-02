// SPDX-License-Identifier: CC0-1.0
// A bot in the real player physics on a world of a few blocks, moved a tick at a time the way the game does it: the
// walk (as the pathfinder) asks for its look and keys, the pacer steers them, then the physics moves the bot.
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { Vec3 } from 'vec3';
import { startTickPhase } from '../../src/utils/tick.js';
import { paceLooks, CONTROLLER_DEGREES_PER_SECOND } from '../../src/agent/fairplay/turn_speed.js';
import { attach } from './attach.js';
import { installReflexes } from './tick_reflexes.js';

const VERSION = '1.21.11';

/**
 * A bot standing at x (its feet at y 70, z 5.5), facing east, sliding east with `speed` blocks a tick.
 * @param {object} options
 * @param {Array} options.floor - the blocks of the world: [x, z], [x, z, y] or [x, z, y, name, properties]; grass at
 *   y 69 unless said
 * @param {number} options.x
 * @param {number} options.speed
 * @param {boolean} [options.reflexes] - whether the reflexes run too, before the pacer, as on a whole bot
 * @param {object} [options.methods] - more of a bot, there before the pacer is installed (its clicks)
 */
export function landedBot({ floor, x, speed, reflexes = false, methods = {} }) {
    const require = createRequire(import.meta.url);
    const registry = require('minecraft-data')(VERSION);
    const Block = require('prismarine-block')(registry);
    const Chunk = require('prismarine-chunk')(registry);
    const World = require('prismarine-world')(registry);
    const { Physics, PlayerState } = require('prismarine-physics');
    const world = new World(null).sync;
    const chunk = new Chunk({ minY: -64, worldHeight: 384 });
    for (const [bx, bz, by = 69, name = 'grass_block', properties = null] of floor) {
        const stateId = properties ? Block.fromProperties(name, properties, 0).stateId : registry.blocksByName[name].defaultState;
        chunk.setBlockStateId(new Vec3(bx, by, bz), stateId);
    }
    world.setColumn(0, 0, chunk);
    const events = new EventEmitter();
    const bot = {
        registry, version: VERSION, majorVersion: '1.21', supportFeature: registry.supportFeature, world,
        game: { minY: -64, height: 384, gameMode: 'survival', dimension: 'overworld' },
        food: 20, entities: {}, jumpTicks: 0, jumpQueued: false, fireworkRocketDuration: 0, heldItem: null,
        inventory: { slots: new Array(46).fill(null) },
        entity: { position: new Vec3(x, 70, 5.5), velocity: new Vec3(speed, -0.0784, 0), yaw: -Math.PI / 2, pitch: 0,
            height: 1.8, width: 0.6, eyeHeight: 1.62, onGround: true, isInWater: false, isInLava: false, isInWeb: false,
            isCollidedHorizontally: false, isCollidedVertically: true, elytraFlying: false, effects: {}, attributes: {} },
        controlState: { forward: false, back: false, left: false, right: false, jump: false, sprint: false, sneak: false },
        blockAt: pos => world.getBlock(pos.floored()),
        look: async (yaw, pitch) => { bot.entity.yaw = yaw; bot.entity.pitch = pitch; },
        on: events.on.bind(events), off: events.off.bind(events), once: events.once.bind(events), removeListener: events.off.bind(events),
        ...methods,
    };
    bot.setControlState = (control, on) => { const was = bot.controlState[control]; bot.controlState[control] = on; if (control === 'jump' && on && !was) bot.jumpQueued = true; };
    bot.getControlState = control => bot.controlState[control];
    bot.clearControlStates = () => { for (const control of Object.keys(bot.controlState)) bot.setControlState(control, false); };
    startTickPhase(bot, 'early');
    startTickPhase(bot, 'late');
    if (reflexes) installReflexes(bot);
    const physics = Physics(registry, world);
    // The pathfinder sets its keys on the tick, after what runs early in it and before the pacer.
    let walk = null;
    events.on('physicsTick', () => walk?.());
    const waiting = [];
    const pacer = attach(bot, ctx => paceLooks(ctx, { getSpeed: () => CONTROLLER_DEGREES_PER_SECOND, wait: () => new Promise(resolve => waiting.push(resolve)) }));
    /** The keys held, joined with a plus. */
    const pressed = () => Object.keys(bot.controlState).filter(k => bot.controlState[k]).join('+');
    /** The physics moves the bot by the keys as they are. */
    const move = async () => {
        const state = new PlayerState(bot, { ...bot.controlState });
        if (bot.jumpQueued) state.control.jump = true;
        bot.jumpQueued = false;
        physics.simulatePlayer(state, world).apply(bot);
        const next = waiting.splice(0);
        for (const resolve of next) resolve();
        await new Promise(r => setImmediate(r));
    };
    /** One game tick without the move. `sets`: sets the keys on it, as the pathfinder does. */
    const tick = (sets = null) => {
        walk = sets;
        try { events.emit('physicsTick'); } finally { walk = null; }
    };
    // The walk's next move is a sprinting jump a quarter turn to the left of the way the bot faces.
    const heading = bot.entity.yaw + Math.PI / 2;
    /**
     * One game tick: whoever sets keys sets them, then the bot moves. Returns the keys it moved with. `dropped`: the
     * pathfinder has dropped its path and asks for nothing, as while it plans another.
     */
    const walkTick = async ({ dropped = false } = {}) => {
        tick(dropped ? null : () => {
            void bot.look(heading, 0);
            bot.setControlState('forward', true);
            bot.setControlState('sprint', true);
            bot.setControlState('jump', true);
        });
        const keys = pressed();
        await move();
        return keys;
    };
    return { bot, pacer, walkTick, move, pressed, tick };
}
