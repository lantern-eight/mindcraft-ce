// SPDX-License-Identifier: CC0-1.0
// Which of the players in view a mob is after, told as someone watching would tell it. No server says whom a mob has for
// its target, and what one sends beside a blow (who dealt it) no player is shown, so neither is read. What is:
//   - A mob with its arms or its bow up (the edition seam's isAggressive and isAiming), looking at a player, and at hand or
//     coming nearer, for two looks in a row. One look alone may catch a mob on its way past.
//   - A mob seen to swing at a player at hand, or a player who flashes red with a mob at hand that looks at them: that was
//     a blow. A mob that hits has its arms down as much as up.
// Of two players it looks toward, the nearer is the one. The bot itself is one of them: a mob that looks at the bot has come
// for the bot, and is after nobody else from then on.
//
// Both the mob and the player are in view as they are judged (world.js), and a mob is after someone for a few seconds
// beyond the last sign of it, since a mob that is hit looks away.
import * as world from '../library/world.js';
import * as mc from '../../utils/mcdata.js';
import { editionOf } from '../edition/index.js';
import { isRanged } from '../reflexes/mob_decide.js';

const LOOK_MS = 200;       // between two looks: the modes ask several times a round
const LOOK_WITHIN = 24;    // as far as the reflexes know of mobs
const AT_HAND = 3;         // a mob this close to a player can hit them
const SHOT = 16;           // and one that shoots, from here
const NEARER = 0.05;       // what counts as coming nearer, from one look to the next
const KEEP_MS = 3000;
const LOOKS_AT = Math.cos(Math.PI / 6); // within 30 degrees

/** Whether a mob looks toward a player: a mob turns its head to what it is after, its body a little later. */
function looksAt(mob, player) {
    const x = player.position.x - mob.position.x, z = player.position.z - mob.position.z, far = Math.hypot(x, z);
    const yaw = mob.headYaw ?? mob.yaw ?? 0;
    return far < 0.5 || (-Math.sin(yaw) * x - Math.cos(yaw) * z) / far >= LOOKS_AT;
}

/**
 * @param {object} bot
 * @param {object} [options]
 * @param {() => number} [options.now]
 * @returns {{of: (mob: object) => {name: string, position: object}|null, forBot: (mob: object) => boolean, hurt: (entity: object) => void,
 *     swung: (entity: object) => void, gone: (entity: object) => void, clear: () => void}}
 *     `of`: the player a mob is after and where they were last seen, or null. `forBot`: whether an angry
 *     mob looks at the bot, or has nobody else to be angry at
 */
export function createAfterWhom(bot, { now = Date.now } = {}) {
    const after = new Map();  // mob id -> { name, position, until }
    const before = new Map(); // mob id -> { name, apart }: whom it looked at in the last look, and from how far
    let lookedAt = -Infinity, alone = true; // alone: no player in view but the bot

    const inView = entity => entity.lastSeenAt === undefined;
    const players = () => world.getNearbyPlayers(bot, LOOK_WITHIN).filter(player => player.username && inView(player));
    const mobs = () => world.getNearbyEntities(bot, LOOK_WITHIN)
        .filter(mob => mob.type !== 'player' && mob !== bot.entity && inView(mob) && !mc.isHarmless(mob));

    /** The player a mob looks at, with its arms up unless told otherwise, the nearest of them, with how far off: the bot too, by no name. */
    function lookedAtBy(mob, people, { arms = true } = {}) {
        const edition = editionOf(bot.registry);
        const goes = at => edition.isAggressive(bot.registry, mob) || edition.isAiming(bot.registry, mob, at.position.offset(0, 1.62, 0));
        return [bot.entity, ...people].filter(person => looksAt(mob, person) && (!arms || goes(person)))
            .map(person => ({ name: person === bot.entity ? null : person.username, apart: mob.position.distanceTo(person.position), position: person.position.clone() }))
            .sort((a, b) => a.apart - b.apart)[0] ?? null;
    }
    const isAfter = (mob, { name, position }) => after.set(mob.id, { name, position, until: now() + KEEP_MS });
    const canHit = (mob, apart) => apart <= (isRanged({ name: mob.name }) ? SHOT : AT_HAND);

    function look() {
        if (now() - lookedAt < LOOK_MS) return;
        lookedAt = now();
        for (const [id, { until }] of after) if (until <= now()) after.delete(id);
        const seen = new Set(), people = players();
        alone = !people.length;
        for (const mob of people.length ? mobs() : []) {
            const at = lookedAtBy(mob, people), last = before.get(mob.id);
            if (!at) continue;
            seen.add(mob.id);
            before.set(mob.id, at);
            if (at.name === null) after.delete(mob.id);
            else if (last?.name === at.name && (canHit(mob, at.apart) || at.apart < last.apart - NEARER)) isAfter(mob, at);
        }
        for (const id of before.keys()) if (!seen.has(id)) before.delete(id);
    }

    return {
        of(mob) {
            look();
            const who = after.get(mob.id);
            return who ? { name: who.name, position: who.position } : null;
        },
        forBot(mob) {
            look();
            return alone || before.get(mob.id)?.name === null;
        },
        hurt(entity) {
            if (entity?.type !== 'player' || entity === bot.entity) return;
            const people = players();
            if (!people.some(({ id }) => id === entity.id)) return;
            const culprit = mobs().map(mob => ({ mob, at: lookedAtBy(mob, people, { arms: isRanged({ name: mob.name }) }) }))
                .filter(({ mob, at }) => at?.name === entity.username && canHit(mob, at.apart))
                .sort((a, b) => a.at.apart - b.at.apart)[0];
            if (culprit) isAfter(culprit.mob, culprit.at);
        },
        swung(entity) {
            const mob = entity?.type === 'player' ? null : mobs().find(({ id }) => id === entity?.id);
            const at = mob && lookedAtBy(mob, players(), { arms: false });
            if (at?.name && at.apart <= AT_HAND) isAfter(mob, at);
        },
        gone(entity) {
            after.delete(entity?.id);
            before.delete(entity?.id);
        },
        clear() {
            after.clear();
            before.clear();
        },
    };
}
