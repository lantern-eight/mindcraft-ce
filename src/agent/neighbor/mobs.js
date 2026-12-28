// SPDX-License-Identifier: CC0-1.0
// The rule for players and mobs: may the bot attack this one, or is it someone's?
//
// A decent player doesn't hit other players, and leaves other players' animals alone. Whose an animal is
// shows, and this goes by what shows:
//   - another player: never attacked;
//   - a mob with a name tag, a tamed one, one on a lead: someone's, whatever kind of mob it is;
//   - an animal fenced in (pens.js): someone's herd. A player can let the bot hunt in a pen (hunt_leave.js);
//   - a young animal: left to grow.
// The last two hold for mobs that leave a player alone. A hostile mob shut in a pit, or a baby zombie, is
// fought like any other; one a player named or tied up is not, and the bot keeps away from it instead.
//
// The rule only ever forbids, and it is handed everything it reads: what marks a mob is asked of the edition
// seam and of perception by whoever builds it (install.js), so it knows of a mob only what the bot sees.
// It decides nothing else: where it is enforced is enforce.js.

// Who lives among people and does the bot no harm unless it is hurt.
const VILLAGE_FOLK = new Set(['villager', 'wandering_trader', 'iron_golem', 'snow_golem', 'copper_golem', 'allay']);

/**
 * @param {object} options
 * @param {{players: boolean, animals: boolean}} options.rules - which halves of the rule are on
 * @param {(entity: object) => boolean} options.isHostile - does this kind of mob attack players unprovoked
 * @param {(entity: object) => boolean} options.isBaby
 * @param {(entity: object) => boolean} options.isTamed
 * @param {(entity: object) => string|null} options.nameTagOf - what the mob's name tag says, or null without one
 * @param {(entity: object) => boolean} options.onLead
 * @param {(entity: object) => boolean} options.penned - is the mob fenced in (pens.js)
 * @param {(entity: object) => boolean} [options.isCalm] - does this mob leave a player alone until it is hurt, and
 *   is it not after the bot now (an enderman, a wild wolf)
 * @param {object|null} [options.leave] - the players' leave to hunt (hunt_leave.js), or none
 * @returns {{refusal: (entity: object) => ({why: string, who: string, text: string, hint: string}|null),
 *   struck: (entity: object) => void, bystander: (entity: object) => boolean}} `refusal`: why the bot may not attack
 *   this one, or null when it may. `struck`: the bot hit it, which uses up a player's leave when that is what let it.
 *   `bystander`: whether a blow meant for another mob must not reach this one
 */
export function createMobRule({ rules, isHostile, isBaby, isTamed, nameTagOf, onLead, penned, isCalm = () => false, leave = null }) {
    const whoIs = entity => {
        const p = entity.position;
        const kind = String(entity.name ?? 'mob').replace(/_/g, ' ');
        return p ? `the ${kind} at ${Math.floor(p.x)}, ${Math.floor(p.y)}, ${Math.floor(p.z)}` : `the ${kind}`;
    };

    /** The rule itself. `byLeave` is set when only a player's leave to hunt frees the mob. */
    function judge(entity) {
        if (!entity || (!entity.name && !entity.type)) return { reason: null };
        if (entity.type === 'player') {
            if (!rules.players) return { reason: null };
            const who = entity.username ?? 'that player';
            return { reason: { why: 'player', who, text: `${who} is a player, and you don't attack players`, hint: 'If a player attacks you, get away from them.' } };
        }
        if (!rules.animals) return { reason: null };
        const who = whoIs(entity);
        const hostile = isHostile(entity);
        const owned = text => ({ reason: { who, text, hint: hostile ? 'Leave it be, and keep away from it if it comes for you.' : 'Leave other players\' animals alone.' } });
        const tag = nameTagOf(entity);
        if (tag !== null) return withWhy(owned(`it has a name tag ("${tag}"), so it is someone's`), 'named');
        if (isTamed(entity)) return withWhy(owned('it is tamed, so it is someone\'s pet'), 'tamed');
        if (onLead(entity)) return withWhy(owned('it is on a lead, so it is someone\'s'), 'lead');
        if (hostile) return { reason: null };
        let byLeave = false;
        if (penned(entity)) {
            if (!leave?.covers(entity.name, entity.id)) {
                return { reason: { why: 'penned', who, text: 'it is fenced in, so it is someone\'s',
                    hint: `Find one in the wild, or ask its owner: a player can let you hunt by typing !allowHunt ${entity.name}.` } };
            }
            byLeave = true;
        }
        if (isBaby(entity)) return { reason: { why: 'baby', who, text: 'it is a baby', hint: 'Leave the young to grow: find a grown one.' } };
        return { reason: null, byLeave };
    }
    const withWhy = (verdict, why) => ({ reason: { why, ...verdict.reason } });

    return {
        refusal: entity => judge(entity).reason,
        struck(entity) {
            const verdict = judge(entity);
            if (!verdict.reason && verdict.byLeave) leave.took(entity.name, entity.id);
        },
        // Wider than whom it may not attack: a villager, a golem or a calm wolf the bot may be told to fight, but it
        // is no part of the fight it happens to stand beside.
        bystander: entity => Boolean(judge(entity).reason) || (rules.animals && Boolean(entity) && (VILLAGE_FOLK.has(entity.name) || isCalm(entity))),
    };
}
