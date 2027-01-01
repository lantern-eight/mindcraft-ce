// SPDX-License-Identifier: CC0-1.0
// The edition seam's answers for Bedrock Edition (see src/agent/edition/index.js).
//
// Fair play, world memory and chest sorting were written against Java's game data. Two things they read
// are shaped differently on Bedrock, and this file answers for them:
//
//   - **How block states are numbered.** A current Bedrock server numbers each block state with a 32-bit
//     hash of its name and properties (the server says so when the bot joins). The numbers have no order,
//     so a block type has no run from a first to a last number the way it has on Java. The game data
//     lists each block's numbers instead (`block.states`, in the order of the per-state facts such as
//     collision shapes). A server that doesn't hash numbers its states from 0, as Java does.
//   - **What a chunk holds.** A section the server reported as all air is never made, so reading a cell
//     there gives nothing, where Java gives air. And a section keeps one palette per layer (the second
//     layer is mostly the water a block stands in), each entry an object that holds the state number.
//   - **Sounds.** A Bedrock client makes most mob noises itself. The server sends a sound for some things
//     a mob does, and only an event when a mob is hurt or dies, from which the client plays the cry. It
//     never sends a mob's everyday noises (a cow's moo): the client makes those up as it goes, and so
//     does the bot's (everyday_noises.js).
//   - **Operator rights,** which a Bedrock server gives as a permission level, not an entity status.
//   - **A block state's properties,** which Bedrock's game data lists for every state by name, with
//     Bedrock's own names (`upper_block_bit` for the top half of a door).
//   - **A double chest,** whose two halves name each other in their block entities, not their states.
//   - **What a sign says,** which a Bedrock sign keeps per side in its block entity, in fields of its own.
//   - **Whether a mob is a baby,** one of the entity's named flags on Bedrock, not a numbered entry.
//   - **Whether a mob is tamed or on a lead,** two more of those named flags.
//   - **Moving a stack in an open chest,** which Bedrock does with one item stack request, not clicks
//     on a cursor (window_moves.js).
//
// Read with Java's answers, a hashed state number fits no table: nothing blocked sight, and a search over
// the chunks found nothing. That is why the bot named the dirt under a grass floor it was standing on.
//
// Registered for the game data type "bedrock" when this file is first imported. connect.js imports it,
// so it is in place before any bot starts.
import { registerEdition } from '../edition/index.js';
import { DYE_COLORS } from '../edition/dyes.js';
import { javaEdition as java, composterLevel, isShelfBlock, shelfClickAt, shelfSlots } from '../edition/java.js';
import { moveStack } from './window_moves.js';
import { bedrockNamesFor } from './names.js';
import { fitsTag } from './item_tags.js';
import { drawnStatesFor } from './drawn_state.js';
import { javaProp, javaProps } from './builder_props.js';
import { foodValues } from './eating.js';
import { isHeldName } from './item_names.js';
import { everydayNoises } from './everyday_noises.js';

// The food table for each game data, read once (see foodsOf).
const FOODS = new WeakMap();

/** Does this game data give each block type a run of state numbers, as Java's does? */
const numbered = new WeakMap();
function hasStateRuns(registry) {
    let answer = numbered.get(registry);
    if (answer === undefined) {
        answer = registry.blocksArray.every(block => Number.isInteger(block.minStateId) && Number.isInteger(block.maxStateId));
        numbered.set(registry, answer);
    }
    return answer;
}

// ---- A table over hashed state numbers ----
//
// Sight asks its table about every cell a ray crosses, so the lookup has to be quick. A Map keyed by the
// hash costs about ten times a typed array; an open-addressing hash table over typed arrays costs about
// twice. The slots are laid out once per game data (StateSlots) and shared by every table over it, so a
// new table is one typed array.

class StateSlots {
    constructor(stateIds) {
        let bits = 1;
        while (2 ** bits < stateIds.length * 2) bits++; // at most half full, so probes stay short
        const capacity = 2 ** bits;
        this.mask = capacity - 1;
        this.shift = 32 - bits;
        this.keys = new Int32Array(capacity);
        this.used = new Uint8Array(capacity);
        for (const stateId of stateIds) {
            let slot = this.home(stateId);
            while (this.used[slot] && this.keys[slot] !== stateId) slot = (slot + 1) & this.mask;
            this.keys[slot] = stateId;
            this.used[slot] = 1;
        }
    }

    // Where a number's search starts: the top bits of the number times a large odd constant, which
    // spreads numbers counted from 0 as well as hashes.
    home(stateId) {
        return Math.imul(stateId, 0x9e3779b1) >>> this.shift;
    }

    /** The slot of a state number, or -1 for a number no block state has. */
    slotOf(stateId) {
        if ((stateId | 0) !== stateId) return -1; // not a whole 32-bit number: undefined, null, NaN
        let slot = this.home(stateId);
        while (this.used[slot]) {
            if (this.keys[slot] === stateId) return slot;
            slot = (slot + 1) & this.mask;
        }
        return -1;
    }
}

const slotsByRegistry = new WeakMap();
function slotsOf(registry) {
    let slots = slotsByRegistry.get(registry);
    if (!slots) {
        slots = new StateSlots(registry.blocksArray.flatMap(block => bedrockEdition.stateIdsOf(block)));
        slotsByRegistry.set(registry, slots);
    }
    return slots;
}

/** The same table as Java's (src/agent/edition/java.js), over hashed state numbers. */
class HashedStateTable {
    constructor(slots) {
        this.slots = slots;
        this.values = new Uint8Array(slots.mask + 1);
    }

    get(stateId) {
        const slot = this.slots.slotOf(stateId);
        return slot < 0 ? 0 : this.values[slot];
    }

    set(stateId, value) {
        const slot = this.slots.slotOf(stateId);
        if (slot >= 0) this.values[slot] = value;
    }

    setBlock(block, value) {
        for (const stateId of bedrockEdition.stateIdsOf(block)) this.set(stateId, value);
    }
}

// ---- Sounds ----

// What a Bedrock sound is called, as the word Java uses in its sound names, where the two differ. Hearing
// reads the Java name ("entity.creeper.primed" is a creeper about to blow).
const SOUND_WORDS = { fuse: 'primed', bow: 'shoot' };
// Sounds the server sends that a player doesn't hear: a mob that appears makes no noise.
const SILENT = new Set(['spawn']);
// The mob events a Bedrock client plays a cry for, as the word in Java's sound name.
const CRIES = { hurt_animation: 'hurt', death_animation: 'death' };
// Sounds a Bedrock server plays for a block or a blast rather than a mob, by the names it sends them under,
// as the Java sound hearing knows. One door, trapdoor or gate sound stands for all of their kinds (an iron
// door's is a door's), as hearing names them all alike, and a trapped chest's is a chest's.
const BLOCK_SOUNDS = {
    'door.open': 'block.wooden_door.open', 'door.close': 'block.wooden_door.close',
    'trapdoor.open': 'block.wooden_trapdoor.open', 'trapdoor.close': 'block.wooden_trapdoor.close',
    'fence_gate.open': 'block.fence_gate.open', 'fence_gate.close': 'block.fence_gate.close',
    'chest.open': 'block.chest.open', 'chest.closed': 'block.chest.close',
    'enderchest.open': 'block.ender_chest.open', 'enderchest.closed': 'block.ender_chest.close',
    'block.barrel.open': 'block.barrel.open', 'block.barrel.close': 'block.barrel.close',
    'shulkerbox.open': 'block.shulker_box.open', 'shulkerbox.closed': 'block.shulker_box.close',
    explode: 'entity.generic.explode',
};

// ---- Operator rights ----

// A Bedrock server's command permission levels, in order: their place is the level the operator check reports, 0 for none.
// A villager's job by its `variant`, in Bedrock's order, which is not Java's.
const VILLAGER_JOBS = ['unemployed', 'farmer', 'fisherman', 'shepherd', 'fletcher', 'librarian', 'cartographer',
    'cleric', 'armorer', 'weaponsmith', 'toolsmith', 'butcher', 'leatherworker', 'mason', 'nitwit'];

const COMMAND_LEVELS = ['normal', 'operator', 'automation', 'host', 'owner', 'internal'];

// ---- Block states by name ----

// A property's value as world memory keeps it: always a string. Bedrock gives whole numbers for flags.
const propText = value => (typeof value === 'boolean' ? (value ? '1' : '0') : String(value));

// Every state of each block, by its properties, worked out once per game data: block name ->
// { defaults: the default state's properties, values: each property's values, byProps: key -> state }.
const statesByBlock = new WeakMap();
const propsKey = props => Object.keys(props).sort().map(key => `${key}=${props[key]}`).join(',');
function blockStatesOf(registry, name) {
    let byName = statesByBlock.get(registry);
    if (!byName) {
        byName = new Map();
        for (const state of registry.blockStates ?? []) {
            let entry = byName.get(state.name);
            if (!entry) byName.set(state.name, entry = { defaults: null, values: new Map(), byProps: new Map() });
            const props = bedrockEdition.propsOfState(registry, state.stateId) ?? {};
            for (const [key, value] of Object.entries(props)) {
                if (!entry.values.has(key)) entry.values.set(key, new Set());
                entry.values.get(key).add(value);
            }
            entry.byProps.set(propsKey(props), state.stateId);
        }
        statesByBlock.set(registry, byName);
    }
    const entry = byName.get(name);
    if (entry && !entry.defaults) entry.defaults = bedrockEdition.propsOfState(registry, registry.blocksByName[name]?.defaultState) ?? {};
    return entry ?? null;
}

// ---- Chunks ----

const airStates = new WeakMap(); // registry -> air's state number
function airOf(registry) {
    let air = airStates.get(registry);
    if (air === undefined) airStates.set(registry, air = registry.blocksByName.air.defaultState);
    return air;
}

// ---- Daylight ----

// The daylight in each cell, worked out from the blocks as the game works it out on a player's device (see
// lightAt): first straight down each column, then spread sideways. Kept for each bot by chunk: a route search
// asks about every step it weighs.
const SKY_FULL = 15;
// How far daylight spreads from where it falls: it loses one of its 15 with each block.
const SPREAD = SKY_FULL - 1;
const skies = new WeakMap();   // bot -> what skiesOf keeps
const filters = new WeakMap(); // registry -> Map of state number -> how much light the block takes

/** How much of the light passing through a block it takes, 0 to 15, as the game data gives it. */
function filterOf(registry, stateId) {
    let known = filters.get(registry);
    if (!known) filters.set(registry, known = new Map());
    let filter = known.get(stateId);
    if (filter === undefined) {
        const block = registry.blocksByStateId?.[stateId];
        filter = Number.isInteger(block?.filterLight) ? block.filterLight : (block?.boundingBox === 'block' ? SKY_FULL : 0);
        known.set(stateId, filter);
    }
    return filter;
}

/**
 * Where the daylight dims on its way down one column: [y, the light at that cell and under it], from the
 * highest block that takes any, down to the one that takes the last of it. Over the first, the open sky.
 */
function dimmingOf(column, x, z) {
    const steps = [];
    let light = SKY_FULL;
    const at = { x, y: 0, z };
    for (let y = column.maxY - 1; y >= column.minY && light > 0; y--) {
        at.y = y;
        const stateId = column.getBlockStateId(at);
        if (stateId === undefined || stateId === null) { y -= y & 15; continue; } // a section never made: all air
        const filter = filterOf(column.registry, stateId);
        if (filter === 0) continue;
        light = Math.max(0, light - filter);
        steps.push([y, light]);
    }
    return steps;
}

/** One number for the chunk a block is in. */
const chunkNumber = (x, z) => (x >> 4) * 4194304 + (z >> 4);

/**
 * What is kept for a bot: `columns`, a chunk's number -> its 256 columns' dimming, each null until asked; and
 * `spreads`, a chunk's number -> the light of its cells once spread (spreadOver). Both are dropped as the
 * blocks change: a column when a block in it does, a chunk's spread when one within the light's reach of it
 * does. Null for a bot that says nothing of changes: its light is worked out each time.
 */
function skiesOf(bot) {
    if (typeof bot.on !== 'function') return null;
    let kept = skies.get(bot);
    if (kept) return kept;
    skies.set(bot, kept = { columns: new Map(), spreads: new Map() });
    const { columns, spreads } = kept;
    const dropSpreads = (x, z, reach) => {
        for (const dx of [-reach, 0, reach]) for (const dz of [-reach, 0, reach]) spreads.delete(chunkNumber(x + dx, z + dz));
    };
    const dropChunk = corner => {
        if (!corner) return;
        columns.delete(chunkNumber(corner.x, corner.z));
        dropSpreads(corner.x, corner.z, 16);
    };
    bot.on('chunkColumnLoad', dropChunk);
    bot.on('chunkColumnUnload', dropChunk);
    bot.on('blockUpdate', (before, after) => {
        const pos = (after ?? before)?.position;
        if (!pos) return;
        // Most changes take the same light as what was there (water running, a crop growing): nothing to do.
        const took = before?.stateId, takes = after?.stateId;
        if (Number.isInteger(took) && Number.isInteger(takes) && filterOf(bot.registry, took) === filterOf(bot.registry, takes)) return;
        const column = columns.get(chunkNumber(pos.x, pos.z));
        if (column) column[(pos.z & 15) * 16 + (pos.x & 15)] = null;
        dropSpreads(pos.x, pos.z, SPREAD);
    });
    // Another dimension has other land at the same places.
    bot.on('respawn', () => { columns.clear(); spreads.clear(); });
    return kept;
}

/** One column's dimming, kept once worked out. */
function stepsOf(columns, column, x, z) {
    if (!columns) return dimmingOf(column, x & 15, z & 15);
    const key = chunkNumber(x, z), index = (z & 15) * 16 + (x & 15);
    let chunk = columns.get(key);
    if (!chunk) columns.set(key, chunk = new Array(256).fill(null));
    return chunk[index] ?? (chunk[index] = dimmingOf(column, x & 15, z & 15));
}

/**
 * The daylight of every cell of one chunk: `light` holds it for the cells from `bottom` up to `top`, sixteen
 * rows of sixteen to a layer; over `top` is the open sky. Each column starts with the light that comes straight
 * down it. Then the light spreads, as it does in the game: a cell takes the light of the brightest cell beside,
 * over or under it, less one, or less what its own block takes when that is more. So the ground under a ledge
 * or a tree, and the mouth of a cave, are lit from the side, and only a cell fifteen blocks of open way from
 * the sky is dark. The chunk is worked out with the land SPREAD blocks round it, since light comes in from
 * there; a column whose chunk has not come gives and takes none.
 */
function spreadOver(bot, columns, chunkX, chunkZ) {
    const side = 16 + 2 * SPREAD, layer = side * side;
    const x0 = chunkX * 16 - SPREAD, z0 = chunkZ * 16 - SPREAD;
    const chunks = new Array(layer).fill(null), dimming = new Array(layer).fill(null);
    let top = -Infinity, bottom = 0, registry = null;
    for (let j = 0, c = 0; j < side; j++) {
        for (let i = 0; i < side; i++, c++) {
            const x = x0 + i, z = z0 + j;
            const column = bot.world.getColumn(x >> 4, z >> 4);
            if (!column) continue;
            chunks[c] = column;
            dimming[c] = stepsOf(columns, column, x, z);
            bottom = column.minY;
            registry = column.registry;
            if (dimming[c].length && dimming[c][0][0] >= top) top = dimming[c][0][0] + 1;
        }
    }
    if (top <= bottom) return { bottom, top: bottom, light: new Uint8Array(0) }; // nothing takes any light here
    const height = top - bottom;
    const light = new Uint8Array(layer * height);
    for (let c = 0; c < layer; c++) {
        if (!dimming[c]) continue;
        let y = top - 1, sky = SKY_FULL;
        for (const [from, dimmed] of dimming[c]) {
            for (; y > from; y--) light[(y - bottom) * layer + c] = sky;
            sky = dimmed;
        }
        if (sky > 0) for (; y >= bottom; y--) light[(y - bottom) * layer + c] = sky;
    }

    // What the block of a cell takes, read when the light first comes to it.
    const taken = new Uint8Array(light.length).fill(255);
    const at = { x: 0, y: 0, z: 0 };
    const takes = (n, c, k) => {
        if (taken[n] !== 255) return taken[n];
        const column = chunks[c];
        let filter = SKY_FULL;
        if (column) {
            at.x = (x0 + c % side) & 15; at.y = bottom + k; at.z = (z0 + Math.floor(c / side)) & 15;
            const stateId = column.getBlockStateId(at);
            filter = stateId === undefined || stateId === null ? 0 : filterOf(registry, stateId);
        }
        return (taken[n] = filter);
    };

    // The spread, brightest cells first, so that each cell is settled the first time the light reaches it.
    // It starts from every cell brighter than a cell beside it has light for.
    const waiting = Array.from({ length: SKY_FULL + 1 }, () => []);
    for (let k = 0, n = 0; k < height; k++) {
        for (let j = 0; j < side; j++) {
            for (let i = 0; i < side; i++, n++) {
                const lit = light[n] - 1;
                if (lit < 1) continue;
                if ((i > 0 && light[n - 1] < lit) || (i < side - 1 && light[n + 1] < lit)
                    || (j > 0 && light[n - side] < lit) || (j < side - 1 && light[n + side] < lit)) waiting[lit + 1].push(n);
            }
        }
    }
    const pass = (n, c, k, from) => {
        if (light[n] >= from - 1) return;
        const filter = takes(n, c, k);
        const lit = from - (filter > 1 ? filter : 1);
        if (lit <= light[n]) return;
        light[n] = lit;
        if (lit > 1) waiting[lit].push(n);
    };
    for (let from = SKY_FULL; from > 1; from--) {
        for (const n of waiting[from]) {
            if (light[n] !== from) continue;
            const c = n % layer, k = (n - c) / layer, i = c % side, j = (c - i) / side;
            if (i > 0) pass(n - 1, c - 1, k, from);
            if (i < side - 1) pass(n + 1, c + 1, k, from);
            if (j > 0) pass(n - side, c - side, k, from);
            if (j < side - 1) pass(n + side, c + side, k, from);
            if (k > 0) pass(n - layer, c, k - 1, from);
            if (k < height - 1) pass(n + layer, c, k + 1, from);
        }
    }

    const own = new Uint8Array(256 * height);
    for (let k = 0; k < height; k++) {
        for (let z = 0; z < 16; z++) {
            const start = k * layer + (z + SPREAD) * side + SPREAD;
            own.set(light.subarray(start, start + 16), (k * 16 + z) * 16);
        }
    }
    return { bottom, top, light: own };
}

// ---- Block names in Java's terms ----

// The game data's table from Bedrock's block names to Java's, read once per game version (see javaNameOf).
const javaNames = new Map(); // version -> translation from names.js, or null when there is no table
function javaNamesFor(registry) {
    const version = registry?.version?.minecraftVersion;
    if (!javaNames.has(version)) javaNames.set(version, bedrockNamesFor(version));
    return javaNames.get(version);
}

// The same the other way round (see blockNamed).
const ownNames = new Map(); // version -> Java's name -> Bedrock's names for it
function ownNamesOf(registry) {
    const version = registry?.version?.minecraftVersion;
    if (!ownNames.has(version)) {
        const names = new Map(), asJava = javaNamesFor(registry);
        for (const own of Object.keys(registry.blocksByName)) {
            const java = asJava?.(own)?.name;
            if (java) names.set(java, [...names.get(java) ?? [], own]);
        }
        ownNames.set(version, names);
    }
    return ownNames.get(version);
}

// The Java state each block state is drawn as, read once per game version (see drawnState).
const drawnStates = new Map(); // version -> translation from drawn_state.js
function drawnStatesOf(registry) {
    const version = registry?.version?.minecraftVersion;
    if (!drawnStates.has(version)) drawnStates.set(version, drawnStatesFor(version));
    return drawnStates.get(version);
}

// ---- Placing ----

const TURNING = Object.freeze({ sixWayByPlace: true, trapdoorsByLook: true, gatesFaceBack: true }); // see turning

// ---- Reach ----

// A survival player's reach on Bedrock (see survivalReach).
const SURVIVAL_REACH = Object.freeze({ blocks: 5, entities: 3 });

// ---- Furnaces ----

// Bedrock's furnace blocks (see furnaceOf): a burning furnace is a block of its own, not a state.
const FURNACES = new Map([
    ['furnace', { kind: 'furnace', lit: false }], ['lit_furnace', { kind: 'furnace', lit: true }],
    ['blast_furnace', { kind: 'blast_furnace', lit: false }], ['lit_blast_furnace', { kind: 'blast_furnace', lit: true }],
    ['smoker', { kind: 'smoker', lit: false }], ['lit_smoker', { kind: 'smoker', lit: true }],
]);

// ---- Melee ----

// What a melee hit does on Bedrock (see meleeOf): each item's attack damage. Bedrock's swords hit harder
// than Java's and its axes softer, so a sword is the better weapon there in every material.
const bedrockTier = (kind, damages) => Object.entries(damages).map(([material, damage]) => [`${material}_${kind}`, damage]);
const BEDROCK_DAMAGE = new Map([
    ...bedrockTier('sword', { wooden: 5, golden: 5, stone: 6, copper: 6, iron: 7, diamond: 8, netherite: 9 }),
    ...bedrockTier('axe', { wooden: 4, golden: 4, stone: 5, copper: 5, iron: 6, diamond: 7, netherite: 8 }),
    ...bedrockTier('pickaxe', { wooden: 3, golden: 3, stone: 4, copper: 4, iron: 5, diamond: 6, netherite: 7 }),
    ...bedrockTier('shovel', { wooden: 2, golden: 2, stone: 3, copper: 3, iron: 4, diamond: 5, netherite: 6 }),
    ['trident', 9],
]);
// How often an archer shoots on Bedrock, in ms, on easy and normal and on hard (see shotBeatMs): each one's
// ranged attack interval in Mojang's published behavior files.
const SHOT_BEATS = { skeleton: [3000, 2000], stray: [3000, 2000], bogged: [3500, 2500], parched: [3500, 2500] };

// A mob hurt can't be hurt again for 10 ticks. With no attack meter, that is how often a swing counts.
const BEDROCK_HURT_PAUSE_MS = 500;

// Mobs that attack any player they see, whatever happens, and the ones among them that shoot (see
// isAggressive and isAiming). By Bedrock's names: an evoker is `evocation_illager` there.
const ALWAYS_HOSTILE = new Set(['zombie', 'husk', 'drowned', 'zombie_villager', 'zombie_villager_v2', 'skeleton', 'stray', 'bogged', 'parched',
    'wither_skeleton', 'creeper', 'witch', 'pillager', 'vindicator', 'evocation_illager', 'ravager', 'slime', 'magma_cube', 'silverfish',
    'endermite', 'blaze', 'ghast', 'phantom', 'guardian', 'elder_guardian', 'hoglin', 'piglin_brute', 'vex', 'zoglin', 'breeze', 'shulker', 'frostbite']);
const SHOOTERS = new Set(['skeleton', 'stray', 'bogged', 'parched', 'pillager', 'blaze', 'ghast']);
const AIM_DEGREES = 20;
// Blocks up: a dot higher than this is a player who is only just joining, whom the server puts far over the world.
const NO_HEIGHT = 4096;
// The dimensions as a dot on the locator bar numbers them.
const LOCATOR_DIMENSIONS = { overworld: 0, the_nether: 1, the_end: 2 };
// Whether a mob holds a weapon up at a target it attacks from afar, which it does all the while it may shoot or throw.
const heldUpAtTarget = entity => Boolean(entity?.metadata?.flags_extended?.facing_target_to_range_attack);
const FROST_TICKS = 140;    // how long a freeze takes to cover the screen: the steps the frost comes in
const PUSH_WITHIN_MS = 100;
// How long what is waiting to be sent takes to go out (it goes in batches, one every 20 ms), and how long the
// connection takes to close.
const LAST_WORDS_MS = 50;
const GOODBYE_MS = 150;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
// Whether a mob's head faces a point, within `degrees`: the way it looks, as mineflayer turns its yaw (0
// faces north, -z), against the way to the point.
function faces(entity, at, degrees) {
    const yaw = entity.headYaw ?? entity.yaw;
    if (typeof yaw !== 'number') return false;
    const dx = at.x - entity.position.x, dz = at.z - entity.position.z;
    const length = Math.hypot(dx, dz);
    if (length < 1e-6) return true;
    const dot = (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / length;
    return dot >= Math.cos(degrees * Math.PI / 180);
}

// The blocks that fall when nothing holds them up (see fallsUnheld): Java's, and the snow layer.
const BEDROCK_FALLING = /^(sand|red_sand|gravel|suspicious_sand|suspicious_gravel|[a-z_]+_concrete_powder|anvil|chipped_anvil|damaged_anvil|deprecated_anvil|dragon_egg|snow_layer)$/;

export const bedrockEdition = Object.freeze({
    name: 'bedrock',

    stateIdsOf(block) {
        if (Number.isInteger(block.minStateId) && Number.isInteger(block.maxStateId)) return java.stateIdsOf(block);
        return Array.isArray(block.states) ? block.states : [];
    },

    /**
     * A cell in a section that was never made is air: the server said the whole section was, and the
     * library keeps no section for it. mineflayer's own `blockAt` answers air there too. Above and below
     * the world there is nothing to read.
     */
    readStateId(column, pos) {
        const stateId = column.getBlockStateId(pos);
        if (stateId !== undefined && stateId !== null) return stateId;
        if (pos.y < column.minY || pos.y >= column.maxY) return undefined;
        return airOf(column.registry);
    },

    /**
     * The named properties of a block state, every value a string, or null for a block with none.
     * Bedrock's game data lists them for each state; the names are Bedrock's.
     */
    propsOfState(registry, stateId) {
        const states = registry.blockStatesByStateId?.[stateId]?.states;
        if (!states) return null;
        const keys = Object.keys(states);
        if (!keys.length) return null;
        return Object.fromEntries(keys.map(key => [key, propText(states[key]?.value ?? states[key])]));
    },

    /**
     * The Java block state that looks like this one (drawn_state.js), for what draws the world with Java's block
     * models.
     */
    drawnState(registry, stateId) {
        const block = registry.blockStatesByStateId?.[stateId];
        return block ? drawnStatesOf(registry)(block.name, bedrockEdition.propsOfState(registry, stateId) ?? {}) : null;
    },

    /**
     * A block's state as the building tools show it and are asked for it, under Java's names: Bedrock's own
     * names and numbers are turned into them where building is about them (builder_props.js), and kept
     * where there is no sure name for them.
     */
    builderProps(block) {
        return javaProps(block?.name ?? '', typeof block?.getProperties === 'function' ? block.getProperties() : {});
    },

    /**
     * The values a property of a block may take, under Java's name for it, as on Java: gathered from every
     * state the game data lists for the block.
     */
    builderValues(registry, name, key) {
        const values = new Set();
        for (const [bedrockKey, bedrockValues] of blockStatesOf(registry, name)?.values ?? []) {
            for (const bedrockValue of bedrockValues) {
                const [javaKey, value] = javaProp(name, bedrockKey, bedrockValue);
                if (javaKey === key) values.add(value);
            }
        }
        return values.size ? [...values] : null;
    },

    /**
     * A block and its states as a Bedrock command takes them: `oak_stairs ["weirdo_direction"=3,"upside_down_bit"=true]`,
     * with Bedrock's names and values for the states asked for in Java's. One the block doesn't have is left out.
     */
    blockInCommand(registry, name, states) {
        const typed = registry.blockStatesByStateId?.[registry.blocksByName[name]?.defaultState]?.states ?? {}, pairs = [];
        for (const [key, values] of blockStatesOf(registry, name)?.values ?? []) {
            for (const value of values) {
                const [javaKey, javaValue] = javaProp(name, key, value);
                if (String(states[javaKey]) !== javaValue) continue;
                const { type } = typed[key] ?? {};
                pairs.push(`"${key}"=${type === 'byte' ? value === '1' : type === 'int' ? value : `"${value}"`}`);
            }
        }
        return pairs.length ? `${name} [${pairs.join(',')}]` : name;
    },

    /**
     * Whether leaves were placed by a player and so never fall away, as on Java. Bedrock keeps it as the
     * `persistent_bit` of the leaves' state, a byte: 1 for placed leaves.
     */
    leavesPersist(registry, stateId) {
        return bedrockEdition.propsOfState(registry, stateId)?.persistent_bit === '1';
    },

    /**
     * The state for a block name with these properties: the block's default state with each property
     * given replaced, as on Java. A property the block doesn't have, a value it can't take, or a mix of
     * values no state has, keeps the default.
     */
    stateOfProps(registry, name, props) {
        const block = registry.blocksByName[name];
        if (!block) return null;
        if (!props) return block.defaultState;
        const entry = blockStatesOf(registry, name);
        if (!entry) return block.defaultState;
        const wanted = { ...entry.defaults };
        for (const [key, value] of Object.entries(props)) {
            if (entry.values.get(key)?.has(propText(value))) wanted[key] = propText(value);
        }
        return entry.byProps.get(propsKey(wanted)) ?? block.defaultState;
    },

    stateTable(registry) {
        return hasStateRuns(registry) ? java.stateTable(registry) : new HashedStateTable(slotsOf(registry));
    },

    /**
     * Sounds by their Java names ("entity.cow.hurt"), from the two things a Bedrock server sends about mob
     * noises: a sound it plays for a mob, and the event the client plays a hurt or death cry for. What a
     * mob says while nothing happens the client makes up by itself (everyday_noises.js). The bot's own
     * cries are left out. Doors, chests and the like, and explosions, come as sounds played at
     * a spot, and are named too. A lightning bolt strikes with the sound of a blast, and the server says a
     * bolt made it: that one is named as Java names a bolt's strike, which is no explosion. Only listens.
     */
    onSound(bot, hear) {
        const played = packet => {
            const kind = String(packet?.entity_type ?? '').replace(/^minecraft:/, '');
            if (kind === 'lightning_bolt' && packet.sound_id === 'explode') return hear('entity.lightning_bolt.impact', packet.position);
            const block = BLOCK_SOUNDS[packet?.sound_id];
            if (block) return hear(block, packet.position); // whatever else made it: a creeper's blast is an explosion
            if (!kind || typeof packet.sound_id !== 'string' || SILENT.has(packet.sound_id)) return;
            hear(`entity.${kind}.${SOUND_WORDS[packet.sound_id] ?? packet.sound_id}`, packet.position);
        };
        const cried = packet => {
            const cry = CRIES[packet?.event_id];
            if (!cry) return;
            const mob = bot.entities?.[Number(packet.runtime_entity_id)];
            if (!mob?.name || mob === bot.entity) return;
            hear(`entity.${mob.name}.${cry}`, mob.position);
        };
        bot._client?.on?.('level_sound_event', played);
        bot._client?.on?.('entity_event', cried);
        const hush = everydayNoises(bot, hear);
        return () => {
            hush();
            bot._client?.off?.('level_sound_event', played);
            bot._client?.off?.('entity_event', cried);
        };
    },

    /**
     * The operator level from the permissions a Bedrock server gives the bot, which mineflayer's Bedrock
     * adapter hands on as `abilities`: the command permission's place in COMMAND_LEVELS, and at least 1
     * for a player the server calls an operator.
     */
    onOperatorLevel(bot, report) {
        const listener = abilities => {
            const command = Math.max(0, COMMAND_LEVELS.indexOf(abilities?.commandPermission));
            report(abilities?.permissionLevel === 'operator' ? Math.max(1, command) : command);
        };
        bot.on?.('abilities', listener);
        return () => bot.off?.('abilities', listener);
    },

    /** As on Java, from the chat line a Bedrock server sends: JSON in pieces, one of which names the sentence. */
    onBedRefusal(bot, hear) {
        const listener = ({ type, message }) => {
            const key = type === 'json' ? message.match(/"(tile\.bed\.\w+)"/)?.[1] : null;
            if (key && key !== 'tile.bed.respawnSet') hear(bot.registry?.language?.[key] ?? key);
        };
        bot._client?.on?.('text', listener);
        return () => bot._client?.off?.('text', listener);
    },

    /** As on Java. A Bedrock server sends the two numbers, which the game shows to those in bed. */
    onSleepers(bot, hear) {
        const listener = ({ nbt }) => {
            const value = name => nbt?.find?.(entry => entry.name === name)?.value;
            const asleep = value('sleepingPlayerCount'), of = value('overworldPlayerCount');
            if (asleep !== undefined && of !== undefined) hear({ asleep, of });
        };
        bot._client?.on?.('level_event_generic', listener);
        return () => bot._client?.off?.('level_event_generic', listener);
    },

    /**
     * As on Java, with Bedrock's sections: a section never made is all air, and only the first layer
     * counts, because that is the layer `readStateId` reads.
     */
    sectionSummary(column, sy, minY) {
        const section = column.sections?.[sy - (minY >> 4)];
        const air = airOf(column.registry);
        if (!section) return { empty: true, states: [air] };
        const layer = section.palette?.[0];
        if (!Array.isArray(layer)) return null;
        const states = layer.map(entry => entry.stateId);
        return { empty: states.every(stateId => stateId === air), states };
    },

    /**
     * A Bedrock chest's state says only which way it faces. Whether it is half of a double chest, and
     * which block is the other half, is in its block entity: `pairx` and `pairz`, the other half's
     * place. The two halves stand side by side on one level, so anything else is not a pairing. Without the
     * block entity (a block only remembered, or one whose entity hasn't come yet) whether it has a partner
     * isn't known: undefined, which world memory takes as no news, where null says it stands alone.
     */
    otherHalfOf(block) {
        const fields = block?.entity?.value ?? block?.entity;
        if (block && fields == null) return undefined;
        const read = key => { const field = fields?.[key]; return field && typeof field === 'object' ? field.value : field; };
        const x = read('pairx'), z = read('pairz');
        const at = block?.position;
        if (!Number.isInteger(x) || !Number.isInteger(z) || !at) return null;
        const here = { x: Math.floor(at.x), y: Math.floor(at.y), z: Math.floor(at.z) };
        if (Math.abs(x - here.x) + Math.abs(z - here.z) !== 1) return null;
        return { x, y: here.y, z };
    },

    /**
     * What a sign says, one string per side, the front first. A Bedrock sign keeps each side's text in
     * its block entity, under `FrontText` and `BackText`, with the lines on rows of their own; a sign
     * from before signs had two sides has a single `Text`. The library's own reading of a Bedrock sign
     * looks only for that old field, so with a current server it never found any text.
     */
    signSidesOf(block) {
        const fields = block?.entity?.value ?? block?.entity;
        // The block entity comes as tagged values ({type, value}); a plain copy of it has bare ones.
        const plain = field => field && typeof field === 'object' && 'type' in field && 'value' in field ? field.value : field;
        const textOf = side => { const text = plain(plain(side)?.Text); return typeof text === 'string' ? text : ''; };
        if (fields?.FrontText || fields?.BackText) return [textOf(fields.FrontText), textOf(fields.BackText)];
        const old = plain(fields?.Text);
        return typeof old === 'string' ? [old] : [];
    },

    /**
     * What a shelf shows (as on Java: its facing, whether it is powered, and its three slots). Bedrock names
     * the state's parts its own way, `minecraft:cardinal_direction` and `powered_bit`, and keeps the items in
     * the shelf's block entity as a container does, `Items` with `Slot`, `Name` and `Count`, in tagged
     * values the adapter hands on as they came.
     */
    shelfOf(block) {
        if (!isShelfBlock(block?.name)) return null;
        let props = {};
        try { props = block.getProperties?.() ?? {}; } catch { /* a shape without properties: none known */ }
        const plain = field => (field && typeof field === 'object' && 'type' in field && 'value' in field ? field.value : field);
        const fields = plain(block?.entity);
        let slots = null;
        if (fields && typeof fields === 'object') {
            let items = plain(fields.Items) ?? [];
            if (items && !Array.isArray(items)) items = plain(items) ?? [];   // a tagged list: {type, value: [...]}
            // The list holds all three slots in order, an empty one as a blank name and a count of 0, with no
            // Slot field (checked on a 1.26.60 server): where an entry stands is its slot.
            slots = shelfSlots((Array.isArray(items) ? items : []).map((entry, index) => {
                const item = plain(entry) ?? {};
                return { slot: plain(item.Slot) ?? index, name: plain(item.Name ?? item.name), count: plain(item.Count ?? item.count) };
            }));
        }
        const powered = props.powered_bit;
        return { facing: props['minecraft:cardinal_direction'] ?? props.facing ?? null, powered: powered === 1 || powered === true || powered === '1', slots };
    },

    /**
     * Clicks one slot of a shelf (see Java's answer). The adapter's `activateBlock` always clicks the
     * middle of a face, which is the middle slot, so this goes through the click the adapter places blocks
     * with, which takes the point on the face (`delta`), without the start and end of an item use that a
     * placement sends: a plain click on a block, as when a chest is opened.
     */
    async clickShelfSlot(bot, block, slot) {
        const at = shelfClickAt(bedrockEdition.shelfOf(block)?.facing, slot);
        if (!at) throw new Error('there is no telling which way the shelf faces');
        if (typeof bot._genericPlace !== 'function') throw new Error('the Bedrock adapter in use cannot click a point on a block');
        await bot._genericPlace(block, at.face, { delta: at.cursor, swingArm: 'right', itemUseLifecycle: false });
    },

    /**
     * Moves `count` of a stack between two of the bot's own slots (see Java's answer). Bedrock moves a
     * given number in one request, and swaps two different items. A move between the hotbar and the main inventory needs the inventory
     * screen open, as a player has it open to do it, so it is opened for the move and closed again.
     */
    async moveInBag(bot, from, to, count) {
        const item = bot.inventory.slots[from];
        if (!item) return;
        const bedrockSlot = slot => (slot >= 36 ? slot - 36 : slot);
        const crosses = (from >= 36) !== (to >= 36);
        const opened = crosses && !bot.currentWindow && typeof bot.openInventory === 'function';
        const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
        if (opened) { bot.openInventory(); await pause(400); }
        try {
            bot.moveInventoryItem(bedrockSlot(from), bedrockSlot(to), Math.min(count ?? item.count, item.count));
            await pause(400);
        } finally {
            if (opened && bot.currentWindow) bot.closeWindow(bot.currentWindow);
        }
    },

    /**
     * Is this mob a baby? The adapter keeps a Bedrock mob's metadata by name, not by Java's numbered
     * entries, and a mob's age is one of the entity's flags there (`flags.baby`). Java's entry 16 is
     * never filled in on Bedrock, so read the Java way every calf passed for a cow.
     */
    isBaby(entity) {
        return Boolean(entity?.metadata?.flags?.baby);
    },

    /**
     * Has a player tamed this animal? One of the mob's named flags on Bedrock (`flags.tamed`), for every
     * animal that can be tamed, a horse included.
     */
    isTamed(registry, entity) {
        return Boolean(entity?.metadata?.flags?.tamed);
    },

    /**
     * Which mobs are on a lead? Another of the mob's named flags on Bedrock (`flags.leashed`), which the server
     * sets and clears with the lead, so there is nothing to listen for or to keep.
     */
    leadWatch() {
        return { held: entity => Boolean(entity?.metadata?.flags?.leashed), stop() {} };
    },

    /**
     * Who is on the locator bar? Bedrock has two packets for it, and either is taken: `player_location`, a player's
     * position by their unique id, or that they hide; and `locator_bar`, which adds, moves and removes dots, each with
     * an actor's unique id and the dimension it is in. A dot marked not visible is none. The position is whole at any
     * distance, and near the bot there is none: the dot is then where the client has the player itself. Nobody is on it
     * with the game rule off (`playerwaypoints`, `locatorbar` before 1.26.30). The game hides a player who sneaks, is
     * invisible or wears a head; should a server leave that to the client, one the bot has near is left out here by
     * their own flags.
     */
    locatorWatch(bot) {
        const placed = new Map(), dots = new Map(); // by a player's unique id; by a dot's handle
        const onLocation = packet => {
            const id = String(packet.entity_unique_id);
            if (packet.type === 'type_hide' || !packet.position) placed.set(id, { id, hidden: true });
            else placed.set(id, { id, position: packet.position });
        };
        const onBar = packet => {
            for (const { group_handle: handle, waypoint, action } of packet.waypoints ?? []) {
                if (action === 'remove') { dots.delete(handle); continue; }
                // An update says only what has changed.
                const dot = { ...dots.get(handle) };
                if (waypoint?.actor_unique_id !== undefined && waypoint.actor_unique_id !== null) dot.id = String(waypoint.actor_unique_id);
                if (typeof waypoint?.visible === 'boolean') dot.hidden = !waypoint.visible;
                if (typeof waypoint?.client_position_authority === 'boolean') dot.byEntity = waypoint.client_position_authority;
                if (waypoint?.world_position) { dot.position = waypoint.world_position.position; dot.dimension = waypoint.world_position.dimension_id; }
                dots.set(handle, dot);
            }
        };
        const onWorld = () => placed.clear();
        const ruledOut = () => ['playerwaypoints', 'locatorbar'].some(rule => {
            const value = Object.entries(bot.game?.gameRules ?? {}).find(([name]) => name.toLowerCase() === rule)?.[1];
            return value === false || value === 0 || String(value).toLowerCase() === 'off';
        });
        const hides = player => Boolean(player.entity?.crouching || player.entity?.metadata?.flags?.sneaking || player.entity?.metadata?.flags?.invisible);
        bot._client?.on?.('player_location', onLocation);
        bot._client?.on?.('locator_bar', onBar);
        bot._client?.on?.('change_dimension', onWorld);
        return {
            marks() {
                if (ruledOut()) return [];
                const dimension = LOCATOR_DIMENSIONS[String(bot.game?.dimension ?? 'overworld').replace(/^minecraft:/, '')];
                const by = new Map();
                // Of a player near the bot the server sends no more positions: the dot is where the client has the player.
                const near = new Map(Object.values(bot.players ?? {}).map(player => [String(player.entityUniqueId), player.entity?.position]));
                for (const dot of [...placed.values(), ...dots.values()]) {
                    if (!dot.id) continue;
                    if (dot.hidden) by.set(dot.id, null);
                    else if (dot.byEntity) { if (by.get(dot.id) !== null) by.set(dot.id, near.get(dot.id) ?? undefined); }
                    else if (dot.position && by.get(dot.id) !== null && (dot.dimension === undefined || dot.dimension === dimension)) by.set(dot.id, dot.position);
                }
                return Object.values(bot.players ?? {}).filter(player => player.username !== bot.username && !hides(player) && by.get(String(player.entityUniqueId)))
                    .map(player => {
                        const { x, y, z } = by.get(String(player.entityUniqueId));
                        return { name: player.username, x, y: y > NO_HEIGHT ? null : y, z };
                    });
            },
            stop() {
                bot._client?.off?.('player_location', onLocation);
                bot._client?.off?.('locator_bar', onBar);
                bot._client?.off?.('change_dimension', onWorld);
                placed.clear(); dots.clear();
            },
        };
    },

    /**
     * Is this creeper's fuse lit? A Bedrock creeper about to blow has the `ignited` flag among its entity
     * flags, the same set `isBaby` reads; the server sets it whether the creeper lit itself or was lit
     * with flint and steel.
     */
    isFusing(registry, entity) {
        return entity?.name === 'creeper' && Boolean(entity.metadata?.flags?.ignited);
    },

    /**
     * Is this mob aiming a ranged attack? A Bedrock server sends no flag for it: a skeleton drawing its bow at
     * the bot showed none (1.26.63), though the entity flags have names for a crossbow charged (`charged`)
     * and a blaze or ghast winding up (`charge_attack`), read here in case a server sends them. What a player
     * does see is the archer turning to face it: a shooter that always attacks players, within 20 degrees of
     * facing `at` (the eye of whoever asks), is taken to be aiming at it. A frostbite is the exception: one that
     * throws its ice balls holds them up at its target all the while (heldUpAtTarget), and lowers
     * them once it goes over to its hands (watched on 1.26.71).
     * @param {{x:number, y:number, z:number}} [at]
     */
    isAiming(registry, entity, at) {
        const flags = entity?.metadata?.flags ?? {};
        if (flags.charged || flags.charge_attack || heldUpAtTarget(entity)) return true;
        if (!SHOOTERS.has(entity?.name) || !at || !entity.position) return false;
        return faces(entity, at, AIM_DEGREES);
    },

    /**
     * Is this mob about to loose a shot? A Bedrock server shows no bow drawn. Watched packet by packet
     * (1.26.63), nothing it sends about a skeleton changes between its taking a target and each arrow: not the
     * `action` flag (the one Geyser shows a Java skeleton's draw to Bedrock players with), not `charged` or
     * `charge_amount`, no event. So a skeleton's shots come with no tell to raise a shield for; what a Bedrock
     * player goes by is the beat, a shot every 3 s with its `bow` sound. A crossbow is `charged` once it is
     * loaded, and shoots 21 or 22 ticks later (watched on a real server); a blaze or ghast winding up (`charge_attack`) is read
     * if a server sends it. A frostbite shows nothing before a throw
     * (its arm swings as the ice ball leaves it) and throws every second or two, so one that is throwing is about to
     * throw all the while, as on Java.
     */
    isDrawing(registry, entity, at) {
        const flags = entity?.metadata?.flags ?? {};
        if (entity?.name === 'frostbite') return heldUpAtTarget(entity);
        return Boolean(flags.charged || flags.charge_attack);
    },

    /**
     * How near a mob that throws what it holds turns to its hands, and how far off it throws again (see Java's
     * answer). A frostbite's are the same as on Java: 3 and 5 blocks, in Bedrock's own behavior files.
     */
    throwBand(entity) {
        const held = [entity?.heldItem, entity?.equipment?.[0]];
        return entity?.name === 'frostbite' && held.some(item => item?.name === 'ice_ball') ? { within: 3, until: 5 } : null;
    },

    /**
     * Has this mob picked a target and come for it? A Bedrock server doesn't say: a zombie biting the bot
     * showed no flag and no target (1.26.63). What a Bedrock player goes by is the kind of mob: one that
     * always attacks players has come for whoever it can see. A neutral mob (an enderman, a spider by day,
     * a zombified piglin) counts only when it is `angry`.
     */
    isAggressive(registry, entity) {
        return Boolean(entity?.metadata?.flags?.angry) || ALWAYS_HOSTILE.has(entity?.name);
    },

    /**
     * Has a mob that leaves a player alone turned on someone? The `angry` entity flag, the one isAggressive
     * reads too.
     */
    isAngered(registry, entity) {
        return Boolean(entity?.metadata?.flags?.angry);
    },

    /** Has this sheep been shorn? One of the entity flags on Bedrock (`flags.sheared`). */
    isShorn(registry, entity) {
        return entity?.name === 'sheep' && Boolean(entity.metadata?.flags?.sheared);
    },

    /** What a player sees of a sheep's wool: its color, in the mob's `color` entry, or that it was shorn. */
    woolOf(registry, entity) {
        if (entity?.name !== 'sheep') return null;
        return entity.metadata?.flags?.sheared ? 'shorn' : DYE_COLORS[entity.metadata?.color] ?? null;
    },

    /**
     * A mob's health: Bedrock sends it as one of the mob's attributes, not in its metadata, and it isn't read
     * here.
     */
    healthOf() {
        return null;
    },

    /**
     * How far a block of water or lava has run, as Java's `level`: Bedrock's `liquid_depth`, under either name
     * the game data has for a liquid (`water` and `flowing_water`, `lava` and `flowing_lava`). A server calls it by
     * the first of the two wherever it is and however far it has run.
     */
    liquidLevel(block) {
        if (!['water', 'flowing_water', 'lava', 'flowing_lava'].includes(block?.name)) return null;
        let depth;
        try { depth = Number(block.getProperties?.()?.liquid_depth); } catch { depth = NaN; }
        return Number.isFinite(depth) ? depth : null;
    },

    /**
     * The bot's own air. The Bedrock adapter reads it from the bot's own entity already (its `oxygenLevel`
     * getter), so there is nothing to put in its place.
     */
    airOf() {
        return null;
    },

    /**
     * How frozen the bot is, 0 to 1. A Bedrock server sends it every tick it changes, among the bot's own metadata
     * (`freezing_effect_strength`), in powder snow and under the Freezing effect alike. It climbs and thaws at
     * Java's pace: seven seconds to 1, half that back to 0, and none of it with a piece of leather on (watched on
     * 1.26.71). It comes in steps of a tick; what is left under half a step after a thaw is rounding, and no frost.
     *
     * @param {object} bot - the mineflayer bot
     * @returns {{read: () => number}}
     */
    frostOf(bot) {
        return {
            read() {
                const strength = Number(bot.entity?.metadata?.freezing_effect_strength);
                return Number.isFinite(strength) && strength > 0.5 / FROST_TICKS ? Math.min(1, strength) : 0;
            },
        };
    },

    /**
     * Calls `felt({ direction })` each time the bot is hurt. A Bedrock server tells the player it was hurt
     * with an entity event, and pushes it back from the hit in the same moment (`set_entity_motion`); a
     * player feels the push. The side the hit came from is the other way from the push. A hit that pushes
     * nowhere (fire, a fall) gives a null direction.
     * @returns {() => void} stops listening
     */
    onHurt(bot, felt) {
        let push = null; // {at, x, z}: the last push the server gave the bot
        const pushed = packet => {
            if (Number(packet?.runtime_entity_id) !== bot.entity?.id || !packet.velocity) return;
            push = { at: Date.now(), x: packet.velocity.x, z: packet.velocity.z };
        };
        const listener = packet => {
            if (packet?.event_id !== 'hurt_animation' || Number(packet.runtime_entity_id) !== bot.entity?.id) return;
            const tell = () => {
                const recent = push && Date.now() - push.at <= PUSH_WITHIN_MS && Math.hypot(push.x, push.z) > 0.05;
                const length = recent ? Math.hypot(push.x, push.z) : 0;
                felt({ direction: recent ? { x: -push.x / length, z: -push.z / length } : null });
            };
            // The push comes just before the event, or just after it.
            if (push && Date.now() - push.at <= PUSH_WITHIN_MS) tell(); else setTimeout(tell, PUSH_WITHIN_MS);
        };
        bot._client?.on?.('set_entity_motion', pushed);
        bot._client?.on?.('entity_event', listener);
        return () => {
            bot._client?.off?.('set_entity_motion', pushed);
            bot._client?.off?.('entity_event', listener);
        };
    },

    /**
     * Is this mob a villager, and is it a child, what is its job and its level? Bedrock's villager is
     * `villager_v2` (`villager` is the one from before villages were reworked, kept for old worlds). Its
     * job is its `variant`, numbered in Bedrock's own order, and its level is its `trade_tier`, which
     * counts from 0 for a novice where Java's level counts from 1.
     */
    villagerOf(entity) {
        if (entity?.name !== 'villager_v2' && entity?.name !== 'villager') return null;
        const { variant, trade_tier: tier } = entity.metadata ?? {};
        return {
            baby: Boolean(entity.metadata?.flags?.baby),
            profession: VILLAGER_JOBS[variant] ?? null,
            level: Number.isInteger(tier) ? tier + 1 : null,
        };
    },

    /**
     * A block's name as Java Edition calls it, for Mindcraft's lists of Java's names. Bedrock names some blocks its own
     * way: `flowing_water` and `flowing_lava` are second names for water and lava, Java's thin layer of snow is
     * `snow_layer` while Bedrock's `snow` is a whole block, a powered rail is a `golden_rail`. The game data has a table
     * from every Bedrock block to the Java block it stands for, which world memory also goes by (names.js). A name the
     * table doesn't have, such as an item that places no block, is kept as it is.
     */
    javaNameOf(registry, name) {
        return javaNamesFor(registry)?.(name)?.name ?? name;
    },

    /**
     * The block a name stands for, by Bedrock's name or Java's (see Java's). A name both games have for different
     * blocks (`snow`, `stone_stairs`) is taken as Bedrock's, the one the bag and the world show. A few old names are
     * still in the game data for blocks that go by another now (`stonecutter`, now `stonecutter_block`): the table
     * leaves those out. Every bed is one block, whatever its color.
     */
    blockNamed(registry, name) {
        const isBlock = name in registry.blocksByName;
        if (isBlock && javaNamesFor(registry)?.(name)) return name;
        if (name.endsWith('_bed')) return 'bed';
        const known = ownNamesOf(registry).get(name) ?? [];
        // A repeater is a block for on and one for off, and a furnace that burns another: the one that is placed.
        return known.find(own => own.startsWith('unpowered_')) ?? known.find(own => own in registry.itemsByName) ?? known[0] ?? (isBlock ? name : null);
    },

    /**
     * What Bedrock turns otherwise than Java when it is placed (turned_blocks.js), as a server was seen to: a barrel, a
     * piston and the like go by where the player is and face up only for one who stands right by it, a block higher; a
     * trapdoor faces the player on a wall too, not out of the wall; and a fence gate faces back at them.
     */
    turning() {
        return TURNING;
    },

    /**
     * Whether the server moves the player itself (see Java's). A Bedrock server steps the player from the keys of
     * each tick, with the speed the player has there: a bot that sets its own speed to nothing slides on there, and
     * the server's correction takes the bot along.
     * @returns {boolean}
     */
    serverMovesPlayer() {
        return true;
    },

    /**
     * How far a survival player reaches, from the eye. A Bedrock player with a keyboard and mouse or a
     * controller clicks and digs blocks up to 5 blocks away, half a block farther than on Java, and hits a
     * mob up to 3 away, as on Java. A player on a touch screen reaches a block 6 away; the bot is held to
     * the shorter reach, the one most players have.
     *
     * The server can't be asked: it lets far more through. A Bedrock Dedicated Server took a block dug 10
     * blocks away, a trapdoor opened 7 away and a mob hit 6 away, because it allows a margin for lag (half
     * as much again for digging) and does not check how far a hit reaches unless told to. Told to, with no
     * margin, it refused every hit past 3.
     *
     * @returns {{blocks: number, entities: number}}
     */
    survivalReach() {
        return SURVIVAL_REACH;
    },

    /**
     * The light at a cell. A Bedrock server sends none: the game works it out on the player's own device,
     * from the blocks. So `sky`, the daylight, is worked out here the same way: 15 under the open sky, less
     * what each block over the cell takes of it (the game data's `filterLight`: all of it for stone, 1 for
     * leaves, water and ice, none for glass), and from there spread sideways, up and down, a block
     * dimmer each step (spreadOver). So it reads as Java's does: the ground under a ledge is lit, and only a
     * cell deep in a cave reads 0. No dimension but the overworld has a sky. `block`, the light of lamps, is
     * null: a caller judges it from the lamps the bot has seen, as fair legs do. Null for a cell in no
     * loaded chunk.
     * @returns {{block: null, sky: number}|null}
     */
    lightAt(bot, pos) {
        const x = Math.floor(pos.x), y = Math.floor(pos.y), z = Math.floor(pos.z);
        if (!bot.world?.getColumn?.(x >> 4, z >> 4)) return null;
        if ((bot.game?.dimension ?? 'overworld') !== 'overworld') return { block: null, sky: 0 };
        const kept = skiesOf(bot), key = chunkNumber(x, z);
        let spread = kept?.spreads.get(key);
        if (!spread) {
            spread = spreadOver(bot, kept?.columns ?? null, x >> 4, z >> 4);
            kept?.spreads.set(key, spread);
        }
        if (y >= spread.top) return { block: null, sky: SKY_FULL };
        if (y < spread.bottom) return { block: null, sky: 0 };
        return { block: null, sky: spread.light[((y - spread.bottom) * 16 + (z & 15)) * 16 + (x & 15)] };
    },

    /**
     * Whether a block is still water: a source, and not water running or falling. Bedrock
     * counts `liquid_depth` as Java counts `level`: 0 for a source, 1 to 7 running, 8 or more falling. The name
     * doesn't tell: a server calls running water `water` too, and `flowing_water` is only in the game data.
     * @param {object|null} block - a block, as the bot knows it
     * @returns {boolean|null} null for anything but water, or water whose state can't be read
     */
    stillWater(block) {
        if (block?.name !== 'water' && block?.name !== 'flowing_water') return null;
        let depth;
        try { depth = Number(block.getProperties?.()?.liquid_depth); } catch { depth = NaN; }
        return Number.isFinite(depth) ? depth === 0 : null;
    },

    /**
     * Whether a block is water falling: `liquid_depth` 8 or more, counted as Java's `level`, under either of
     * Bedrock's names for water.
     * @param {object|null} block - a block, as the bot knows it
     * @returns {boolean|null} null for anything but water, or water whose state can't be read
     */
    fallingWater(block) {
        if (block?.name !== 'water' && block?.name !== 'flowing_water') return null;
        let depth;
        try { depth = Number(block.getProperties?.()?.liquid_depth); } catch { depth = NaN; }
        return Number.isFinite(depth) ? depth >= 8 : null;
    },

    /**
     * Whether a block falls when nothing holds it up. The same blocks as on Java, under Bedrock's names, and
     * a snow layer too: on Bedrock a layer of snow drops into a hole dug under it, as sand does, where on Java
     * it breaks. Checked live on 1.26.63: dig the block under a snow layer and the server moves the snow down
     * into the dug cell, again at each dig.
     * @param {object|null} block - a block, as the bot knows it
     * @returns {boolean|null} null when there is no block
     */
    fallsUnheld(block) {
        if (!block?.name) return null;
        return BEDROCK_FALLING.test(block.name);
    },

    /**
     * Whether a block hurts a player, and how (see Java's). Bedrock's names and states: a berry bush's
     * `growth` (0 a sprout, which doesn't prick), the magma block's name `magma`, and a campfire that is
     * `extinguished` rather than not `lit`.
     */
    hurtsAt(block) {
        if (!block?.name) return null;
        let props = {};
        try { props = block.getProperties?.() ?? {}; } catch { /* a shape without properties: none known */ }
        if (block.name === 'sweet_berry_bush') return Number(props.growth ?? 0) > 0 ? 'touch' : false;
        if (block.name === 'wither_rose') return 'touch';
        if (block.name === 'magma') return 'stand';
        if (block.name === 'campfire' || block.name === 'soul_campfire') return bedrockEdition.isOut(block) ? false : 'stand';
        return false;
    },

    /**
     * Whether a block that can burn or shine is out (see Java's). A campfire says `extinguished`, a candle `lit`; a
     * lamp or a furnace that is out is a block of its own, which gives no light.
     */
    isOut(block) {
        if (!block?.name) return null;
        let props = {};
        try { props = block.getProperties?.() ?? {}; } catch { /* a shape without properties: none known */ }
        const yes = value => value === true || value === 'true' || value === 1;
        return yes(props.extinguished) || (props.lit !== undefined && !yes(props.lit));
    },

    /**
     * Whether a hanging icicle's piece holds to the roof whatever the light (see Java's answer). Bedrock keeps it
     * in the block, as `attached_bit`, and goes by that and not by what is over the piece (watched on 1.26.71). A
     * piece set against the roof by hand, or by the world as it is made, has it.
     */
    holdsToRoof(block) {
        try {
            const attached = block?.getProperties?.()?.attached_bit;
            return attached === undefined ? null : attached === 1 || attached === true || attached === 'true';
        } catch { return null; }
    },

    /** Whether a spike hangs from a ceiling (see Java's). Bedrock says it in the block's `hanging`, 1 or true. */
    hangs(block) {
        if (!block?.name) return false;
        try {
            const hanging = block.getProperties?.()?.hanging;
            return hanging === 1 || hanging === true || hanging === 'true';
        } catch { return false; }
    },

    /**
     * What a melee hit with an item does. Bedrock has no attack meter: every swing does the item's full
     * damage however soon it follows the last. What limits a fight instead is the mob: once hurt, it can't
     * be hurt again for half a second, so a swing sooner than that does nothing. That half second is the
     * "recharge" here, the same for every item.
     *
     * @param {string|null|undefined} itemName - what is in the hand; nothing means a bare hand
     * @returns {{damage: number, rechargeMs: number}}
     */
    meleeOf(itemName) {
        return { damage: BEDROCK_DAMAGE.get(itemName) ?? 1, rechargeMs: BEDROCK_HURT_PAUSE_MS };
    },

    /** Whom a melee hit reaches besides its target. Bedrock has no sweep: a hit reaches its target alone. */
    sweepOf() {
        return null;
    },

    /**
     * How long a loaded crossbow waits before it shoots, where that is worth waiting for with the shield down (see
     * Java's answer). Never here: it is loaded for one second, always, and in the arena a shield that waited for the
     * end of it blocked nothing, where one up from the start blocked a bolt or two a fight.
     */
    loadedWaitMs() {
        return null;
    },

    /**
     * How often a kind of archer shoots, when it shoots on a fixed beat. A Bedrock skeleton shows no bow drawn
     * (isDrawing), but its shots keep time: one every 3 s (2 s on hard), a bogged's and a parched's every 3.5 s (2.5 s), each
     * with its `bow` sound, which a player hears and learns. Watched on a real server, a skeleton's first shot
     * came 3.1 s after it took the bot as its target and the rest 3.05 s apart.
     * @param {string} kind - the mob's name
     * @param {string} [difficulty] - the game's difficulty, as the bot knows it
     * @returns {number|null} ms between shots, or null for a mob that keeps no beat
     */
    shotBeatMs(kind, difficulty) {
        const beat = SHOT_BEATS[kind];
        return beat ? beat[difficulty === 'hard' ? 1 : 0] : null;
    },

    /**
     * Raises the shield in the off-hand, or lowers it. A Bedrock player raises a shield by sneaking, on every
     * kind of controls, and lowers it by standing up. Sneaking slows the walk as it always does.
     */
    raiseShield(bot, up) {
        bot.setControlState('sneak', up);
    },

    /**
     * Takes the bot out of the world before its process ends, and answers once the server has had time to hear of
     * it. A Bedrock connection is no more than packets: one whose process is gone just falls silent, and the server
     * keeps the player in the world some 15 s more, and turns away a bot of the same name meanwhile. Told, it lets
     * the player go within a tick. Leaving drops what is still waiting to be sent, so the last words go out first.
     *
     * @param {object} bot
     * @returns {Promise<void>}
     */
    async leave(bot) {
        await delay(LAST_WORDS_MS);
        bot.quit();
        await delay(GOODBYE_MS);
    },

    /**
     * Marks the item in use as no longer in use, once a draw was put down without a shot. The pinned library's
     * `usingHeldItem` only reads a flag of its own, which it clears on a release or a use completed: a draw put
     * down by turning the hotbar is neither, so the flag is cleared here.
     *
     * @param {object} bot
     */
    endItemUse(bot) {
        bot._usingItem = false;
    },

    /**
     * Which furnace blocks the bot can smelt in. All three, as on Java. Bedrock's blast furnace and smoker
     * open windows of their own kind, with their own name for the input slot; the pinned library knows both,
     * and gives their windows the same calls as a furnace's.
     *
     * @returns {('furnace'|'blast_furnace'|'smoker')[]}
     */
    usableFurnaceKinds() {
        return ['furnace', 'blast_furnace', 'smoker'];
    },

    /**
     * Whether a block is a furnace (or a blast furnace or a smoker), and whether it is lit. Bedrock swaps a
     * furnace for a block of its own while it burns (`lit_furnace`), and back when it goes out, so the name
     * says both.
     */
    furnaceOf(block) {
        const furnace = block ? FURNACES.get(block.name) : undefined;
        return furnace ? { ...furnace } : null;
    },

    /**
     * What a cauldron holds, and whether it is full. Bedrock has one cauldron block for every liquid: the
     * `cauldron_liquid` state says which, and `fill_level` how much, from 0 (empty) to 6 (full). A bucket
     * takes only a full one.
     */
    cauldronOf(block) {
        if (block?.name !== 'cauldron') return null;
        let state;
        try { state = block.getProperties?.() ?? {}; } catch { state = {}; }
        const level = Number(state.fill_level);
        if (!(level > 0)) return { liquid: null, full: false };
        const liquid = ['water', 'lava', 'powder_snow'].includes(state.cauldron_liquid) ? state.cauldron_liquid : 'water';
        return { liquid, full: level === 6 };
    },

    /**
     * How full a composter is. Bedrock calls it `composter_fill_level`, counted as on Java: 0 empty, 1 to 7
     * filling, 8 ready to give bone meal.
     */
    composterOf(block) {
        if (block?.name !== 'composter') return null;
        return composterLevel(block, 'composter_fill_level');
    },

    /**
     * What can be eaten, and how filling each is. Bedrock's game data has no food table (its `foodsByName`
     * is empty), so nothing would count as food. A food is worth the same in both editions and is named
     * alike, so Java's table is read, narrowed to the items this server has (eating.js does the same for
     * the bot's own meals). Worked out once per game data.
     */
    foodsOf(registry) {
        if (!registry) return {};
        if (!FOODS.has(registry)) FOODS.set(registry, foodValues(registry.itemsByName));
        return FOODS.get(registry);
    },

    /** What a bot with a full stomach can eat or drink all the same: all that the game lets a player have. */
    hadWhenFull() {
        return [...java.hadWhenFull(), 'honey_bottle', 'suspicious_stew', 'ominous_bottle', 'chorus_fruit'];
    },

    /** The name of every item somebody can have in their bag: Bedrock's data has more names than that (item_names.js). */
    itemNames(registry) {
        return Object.keys(registry?.itemsByName ?? {}).filter(isHeldName);
    },

    /**
     * The crafting recipes that take an item (java.js says what each holds). A Bedrock server sends its recipes when
     * the bot joins, and the adapter keeps them (`bot.craftingRecipes`). Some name a kind of thing by a tag, which
     * is said as "any planks".
     */
    recipesTaking(bot, itemName) {
        const nameOf = (item = {}) => bot.registry?.items?.[item.type ?? item.id]?.name ?? item.name;
        const taking = [];
        for (const recipe of bot?.craftingRecipes ?? []) {
            let needs = 0;
            const others = new Map();
            for (const { tag, name, count = 1 } of recipe.ingredients ?? []) {
                if (tag ? fitsTag(bot.registry, tag)(itemName) : name === itemName) needs += count;
                else {
                    const words = tag ? `any ${tag.replace(/^minecraft:/, '')}` : name;
                    others.set(words, (others.get(words) ?? 0) + count);
                }
            }
            const makes = nameOf(recipe.result);
            if (needs && makes) taking.push({ makes, count: recipe.result.count ?? 1, needs, others: [...others].map(([name, count]) => ({ name, count })) });
        }
        return taking;
    },

    moveStack,
});

registerEdition('bedrock', bedrockEdition);
