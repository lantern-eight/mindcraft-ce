// SPDX-License-Identifier: CC0-1.0
// The protection rule: may the bot break this block, or is it someone's?
//
// A block is someone's unless something says it is free to break. In this order:
//   1. the bot put it there itself to take down again (a pillar, a bridge; placing.js): free;
//   2. the bot built it to stay (a wall, a chest): free to the action that placed it, while it runs (a
//      build fixing a misplaced block, crafting taking back its table, a walk it set out of the hut it built
//      round the bot; install.js says which action a walk is for). Otherwise, once a protected area and
//      other modules' permits (`permit`) have had their say, it is someone's: the player it was built for, or
//      the bot's own build, which it leaves standing like anyone's. An order that names the very block
//      (`named`) takes down one of the bot's own build, and none built for a player;
//   3. it is inside a protected area from the settings: someone's, whatever it is;
//   4. world memory saw it turn up where there had been empty space, or in place of another block, with
//      nobody but someone else to have put it there: someone's, even dirt (a tunnel walled off);
//   5. a log: free only as part of a natural tree (trees.js); leaves: free unless placed by hand;
//   6. natural terrain by name (library/natural_blocks.js): free. Anything else (planks, glass, cobblestone, a rail) was made
//      by someone: theirs.
// Logs and leaves skip rule 4: a sapling grows into a tree where there was air, and that tree is the
// world's. The tree test judges them instead.
// A player's grant comes before all of these, except that a block built for a player is let go only by them, and
// a grant of a big box (grants.js) lets go only of what the bot built for the player who drew it.
//
// The rule only ever forbids. It reads the world through the reader it is handed, which under fair play is
// what the bot sees and remembers, so it can make the bot more careful than a player but never better
// informed. It decides nothing else: where it is enforced is enforce.js.
import { isCanopy, isEmpty, isNaturalTerrain, isTrunk } from '../library/natural_blocks.js';
import { createTreeJudge } from './trees.js';

const FLUIDS = new Set(['water', 'lava', 'bubble_column']);

/** A protected area from the settings, checked, or null when it can't be used. */
export function compileArea(area) {
    if (!area || typeof area !== 'object') return null;
    const name = typeof area.name === 'string' && area.name ? area.name : 'protected area';
    const dimension = typeof area.dimension === 'string' ? area.dimension.replace('minecraft:', '') : null;
    const finite = (...values) => values.every(Number.isFinite);
    if (area.min && area.max && finite(area.min.x, area.min.y, area.min.z, area.max.x, area.max.y, area.max.z)) {
        const lo = axis => Math.min(area.min[axis], area.max[axis]), hi = axis => Math.max(area.min[axis], area.max[axis]);
        const [x0, y0, z0, x1, y1, z1] = [lo('x'), lo('y'), lo('z'), hi('x'), hi('y'), hi('z')];
        return { name, dimension, contains: p => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1 && p.z >= z0 && p.z <= z1 };
    }
    if (finite(area.x, area.z, area.radius) && area.radius > 0) {
        const r2 = area.radius * area.radius;
        return { name, dimension, contains: p => (p.x + 0.5 - area.x) ** 2 + (p.z + 0.5 - area.z) ** 2 <= r2 };
    }
    return null;
}

/**
 * @param {object} options
 * @param {(x: number, y: number, z: number) => ({name: string, placedLeaves?: boolean|null}|null)} options.read -
 *   what the bot knows at a cell, by Java name (see trees.js)
 * @param {(name: string) => string} [options.javaName] - a block's name in Java's terms
 * @param {(x: number, y: number, z: number) => string|null} [options.tagOf] - world memory's tag for a cell:
 *   'placed', 'kept', 'dug', 'built' or null. Without world memory, nothing is known built
 * @param {(x: number, y: number, z: number) => string|null} [options.ownerOf] - world memory's owner of a kept
 *   cell: the player it was built for, or null
 * @param {(x: number, y: number, z: number) => ({kind: 'kept'|'temporary', action?: *, owner?: string|null}|null)} [options.placedNow] -
 *   a block the bot placed this session that still stands: whether it was to keep, the action that placed it, and the
 *   player it was built for
 * @param {(x: number, y: number, z: number) => ({x: number, y: number, z: number}|null)} [options.otherHalfAt] - where
 *   the other half of a bed or a door is, which is placed in one go and known by one of its cells
 * @param {() => *} [options.currentAction] - the action running now, as placedNow names them, or null
 * @param {(stateId: number) => boolean} [options.leavesPersist] - were these leaves placed by hand (the edition seam)
 * @param {object[]|(() => object[])} [options.areas] - protected areas, from compileArea: a list, or what gives
 *   the list as it is now (areas.js, for the ones players mark while the bot runs)
 * @param {() => string} [options.dimension] - the dimension the bot is in
 * @param {() => number} [options.now]
 * @param {(x: number, y: number, z: number) => {by: string, ownOnly: boolean}[]} [options.grantsAt] - the players'
 *   grants of this cell (grants.js), one for each player. A granted cell may be broken, whatever else holds; a
 *   block built for a player only by their grant; and a grant of a big box (`ownOnly`) frees only what was built
 *   for its player
 * @returns {{refusal: (block: object, options?: {named?: boolean}) => ({why: string, text: string, hint?: string}|null), isTree: function,
 *   whose: (x: number, y: number, z: number) => {own: 'kept'|'temporary'|null, owner: string|null},
 *   permit: (fn: function) => () => void}} `whose` is what the bot itself placed at a cell and for whom. `permit` adds another module's say (see `refusal`), and returns its removal
 */
export function createProtector({ read, javaName = name => name, tagOf = () => null, ownerOf = () => null,
    placedNow = () => null, otherHalfAt = () => null, currentAction = () => null, leavesPersist = () => false, areas = [],
    dimension = () => 'overworld', now = Date.now, grantsAt = () => [] }) {
    // How the bot's own block in a cell was placed: 'temporary', 'kept', or null when it isn't the bot's. What
    // it placed this session says first; world memory knows the rest, across restarts.
    const ownKind = (x, y, z) => {
        const session = placedNow(x, y, z);
        if (session) return session.kind === 'temporary' ? 'temporary' : 'kept';
        const tag = tagOf(x, y, z);
        return tag === 'placed' ? 'temporary' : tag === 'kept' ? 'kept' : null;
    };
    // The same, with the player a block it built to stay was built for, or null when that was its own idea, and the
    // action of this session that placed it. A bed and a door are one thing, whichever half of it is asked about.
    const placing = (x, y, z) => {
        const half = ownKind(x, y, z) ? null : otherHalfAt(x, y, z);
        if (half) ({ x, y, z } = half);
        const own = ownKind(x, y, z), now = placedNow(x, y, z);
        return { own, owner: own === 'kept' ? ownerOf(x, y, z) ?? now?.owner ?? null : null, action: now?.action ?? null };
    };
    const whose = (x, y, z) => { const { own, owner } = placing(x, y, z); return { own, owner }; };
    // The bot's own doing, whichever kind: its table beside a trunk doesn't make the tree a cabin.
    const trees = createTreeJudge({ read, own: (x, y, z) => ownKind(x, y, z) !== null, now });
    // Other modules' say over blocks they know more about (farming, over the crops of fields the bot may tend).
    // Each is asked `{x, y, z, name, own, owner}`, where `own` is how the bot placed it (`'kept'`, or null when it is
    // not the bot's) and `owner` the player it was built for, and answers `{ok: true}` to let the bot break it, `{hint}` to add advice to
    // a refusal, or null. A permit can only free a block: it is asked after protected areas, which stay absolute.
    const permits = new Set();
    const areasNow = typeof areas === 'function' ? areas : () => areas;

    /**
     * Why the bot may not break this block, or null when it may.
     * @param {{name: string, position: {x,y,z}, stateId?: number, rememberedAt?: number}} block
     * @param {object} [options]
     * @param {boolean} [options.named] - whether the bot was ordered to break this very block
     */
    function refusal(block, { named = false } = {}) {
        if (!block?.name || !block.position) return null;
        const name = javaName(block.name);
        if (isEmpty(name) || FLUIDS.has(name)) return null;
        const x = Math.floor(block.position.x), y = Math.floor(block.position.y), z = Math.floor(block.position.z);
        const { own, owner, action } = placing(x, y, z);
        // A player let the bot break this very block: that comes before every other rule, protected areas too.
        // A block built for a player is theirs to let go, and a big box lets go of nothing else.
        if (grantsAt(x, y, z).some(grant => (owner ? grant.by === owner : !grant.ownOnly))) return null;
        if (own === 'temporary') return null;
        if (own === 'kept' && action !== null && action === currentAction()) return null;
        const here = String(dimension() ?? 'overworld').replace('minecraft:', '');
        const area = areasNow().find(a => (!a.dimension || a.dimension === here) && a.contains({ x, y, z }));
        if (area) return { why: 'area', text: `it is inside the protected area "${area.name}"` };
        if (named && own === 'kept' && !owner) return null;
        let hint = null;
        for (const permit of permits) {
            const say = permit({ x, y, z, name, own, owner });
            if (say?.ok) return null;
            if (say?.hint) hint ??= say.hint;
        }
        const reason = own === 'kept'
            ? (owner ? { why: 'kept', owner, text: `I built it for ${owner}` } : { why: 'kept', owner: null, text: 'I built it to keep' })
            : rule(x, y, z, name, block);
        return reason && hint ? { ...reason, hint } : reason;
    }

    /** The rule itself, for a block no permit freed: why it is someone's, or null. */
    function rule(x, y, z, name, block) {
        const trunk = isTrunk(name), canopy = isCanopy(name);
        if (!trunk && !canopy && tagOf(x, y, z) === 'built') return { why: 'built', text: `I saw someone put it there` };
        if (trunk) return trees.isTree(x, y, z, name) ? null : { why: 'not a tree', text: `it is not part of a tree I can see, so it may be someone's build` };
        if (canopy) {
            // Only leaves in view right now say whether a hand placed them; remembered ones count as grown.
            const placed = name.endsWith('_leaves') && block.stateId != null && block.rememberedAt === undefined && leavesPersist(block.stateId);
            return placed ? { why: 'made', text: `those leaves were placed by hand` } : null;
        }
        if (isNaturalTerrain(name)) return null;
        return { why: 'made', text: `${name} isn't natural ground, so someone made it` };
    }

    return {
        refusal, whose,
        isTree: (x, y, z, name) => trees.isTree(x, y, z, javaName(name)),
        permit(fn) { permits.add(fn); return () => permits.delete(fn); },
    };
}
