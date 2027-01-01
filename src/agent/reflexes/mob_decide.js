// SPDX-License-Identifier: CC0-1.0
// What to do about the hostile mobs around the bot, other than creepers: one pure decision for the mob
// reflex, and one for the fight. Tested with plain objects.
//
// decideMobThreat(mobs, self, extra) returns { stance, key, from, reason, distance }:
//   flee        sprint far from every hostile in view, and from where the hits came from
//   take_cover  get out of the line of fire of a mob aiming at the bot, or, where cover does nothing (`cover`
//               false), out of its range
//   retreat     sprint away from all of `from` at once, until `distance` from each
//   ignore      nothing to do
//
// First match wins (the creeper reflex, before this one in the mode list, has rules 1 and 2):
//   3. Health under 6, with a hostile in view or a hit felt just now: flee, far.
//   4. A ranged mob in view aiming at the bot (a bow raised or drawn, a crossbow held up, ice balls in a
//      frostbite's hand), within 16: take cover. Not whenever one is in view: at night that is the difference between a bot that
//      works and one that keeps running. Nor one the fight will rush (fightScope), or shoot (shotTargets), nor one
//      whose shots a block stops on the way (`canHit`, mobs.js), unless the bot was just hit from its side.
//      A mob that cover did nothing against, twice, is backed away from instead, and fought when it is right
//      beside the bot and the bot is fit for it, whatever it holds.
//   5. Two or more melee mobs in view within 8 that have picked a target (or are within 5, about to): retreat
//      from all of them. A single zombie is a fair fight; two at once killed an unarmed player in measured
//      trials. A fight already started on one of them doesn't hold this back.
//   5b. One such mob the bot is in no shape to fight, or that is too strong for a fight nobody asked
//      for: retreat from it. Health under 10, food 6 or less (no sprinting, no healing), a cave spider's
//      poison, a warden.
//   7. Hit twice within a few seconds with no mob in view that could have done it (none within reach, none
//      that has picked a target, none that shoots): retreat away from where the hits came from.
//   Anything else: ignore. Rule 6, a lone melee mob in a fair fight, is the fight's (chooseFight below,
//   run by `self_defense`).
//
// A bow and arrows add the shots (shotTargets, run by `self_defense`): an archer that has come for the bot, or a
// ghast, a blaze or a phantom in view, that the bot has a clear shot at, is shot from where the bot stands. Not
// while a melee mob is close (that is a fight in reach, or a retreat) or a creeper near (the creeper reflex's).
// These are Mindcraft-CE's own shots (src/agent/combat.js), taken over by the fight, as are its swipe at a
// slime or a magma cube in reach (cubeToSwipe) and its weapon in hand for phantoms (armForPhantoms).
//
// Gear widens rules 4 to 6 (fightScope): armed with a sword or an axe, three melee mobs at once are a fight,
// not a crowd, and an archer (a skeleton or its kin, a frostbite throwing ice balls) is rushed instead of hidden from; in a full iron set or
// better, or with a shield as well, two archers. A lone frostbite throwing is rushed bare-handed too. Measured in the fight arenas on both editions (tests/live/fight_arena.js and its Bedrock
// twin). Under half health, or too hungry to sprint, gear counts for nothing.
//
// Standing orders (orders.js) change rules 4 to 6 for the mobs they name, and never rule 3. `orderOf(mob)`
// gives the order that applies to a mob now, already lapsed when the bot is under its minimum health:
//   fight   the fight takes it on, alone or not, strong or not; it counts toward no crowd and no 5b
//   flee    backed away from as soon as it comes for the bot (after rule 4), instead of fought
//   ignore  as if it weren't there, but for rule 3 and as a mob that could have dealt a hit (rule 7)
// A mob with no order goes by the rules above. A mob the bot leaves alone, being someone's (`spared`: named,
// tamed, on a lead), comes with an order to flee marked `spared`, whatever was ordered for its kind.
//
// A mob that is after someone else in view (`after`, from a bot that stands up for the people around it) is the fight's as
// well, by the same rule 6, as far as HELP_WITHIN. Counted with it are the mobs round that one
// and round whoever it is after, since the bot runs in among them. The mob reflex goes by what comes for the bot alone.
//
// Seen means in view now. Under fair play that is what the bot sees; without it, every mob the server
// tracks. Neither ever reads a mob out of view: a stand-in where one was last seen counts only as a place
// to keep away from.

export const LOW_HEALTH = 6;        // rule 3: under this, any threat is a reason to run
export const FIGHT_HEALTH = 10;     // rule 6: at least half health to stand and fight
export const FIGHT_FOOD = 6;        // above this the bot can sprint and its health comes back
export const CROWD_WITHIN = 8;      // rules 5 and 6: how close a melee mob counts
export const AIM_WITHIN = 16;       // rule 4: a skeleton shoots from about 15 blocks
export const FLEE_TO = 20;
export const RETREAT_TO = 16;
export const HITS_WITHIN_MS = 4000; // rule 7: two hits this close together
const SEEN_WITHIN = 16;
const CLOSE = 5;                    // a melee mob this close counts as coming, target or not
const BESIDE = 4;                   // an archer this close is a step from being hit, when cover does nothing
const HELP_WITHIN = 14;             // how far off it goes for one that is after someone else: the fight's leash, and a reach

// Mobs that fight from afar. A witch throws potions with no tell to see, so it counts as ranged but is
// never seen aiming. An evoker is `evocation_illager` on Bedrock.
const RANGED = new Set(['skeleton', 'stray', 'bogged', 'parched', 'pillager', 'illusioner', 'evoker', 'evocation_illager', 'witch', 'blaze', 'ghast', 'breeze', 'shulker']);
// Melee mobs the bot doesn't pick a fight with on its own: poison, or far stronger than an unarmed
// player. The fight's scope (rule 6) leaves them out, and rule 5b retreats from them.
const TOO_STRONG = new Set(['cave_spider', 'warden', 'ravager', 'vindicator', 'piglin_brute', 'hoglin', 'zoglin', 'enderman', 'wither_skeleton', 'wither']);
// Archers the bot may rush when armed: the bow-carrying kin of the skeleton, the ones the arena measured.
export const ARCHERS = new Set(['skeleton', 'stray', 'bogged', 'parched']);
// Armor points of a full iron set: the armored kit the arena measured.
export const ARMORED = 15;
// Mobs that are no reason to run along the ground: they fly over it.
const FLYING = new Set(['phantom', 'vex', 'bat', 'ghast']);

// A frostbite (Java Edition 26.4, Bedrock 1.26.70) is a zombie that may hold ice balls. One that does throws them at its
// target from up to 16 blocks, one every second or two, each worth 2 or 3 health and two blocks of knock-back,
// and fights by hand once it is close; the edition seam counts it as aiming while it throws. So it is ranged,
// and an archer the bot rushes (armed, or bare-handed when it is the only mob about), for as long as it throws,
// and a melee mob the rest of the time and whenever it holds nothing. By hand it is fought as a zombie is, and
// is not among the too strong: in the arena it never landed a hit in nine fights (a zombie took 0 to 6), and
// the three seconds of Freezing a hit gives thaw long before the seven it takes to hurt.
const throws = mob => mob.name === 'frostbite' && Boolean(mob.aiming);

export const isRanged = mob => RANGED.has(mob.name) || (mob.name === 'piglin' && mob.aiming) || throws(mob);
export const isMelee = mob => mob.name !== 'creeper' && !isRanged(mob) && !FLYING.has(mob.name);
/** Whether a mob could have dealt a hit just felt: one within reach, one with a target, one that shoots. */
export const couldHaveHit = mob => mob.distance <= 6 || mob.aggressive || isRanged(mob);
const HIT_SIDE_DEGREES = 60; // a hit is put down to a mob in view only when it came from that mob's side, within this

/**
 * Whether a mob in view accounts for a hit felt from `direction` (the side it came from, as the edition seam
 * tells it: a player's screen tilts toward it). It must be one that could have dealt it, on that side: a
 * player fighting a zombie in front of them, hit from behind, knows something else is there. With no side
 * felt, any mob that could have dealt it will do.
 * @param {{position: object, distance: number, aggressive?: boolean, name: string}} mob
 * @param {{x: number, z: number}|null} direction
 * @param {{x: number, z: number}} here - where the bot is
 */
export function explainsHit(mob, direction, here) {
    if (!couldHaveHit(mob)) return false;
    const dx = mob.position.x - here.x, dz = mob.position.z - here.z, apart = Math.hypot(dx, dz);
    const length = direction ? Math.hypot(direction.x, direction.z) : 0;
    if (!length || apart < 0.5) return true;
    return (dx * direction.x + dz * direction.z) / (apart * length) >= Math.cos(HIT_SIDE_DEGREES * Math.PI / 180);
}

const isArcher = mob => ARCHERS.has(mob.name) || throws(mob);
// What a bow answers wherever it is in view: it flies, or keeps off and fires, out of a sword's reach.
const SHOT_DOWN = new Set(['ghast', 'blaze', 'phantom']);
const SHOOT_WITHIN = 48;
const CREEPER_NEAR = 7;

/**
 * How many mobs at once the bot takes on by its own judgment: a lone melee mob bare-handed (measured trials
 * lost two zombies), three melee mobs and an archer with a sword or an axe, and a second archer with a full
 * iron set or better, or with a shield. By its own judgment in the arenas, a stone sword and a shield beat two
 * skeletons every time (8 damage on Java, 5 to 8 on Bedrock), where backing away from them in the walled pen
 * lost two rounds of three on Java and every round on Bedrock. In the arenas (three runs each, every swing timed to the weapon) a stone or copper sword
 * beat three zombies with at most 3 damage taken on either edition, and one skeleton with 4 on Java and none
 * on Bedrock, while backing away from that skeleton cost 8 to 16 on Java and every time brought the bot near
 * death on Bedrock. Two skeletons cost a sword alone 8 on Java; an iron sword in iron armor won every round on
 * both editions, two skeletons with 4 damage at most. Under half health, or with food at 6 or less, it is the
 * lone mob again, whatever the gear.
 * @param {object} self - {health, food, armed, armor, shielded}
 * @returns {{melee: number, archers: number, thrower: boolean}} thrower: whether a lone frostbite throwing
 *     ice balls is taken on whatever the bot holds
 */
export function fightScope(self) {
    if (self.health < FIGHT_HEALTH || (self.food ?? 20) <= FIGHT_FOOD) return { melee: 1, archers: 0, thrower: false };
    if (!self.armed) return { melee: 1, archers: 0, thrower: true };
    return { melee: 3, archers: (self.armor ?? 0) >= ARMORED || self.shielded ? 2 : 1, thrower: true };
}

/**
 * Whether the archers that have come for the bot are within what its gear takes on, beside `melee` melee mobs.
 * Bare-handed that is none, but for a frostbite throwing ice balls with nothing else about: it is the one mob.
 * Unlike a skeleton it walks up to the bot as it throws, so hiding from it only puts the fight off. In the
 * arena, by the bot's own judgment, bare hands beat it four times in four for 6 to 12 damage; hidden from
 * instead, as a skeleton is, the bot died three times in four.
 */
function archersInScope(archers, melee, scope) {
    if (melee > scope.melee) return false;
    if (archers.length <= scope.archers) return true;
    return scope.thrower && melee === 0 && archers.length === 1 && throws(archers[0]);
}

const ignore = { stance: 'ignore' };
const pointsOf = mobs => mobs.map(mob => ({ ...mob.position }));
const noOrders = () => null;

// Whether a mob has come for the bot: a melee one that has picked a target, or is close enough that it is
// about to, within 8; one that shoots, aiming or with a target, within its range.
function comesFor(mob) {
    if (isRanged(mob)) return (mob.aiming || mob.aggressive) && mob.distance <= AIM_WITHIN;
    return (mob.aggressive || mob.distance <= CLOSE) && mob.distance <= CROWD_WITHIN;
}

// Whether a mob is one to take on for someone else's sake.
const threatensOther = mob => Boolean(mob.after) && mob.distance <= HELP_WITHIN;
const apart = (a, b) => Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y, a.position.z - b.position.z);

// Whether a mob aiming at the bot is fought because cover did nothing against it and it is right beside the bot.
const foughtForWantOfCover = (mob, self, noCover) => isRanged(mob) && mob.aiming && mob.distance <= BESIDE && noCover(mob.id)
    && !TOO_STRONG.has(mob.name) && self.health >= FIGHT_HEALTH && (self.food ?? 20) > FIGHT_FOOD;

/**
 * @param {object[]} mobs - hostile mobs, nearest first: {id, name, position, distance, seenNow, aiming, canHit,
 *     aggressive}. Stand-ins (seenNow false) are places to keep away from, never a reason to act.
 * @param {object} self - {position, health, food, gameMode, armed, armor}
 * @param {object} [extra]
 * @param {{at: number, direction: {x:number, z:number}|null, explained?: boolean}[]} [extra.hits] - hits
 *     felt, newest last; `explained` when a mob that could have dealt it was in view as it landed
 * @param {number} [extra.now]
 * @param {(key: string) => string|null} [extra.ownerOf] - which reflex has taken a mob (the claims)
 * @param {(mob: object) => {stance: string, distance?: number}|null} [extra.orderOf] - the standing order
 *     that applies to a mob now
 * @param {(mob: object) => boolean} [extra.shooting] - whether the fight will shoot this mob (shotTargets)
 * @param {(id: number) => boolean} [extra.gaveUp] - whether the fight gave up on a mob lately (or couldn't
 *     reach it): an archer it would have rushed is then hidden from again
 * @param {(id: number) => boolean} [extra.noCover] - whether taking cover from this mob did nothing lately
 * @returns {{stance: string, key?: string, from?: object[], ids?: number[], reason?: string, distance?: number, cover?: boolean}}
 *     `ids`: the mobs it is about, whose places `from` holds as they were
 */
export function decideMobThreat(mobs, self, { hits = [], now = Date.now(), ownerOf = () => null, orderOf = noOrders, gaveUp = () => false, shooting = () => false, noCover = () => false } = {}) {
    if (self.gameMode === 'creative' || self.gameMode === 'spectator') return ignore;
    const seen = mobs.filter(mob => mob.seenNow && mob.distance <= SEEN_WITHIN);
    const recent = hits.filter(hit => now - hit.at <= HITS_WITHIN_MS);
    const fought = mob => ownerOf(`id:${mob.id}`) === 'self_defense';
    const stanceOf = mob => orderOf(mob)?.stance ?? null;
    const own = mob => stanceOf(mob) === null;             // goes by the bot's own judgment
    const heeded = mob => stanceOf(mob) !== 'ignore';

    // 3. Low health: away from everything, the mobs out of view included. No order reaches this.
    if (self.health < LOW_HEALTH && (seen.length > 0 || recent.length > 0)) {
        const from = [...pointsOf(mobs.filter(mob => mob.distance <= SEEN_WITHIN)), ...hitPoints(recent, self)];
        const ids = mobs.filter(mob => mob.distance <= SEEN_WITHIN).map(mob => mob.id);
        if (from.length) return { stance: 'flee', key: 'low health', from, ids, reason: 'low health', distance: FLEE_TO };
    }

    // What the bot takes on by its own judgment, by its gear, and what has come for it.
    const scope = fightScope(self);
    const coming = seen.filter(mob => own(mob) && isMelee(mob) && (mob.aggressive || mob.distance <= CLOSE) && mob.distance <= CROWD_WITHIN);
    const archers = seen.filter(mob => own(mob) && isArcher(mob) && comesFor(mob));
    // An archer the fight will rush: armored enough, not too many of them or of the rest, and not one the fight
    // gave up on (out of reach, or its hits didn't land).
    const rushed = mob => isArcher(mob) && archersInScope(archers, coming.length, scope) && !gaveUp(mob.id);

    // 4. A mob aiming at the bot: out of its line of sight, unless the fight will rush it or shoot it.
    const canHit = mob => mob.canHit !== false || recent.some(hit => explainsHit(mob, hit.direction, self.position));
    const aiming = seen.find(mob => own(mob) && isRanged(mob) && mob.aiming && mob.distance <= AIM_WITHIN && canHit(mob) && !rushed(mob) && !shooting(mob)
        && !(foughtForWantOfCover(mob, self, noCover) && !gaveUp(mob.id)));
    if (aiming) return { stance: 'take_cover', key: `id:${aiming.id}`, from: [{ ...aiming.position }], ids: [aiming.id], reason: 'aiming', name: aiming.name, distance: AIM_WITHIN + 2, cover: !noCover(aiming.id) };

    // A standing order to back away: from every mob so ordered that has come for the bot, at once.
    const toFlee = seen.filter(mob => stanceOf(mob) === 'flee' && comesFor(mob));
    if (toFlee.length) {
        const distance = Math.max(...toFlee.map(mob => orderOf(mob).distance ?? RETREAT_TO));
        const key = toFlee.length === 1 ? `id:${toFlee[0].id}` : 'ordered';
        // Backed away from because they are someone's, not because the bot was told to.
        const reason = toFlee.every(mob => orderOf(mob).spared) ? 'spared' : 'ordered';
        return { stance: 'retreat', key, from: pointsOf(toFlee), ids: toFlee.map(mob => mob.id), reason, name: toFlee[0].name, names: toFlee.map(mob => mob.name), distance };
    }

    // 5. Outnumbered: a fight the bot took on one mob doesn't hold this back, a second one changes it. A mob
    // that close counts whether or not it has picked a target yet: it is about to, and a second or two
    // waiting for it to show is a second or two of hits. Only mobs with no order count toward a crowd (the
    // ones it was told to fight are the fight's), but a crowd is backed away from all at once, those included.
    // More than the gear takes on, or two or more with one the bot shouldn't fight among them.
    if (coming.length > scope.melee || (coming.length >= 2 && coming.some(mob => TOO_STRONG.has(mob.name)))) {
        const crowd = mobs.filter(mob => heeded(mob) && isMelee(mob) && mob.distance <= SEEN_WITHIN && (mob.aggressive || !mob.seenNow || mob.distance <= CLOSE));
        return { stance: 'retreat', key: 'crowd', from: pointsOf(crowd), ids: crowd.map(mob => mob.id), reason: 'outnumbered', names: coming.map(mob => mob.name), distance: RETREAT_TO };
    }

    // 5b. One the bot shouldn't fight.
    if (coming.length === 1 && !fought(coming[0]) && coming[0].aggressive) {
        const mob = coming[0];
        const why = TOO_STRONG.has(mob.name) ? 'too strong' : self.health < FIGHT_HEALTH ? 'hurt'
            : (self.food ?? 20) <= FIGHT_FOOD ? 'hungry' : null;
        if (why) return { stance: 'retreat', key: `id:${mob.id}`, from: [{ ...mob.position }], ids: [mob.id], reason: why, name: mob.name, distance: RETREAT_TO };
    }

    // 7. Hits from something the bot can't see. A hit that landed with a mob in view that could have dealt
    // it is not one of them, even if that mob has since died or slipped out of view: in a fight against two,
    // the first one's last hits would otherwise send the bot away from the second.
    const withSide = recent.filter(hit => hit.direction && !hit.explained);
    if (withSide.length >= 2 && !seen.some(couldHaveHit)) {
        return { stance: 'retreat', key: 'unseen hits', from: hitPoints(withSide, self), ids: [], reason: 'unseen hits', distance: 12 };
    }
    return ignore;
}

// Where hits came from, as points a few blocks off on the side each came from: enough to run from.
function hitPoints(hits, self) {
    return hits.filter(hit => hit.direction).map(hit => ({
        x: self.position.x + hit.direction.x * 4, y: self.position.y, z: self.position.z + hit.direction.z * 4,
    }));
}

/**
 * Rule 6, the fight: a lone melee mob coming at the bot, fought only when the bot is fit for it. Measured
 * trials (unarmed, unarmored) won one mob of most kinds and lost two zombies, so the scope is one mob,
 * half health or more, and food to sprint on. The mob reflex retreats from what is left out. A standing
 * order to fight widens it: any mob so ordered that comes for the bot, nearest first, while the bot is at
 * the order's minimum health or more; ranged ones too, within their range. With none of these, a mob that is after
 * someone else in view (`after`), by the bot's own judgment of it and of the mobs round the two.
 * @param {object[]} mobs - as for decideMobThreat
 * @param {object} self - {health, food, gameMode}
 * @param {object} [extra]
 * @param {(mob: object) => boolean} [extra.reachable] - the cached path verdict
 * @param {(key: string) => string|null} [extra.ownerOf]
 * @param {(id: number) => boolean} [extra.givenUp] - a target the bot gave up on lately
 * @param {(mob: object) => object|null} [extra.orderOf] - as for decideMobThreat
 * @param {(id: number) => boolean} [extra.noCover] - as for decideMobThreat
 * @returns {object|null} the mob to fight
 */
export function chooseFight(mobs, self, { reachable = () => true, ownerOf = () => null, givenUp = () => false, orderOf = noOrders, noCover = () => false } = {}) {
    if (self.gameMode === 'creative' || self.gameMode === 'spectator') return null;
    if (self.health < LOW_HEALTH) return null;
    const stanceOf = mob => orderOf(mob)?.stance ?? null;
    const free = mob => {
        if (givenUp(mob.id)) return false;
        const owner = ownerOf(`id:${mob.id}`);
        return !owner || owner === 'self_defense';
    };

    // A standing order to fight: the nearest such mob that has come for the bot, however many there are.
    // Its minimum health was already checked (orderOf gives no order under it).
    const ordered = mobs.find(mob => mob.seenNow && mob.name !== 'creeper' && stanceOf(mob) === 'fight' && comesFor(mob) && free(mob));
    if (ordered) return reachable(ordered) ? ordered : null;

    // The bot's own judgment: as many as its gear takes on (fightScope), with the bot fit for it. Mobs it was
    // told to ignore aren't there.
    if (self.health < FIGHT_HEALTH || (self.food ?? 20) <= FIGHT_FOOD) return null;
    const there = mobs.filter(mob => mob.seenNow && stanceOf(mob) !== 'ignore');
    const near = mob => mob.distance <= CROWD_WITHIN;
    const mine = ownFight(there, self, { free, takes: mob => stanceOf(mob) === null, comes: comesFor, around: there.filter(near) });
    if (mine) return reachable(mine) ? mine : null;
    const beside = there.find(mob => stanceOf(mob) === null && free(mob) && foughtForWantOfCover(mob, self, noCover));
    if (beside) return reachable(beside) ? beside : null;
    const theirs = there.filter(threatensOther);
    if (!theirs.length) return null;
    const where = [...theirs, ...theirs.map(one => one.after)];
    // One it is told to fight is left to its judgment here: the order is about what comes for the bot. One that has only
    // just gone out of view is still there with the rest, which a bot on its way into them does well to remember.
    const other = ownFight(there, self, { free, takes: mob => stanceOf(mob) !== 'flee', comes: mob => comesFor(mob) || threatensOther(mob),
        around: mobs.filter(mob => stanceOf(mob) !== 'ignore' && (near(mob) || where.some(one => apart(one, mob) <= CROWD_WITHIN))) });
    return other && reachable(other) ? other : null;
}

/**
 * The nearest mob to fight by the bot's own judgment, or null when there is none or they are more than its gear takes on.
 * @param {object[]} there - the mobs in view that are to be reckoned with
 * @param {object} self
 * @param {object} by
 * @param {(mob: object) => boolean} by.free - whether the fight may take a mob on: no other reflex has it, not given up on
 * @param {(mob: object) => boolean} by.takes - whether the orders leave a mob to it
 * @param {(mob: object) => boolean} by.comes - whether a mob has come for someone the bot fights for
 * @param {object[]} by.around - the mobs where the fight would be
 */
function ownFight(there, self, { free, takes, comes, around }) {
    const scope = fightScope(self);
    const melee = there.filter(mob => isMelee(mob) && (mob.aggressive || mob.after) && comes(mob));
    // Beside an archer, one right by the bot counts though it hasn't picked a target yet, as it does in
    // decideMobThreat: cover and the fight must agree on whether a frostbite throwing is alone.
    const about = there.filter(mob => isMelee(mob) && comes(mob)).length;
    // Archers count where the gear takes any on; where it takes none, a lone frostbite throwing still does.
    const aimed = there.filter(mob => isArcher(mob) && comes(mob));
    const archers = scope.archers > 0 || (aimed.length > 0 && archersInScope(aimed, about, scope)) ? aimed : [];
    if (melee.length + archers.length === 0) return null;
    if (!archersInScope(archers, about, scope)) return null;
    // Others close by that haven't picked a target yet soon will: they count too.
    if (around.filter(isMelee).length > scope.melee) return null;
    if ([...melee, ...archers].some(mob => TOO_STRONG.has(mob.name))) return null;
    // The nearest of them it is free to take on (no order of its own: flee, or a fight it isn't free for).
    return [...melee, ...archers].filter(mob => takes(mob) && free(mob)).sort((a, b) => a.distance - b.distance)[0] ?? null;
}

/**
 * The mobs the fight would shoot, nearest first: with a bow and arrows (`self.shoots`), an archer that has come
 * for the bot, or a ghast, a blaze or a phantom in view within 48, that the bot has a clear shot at and is free
 * to take on (no order to flee or to ignore it, not given up on, not another reflex's). None at low health,
 * while a melee mob is close, or with a creeper near.
 * @param {object[]} mobs - as for decideMobThreat
 * @param {object} self - as for decideMobThreat, with `shoots`
 * @param {object} [extra]
 * @param {(mob: object) => boolean} [extra.shootable] - whether an arrow would reach it from where the bot stands
 * @param {(key: string) => string|null} [extra.ownerOf]
 * @param {(id: number) => boolean} [extra.givenUp]
 * @param {(mob: object) => {stance: string}|null} [extra.orderOf]
 * @returns {object[]}
 */
export function shotTargets(mobs, self, { shootable = () => true, ownerOf = () => null, givenUp = () => false, orderOf = noOrders } = {}) {
    if (self.gameMode === 'creative' || self.gameMode === 'spectator') return [];
    if (!self.shoots || self.health < LOW_HEALTH) return [];
    const seen = mobs.filter(mob => mob.seenNow);
    if (seen.some(mob => mob.name === 'creeper' && mob.distance <= CREEPER_NEAR)) return [];
    if (seen.some(mob => isMelee(mob) && mob.distance <= CLOSE)) return [];
    const stanceOf = mob => orderOf(mob)?.stance ?? null;
    const free = mob => {
        if (givenUp(mob.id)) return false;
        const owner = ownerOf(`id:${mob.id}`);
        return !owner || owner === 'self_defense';
    };
    return seen
        .filter(mob => stanceOf(mob) === null || stanceOf(mob) === 'fight')
        // The bow-carrying archers only: how the bow is used on them is Mindcraft-CE's, which knows them by name.
        // A frostbite throwing ice balls comes to the bot by itself, and is met with the sword or hidden from.
        .filter(mob => (SHOT_DOWN.has(mob.name) && mob.distance <= SHOOT_WITHIN) || (ARCHERS.has(mob.name) && comesFor(mob)))
        .filter(mob => free(mob) && shootable(mob))
        .sort((a, b) => a.distance - b.distance);
}

// Mindcraft-CE's swipe (combat.js): a slime or a magma cube hops slowly and harms only by touch, and shows the
// game no target, so the fight never takes one on; one in reach is swiped at where the bot stands, never gone after.
const CUBES = new Set(['slime', 'magma_cube']);
const SWIPE_WITHIN = 3.2;

/**
 * The slime or magma cube to swipe at where the bot stands: the nearest in reach that the bot is free to hit
 * (not one it was told to leave alone or keep away from, not one given up on). None with aggression on, which
 * goes after cubes itself, or in creative.
 * @param {object[]} mobs - as for decideMobThreat
 * @param {object} self - as for decideMobThreat
 * @param {object} [extra]
 * @param {(mob: object) => {stance: string}|null} [extra.orderOf]
 * @param {(id: number) => boolean} [extra.givenUp]
 * @param {boolean} [extra.aggression] - whether the aggression mode is on
 * @returns {object|null}
 */
export function cubeToSwipe(mobs, self, { orderOf = noOrders, givenUp = () => false, aggression = false } = {}) {
    if (aggression || self.gameMode === 'creative' || self.gameMode === 'spectator') return null;
    const stanceOf = mob => orderOf(mob)?.stance ?? null;
    return mobs.filter(mob => mob.seenNow && CUBES.has(mob.name) && mob.distance <= SWIPE_WITHIN && !givenUp(mob.id)
        && stanceOf(mob) !== 'ignore' && stanceOf(mob) !== 'flee')
        .sort((a, b) => a.distance - b.distance)[0] ?? null;
}

/**
 * Whether to have the weapon in hand for phantoms (Mindcraft-CE's, combat.js): one is in view, the bot has a
 * sword or an axe and no bow. A phantom swoops faster than a weapon is taken out, and the reflex that hits one
 * in reach (Mindcraft-CE's tick reflexes, src/agent/tick_reflexes/) hits with whatever is held.
 * @param {object[]} mobs - as for decideMobThreat
 * @param {object} self - as for decideMobThreat, with `armed` and `shoots`
 */
export function armForPhantoms(mobs, self) {
    if (self.shoots || !self.armed || self.gameMode === 'creative' || self.gameMode === 'spectator') return false;
    return mobs.some(mob => mob.seenNow && mob.name === 'phantom');
}

/**
 * Whether a mob may be fought once a fight is under way, as the fight turns from one mob to the next (it
 * fights in place, hitting whichever is in reach). The same mobs chooseFight would take on: one that has
 * come for the bot, or is after someone else near enough, and is in view, and that an order tells it to fight, or that it
 * would fight on its own (a melee mob, not one too strong). Never one it was told to leave alone or back away from, one it gave
 * up on, or one another reflex has taken. An archer only when the gear's scope takes archers on (a frostbite
 * throwing, whenever the bot is fit to fight).
 * @param {object} mob - as for decideMobThreat
 * @param {object} [extra] - ownerOf, givenUp and orderOf, as for chooseFight, and the gear's `scope` (fightScope)
 */
export function joinsFight(mob, { ownerOf = () => null, givenUp = () => false, orderOf = noOrders, scope = { melee: 1, archers: 0 } } = {}) {
    if (!mob.seenNow || mob.name === 'creeper' || !(comesFor(mob) || threatensOther(mob)) || givenUp(mob.id)) return false;
    const owner = ownerOf(`id:${mob.id}`);
    if (owner && owner !== 'self_defense') return false;
    const stance = orderOf(mob)?.stance ?? null;
    if (stance === 'fight') return true;
    if (stance !== null) return false;
    return (isMelee(mob) && !TOO_STRONG.has(mob.name)) || (isArcher(mob) && (scope.archers > 0 || Boolean(scope.thrower && throws(mob))));
}

/**
 * The orders as the mob reflex goes by them. An order to fight a mob leaves that mob to the fight; once the
 * fight has given up on it (it couldn't get closer, or its hits didn't land), nothing would deal with it, and
 * an archer could shoot the bot where it stands. So for a mob the fight gave up on, an order to fight no
 * longer holds, and the bot's own judgment is back: cover from an archer, a retreat from a crowd.
 * @param {(mob: object) => object|null} orderOf
 * @param {(id: number) => boolean} gaveUp - whether the fight gave up on a mob lately
 */
export function ordersAfterGivingUp(orderOf, gaveUp) {
    return mob => {
        const order = orderOf(mob);
        return order?.stance === 'fight' && gaveUp(mob.id) ? null : order;
    };
}
