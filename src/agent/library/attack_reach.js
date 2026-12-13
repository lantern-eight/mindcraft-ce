// SPDX-License-Identifier: CC0-1.0
// How attackEntity asks about a single hit: whether the mob is in reach, and to be turned to it first. The
// questions are slots (points.js); with no module answering, the answers are Mindcraft's own.
import { ask } from '../framework/index.js';
import { ATTACK_REACH, FACE_BEFORE_HIT } from './points.js';

const STOCK_REACH = 5;

/** True when the bot can hit the entity from where it stands, so it needn't walk to it first. */
export function withinAttackReach(bot, entity) {
    const answer = ask(bot, ATTACK_REACH);
    if (answer) return answer(entity);
    return bot.entity.position.distanceTo(entity.position) <= STOCK_REACH;
}

/** Turns the bot to the mob before a single hit, when a module has a way to. Otherwise does nothing. */
export async function faceBeforeHit(bot, entity) {
    const look = ask(bot, FACE_BEFORE_HIT);
    if (look) await look(entity);
}
