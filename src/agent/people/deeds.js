// SPDX-License-Identifier: CC0-1.0
// What people do for the bot and to it, told only from what any player sees. A gift is a thing that left someone's hands
// and that the bot picked up. A blow is down to whoever swung at the bot as it was hurt, near enough and facing it: the
// server can name the attacker, but a player isn't told.
import { worldQueries } from '../library/world_queries.js';

const HANDS = { above: 1.3, height: 0.5, reach: 0.6 }; // where a tossed thing appears, over the feet of who tossed it
const GIFT_FOR_MS = 60_000;   // how long a thing on the ground is still being given
const DEATH_DROPS_MS = 1500;  // things that appear this close to someone's death fell from them
const SWING_MS = 700, SWING_REACH = 4.5, FACING = Math.cos(Math.PI / 6);

/** Whether someone looks at the bot, within some 30 degrees. */
function faces(entity, target) {
    const flat = { x: target.position.x - entity.position.x, z: target.position.z - entity.position.z };
    const far = Math.hypot(flat.x, flat.z);
    return far < 0.5 || (-Math.sin(entity.yaw) * flat.x - Math.cos(entity.yaw) * flat.z) / far >= FACING;
}

/**
 * Tells what people do, until the module is taken off the agent.
 * @param {object} ctx - the module's context
 * @param {(name: string, kind: 'gift'|'hit', what?: {what: string, count: number}) => void} tell
 */
export function watchDeeds(ctx, tell) {
    const { bot } = ctx;
    const tossed = new Map(); // item entity id -> { by, at }
    const died = new Map();   // name -> when
    const swings = new Map(); // name -> when
    const people = () => worldQueries(bot).entities(bot).filter(entity => entity.type === 'player' && entity.username && entity.username !== bot.username);

    ctx.listen(bot, 'entitySpawn', entity => {
        if (entity?.name !== 'item' || !entity.position) return;
        const at = Date.now();
        for (const [id, toss] of tossed) if (at - toss.at > GIFT_FOR_MS) tossed.delete(id);
        const giver = people().find(({ position: feet, username }) => Math.hypot(entity.position.x - feet.x, entity.position.z - feet.z) <= HANDS.reach
            && Math.abs(entity.position.y - feet.y - HANDS.above) <= HANDS.height && !(at - died.get(username) < DEATH_DROPS_MS));
        if (giver) tossed.set(entity.id, { by: giver.username, at });
    });
    ctx.listen(bot, 'entityDead', entity => {
        if (entity?.type !== 'player' || !entity.username) return;
        const at = Date.now();
        died.set(entity.username, at);
        for (const [id, toss] of tossed) if (toss.by === entity.username && at - toss.at < DEATH_DROPS_MS) tossed.delete(id);
    });
    ctx.listen(bot, 'playerCollect', (collector, collected) => {
        const toss = tossed.get(collected?.id);
        if (!toss) return;
        tossed.delete(collected.id);
        if (collector !== bot.entity || Date.now() - toss.at > GIFT_FOR_MS) return;
        const item = itemOf(collected);
        if (item) tell(toss.by, 'gift', { what: item.name, count: item.count ?? 1 });
    });

    // The swing can be told before the hurt or just after it, so each is kept a moment and the two are put together.
    let hurtAt = null;
    const attribute = () => {
        const at = Date.now();
        if (hurtAt === null || at - hurtAt > SWING_MS) return;
        const attacker = people().find(player => at - swings.get(player.username) <= SWING_MS
            && player.position.distanceTo(bot.entity.position) <= SWING_REACH && faces(player, bot.entity));
        if (!attacker) return;
        swings.delete(attacker.username);
        hurtAt = null;
        tell(attacker.username, 'hit');
    };
    ctx.listen(bot, 'entitySwingArm', entity => {
        if (entity?.type !== 'player' || !entity.username || entity.username === bot.username) return;
        swings.set(entity.username, Date.now());
        attribute();
    });
    ctx.listen(bot, 'entityHurt', entity => {
        if (entity !== bot.entity) return;
        hurtAt = Date.now();
        attribute();
    });
}

/** What an item on the ground is, or null when the server hasn't said yet. */
function itemOf(entity) {
    try { return entity.getDroppedItem?.() ?? null; } catch { return null; }
}
