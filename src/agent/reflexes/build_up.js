// SPDX-License-Identifier: CC0-1.0
// Building up out of a crowd's reach, for the mob reflex: three blocks up, what comes to the foot of the pillar
// can't hit the bot, and it hits them.
//
// The fight from the top, and what a pillar is any good against, are Mindcraft-CE's (towerFight and shouldTower in
// library/skills.js, which `aggression` uses in combat.js): mobs that walk and hit, with nothing about that climbs,
// shoots or blows up, three blocks to build with and open air to build into. That they are too many is the mob
// reflex's word (mob_decide.js, by the bot's gear).
//
// It takes some four seconds to look back and get up, and a hit on the way knocks the bot off. So a bot with the crowd close
// first runs until it has the room, looks back, and builds when they are still coming, as a player does. When it
// can't get up, falls or is hurt up there, it runs after all.
import { shouldTower, towerFight } from '../library/skills.js';

const AGAIN_MS = 10000; // after a pillar that came to nothing, the bot runs, and doesn't try the next one at once
// How far off the crowd must be for the bot to start: what they cover while it builds, and their reach. A zombie
// covers 2.3 blocks a second, and piglins, hoglins and the rest about twice that. From 9 blocks, zombies knocked it
// off in 2 of 40 climbs.
const ROOM = 12, ROOM_FROM_FAST = 16;
const SLOW = new Set(['zombie', 'husk', 'zombie_villager', 'zombie_villager_v2', 'drowned', 'frostbite']);
const OUT_OF_REACH = 2.5; // up on its pillar already, this far over them
const KNOCKED_OFF = 1.2;  // this far to the side of where it builds, it has been knocked off

/** @param {{now?: () => number}} [options] */
export function createBuildUp({ now = Date.now } = {}) {
    let failedAt = -Infinity;
    return {
        /** Whether to build up instead of only running from what a decision (mob_decide.js) is about. */
        wanted: (bot, decision) => decision.reason === 'outnumbered' && now() - failedAt > AGAIN_MS && shouldTower(bot, { outnumbered: true }),
        /** How far off a crowd of these kinds must be for the bot to get up in time. */
        roomFrom: names => (names.every(name => SLOW.has(name)) ? ROOM : ROOM_FROM_FAST),
        /** Whether the bot can start where it stands: they are all that far off, or it is over them already. */
        hasRoom: (bot, points, room) => points.every(point => bot.entity.position.y - point.y >= OUT_OF_REACH
            || Math.hypot(bot.entity.position.x - point.x, bot.entity.position.z - point.z) >= room),
        /**
         * Builds up and fights from the top until nothing hostile is near.
         * @returns {Promise<string>} how it ended: 'done' or 'interrupted', or 'failed', 'fell' or 'hurt', from
         *   which the bot has still to get away
         */
        async fight(bot) {
            const { x, y, z } = bot.entity.position;
            // Knocked off on the way up, it would walk back to its pillar among them for as long as the climb may
            // take. The climb is a walk like any other, and ends with its goal.
            const climbing = setInterval(() => {
                const here = bot.entity.position;
                if (here.y >= y + OUT_OF_REACH) clearInterval(climbing);
                else if (Math.hypot(here.x - x, here.z - z) > KNOCKED_OFF) { clearInterval(climbing); bot.pathfinder.setGoal(null); }
            }, 100);
            bot.towering = true; // Mindcraft-CE's self_preservation leaves a bot on its pillar alone
            let ended = 'failed';
            try { ended = await towerFight(bot); } finally {
                clearInterval(climbing);
                bot.towering = false;
                if (ended !== 'done' && ended !== 'interrupted') failedAt = now();
            }
            return ended;
        },
        clear() { failedAt = -Infinity; },
    };
}
