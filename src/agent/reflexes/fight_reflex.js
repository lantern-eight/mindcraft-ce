// SPDX-License-Identifier: CC0-1.0
// The fight, `self_defense`, as the threat reflexes run it: fight a lone mob that comes at the bot, when the
// bot is fit for it.
//
// It takes over Mindcraft's own `self_defense` (install.js registers it under the same name and in the same
// place, so the switch, the profiles and the actions that pause it by name keep their meaning). The stock
// body fought any hostile within 8 blocks with a walkable path, every round's path search new, whatever the
// bot's health: a passing enderman, two zombies at once, a skeleton it then chased. This one fights only
// what chooseFight (mob_decide.js) allows, rule 6 of the threat rules: one melee mob that has picked a
// target, within 8 blocks, with the bot at half health or more and fed enough to sprint. Two or more, or one
// too strong, are the mob reflex's to back away from.
//
//   - Whether the mob can be walked to is the kept path verdict (path_verdicts.js), not a new search.
//   - A mob the bot fought for 30 s without finishing is given up on for a minute, so the bot doesn't keep
//     going back to one it can't reach or can't kill.
//   - It claims the mob as it starts (claims.js), for 5 s, so the mob reflex doesn't take it for a crowd
//     retreat the moment a second mob turns up; an urgent move (low health, a mob aiming) doesn't ask. A
//     crowd that is still there after that is the mob reflex's.
//   - It stops when the bot's health falls under 6, for the mob reflex to run.
//   - It says it fought a mob off only when the bot saw it fall, and otherwise that it lost sight of it.
//   - How it fights is melee.js's: swings timed to the weapon, turning to whichever mob is in reach, stepping
//     back between swings when crowded, a carried shield put in the off-hand and held up while an archer draws. Once started, it goes on to the next mob that has come for it (and
//     that it would take on: joinsFight in mob_decide.js) without stopping in between, claiming each.
//   - A mob that is after someone else in view is taken on as well, by a bot that stands up for the people around it (the
//     `defend_friends` setting), by the same rules and a little farther off.
//   - With a bow and arrows and no melee fight to take, it shoots (shotTargets in mob_decide.js): an archer that
//     has come for the bot, or a ghast, a blaze or a phantom, that an arrow reaches from where the bot stands.
//     How it shoots is Mindcraft-CE's (skills.js): the archers in sight from where it stands (`fightArchers`),
//     or the flyers in sight (`shootFlyers`), each arrow under the good-neighbor guard on the bow.
//   - With nothing to fight or shoot, Mindcraft-CE's small answers: a slime or a magma cube in reach is swiped
//     at where the bot stands, whatever it is doing (cubeToSwipe), and with phantoms in view and no bow the
//     weapon is put in hand while the bot is idle (armForPhantoms).
import { tellOfInterruption } from '../turn/interruption.js';
import * as world from '../library/world.js';
import { log, fightArchers, shootFlyers } from '../library/skills.js';
import { describeDirection } from '../perception/perception.js';
import { ARCHERS, armForPhantoms, chooseFight, cubeToSwipe, joinsFight, fightScope, shotTargets, LOW_HEALTH } from './mob_decide.js';
import { bestWeapon } from './decide.js';
import { editionOf } from '../edition/index.js';
import { handBusy, takeHand } from '../hand.js';
import { fightMelee } from './melee.js';
import { say } from '../modes.js';
import { faceForShot, inBowShot, mobsAround, mobInView, ordersFor, selfOf } from './mobs.js';
import { CLAIM_MS } from './claims.js';
import { shotComing, shotWindow } from './shield.js';

export const MODE_NAME = 'self_defense';
const GIVE_UP_MS = 60000;
const FIGHT_MS = 30000;
const TELL_AGAIN_MS = 60000;
// A mob the fight couldn't find a way to is passed over for this long, then asked about again. Meanwhile the
// mob reflex deals with it (gaveUpOn): an archer on a ledge is hidden from, not stood under.
const UNREACHABLE_MS = 5000;
const SWIPE_MS = 600; // between swipes at a slime or a magma cube in reach

/**
 * @param {object} options
 * @param {object} options.claims - shared with the mob reflex (claims.js)
 * @param {object} [options.orders] - the standing orders (orders.js); none means the bot's own judgment
 * @param {object} [options.shield] - the bot's shield (shield.js); none: the fight has no shield
 * @param {(id: number) => boolean} [options.noCover] - whether taking cover from a mob did nothing lately (mob_reflex.js)
 * @param {() => number} [options.now]
 */
export function createFightReflex({ claims, orders = null, shield = null, noCover = () => false, now = Date.now }) {
    const givenUp = new Map(); // mob id -> until when
    const told = new Map();
    const dying = new Set();

    const unreachable = new Map(); // mob id -> until when
    let swipedAt = 0;
    const isGivenUp = id => (givenUp.get(id) ?? 0) > now() || (unreachable.get(id) ?? 0) > now();

    const mode = {
        name: MODE_NAME,
        description: 'Fight a lone mob that comes at you, when healthy and fed enough. Interrupts all actions.',
        interrupts: ['all'],
        on: true,
        active: false,
        update: agent => round(agent),
    };

    async function round(agent) {
        const bot = agent.bot;
        if (!mode.on || mode.active || !bot?.entity) return;
        const self = selfOf(bot);
        const ownerOf = claims.ownerOf;
        const mobs = mobsAround(bot, dying);
        // The choice is made without the path first; only the one mob it picks is asked about.
        const orderOf = ordersFor(orders, self);
        const pick = chooseFight(mobs, self, { ownerOf, givenUp: isGivenUp, orderOf, noCover });
        if (!pick) {
            const shots = self.shoots ? shotTargets(mobs, self, { shootable: inBowShot(bot), ownerOf, givenUp: isGivenUp, orderOf }) : [];
            if (shots.length) shoot(agent, shots, self).catch(error => console.warn(`[${MODE_NAME}] ${error.stack ?? error}`));
            else answerSmall(agent, mobs, self, orderOf).catch(error => console.warn(`[${MODE_NAME}] ${error.stack ?? error}`));
            return;
        }
        const entity = mobInView(bot, pick.id);
        if (!entity) return;
        if (!(await world.isClearPath(bot, entity))) { unreachable.set(pick.id, now() + UNREACHABLE_MS); return; }
        if (mode.active || !mode.on) return; // something else started while the path was asked
        act(agent, { ...pick, ordered: orderOf(pick)?.stance === 'fight' }, self).catch(error => console.warn(`[${MODE_NAME}] ${error.stack ?? error}`));
    }

    async function act(agent, pick, self) {
        const bot = agent.bot;
        mode.active = true;
        claims.claim(`id:${pick.id}`, MODE_NAME, CLAIM_MS); // long enough not to take turns, not the whole fight
        const interrupted = agent.actions.currentActionLabel;
        const where = describeDirection(self.position, pick.position).text;
        const line = `Fighting the ${pick.name.replace(/_/g, ' ')} (${where})${pick.after ? `, which is after ${pick.after.name}` : pick.ordered ? ', as I was told to' : ''}.`;
        say(agent, line);
        bot.emit?.('threat_reflex', { event: 'decided', at: performance.now(), stance: 'fight', key: `id:${pick.id}`, mode: MODE_NAME });
        let result, ended = null, last = { id: pick.id, name: pick.name }, blocks = 0;
        try {
            result = await agent.actions.runAction(`mode:${MODE_NAME}`, async () => {
                // A fight under orders ends when the order lapses (under its minimum health), as the bot's
                // own ends under 6: then the mob reflex decides.
                const lapsed = () => pick.ordered && orders?.orderFor(pick.name, selfOf(bot))?.stance !== 'fight';
                const see = id => (dying.has(id) ? null : mobInView(bot, id));
                // The mobs it may turn to as the fight goes on, decided afresh each beat as the first was.
                const foes = () => {
                    const me = selfOf(bot);
                    const extra = { ownerOf: claims.ownerOf, givenUp: isGivenUp, orderOf: ordersFor(orders, me), scope: fightScope(me) };
                    return mobsAround(bot, dying).filter(mob => joinsFight(mob, extra)).map(mob => see(mob.id)).filter(Boolean);
                };
                await shield?.ready(); // a carried shield in the off-hand, where a player keeps it
                // The mob about to loose a shot at the bot, or that just loosed it, as it is seen now: the one to block.
                // Only a bow seen drawn, not the beat of a Bedrock skeleton's shots (shot_beat.js): in a fight the
                // skeleton mostly falls before its beat counts, and in the Bedrock arena keeping it blocked about an
                // arrow a round and cost more than that in time stood still (the mob reflex's back-out keeps it).
                const window = shotWindow(now);
                const coming = () => { const id = window(shotComing(mobsAround(bot, dying), bot.entity.position)); return id === null ? null : see(id); };
                const outcome = await fightMelee(bot, {
                    first: pick.id, at: pick.position, see, died: id => dying.has(id), foes, shield, shotComing: coming,
                    onTarget: entity => {
                        last = { id: entity.id, name: entity.name ?? pick.name };
                        claims.claim(`id:${entity.id}`, MODE_NAME, CLAIM_MS);
                    },
                    stop: () => (bot.health ?? 20) < LOW_HEALTH || lapsed(),
                    maxMs: FIGHT_MS,
                });
                blocks = outcome.blocks ?? 0;
                ended = outcome.ended === 'stopped' && lapsed() ? 'order lapsed' : outcome.ended;
                // A mob fought without an end in sight is left alone for a minute.
                if (['out of time', 'not getting closer', 'not landing'].includes(ended)) givenUp.set(last.id, now() + GIVE_UP_MS);
                const name = last.name.replace(/_/g, ' ');
                log(bot, ended === 'gone' ? `Fought off the ${name}.`
                    : ended === 'lost sight' ? `Lost sight of the ${name}; it may still be alive.` : `Stopped fighting the ${name} (${ended}).`);
            }, { timeout: -1, why: line });
        } finally {
            mode.active = false;
            claims.claim(`id:${last.id}`, MODE_NAME, 1000); // a moment more, so nothing snatches it as it falls
        }
        bot.emit?.('threat_reflex', { event: 'done', at: performance.now(), stance: 'fight', ended, blocks, mode: MODE_NAME });
        tellModel(agent, pick, interrupted, result, line);
    }

    // The shots: an archer is shot at with the rest of the archers in sight, from where the bot stands; a ghast,
    // a blaze or a phantom with the rest of the flyers.
    async function shoot(agent, shots, self) {
        const bot = agent.bot;
        const pick = shots[0];
        mode.active = true;
        for (const mob of shots) claims.claim(`id:${mob.id}`, MODE_NAME, CLAIM_MS);
        const interrupted = agent.actions.currentActionLabel;
        const where = describeDirection(self.position, pick.position).text;
        const line = `Shooting at the ${pick.name.replace(/_/g, ' ')} (${where}).`;
        say(agent, line);
        bot.emit?.('threat_reflex', { event: 'decided', at: performance.now(), stance: 'shoot', key: `id:${pick.id}`, mode: MODE_NAME });
        let result, ended = null;
        try {
            result = await agent.actions.runAction(`mode:${MODE_NAME}`, async () => {
                if (!await faceForShot(bot, pick.id)) ended = 'no shot';
                else if (ARCHERS.has(pick.name)) ended = (await fightArchers(bot, true)) ? 'gone' : 'no shot';
                else ended = await shootFlyers(bot, LOW_HEALTH);
                // One the bow couldn't finish is left to the rest of the reflexes for a while.
                if (ended !== 'gone' && ended !== 'done') unreachable.set(pick.id, now() + UNREACHABLE_MS);
            }, { timeout: -1, why: line });
        } finally {
            mode.active = false;
        }
        bot.emit?.('threat_reflex', { event: 'done', at: performance.now(), stance: 'shoot', ended, mode: MODE_NAME });
        tellModel(agent, pick, interrupted, result, line);
    }

    // A slime or a magma cube in reach is swiped at where the bot stands, once a beat, without an action: it
    // neither stops the bot's work nor is gone after. With phantoms about and no bow, the weapon goes in hand.
    async function answerSmall(agent, mobs, self, orderOf) {
        const bot = agent.bot;
        const edition = editionOf(bot.registry);
        // The item is swapped only while the hand is free (hand.js): not out of a meal, a draw or a raised shield,
        // nor while a window is open or the pathfinder digs or builds with it. The swap takes the hand while it
        // lasts, so none of those starts in the middle of it. A busy hand swings with what it holds.
        const weaponInHand = async () => {
            const weapon = bestWeapon(bot.inventory.items().map(item => item.name), edition.meleeOf);
            if (!weapon || bot.heldItem?.name === weapon || handBusy(bot)) return;
            const item = bot.inventory.items().find(i => i.name === weapon);
            if (!item) return;
            const release = takeHand(bot, 'swap');
            if (!release) return;
            try { await bot.equip(item, 'hand'); } finally { release(); }
        };
        const cube = cubeToSwipe(mobs, self, { orderOf, givenUp: isGivenUp, aggression: Boolean(bot.modes?.isOn?.('aggression')) });
        if (cube) {
            if (now() - swipedAt < SWIPE_MS) return;
            swipedAt = now();
            const entity = mobInView(bot, cube.id);
            if (!entity) return;
            try {
                await weaponInHand();
                await bot.lookAt(entity.position.offset(0, (entity.height ?? 0.5) * 0.6, 0), true);
                bot.attack(entity);
            } catch { /* refused, gone, or the hand busy: there is another beat */ }
            return;
        }
        if (armForPhantoms(mobs, self) && agent.isIdle() && !/sword|_axe/.test(bot.heldItem?.name ?? '')) {
            try { await weaponInHand(); } catch { /* next round */ }
        }
    }

    // As the stock reflex did: when the fight stopped what the bot was doing, the model is told. Once per mob.
    function tellModel(agent, pick, interrupted, result, line) {
        const key = `id:${pick.id}`;
        const already = now() - (told.get(key) ?? -Infinity) < TELL_AGAIN_MS;
        if (already || !tellOfInterruption(agent, { action: interrupted, by: MODE_NAME, why: line, result })) {
            agent.bot.modes.flushBehaviorLog?.();
            return;
        }
        told.set(key, now());
    }

    /**
     * Listens for mobs dying and going, on the bot it acts for.
     * @param {object} bot
     * @param {(event: string, fn: Function) => void} [listen] - how to listen to the bot, for whoever must stop it
     */
    function watch(bot, listen = (event, fn) => bot.on?.(event, fn)) {
        listen('entityDead', entity => dying.add(entity.id));
        listen('entityGone', entity => dying.delete(entity.id));
    }

    return { mode, round, watch, gaveUpOn: isGivenUp, clear: () => { givenUp.clear(); unreachable.clear(); told.clear(); dying.clear(); } };
}
