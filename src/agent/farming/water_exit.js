// SPDX-License-Identifier: CC0-1.0
// Getting out of a field's water without trampling the farmland beside it.
//
// A walk on a field never plans a step into its water and never jumps, so a bot that slips in off the edge
// it walks along climbs out here, over the farmland's rim.
//
// The game lifts a swimmer who presses against a rim out of the water: a kick upward for every tick spent
// pressed against it, from the moment the rim is no more than 0.6 of a block over the feet. Farmland is
// trampled by a fall of more than half a block, and one kick, taken as low as the game gives it, lifts the
// feet well under that over the rim. The game gives the kick as soon as the rim is within reach of where
// the feet are going, so the lowest kick is the one a slow swimmer gets. So the bot sinks, presses against
// the rim, swims up to just under where the kick can come and creeps up from there, lets go of the keys the
// moment the kick comes, and steps forward once its feet are over the rim. On Java that ends a quarter of a
// block over the farmland. Bedrock's server lifts a swimmer half a block over the rim however the keys are
// held, and a fall of that height tramples now and then (two falls in forty, measured): a cell of farmland
// at worst.

// How high the top of farmland is in its cell, and how far under a rim the game starts to lift a swimmer.
const FARMLAND_TOP = 0.9375, LIFT_REACH = 0.6;
// The upward speed of the game's kick is 0.3 a tick; swimming up never passes 0.1.
const KICKED = 0.25;
// How far under the kick's height the creeping starts, and the upward speed it keeps to, in blocks a tick.
const CREEP_UNDER = 0.1, CREEP = 0.01;
// How long each part may take, in ticks, and the whole climb, in ms.
const SINK_TICKS = 30, PRESS_TICKS = 30, CLIMB_MS = 6000;

const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** The cell of the field's water the bot is in, or null. */
export function fieldWaterAt(bot, field) {
    const p = bot.entity?.position;
    if (!p || !bot.entity.isInWater) return null;
    const x = Math.floor(p.x), z = Math.floor(p.z);
    return field?.between?.find(c => c.name === 'water' && c.x === x && c.z === z && p.y >= c.y - 0.5 && p.y < c.y + 1.5) ?? null;
}

/** The farmland beside a water cell, at its level, nearest the bot: the rim to climb out over. */
function rimOf(bot, field, water) {
    const p = bot.entity.position;
    let best = null;
    for (const [dx, dz] of SIDES) {
        const x = water.x + dx, z = water.z + dz;
        if (!field.cells?.some(c => c.x === x && c.y === water.y && c.z === z)) continue;
        const far = Math.hypot(x + 0.5 - p.x, z + 0.5 - p.z);
        if (!best || far < best.far) best = { x, z, far };
    }
    return best;
}

/**
 * Climbs out of the field's water the bot stands in, onto the farmland beside it.
 * @param {object} bot - the mineflayer bot
 * @param {{cells: object[], between: object[]}} field - the field, as `findField` gives it
 * @param {() => boolean} [stopped] - whether the action was stopped
 * @returns {Promise<boolean>} whether the bot is out of the field's water
 */
export async function climbOut(bot, field, stopped = () => false) {
    const water = fieldWaterAt(bot, field);
    if (!water) return true;
    const rim = rimOf(bot, field, water);
    if (!rim) return false;
    const lift = FARMLAND_TOP - LIFT_REACH;
    const keys = { forward: false, jump: false };
    const press = (key, on) => { if (keys[key] !== on) { keys[key] = on; bot.setControlState(key, on); } };
    const face = () => {
        const p = bot.entity.position;
        bot.look(Math.atan2(-(rim.x + 0.5 - p.x), -(rim.z + 0.5 - p.z)), 0, true)?.catch?.(() => {});
    };
    let phase = 'sink', ticks = 0;
    const to = next => { phase = next; ticks = 0; };
    return new Promise(resolve => {
        const end = out => {
            clearTimeout(timer);
            bot.off('physicsTick', tick);
            bot.setControlState('forward', false);
            bot.setControlState('jump', false);
            resolve(out);
        };
        const timer = setTimeout(() => end(!fieldWaterAt(bot, field)), CLIMB_MS);
        function tick() {
            const e = bot.entity;
            if (stopped()) return end(false);
            const feet = e.position.y - water.y;
            const out = e.onGround && !e.isInWater;
            ticks++;
            if (phase === 'sink') {
                // Down to the bottom first, off the rim: touching it higher up, the kicks begin there.
                press('forward', false);
                press('jump', false);
                if (out) return end(true);
                if (e.onGround || feet <= 0.05 || ticks > SINK_TICKS) to('press');
            } else if (phase === 'press') {
                face();
                press('forward', true);
                press('jump', false);
                if (out) return end(true);
                if (e.isCollidedHorizontally || ticks > PRESS_TICKS) to('rise');
            } else if (phase === 'rise') {
                face();
                if (e.velocity.y >= KICKED || !e.isInWater) {
                    // The kick has come: nothing pressed, so that no second one follows it, and no jump is held
                    // for the landing. Out of the water counts as the kick too: on Bedrock the server does the
                    // lifting, and the bot learns of it from where it is put, not from its own speed.
                    press('forward', false);
                    press('jump', false);
                    return to('coast');
                }
                if (out) return end(true);
                press('forward', true);
                // Swimming up is a push each tick the key is held: held all the way to just under the kick's
                // height, and from there only on the ticks the feet have nearly stopped rising.
                press('jump', feet < lift - CREEP_UNDER || e.velocity.y < CREEP);
            } else if (phase === 'coast') {
                if (feet >= FARMLAND_TOP) { press('forward', true); return to('step'); }
                if (e.velocity.y <= 0) to('sink'); // it didn't clear the rim: once more from the bottom
            } else if (phase === 'step') {
                face();
                press('forward', true);
                if (out) return end(true);
                if (e.isInWater && e.velocity.y <= 0 && feet < FARMLAND_TOP) to('sink');
            }
        }
        bot.on('physicsTick', tick);
    });
}
