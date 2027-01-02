// SPDX-License-Identifier: CC0-1.0
// The mob reflex, `mob_safety`: run at low health, take cover from a mob aiming at the bot, back away
// when outnumbered or from a mob the bot shouldn't fight, and get away from hits it can't see the cause of.
//
// It is a mode like Mindcraft's own, registered right after the creeper reflex (install.js), so it comes
// before every reflex an action can pause. Nothing pauses it by name: walking to a player, a fight, or
// `!stay` can't switch it off. It answers only to its own switch (`!setMode("mob_safety", false)`), not to
// `cowardice`, which keeps its stock body and stays off in the default profiles.
//
// Each round it reads the hostile mobs around (mobs.js) and the hits felt lately (the edition seam's
// `onHurt`: which way a hit came from, as a player's screen tilts toward it), asks decideMobThreat
// (mob_decide.js) what to do, and acts:
//   1. Set the hold (src/agent/action_hold.js) before starting anything, so neither a lower reflex nor a
//      command from the model stops the move part way.
//   2. Claim the mobs it is about (claims.js), so the fight doesn't take them straight back.
//   3. Start the move as an action of this mode: retreat from all of them at once, or take cover (moves.js).
//      With no cover near, it backs out of the archer's range, and with a shield it stops behind it while
//      the archer draws (shield.js), as the fight does. So it does, for a while, from a mob that cover did
//      nothing against twice: the move ended at once where the bot stood, and the mob went on aiming at it.
//   4. Lift the hold a moment after the move ends, so whatever comes next doesn't walk straight back. At once
//      after a move that took the bot nowhere: what it was doing goes on.
//   5. Tell the model once, in one fair line, if the move interrupted what it was doing. The same threat
//      coming back (a crowd that keeps following, a skeleton that keeps finding the bot) is still one
//      message a minute, so a night full of mobs doesn't flood the model.
import { tellOfInterruption } from '../turn/interruption.js';
import { holdActions } from '../action_hold.js';
import { isSheltered, log } from '../library/skills.js';
import { editionOf } from '../edition/index.js';
import { describeDirection } from '../perception/perception.js';
import { looksOf } from '../perception/look_around.js';
import { decideMobThreat, explainsHit, isMelee, ordersAfterGivingUp, shotTargets } from './mob_decide.js';
import { accountOf, backAwayFacing, retreatFrom, takeCover } from './moves.js';
import { say } from '../modes.js';
import { headOf, inBowShot, mobsAround, mobInView, ordersFor, selfOf } from './mobs.js';
import { CLAIM_MS } from './claims.js';
import { ask } from '../framework/index.js';
import { SHUT_AGAIN } from '../nights/points.js';
import { shotComing, shotWindow } from './shield.js';

export const MODE_NAME = 'mob_safety';
const MOVES = new Set(['flee', 'retreat', 'take_cover']);
const HOLD_AFTER_MS = 1500;   // after a move, how long other starts still wait
const TELL_AGAIN_MS = 60000;  // the same threat is told about once a minute at most
const HITS_KEPT_MS = 10000;
const NOWHERE = 0.5;          // blocks: a move for cover shorter than this took the bot nowhere...
const AT_ONCE_MS = 1000;      // ...when it also ended this soon
const NO_COVER_AFTER = 2;     // this many of those, and cover from that mob is not tried again...
const NO_COVER_MS = 30000;    // ...until the last one is this long ago
const LOST_SIGHT_MS = 2000;   // all of them out of view this long while retreating: they lost the bot too
export const FOLLOW_PER_S = 2.5; // a mob out of view that chases is taken to keep coming at about this, in blocks a second
                                 // (a zombie after a player, measured live on Bedrock: 2.3; a little over, to be sure)

/**
 * @param {object} options
 * @param {object} options.claims - shared with the fight (claims.js)
 * @param {object} [options.orders] - the standing orders (orders.js); none means the bot's own judgment
 * @param {(id: number) => boolean} [options.gaveUp] - whether the fight gave up on a mob lately: an order to
 *     fight it then no longer holds here (ordersAfterGivingUp)
 * @param {object} [options.shield] - the bot's shield (shield.js); none: no shield
 * @param {object} [options.beat] - the beat of shots heard (shot_beat.js), for a game that shows no bow drawn
 * @param {() => number} [options.now]
 * @returns {{mode: object, round: Function, watch: Function, hits: object[], noCover: (id: number) => boolean, around: Function}} noCover:
 *     whether taking cover from a mob did nothing lately (the fight asks too)
 */
export function createMobReflex({ claims, orders = null, gaveUp = () => false, shield = null, beat = null, now = Date.now }) {
    const hits = [];          // {at, direction}: hits felt lately, oldest first
    const told = new Map();   // threat key -> when the model was last told about it
    const dying = new Set();  // mobs seen dying
    const nowhere = new Map(); // mob id -> {times, at}: moves for cover from it that took the bot nowhere, in a row
    const noCover = id => { const tries = nowhere.get(id); return Boolean(tries) && tries.times >= NO_COVER_AFTER && now() - tries.at < NO_COVER_MS; };
    // Notes how a move for cover went. Returns whether it took the bot nowhere.
    const noteCover = (id, moved, ms, ended) => {
        if (ended === 'stopped') return false; // something else took over: it says nothing of the cover
        if (moved >= NOWHERE || ms >= AT_ONCE_MS) { nowhere.delete(id); return false; }
        nowhere.set(id, { times: (nowhere.get(id)?.times ?? 0) + 1, at: now() });
        return true;
    };

    const mode = {
        name: MODE_NAME,
        description: 'Run at low health, take cover from a mob aiming at you, and back away when outnumbered or from a mob too strong to fight. Interrupts all actions; no action pauses it.',
        interrupts: ['all'],
        on: true,
        active: false,
        update: agent => round(agent),
    };

    function round(agent) {
        const bot = agent.bot;
        if (!mode.on || mode.active || !bot?.entity) return;
        while (hits.length && now() - hits[0].at > HITS_KEPT_MS) hits.shift();
        // Shut in on every side, there is nowhere to back away to, and nothing to back away from until something hits it.
        if (!hits.length && isSheltered(bot)) return;
        const self = selfOf(bot);
        const mobs = mobsAround(bot, dying);
        const orderOf = ordersAfterGivingUp(ordersFor(orders, self), gaveUp);
        // What the fight will shoot is not hidden from: the bot shoots back from where it stands.
        const shots = self.shoots ? new Set(shotTargets(mobs, self, { shootable: inBowShot(bot), ownerOf: claims.ownerOf, givenUp: gaveUp, orderOf }).map(mob => mob.id)) : null;
        const decision = decideMobThreat(mobs, self, { hits, now: now(), ownerOf: claims.ownerOf, orderOf, gaveUp, noCover, shooting: mob => Boolean(shots?.has(mob.id)) });
        // Not awaited: the move runs as an action, and the round must not hold up the mode loop.
        if (MOVES.has(decision.stance)) act(agent, decision, self).catch(error => console.warn(`[${MODE_NAME}] ${error.stack ?? error}`));
    }

    async function act(agent, decision, self) {
        const bot = agent.bot;
        mode.active = true;
        // The hold lets through this mode and the ones before it in the list (self_preservation, creepers).
        const names = Object.keys(bot.modes.getJson());
        const lets = new Set(names.slice(0, names.indexOf(MODE_NAME) + 1).map(name => `mode:${name}`));
        const hold = holdActions(agent, { lets: label => lets.has(label), reason: `the bot is getting away from ${whatOf(decision)}` });
        for (const id of decision.ids ?? []) claims.claim(`id:${id}`, MODE_NAME, CLAIM_MS);
        const interrupted = agent.actions.currentActionLabel;
        const line = sayLine(decision, describeDirection(self.position, decision.from[0]).text);
        say(agent, line);
        const report = event => bot.emit?.('threat_reflex', { ...event, stance: decision.stance, key: decision.key, reason: decision.reason, mode: MODE_NAME });
        // Where the mobs were, as seen: the danger watch keeps a zone where an archer stood (danger_watch.js).
        report({ event: 'decided', at: performance.now(), from: decision.from.map(({ x, y, z }) => ({ x, y, z })) });

        // Where the mobs are now, as the bot knows them: in view, or where last seen. The sides hits came
        // from stay put. Fleeing at low health keeps away from newcomers too.
        const ids = decision.ids ?? [];
        const sides = decision.from.slice(ids.length);
        // A mob that chases (a zombie, a spider) and is out of view is taken to keep coming: a player running
        // from zombies knows they follow, and through a player's screen the bot runs with its back to them.
        // Gone by where it was last seen, the retreat ended 'far enough' with the zombies still coming, a few
        // blocks behind. For as long as the move lasts: one zombie followed for all of a 5 s retreat. One that
        // gave up only makes the bot run a little farther, and the look back as it stops shows which.
        let known = decision.from.slice(0, ids.length);
        const lastAt = [...known], seenAt = ids.map(() => now()), chases = ids.map(() => false);
        const from = () => {
            const around = mobsAround(bot, dying);
            const here = bot.entity.position;
            known = ids.map((id, i) => {
                const mob = around.find(m => m.id === id);
                if (mob) { lastAt[i] = mob.position; chases[i] = isMelee(mob); } // a stand-in stands where last seen
                if (mob?.seenNow) seenAt[i] = now();
                return chases[i] && !mob?.seenNow ? followedTo(lastAt[i], here, now() - seenAt[i]) : lastAt[i];
            });
            const points = [...known, ...sides];
            if (decision.stance === 'flee') for (const mob of around) if (!ids.includes(mob.id)) points.push(mob.position);
            return points;
        };
        const lostSight = () => {
            if (!ids.length) return false;
            const around = mobsAround(bot, dying);
            return ids.every(id => { const mob = around.find(m => m.id === id); return !mob || !mob.seenNow; })
                && now() - lastSeen >= LOST_SIGHT_MS;
        };
        let lastSeen = now();
        const seeing = setInterval(() => { if (ids.some(id => mobInView(bot, id))) lastSeen = now(); }, 250);

        // The hits this move answers. Run from once, they are spent: only new ones send the bot away again.
        const answered = decision.reason === 'unseen hits' ? hits.slice() : [];
        let result, ended = null, wentNowhere = false;
        try {
            result = await agent.actions.runAction(`mode:${MODE_NAME}`, async () => {
                // Still in the shelter it has opened, the bot is out of their reach as soon as the hole is shut again.
                if (await ask(agent, SHUT_AGAIN)()) {
                    ended = 'shut in';
                    log(bot, `You shut your shelter again, out of reach of ${whatOf(decision)}. You come out by yourself once it is clear.`);
                    return;
                }
                if (decision.stance === 'take_cover') {
                    await shield?.ready(); // a carried shield in the off-hand, for a back-out with no cover near
                    const id = ids[0];
                    const eye = () => {
                        const mob = mobInView(bot, id);
                        return mob ? headOf(mob) : null;
                    };
                    let outcome = { ended: 'no cover' };
                    if (decision.cover) {
                        const before = bot.entity.position.clone(), since = now();
                        outcome = await takeCover(bot, { eye, report, done: () => !aimingNow(bot, id) && lostSight() });
                        if (!['no cover', 'no way there'].includes(outcome.ended)) wentNowhere = noteCover(id, bot.entity.position.distanceTo(before), now() - since, outcome.ended);
                        report({ event: 'cover', at: performance.now(), ended: outcome.ended });
                    }
                    if (outcome.ended === 'no cover' || outcome.ended === 'no way there') {
                        // With a shield, the bot backs out facing the archer, as a player does. A shield covers only
                        // the side the bot faces: running faces away, so each shot meant a turn to raise it, too late
                        // as often as not, and through a player's screen the bot couldn't even see the archer draw
                        // or tell its next shot was due. Facing it, it sees the archer, so losing sight means
                        // something, whichever way the bot sees.
                        const archer = () => {
                            const mob = mobInView(bot, id) ?? mobsAround(bot, dying).find(m => m.id === id);
                            const at = mob?.position ?? known[0];
                            return at ? { x: at.x, y: at.y + (mob?.height ?? 1.8) * 0.8, z: at.z } : null;
                        };
                        outcome = shield?.has()
                            ? await backAwayFacing(bot, { from, face: archer, to: decision.distance, report, done: lostSight, guard: archerGuard(bot) })
                            : await retreatFrom(bot, { from, to: decision.distance, report, done: () => !narrowView(agent) && lostSight(), guard: archerGuard(bot) });
                    }
                    ended = outcome.ended;
                    log(bot, `${decision.cover ? 'Took cover' : 'Backed away'} from the ${spoken(decision.name)} (${accountOf(outcome)}).`);
                    return;
                }
                // Out of the bot's view means out of the mobs' only when the bot sees all around: through a
                // player's screen it backs away facing the way out, so it goes by distance, and looks back when
                // it stops (the glance). The same for backing out of an archer's range with no cover, above.
                const outcome = await retreatFrom(bot, { from, to: decision.distance, report, maxMs: decision.stance === 'flee' ? 10000 : 8000,
                    done: () => !narrowView(agent) && lostSight() });
                ended = outcome.ended;
                log(bot, `${decision.stance === 'flee' ? 'Ran' : 'Backed away'} from ${whatOf(decision)} (${accountOf(outcome)}).`);
            }, { timeout: 1, why: line });
        } finally {
            clearInterval(seeing);
            mode.active = false;
            for (const hit of answered) { const i = hits.indexOf(hit); if (i >= 0) hits.splice(i, 1); }
            // And shut in again, those from before are over with: kept, they would send it out through the lid it has just set.
            if (ended === 'shut in') hits.length = 0;
            // A mob it backed away from stays its own for a while, so the fight doesn't walk the bot straight back.
            // One that aims is let go of: where the bot's gear takes it on, this reflex leaves it to the fight, and
            // the fight leaves alone what another reflex has. Kept, neither did a thing for as long as it was, and
            // the bot stood in the open being shot at, its shield down. So is one it didn't get clear of in the time it
            // had: it is at the bot's heels, and nobody may have it but a reflex that has just given up on it.
            for (const id of ids) {
                if (decision.stance === 'take_cover' || ended === 'out of time') claims.release(`id:${id}`, MODE_NAME);
                else claims.claim(`id:${id}`, MODE_NAME, CLAIM_MS);
            }
            hold.release(wentNowhere ? 0 : HOLD_AFTER_MS);
        }
        report({ event: 'done', at: performance.now(), ended, interrupted: Boolean(result?.interrupted) });
        tellModel(agent, decision, interrupted, result, line);
    }

    // Whether the bot sees through a player's screen (fair play's narrow view), not all around.
    const narrowView = agent => Boolean(looksOf(agent.bot)?.getScreen());

    // Backing out of range with no cover near: the shield up toward an archer while it draws, and until its
    // arrow lands, when every archer aiming is on one side (shield.js).
    function archerGuard(bot) {
        if (!shield) return null;
        const window = shotWindow(now);
        return {
            shield,
            against: () => {
                const id = window(shotComing(mobsAround(bot, dying, beat), bot.entity.position));
                const mob = id === null ? null : mobInView(bot, id);
                return mob ? { x: mob.position.x, y: mob.position.y + (mob.height ?? 1.8) * 0.8, z: mob.position.z } : null;
            },
        };
    }

    function aimingNow(bot, id) {
        const mob = mobInView(bot, id);
        const here = bot.entity.position;
        return Boolean(mob) && editionOf(bot.registry).isAiming(bot.registry, mob, { x: here.x, y: here.y + 1.62, z: here.z });
    }

    function tellModel(agent, decision, interrupted, result, line) {
        const already = now() - (told.get(decision.key) ?? -Infinity) < TELL_AGAIN_MS;
        if (already || !tellOfInterruption(agent, { action: interrupted, by: MODE_NAME, why: line, result })) {
            agent.bot.modes.flushBehaviorLog?.();
            return;
        }
        told.set(decision.key, now());
    }

    /**
     * Listens for hits on the bot and mobs dying, on the bot it acts for.
     * @param {object} bot
     * @param {(event: string, fn: Function) => void} [listen] - how to listen to the bot, for whoever must stop it
     */
    function watch(bot, listen = (event, fn) => bot.on?.(event, fn)) {
        editionOf(bot.registry).onHurt(bot, ({ direction }) => {
            // Whether something in view could have dealt it, as it lands, on the side it came from: a player knows
            // who hit them when a zombie is right there, and remembers it after the zombie falls. One hit from
            // behind while fighting a zombie in front is not that zombie's, and the bot looks round (the glance).
            const here = bot.entity?.position;
            const explained = Boolean(here) && mobsAround(bot, dying).some(mob => mob.seenNow && explainsHit(mob, direction, here));
            hits.push({ at: now(), direction, explained });
            bot.emit?.('threat_reflex', { event: 'felt', at: performance.now(), direction, unseen: !explained, mode: MODE_NAME });
        });
        listen('entityDead', entity => {
            // A mob seen falling close by, on the side hits came from, accounts for them: a player who turns on the
            // zombie that hit them from behind and kills it knows who hit them. Left unexplained, the hits
            // would count as something unseen still out there once the mob that dealt them is gone.
            const here = bot.entity?.position;
            const mob = here && mobsAround(bot, dying).find(m => m.id === entity.id);
            if (mob?.seenNow)
                for (const hit of hits) if (!hit.explained && explainsHit(mob, hit.direction, here)) hit.explained = true;
            dying.add(entity.id);
        });
        listen('entityGone', entity => { dying.delete(entity.id); nowhere.delete(entity.id); });
    }

    /** The hostile mobs about, as mobsAround gives them, but those seen dying. */
    const around = bot => mobsAround(bot, dying);

    return { mode, round, watch, hits, noCover, around, clear: () => { hits.length = 0; told.clear(); dying.clear(); nowhere.clear(); } };
}

/**
 * Where a mob out of view that chases the bot is taken to be: come on from where it was last seen, toward the
 * bot, at FOLLOW_PER_S for the time since, and never nearer than a block. Pure.
 * @param {{x:number, y:number, z:number}} lastSeen
 * @param {{x:number, y:number, z:number}} here - where the bot is
 * @param {number} ms - since it was last seen
 */
export function followedTo(lastSeen, here, ms, perSecond = FOLLOW_PER_S) {
    const dx = here.x - lastSeen.x, dz = here.z - lastSeen.z, apart = Math.hypot(dx, dz);
    const step = Math.min(perSecond * Math.max(0, ms) / 1000, apart - 1);
    if (step <= 0) return { x: lastSeen.x, y: lastSeen.y, z: lastSeen.z };
    return { x: lastSeen.x + dx / apart * step, y: lastSeen.y, z: lastSeen.z + dz / apart * step };
}

const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five'];
const spoken = name => name.replace(/_/g, ' ');

// What the move is about, the way a player would say it.
function whatOf(decision) {
    if (decision.reason === 'low health') return 'the mobs around';
    if (decision.reason === 'unseen hits') return 'whatever is hitting it';
    if (decision.reason === 'outnumbered' || ((decision.reason === 'ordered' || decision.reason === 'spared') && decision.names.length > 1)) {
        const kinds = new Set(decision.names);
        const count = NUMBERS[decision.names.length] ?? 'several';
        return kinds.size === 1 ? `${count} ${spoken(decision.names[0])}s` : `${count} mobs`;
    }
    return `the ${spoken(decision.name)}`;
}

// One fair line about what happened: where the threat was as a direction and rough distance.
function sayLine(decision, where) {
    switch (decision.reason) {
        case 'low health': return `I'm badly hurt with mobs about (${where}); running.`;
        case 'aiming': return `A ${spoken(decision.name)} is aiming at me (${where}); ${decision.cover ? 'taking cover' : 'getting out of its range'}.`;
        case 'outnumbered': return `${whatOf(decision).replace(/^./, c => c.toUpperCase())} are coming at me (${where}); backing away from them.`;
        case 'unseen hits': return `Something I can't see keeps hitting me (${where}); getting away.`;
        case 'too strong': return `A ${spoken(decision.name)} is coming at me (${where}); backing away, it's too strong to fight.`;
        case 'hurt': return `A ${spoken(decision.name)} is coming at me (${where}); backing away, I'm too hurt to fight.`;
        case 'hungry': return `A ${spoken(decision.name)} is coming at me (${where}); backing away, I'm too hungry to fight.`;
        case 'spared': return `${whatOf(decision).replace(/^./, c => c.toUpperCase())} ${decision.names.length > 1 ? 'are' : 'is'} coming at me (${where}); backing away, ${decision.names.length > 1 ? 'they are' : 'it is'} someone's and I leave ${decision.names.length > 1 ? 'them' : 'it'} alone.`;
        case 'ordered': return `${whatOf(decision).replace(/^./, c => c.toUpperCase())} ${decision.names.length > 1 ? 'are' : 'is'} coming at me (${where}); backing away, as I was told to.`;
        default: return `Getting away from ${whatOf(decision)} (${where}).`;
    }
}
