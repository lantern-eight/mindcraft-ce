// SPDX-License-Identifier: CC0-1.0
// The edition seam's answers for Java Edition (see index.js).
import Vec3 from 'vec3';
import blockFactory from 'prismarine-block';
import { DYE_COLORS } from './dyes.js';
import { foodTable } from './foods.js';
//
// Java's game data numbers the states of all blocks in one run from 0, and each block type owns the
// numbers from its minStateId to its maxStateId. So a table with one entry per block state can be a typed
// array indexed by state number: the fastest lookup there is, which matters because sight asks one for
// every cell a ray crosses.

/**
 * One small whole number (0 to 255) per block state, every entry 0 to start with. Fair play keeps its
 * yes/no answers per state in these: "does this state block sight?", "is it air?".
 */
class StateTable {
    constructor(size) {
        this.values = new Uint8Array(size);
    }

    /** The entry for a state. A number no block state has reads as 0. */
    get(stateId) {
        return this.values[stateId] ?? 0;
    }

    set(stateId, value) {
        if (stateId >= 0 && stateId < this.values.length) this.values[stateId] = value;
    }

    /** Sets the entry for every state of one block type. */
    setBlock(block, value) {
        this.values.fill(value, block.minStateId, block.maxStateId + 1);
    }
}

// The sound packets a Java server sends. Sounds played at a spot carry their position in eighths of a block;
// sounds attached to an entity come from wherever that entity is; an explosion's comes with the explosion.
const SOUND_AT_SPOT = ['sound_effect', 'named_sound_effect'];
const SOUND_OF_ENTITY = 'entity_sound_effect';
const SOUND_OF_EXPLOSION = 'explosion';
// What a mob that throws fire says of a shot comes as a world event, by number, with no sound packet: the game plays the sound.
const SOUND_OF_EVENT = 'world_event';
const EVENT_SOUNDS = { 1015: 'entity.ghast.warn', 1016: 'entity.ghast.shoot', 1017: 'entity.ender_dragon.shoot', 1018: 'entity.blaze.shoot',
    1024: 'entity.wither.shoot' };

// The blocks that open a furnace window (see furnaceOf).
const FURNACE_KINDS = new Set(['furnace', 'blast_furnace', 'smoker']);

// Java's cauldrons (see cauldronOf): a block for each thing it can hold. Water and powder snow fill it in
// three steps (`level`); lava only ever fills it whole.
const CAULDRONS = new Map([['cauldron', null], ['water_cauldron', 'water'], ['lava_cauldron', 'lava'], ['powder_snow_cauldron', 'powder_snow']]);

/**
 * The name of the sound a packet carries, with a mob's sound under the mob's own name (mobSoundName), or null.
 *
 * mineflayer's own `soundEffectHeard` event can't be used for this: on 1.21 it looks each sound up one
 * place off in the sound list, so a cow's moo arrives named as an unrelated sound and its hurt cry as its
 * death cry. minecraft-data numbers its sound list from 0 in some versions and from 1 in others, while the
 * protocol always counts from 0, so the lookup goes by where the list starts.
 */
function soundNameOf(registry, packet) {
    return mobSoundName(registry, packetSoundName(registry, packet));
}

function packetSoundName(registry, packet) {
    if (typeof packet?.soundName === 'string') return packet.soundName;                 // older servers name it outright
    if (typeof packet?.sound?.data?.soundName === 'string') return packet.sound.data.soundName; // a sound given by name
    const id = packet?.sound ? packet.sound.soundId : packet?.soundId;                   // its place in the game's sound list
    const base = registry?.soundsArray?.[0]?.id ?? 0;
    return Number.isInteger(id) ? registry?.sounds?.[id + base]?.name ?? null : null;
}

// For each game data, the mob each family of entity sounds belongs to, worked out the first time it is heard.
const SOUND_MOBS = new WeakMap();

/**
 * A mob's sound under the mob's own name. The game gives some animals a voice of their own (a moody cow, an
 * angry wolf, a young pig) and files each voice as a family of sounds beside the mob's: `entity.cow_moody.ambient`
 * beside `entity.cow.ambient`. A player hears a cow either way, so a family that is no mob's name is given
 * the name of the mob it belongs to: the longest run of its words that is a mob, or its words run together
 * (`puffer_fish`, the pufferfish). A family that belongs to no mob (`generic`) is left as it is.
 */
function mobSoundName(registry, name) {
    const match = /^((?:minecraft:)?entity\.)([a-z_]+)(\..+)$/.exec(name ?? '');
    const mobs = registry?.entitiesByName;
    if (!match || !mobs || mobs[match[2]]) return name;
    let families = SOUND_MOBS.get(registry);
    if (!families) SOUND_MOBS.set(registry, families = new Map());
    if (!families.has(match[2])) families.set(match[2], mobOfFamily(mobs, match[2]));
    return `${match[1]}${families.get(match[2])}${match[3]}`;
}

function mobOfFamily(mobs, family) {
    const words = family.split('_');
    for (let length = words.length - 1; length > 0; length--) {
        for (let first = 0; first + length <= words.length; first++) {
            const run = words.slice(first, first + length).join('_');
            if (mobs[run]) return run;
        }
    }
    return mobs[words.join('')] ? words.join('') : family;
}

/**
 * A composter's level, read from the state the edition names (see composterOf). Both editions count it
 * alike, 0 to 8, so only the state's name differs.
 */
export function composterLevel(block, state) {
    let level;
    try { level = Number(block.getProperties?.()?.[state]); } catch { level = NaN; }
    return Number.isInteger(level) && level >= 0 && level <= 8 ? { level, ready: level === 8 } : null;
}

// A survival player's reach on Java (see survivalReach).
const TURNING = Object.freeze({}); // see turning
const SURVIVAL_REACH = Object.freeze({ blocks: 4.5, entities: 3 });

// What a melee hit does on Java (see meleeOf): each item's attack damage, and its attack speed, the swings a
// second at full strength. These are the game's own values for the item kinds (game data doesn't carry
// them, and the server doesn't send an item's default attributes). Anything not listed hits as a bare hand.
const tier = (kind, speed, damages) => Object.entries(damages).map(([material, damage]) => [`${material}_${kind}`, { damage, speed }]);
const JAVA_MELEE = new Map([
    ...tier('sword', 1.6, { wooden: 4, golden: 4, stone: 5, copper: 5, iron: 6, diamond: 7, netherite: 8 }),
    ...tier('pickaxe', 1.2, { wooden: 2, golden: 2, stone: 3, copper: 3, iron: 4, diamond: 5, netherite: 6 }),
    ...tier('shovel', 1.0, { wooden: 2.5, golden: 2.5, stone: 3.5, copper: 3.5, iron: 4.5, diamond: 5.5, netherite: 6.5 }),
    // An axe hits hardest and recharges slowest; how slowly depends on its material.
    ['wooden_axe', { damage: 7, speed: 0.8 }], ['golden_axe', { damage: 7, speed: 1.0 }], ['stone_axe', { damage: 9, speed: 0.8 }],
    ['copper_axe', { damage: 9, speed: 0.8 }], ['iron_axe', { damage: 9, speed: 0.9 }], ['diamond_axe', { damage: 9, speed: 1.0 }],
    ['netherite_axe', { damage: 10, speed: 1.0 }],
    ['trident', { damage: 9, speed: 1.1 }], ['mace', { damage: 6, speed: 0.6 }],
]);
const JAVA_HAND = { damage: 1, speed: 4 };
// How far a sword's sweep reaches round its target, and from the attacker (see sweepOf).
const JAVA_SWEEP = Object.freeze({ side: 1, up: 0.25, within: 3 });

// The values a block property can take, in the order Java counts them.
const valuesOf = property => property.values
    ?? (property.type === 'bool' ? ['true', 'false'] : Array.from({ length: property.num_values }, (_, i) => String(i)));

// Worked out once per game data: one more than the highest state number.
const tableSizes = new WeakMap();
function tableSize(registry) {
    let size = tableSizes.get(registry);
    if (size === undefined) {
        size = 0;
        for (const block of registry.blocksArray) size = Math.max(size, block.maxStateId + 1);
        tableSizes.set(registry, size);
    }
    return size;
}

// The jobs a villager can have, in the order Java's game numbers them (its villager_profession list).
const PROFESSIONS = ['unemployed', 'armorer', 'butcher', 'cartographer', 'cleric', 'farmer', 'fisherman',
    'fletcher', 'leatherworker', 'librarian', 'mason', 'nitwit', 'shepherd', 'toolsmith', 'weaponsmith'];

// A mob's age: its `baby` entry found by name when the game data is at hand (entryOf), else at the index the game
// gives an animal's (see isBaby below).
const isBaby = (entity, registry) => {
    const at = registry ? entryOf(registry, entity?.name, 'baby') : -1;
    return Boolean(entity?.metadata?.[at >= 0 ? at : 16]);
};

// Where a creeper's fuse is kept in its metadata, found by name once per game data (see isFusing).
const fuseEntries = new WeakMap(); // registry -> { swell, ignited } metadata indexes, or null
function fuseEntriesOf(registry) {
    if (!registry || typeof registry !== 'object') return null;
    if (!fuseEntries.has(registry)) {
        const swell = entryOf(registry, 'creeper', 'swell_dir'), ignited = entryOf(registry, 'creeper', 'is_ignited');
        fuseEntries.set(registry, swell < 0 ? null : { swell, ignited });
    }
    return fuseEntries.get(registry);
}

// Where a mob's flags are kept in its metadata, found by name once per game data and kind of mob (see
// isAiming and isAggressive). Every mob has `living_entity_flags` and `mob_flags`; a few have more. Game data
// before 1.19.4 names no fields, so there the fields Mindcraft reads are at the places they have had since 1.17
// (a baby piglin's one later), and the rest are not known.
const OLD_PLACES = { living_entity_flags: 8, health: 9, mob_flags: 15, swell_dir: 16, flags: 16, baby: 16 };
const flagEntries = new WeakMap(); // registry -> Map(kind -> { name -> metadata index })
function entryOf(registry, kind, name) {
    if (!registry || typeof registry !== 'object') return -1;
    if (!flagEntries.has(registry)) flagEntries.set(registry, new Map());
    const kinds = flagEntries.get(registry);
    if (!kinds.has(kind)) {
        const keys = registry.entitiesByName?.[kind]?.metadataKeys;
        const pig = registry.entitiesByName?.pig;
        const namesNone = Boolean(pig) && !pig.metadataKeys; // game data before 1.19.4: it has the mobs, and names no fields
        kinds.set(kind, keys ? Object.fromEntries(keys.map((key, index) => [key, index]))
            : namesNone ? { ...OLD_PLACES, ...(kind === 'piglin' ? { baby: 17 } : {}) } : {});
    }
    return kinds.get(kind)[name] ?? -1;
}
const flagOf = (registry, entity, name, bit) => {
    const at = entryOf(registry, entity?.name, name);
    return at >= 0 && (Number(entity.metadata?.[at] ?? 0) & bit) !== 0;
};
const fieldOf = (registry, entity, name) => {
    const at = entryOf(registry, entity?.name, name);
    return at >= 0 ? entity.metadata?.[at] : undefined;
};
const TAMED = 0x04;         // an animal with an owner (a wolf, a cat, a parrot), in its own `flags`: tamed
const HORSE_TAMED = 0x02;   // a horse and its kin, in their own `flags`: tamed
// The animals that are tamed as a horse is: by riding, with no owner the game shows.
const HORSE_KIN = new Set(['horse', 'donkey', 'mule', 'llama', 'trader_llama', 'camel', 'skeleton_horse', 'zombie_horse']);
const HAND_ACTIVE = 0x01;   // living_entity_flags: the mob is using what it holds (drawing a bow)
const AGGRESSIVE = 0x04;    // mob_flags: the mob has a target, and raises its arms or its weapon at it
const BLAZE_CHARGED = 0x01; // a blaze's own flags: it glows and smokes before it fires
const SHORN = 0x10;          // a sheep's `wool` entry: its colour in the low bits, this bit once it is shorn
// Mobs that shoot with a bow, and mobs that shoot with a crossbow (a piglin only when it holds one).
const BOW_SHOOTERS = new Set(['skeleton', 'stray', 'bogged', 'parched', 'illusioner']);
const CROSSBOW_SHOOTERS = new Set(['pillager', 'piglin']);
const holds = (entity, item) => [entity?.heldItem, entity?.equipment?.[0]].some(held => held?.name === item);
// Whether a mob's crossbow is loaded: the bolt lies on it for everyone to see. The game keeps it in the item's
// `charged_projectiles` component, and before 1.20.5 in its `Charged` tag.
const holdsLoadedCrossbow = entity => [entity?.heldItem, entity?.equipment?.[0]].some(held => held?.name === 'crossbow'
    && (held.components?.find?.(component => component.type === 'charged_projectiles')?.data?.projectiles?.length > 0
        || held.nbt?.value?.Charged?.value === 1));
// How long a mob waits with its crossbow loaded before it shoots: 20 ticks and up to 19 more (the game's code, and
// watched live).
const LOADED_WAIT = Object.freeze({ from: 1000, to: 1950 });
// A frostbite (Java Edition 26.4) throws the ice balls it holds at a target up to 16 blocks off. It drops its arms
// and fights by hand once the target is within 3 blocks, and goes back to throwing when the target is 5 off. The
// server measures both from its feet to its target's, up and down as well as across: one on a ledge overhead throws
// at whoever stands under it. (One that finds no way to a target within 3 blocks goes on throwing. A player can't
// tell that from its fighting by hand, so it isn't read here.)
const THROWS_BEYOND = 3;
const THROWS_AGAIN = 5;
const EYE_HEIGHT = 1.62;    // a standing player's eye over their feet
const FROZEN_TICKS = 140;   // `ticks_frozen` when a player is frozen through: the frost covers the screen
function throwsIceBalls(registry, entity, at) {
    if (!holds(entity, 'ice_ball') || !flagOf(registry, entity, 'mob_flags', AGGRESSIVE)) return false;
    if (!at || !entity.position) return true;
    return Math.hypot(entity.position.x - at.x, entity.position.y - (at.y - EYE_HEIGHT), entity.position.z - at.z) > THROWS_BEYOND;
}


/** Is this block a shelf? Every wood's shelf is named `<wood>_shelf`; a `shelf_mushroom` grows on trees. */
export const isShelfBlock = name => typeof name === 'string' && name.endsWith('_shelf');

/**
 * A shelf's three slots from its block entity's items, each `{slot, name, count}` in the game's own
 * spelling: the slots in order, the item names without the `minecraft:` prefix, an empty slot null.
 * Shared with the Bedrock answer, whose block entity spells the same three fields its own way.
 */
export function shelfSlots(items) {
    const slots = [null, null, null];
    for (const { slot, name, count } of items) {
        const at = Number(slot);
        const n = Number(count);
        if (!Number.isInteger(at) || at < 0 || at > 2 || typeof name !== 'string' || !(n > 0)) continue;
        const item = name.replace(/^minecraft:/, '');
        if (item && item !== 'air') slots[at] = { name: item, count: n };
    }
    return slots;
}

/**
 * Where a player clicks a shelf to reach one of its slots: its front face, in the third of it that the
 * slot sits in. Slots run 0 to 2 from left to right as a player standing in front sees them, so on a
 * shelf facing south (seen looking north) slot 0 is at the west end. The game picks the slot from where
 * across the face the click lands, so the cursor, not the face's middle, is what matters.
 * @param {string} facing - the way the shelf's front faces: north, south, east or west
 * @param {number} slot - 0, 1 or 2
 * @returns {{face: {x: number, y: number, z: number}, cursor: {x: number, y: number, z: number}}|null}
 *   the face as a direction out of the block, and the point on it (0 to 1 within the block); null for a
 *   facing or slot there is no such point for
 */
export function shelfClickAt(facing, slot) {
    const third = [0.17, 0.5, 0.83][slot];
    if (third === undefined) return null;
    switch (facing) {
        case 'south': return { face: { x: 0, y: 0, z: 1 }, cursor: { x: third, y: 0.5, z: 1 } };
        case 'north': return { face: { x: 0, y: 0, z: -1 }, cursor: { x: 1 - third, y: 0.5, z: 0 } };
        case 'east': return { face: { x: 1, y: 0, z: 0 }, cursor: { x: 1, y: 0.5, z: 1 - third } };
        case 'west': return { face: { x: -1, y: 0, z: 0 }, cursor: { x: 0, y: 0.5, z: third } };
        default: return null;
    }
}

// The blocks that fall when nothing holds them up (see fallsUnheld).
const JAVA_FALLING = /^(sand|red_sand|gravel|suspicious_sand|suspicious_gravel|[a-z_]+_concrete_powder|anvil|chipped_anvil|damaged_anvil|dragon_egg)$/;

// The sky's light at a cell, as the game's own client works it out from what the server sent. The server sends
// sky light only for the sections of a chunk it has something to say about: up to just over the highest blocks,
// and wherever the light is not simply the open sky's. A section it said nothing of takes the light of the
// first section above it that it did send, at that section's lowest layer, and full daylight when there is none
// above: the open sky over the land. The chunk library keeps no light for such a section and reads it as 0, so
// the open air over a flat world, high over a mountain's lower slopes, or round anything built up there, read as
// pitch dark at noon, and fair play took a bot standing in it for deep underground. A section the server says is
// dark all through is kept, as zeros, and stays dark.
function skyLightAt(world, column, pos) {
    const sections = column.skyLightSections;
    if (!Array.isArray(sections) || !Number.isFinite(column.minY)) return world.getSkyLight?.(pos);
    // The library keeps one light section under the world's lowest and one over its highest.
    let index = Math.floor((pos.y - column.minY) / 16) + 1;
    if (index < 0 || index >= sections.length || sections[index]) return world.getSkyLight?.(pos);
    while (++index < sections.length) {
        if (sections[index]) return world.getSkyLight?.(new Vec3(pos.x, column.minY + (index - 1) * 16, pos.z));
    }
    return 15;
}

const oldBlocks = new WeakMap(); // registry -> prismarine-block's Block for it
/**
 * The properties of a block state before Java 1.13, whose game data doesn't list them: a state was a block and a
 * number of its own meaning for each, which prismarine-block knows. Every value a string.
 */
function propsOfDataValue(registry, { name }, stateId) {
    if (!oldBlocks.has(registry)) oldBlocks.set(registry, blockFactory(registry));
    const props = Object.fromEntries(Object.entries(oldBlocks.get(registry).fromStateId(stateId, 0).getProperties()).map(([key, value]) => [key, String(value)]));
    // The server doesn't say how a stair turns its corner there, and prismarine-block gives them all the same one.
    return name.endsWith('_stairs') ? { ...props, shape: 'straight' } : props;
}

export const javaEdition = Object.freeze({
    name: 'java',

    /**
     * The state numbers of one block type, in the order game data lists per-state facts such as
     * collision shapes: the first number goes with the first entry.
     */
    stateIdsOf(block) {
        return Array.from({ length: block.maxStateId - block.minStateId + 1 }, (_, i) => block.minStateId + i);
    },

    /**
     * The block state at one cell of a chunk column, or null or undefined when the column doesn't hold
     * that cell. `pos` has x and z inside the column (0 to 15) and an absolute y.
     */
    readStateId(column, pos) {
        return column.getBlockStateId(pos);
    },

    /**
     * The named properties of a block state, every value a string, or null for a block with none
     * (src/agent/memory/block_state.js). A Java state number is the block's first number plus an offset
     * that packs one digit per property, the last property in the lowest place.
     */
    propsOfState(registry, stateId) {
        const block = registry.blocksByStateId[stateId];
        if (!block?.states?.length) return null;
        let rest = stateId - block.minStateId;
        const props = {};
        for (let i = block.states.length - 1; i >= 0; i--) {
            const property = block.states[i];
            props[property.name] = valuesOf(property)[rest % property.num_values];
            rest = Math.floor(rest / property.num_values);
        }
        return props;
    },

    /**
     * The Java block state that looks like this one, for what draws the world with Java's block models: a Java
     * state is drawn as itself.
     *
     * @param {object} registry - the bot's game data
     * @param {number} stateId
     * @returns {{name: string, props: Object<string, string>}|null} null for a number no state has
     */
    drawnState(registry, stateId) {
        const block = registry.blocksByStateId[stateId];
        if (!block) return null;
        return { name: block.name, props: javaEdition.propsOfState(registry, stateId) ?? propsOfDataValue(registry, block, stateId) };
    },

    /**
     * A block's state as the building tools show it and are asked for it: its properties by the names a
     * builder uses, which are Java's own, as the block gives them.
     */
    builderProps(block) {
        return typeof block?.getProperties === 'function' ? block.getProperties() : {};
    },

    /**
     * The values a property of a block may take, as strings, for checking a state a builder asks for; null for
     * a property the block doesn't have. The game data lists each block's properties with their values.
     */
    builderValues(registry, name, key) {
        const property = registry.blocksByName?.[name]?.states?.find(state => state.name === key);
        return property ? valuesOf(property) : null;
    },

    /**
     * A block and its states as a command of this game takes them (`/fill`, `/setblock`).
     * @param {object} _registry
     * @param {string} name - the game's own name for the block
     * @param {Object<string, string>} states - under Java's names
     */
    blockInCommand(_registry, name, states) {
        const pairs = Object.entries(states).map(([key, value]) => `${key}=${value}`);
        return pairs.length ? `${name}[${pairs.join(',')}]` : name;
    },

    /**
     * Whether leaves were placed by a player and so never fall away. Leaves a tree grew decay once no log
     * is near them; placed ones stay. Good-neighbor rules count only grown leaves as a tree's canopy, and
     * leave placed ones alone. Java keeps it as the `persistent` property of the leaves' state.
     */
    leavesPersist(registry, stateId) {
        return javaEdition.propsOfState(registry, stateId)?.persistent === 'true';
    },

    /**
     * The state number for a block name with these properties (src/agent/memory/block_state.js): the
     * block's default state with each property given replaced. A property the block doesn't have, or a
     * value it can't take, is ignored. Null for a block name the game data doesn't know.
     */
    stateOfProps(registry, name, props) {
        const block = registry.blocksByName[name];
        if (!block) return null;
        const base = block.defaultState ?? block.minStateId;
        const states = block.states ?? [];
        if (!props || !states.length) return base;
        const digits = [];
        let rest = base - block.minStateId;
        for (let i = states.length - 1; i >= 0; i--) {
            digits[i] = rest % states[i].num_values;
            rest = Math.floor(rest / states[i].num_values);
        }
        let offset = 0;
        states.forEach((property, i) => {
            const wanted = props[property.name] === undefined ? -1 : valuesOf(property).indexOf(String(props[property.name]));
            offset = offset * property.num_values + (wanted >= 0 ? wanted : digits[i]);
        });
        return block.minStateId + offset;
    },

    /** An empty table with one entry per block state of this game data (see StateTable above). */
    stateTable(registry) {
        return new StateTable(tableSize(registry));
    },

    /**
     * Calls `hear(soundName, position)` for every sound the server sends the bot, with the sound's name as
     * Java writes it ("minecraft:entity.cow.ambient") and where it came from. Only listens: nothing is sent.
     * The server sends a sound only to players close enough to hear it, so this is what a player with
     * subtitles on would get.
     * @returns {() => void} stops listening
     */
    onSound(bot, hear) {
        const atSpot = packet => hear(soundNameOf(bot.registry, packet), { x: packet.x / 8, y: packet.y / 8, z: packet.z / 8 });
        const ofEntity = packet => hear(soundNameOf(bot.registry, packet), bot.entities?.[packet.entityId]?.position);
        // An explosion's sound comes inside the explosion packet, with no sound packet of its own, and its
        // position is the blast's middle: `center` since 1.21.9, and `x`, `y`, `z` on the packet itself
        // before that. A server old enough to put no sound in the packet sends one in a sound packet as
        // well, so that one is heard there instead. A packet that says not to play its sound makes none a
        // player could hear.
        const ofExplosion = packet => {
            const at = packet?.center ?? packet;
            if (!packet?.sound || packet.playSound === false || ![at.x, at.y, at.z].every(Number.isFinite)) return;
            hear(soundNameOf(bot.registry, packet), { x: at.x, y: at.y, z: at.z });
        };
        const ofEvent = packet => {
            const name = EVENT_SOUNDS[packet?.effectId], at = packet?.location;
            if (name && at) hear(name, { x: at.x + 0.5, y: at.y + 0.5, z: at.z + 0.5 });
        };
        for (const name of SOUND_AT_SPOT) bot._client?.on?.(name, atSpot);
        bot._client?.on?.(SOUND_OF_EVENT, ofEvent);
        bot._client?.on?.(SOUND_OF_ENTITY, ofEntity);
        bot._client?.on?.(SOUND_OF_EXPLOSION, ofExplosion);
        return () => {
            for (const name of SOUND_AT_SPOT) bot._client?.off?.(name, atSpot);
            bot._client?.off?.(SOUND_OF_EVENT, ofEvent);
            bot._client?.off?.(SOUND_OF_ENTITY, ofEntity);
            bot._client?.off?.(SOUND_OF_EXPLOSION, ofExplosion);
        };
    },

    /**
     * Calls `report(level)` whenever the server tells the bot its operator level: 0 for none, higher for
     * more rights. A Java server does it with an entity status of 24 to 28 on the bot's own entity.
     * @returns {() => void} stops listening
     */
    onOperatorLevel(bot, report) {
        const listener = packet => {
            if (packet.entityId !== bot.entity?.id || packet.entityStatus < 24 || packet.entityStatus > 28) return;
            report(packet.entityStatus - 24);
        };
        bot._client?.on?.('entity_status', listener);
        return () => bot._client?.off?.('entity_status', listener);
    },

    /**
     * Calls `hear(text)` with what a bed says to one it doesn't take: "You may not rest now; there are monsters nearby",
     * and the like. Java writes it over the hotbar.
     * @returns {() => void} stops listening
     */
    onBedRefusal(bot, hear) {
        const listener = message => { if (/^block\.minecraft\.bed\.(?!set_spawn)/.test(message?.translate ?? '')) hear(message.toString()); };
        bot.on?.('message', listener);
        return () => bot.removeListener?.('message', listener);
    },

    /**
     * Calls `hear({ asleep, of })` as the game says how many lie in bed, of how many it takes to skip the night: each time
     * somebody lies down or gets up at night. Java writes "1/3 players sleeping" over the hotbar, and nothing where one is enough.
     * @returns {() => void} stops listening
     */
    onSleepers(bot, hear) {
        const listener = message => {
            if (message?.translate !== 'sleep.players_sleeping') return;
            const [asleep, of] = (message.with ?? []).map(part => Number(String(part)));
            hear({ asleep, of });
        };
        bot.on?.('message', listener);
        return () => bot.removeListener?.('message', listener);
    },

    /**
     * What a chunk section can say about its blocks without reading them all, or null when there is no
     * section to ask. A scan uses it to skip sections that can hold nothing it wants.
     *
     * @param {object} column - a chunk column from the bot's world
     * @param {number} sy - the section's y (block y >> 4)
     * @param {number} minY - the world's lowest block y, where the column's first section starts
     * @returns {{empty:boolean, states:number[]|null}|null} `empty`: every cell is air. `states`: the block
     *   states the section may hold (its palette), or null when it holds too many kinds to list
     */
    sectionSummary(column, sy, minY) {
        const section = column.sections?.[sy - (minY >> 4)];
        if (!section) return null;
        const empty = section.solidBlockCount === 0;
        // A section that once held many kinds of block keeps no palette even after it has been emptied;
        // then it holds plain air (state 0) as far as a scan is concerned.
        const states = Array.isArray(section.palette) ? section.palette : empty ? [0] : null;
        return { empty, states };
    },

    /**
     * Where the other half of a two-block thing is, when the game keeps that outside the block's state.
     * Java keeps it in the state (a chest's `type`, a door's `half`), where world memory's kinds.js reads
     * it, so here there is never anything more to say.
     *
     * @param {{position: {x:number, y:number, z:number}, entity?: object}} block - a block the bot can see
     * @returns {{x:number, y:number, z:number}|null|undefined} the other half's cell; null when it has none; undefined
     *   when that isn't known (an edition that keeps it in a block entity the bot hasn't been sent)
     */
    otherHalfOf(block) {
        return null;
    },

    /**
     * What a sign says: one string per side, the front first, each with its lines on separate rows. The
     * game keeps the text in the sign's block entity, whose shape differs by edition; Java's blocks read
     * their own (`getSignText`), so here that is only passed on.
     *
     * @param {object} block - a sign the bot can see
     * @returns {string[]} the sides' text; empty when the block has none
     */
    signSidesOf(block) {
        return block?.getSignText?.() ?? [];
    },

    /**
     * What a shelf shows, as a player in front of it sees: which way its front faces, whether it is
     * powered (a click on a powered shelf swaps the player's whole hotbar section, not one stack), and the
     * stack in each of its three slots, left to right as seen from in front. A shelf has no screen: its
     * items stand on its front for anyone to see, and the game sends them to every player in its block
     * entity (`Items`, slots 0 to 2), which mineflayer keeps on the block (`blockEntity`).
     *
     * @param {object} block - a block the bot can see, or one it remembers
     * @returns {{facing: string|null, powered: boolean, slots: ({name: string, count: number}|null)[]|null}|null}
     *   null for a block that is no shelf; `slots` null when its items aren't known (a remembered block,
     *   or one whose block entity hasn't come yet)
     */
    shelfOf(block) {
        if (!isShelfBlock(block?.name)) return null;
        let props = {};
        try { props = block.getProperties?.() ?? {}; } catch { /* a shape without properties: none known */ }
        const entity = block.blockEntity ?? null;
        const slots = entity ? shelfSlots((entity.Items ?? []).map(item => ({ slot: item.Slot, name: item.id, count: item.count }))) : null;
        return { facing: props.facing ?? null, powered: props.powered === true || props.powered === 'true', slots };
    },

    /**
     * Clicks one slot of a shelf with whatever the bot holds in its main hand, as a player does: an empty
     * hand takes the slot's stack, a held stack goes into an empty slot, and two stacks swap whole. On Java
     * the click carries the point on the face it landed on, and the game picks the slot from that.
     * @param {object} bot
     * @param {object} block - the shelf, as the bot sees it now
     * @param {number} slot - 0, 1 or 2
     */
    async clickShelfSlot(bot, block, slot) {
        const at = shelfClickAt(javaEdition.shelfOf(block)?.facing, slot);
        if (!at) throw new Error('there is no telling which way the shelf faces');
        await bot.activateBlock(block, new Vec3(at.face.x, at.face.y, at.face.z), new Vec3(at.cursor.x, at.cursor.y, at.cursor.z));
    },

    /**
     * Moves `count` of the stack in one of the bot's own slots onto another, with no chest open: the whole
     * stack, or part of it, as a player splits one with the mouse. Onto an empty slot or the same item it is
     * put down; a whole stack onto another item swaps the two.
     * Slots are the bot's own numbers, 9 to 44 (the hotbar is 36 to 44). On Java, part of a stack is put
     * down one at a time with right clicks, the only way the game moves a given number.
     */
    async moveInBag(bot, from, to, count) {
        const item = bot.inventory.slots[from];
        if (!item) return;
        const n = Math.min(count ?? item.count, item.count);
        await bot.clickWindow(from, 0, 0);
        if (n >= item.count) await bot.clickWindow(to, 0, 0);
        else for (let i = 0; i < n; i++) await bot.clickWindow(to, 1, 0);
        if (bot.inventory.selectedItem) await bot.clickWindow(from, 0, 0);
    },

    /**
     * Is this mob a baby? Anyone can see that by looking. Java keeps it as a flag in the mob's metadata,
     * its `baby` entry, found by name in the game data when that is given. Without it, at the index the game
     * gives an animal's age: 16 in current versions (the entity's own entries run 0 to 7, a living one's 8 to
     * 14, a mob's 15); a piglin keeps its age one entry later.
     *
     * @param {object} entity - a mob the bot can see
     * @param {object} [registry] - the bot's game data
     * @returns {boolean}
     */
    isBaby(entity, registry) {
        return isBaby(entity, registry);
    },

    /**
     * Has a player tamed this animal? A player sees it: a tamed wolf wears a collar, a tamed cat too, a tamed
     * horse takes a saddle. Java keeps it as a bit of the animal's own `flags` entry, found by name: one bit
     * for the animals that have an owner (their metadata also has an `owneruuid` entry), another for a horse
     * and its kin.
     *
     * @param {object} registry - the bot's game data
     * @param {object} entity - a mob the bot can see
     * @returns {boolean} false for a mob that can't be tamed
     */
    isTamed(registry, entity) {
        const kind = entity?.name;
        if (entryOf(registry, kind, 'owneruuid') >= 0) return flagOf(registry, entity, 'flags', TAMED);
        return HORSE_KIN.has(kind) && flagOf(registry, entity, 'flags', HORSE_TAMED);
    },

    /**
     * Which mobs are on a lead? A player sees the rope, to a fence post or to a hand. Java sends a packet when
     * a mob is tied to its holder, and again with no holder when it is let off (`attach_entity`: it is sent
     * for a mob already on a lead as the mob comes into range, too). The mobs held are kept here by their
     * number, and one the server stops telling the bot about is forgotten.
     *
     * @param {object} bot - the mineflayer bot
     * @returns {{held: (entity: object) => boolean, stop: () => void}} `held`: is this mob on a lead now
     */
    leadWatch(bot) {
        const held = new Set();
        const onAttach = packet => { if (packet.vehicleId === -1) held.delete(packet.entityId); else held.add(packet.entityId); };
        const onGone = entity => held.delete(entity?.id);
        bot._client?.on?.('attach_entity', onAttach);
        bot.on?.('entityGone', onGone);
        return {
            held: entity => held.has(entity?.id),
            stop() { bot._client?.off?.('attach_entity', onAttach); bot.off?.('entityGone', onGone); held.clear(); },
        };
    },

    /**
     * Who is on the locator bar, and where their dot points? A Java server says it in `tracked_waypoint` (1.21.6 and
     * later): once when a player comes onto the bar (`track`), again as they move, and once when they leave it
     * (`untrack`). It leaves out whoever sneaks, is invisible, wears a mob head or a carved pumpkin or watches as a
     * spectator, whoever is in another dimension, and everyone with the `locator_bar` game rule off. So what is kept
     * here is what the bar shows. How exact it is goes by the distance: the block they stand in while their chunk is
     * within the view distance, their chunk alone beyond that, and past 332 blocks only the way to them, as a yaw in
     * radians (read in the 26.4 server's code). A bot that comes back from a death or goes to another dimension is
     * told anew.
     *
     * @param {object} bot - the mineflayer bot
     * @returns {{marks: () => {name: string, x?: number, y?: number|null, z?: number, heading?: number}[], stop: () => void}}
     *   `y` is null where only the chunk is known; `heading` stands alone, 0 for south and a quarter turn for west
     */
    locatorWatch(bot) {
        const shown = new Map(); // player's uuid -> where their dot points
        const onWaypoint = ({ operation, waypoint }) => {
            if (!waypoint?.uuid) return; // a waypoint of a command's or a plugin's own, and no player
            const { type, data } = waypoint;
            const at = type === 'vec3i' ? { x: data.x + 0.5, y: data.y, z: data.z + 0.5 }
                : type === 'chunk' ? { x: data.chunkX * 16 + 8, y: null, z: data.chunkZ * 16 + 8 }
                : type === 'azimuth' ? { heading: data } : null;
            if (operation === 'untrack' || !at) shown.delete(waypoint.uuid);
            else shown.set(waypoint.uuid, at);
        };
        const onWorld = () => shown.clear();
        bot._client?.on?.('tracked_waypoint', onWaypoint);
        bot._client?.on?.('respawn', onWorld);
        return {
            marks: () => [...shown].map(([uuid, at]) => ({ name: bot.uuidToUsername?.[uuid], ...at }))
                .filter(mark => mark.name && mark.name !== bot.username && bot.players?.[mark.name]),
            stop() { bot._client?.off?.('tracked_waypoint', onWaypoint); bot._client?.off?.('respawn', onWorld); shown.clear(); },
        };
    },

    /**
     * Is this creeper's fuse lit? A player sees it: a lit creeper swells and flashes white. Java keeps it in
     * two entries of the creeper's metadata: `swell_dir`, 1 while the fuse burns and -1 while it runs back
     * down, and `is_ignited`, set when a player lights it with flint and steel. Both are found by name in the
     * game data, not by a fixed place, because the place moves when the game adds an entry before them (16
     * and 18 from 1.21 to 26.4).
     *
     * @param {object} registry - the bot's game data
     * @param {object} entity - a mob the bot can see
     * @returns {boolean} false for anything that isn't a creeper
     */
    isFusing(registry, entity) {
        if (entity?.name !== 'creeper') return false;
        const at = fuseEntriesOf(registry);
        if (!at) return false;
        const metadata = entity.metadata ?? {};
        return metadata[at.swell] > 0 || (at.ignited >= 0 && metadata[at.ignited] === true);
    },

    /**
     * Is this mob aiming a ranged attack? A player sees it: a skeleton raises its bow at its target and
     * draws it, a pillager loads its crossbow and holds it up loaded, a ghast opens its eyes and mouth, a blaze
     * glows before it fires. Java keeps each in the mob's metadata, found by name: the aggressive bit of
     * `mob_flags` (the game shows it as the bow or crossbow held up), the hand-active bit of
     * `living_entity_flags` (the bow being drawn), `is_charging_crossbow`, the ghast's `is_charging`, and
     * the first bit of a blaze's `flags`; a crossbow loaded shows on the crossbow itself. A mob that only shoots up close (a witch's potions) isn't counted.
     * A frostbite counts while it holds ice balls with its arms up at a target (the aggressive bit) more than
     * three blocks from `at`, up and down as well as across: nearer than that it fights by hand, as any zombie does.
     *
     * @param {object} registry - the bot's game data
     * @param {object} entity - a mob the bot can see
     * @param {{x:number, y:number, z:number}} [at] - the eye of whoever asks; only the frostbite's answer needs it
     * @returns {boolean}
     */
    isAiming(registry, entity, at) {
        const kind = entity?.name;
        if (kind === 'frostbite') return throwsIceBalls(registry, entity, at);
        if (BOW_SHOOTERS.has(kind))
            return flagOf(registry, entity, 'mob_flags', AGGRESSIVE) || flagOf(registry, entity, 'living_entity_flags', HAND_ACTIVE);
        if (CROSSBOW_SHOOTERS.has(kind)) {
            if (fieldOf(registry, entity, 'is_charging_crossbow') === true || holdsLoadedCrossbow(entity)) return true;
            return flagOf(registry, entity, 'mob_flags', AGGRESSIVE) && (kind === 'pillager' || holds(entity, 'crossbow'));
        }
        if (kind === 'ghast') return fieldOf(registry, entity, 'is_charging') === true;
        if (kind === 'blaze') return flagOf(registry, entity, 'flags', BLAZE_CHARGED);
        return false;
    },

    /**
     * Is this mob about to loose a shot? It is the moment a player raises a shield: a skeleton holds its bow
     * up all the while it has a target, but draws it for about a second before each arrow, and a player sees
     * the string pulled back, and a drowned draws back its trident before it throws. Java keeps both as the
     * hand-active bit of `living_entity_flags`. A crossbow counts once it is loaded, not while it is being
     * loaded: a loaded one shoots within a second or two (loadedWaitMs says when). A ghast or a blaze
     * winding up is its own tell (as isAiming reads them). A frostbite shows nothing before a throw either (no
     * arm drawn back, no sound: watched packet by packet on 26.4) and throws every second or two, so one
     * holding ice balls at a target is about to throw all the while (as isAiming reads it).
     *
     * @param {object} registry - the bot's game data
     * @param {object} entity - a mob the bot can see
     * @param {{x:number, y:number, z:number}} [at] - the eye of whoever asks; only the frostbite's answer needs it
     * @returns {boolean}
     */
    isDrawing(registry, entity, at) {
        if (BOW_SHOOTERS.has(entity?.name) || entity?.name === 'drowned') return flagOf(registry, entity, 'living_entity_flags', HAND_ACTIVE);
        if (CROSSBOW_SHOOTERS.has(entity?.name)) return holdsLoadedCrossbow(entity);
        return javaEdition.isAiming(registry, entity, at);
    },

    /**
     * How near a mob that throws what it holds has to be before it stops and fights by hand, and how far off it
     * starts throwing again, in blocks from feet to feet. Null for a mob that does no such thing. Only a
     * frostbite holding ice balls does (Java Edition 26.4).
     *
     * @param {object} entity - a mob the bot can see
     * @returns {{within: number, until: number}|null}
     */
    throwBand(entity) {
        return entity?.name === 'frostbite' && holds(entity, 'ice_ball') ? { within: THROWS_BEYOND, until: THROWS_AGAIN } : null;
    },

    /**
     * Has this mob picked a target and come for it? A player sees it: a zombie walks at you with its arms
     * out, a skeleton raises its bow. Java keeps it as the aggressive bit of the mob's `mob_flags`, found by
     * name, which the game sets while a mob's attack goal runs and clears when it stops (a spider by day,
     * a mob that lost its target). A neutral mob that hasn't been provoked never has it.
     *
     * @param {object} registry - the bot's game data
     * @param {object} entity - a mob the bot can see
     * @returns {boolean}
     */
    isAggressive(registry, entity) {
        return flagOf(registry, entity, 'mob_flags', AGGRESSIVE);
    },

    /**
     * Has a mob that leaves a player alone turned on someone? A player sees an enderman shake and scream, a
     * zombified piglin run at them. Java: the aggressive bit of `mob_flags` while it runs at its target (off
     * again between its swings), or an enderman's `creepy` entry, on for as long as it is angry.
     *
     * @param {object} registry - the bot's game data
     * @param {object} entity - a mob the bot can see
     * @returns {boolean}
     */
    isAngered(registry, entity) {
        if (flagOf(registry, entity, 'mob_flags', AGGRESSIVE)) return true;
        return entity?.name === 'enderman' && fieldOf(registry, entity, 'creepy') === true;
    },

    /**
     * Has this sheep been shorn? A player sees it bare. Java keeps it as a bit of the sheep's `wool` entry,
     * found by name.
     *
     * @param {object} registry - the bot's game data
     * @param {object} entity - a mob the bot can see
     * @returns {boolean} false for anything that isn't a sheep
     */
    isShorn(registry, entity) {
        return entity?.name === 'sheep' && flagOf(registry, entity, 'wool', SHORN);
    },

    /**
     * What a player sees of a sheep's wool: its color, or that it was shorn. Java keeps the color in the low bits of the
     * same `wool` entry, and sends none for a white sheep with its wool on.
     *
     * @param {object} registry - the bot's game data
     * @param {object} entity - a mob the bot can see
     * @returns {string|null} a dye's color ("light_gray"), 'shorn', or null for anything that isn't a sheep
     */
    woolOf(registry, entity) {
        if (entity?.name !== 'sheep' || entryOf(registry, 'sheep', 'wool') < 0) return null;
        return flagOf(registry, entity, 'wool', SHORN) ? 'shorn' : DYE_COLORS[fieldOf(registry, entity, 'wool') & 0x0f];
    },

    /**
     * A mob's health as the server last sent it: Java keeps it in the mob's `health` entry, found by name. A
     * player sees a mob die at the blow that takes it to nothing; the server takes it away a second later.
     *
     * @param {object} registry - the bot's game data
     * @param {object} entity - a mob the bot can see
     * @returns {number|null} null when the server sent none
     */
    healthOf(registry, entity) {
        const health = fieldOf(registry, entity, 'health');
        return typeof health === 'number' ? health : null;
    },

    /**
     * How far a block of water or lava has run, as Java's `level`: 0 where it springs (a bucket fills there),
     * 1 to 7 as it spreads, 8 and more where it falls.
     *
     * @param {object|null} block - a block, as the bot knows it
     * @returns {number|null} null for anything but water or lava, or a level not known
     */
    liquidLevel(block) {
        if (block?.name !== 'water' && block?.name !== 'lava') return null;
        let level;
        try { level = Number(block.getProperties?.()?.level); } catch { level = NaN; }
        return Number.isFinite(level) ? level : null;
    },

    /**
     * The bot's own air, as a player sees its bubbles. mineflayer sets `bot.oxygenLevel` from any entity's
     * air (no test that the entity is the bot), so beside another bot, or a mob in water, a drowning bot reads
     * full air. The bot's own is its entity's `air_supply` entry, found by name.
     *
     * @param {object} bot - the mineflayer bot
     * @returns {{read: () => number, refill: () => void}} `read`: 0 to 20; `refill`: full again, for after a
     *     respawn, when the server sends a full air supply only if it differs from the default
     */
    airOf(bot) {
        const at = entryOf(bot.registry, 'player', 'air_supply');
        const key = at >= 0 ? at : 1;
        return {
            read() {
                const ticks = bot.entity?.metadata?.[key];
                return typeof ticks === 'number' ? Math.round(ticks / 15) : 20;
            },
            refill() { if (bot.entity?.metadata) bot.entity.metadata[key] = 300; },
        };
    },

    /**
     * How frozen the bot is, as a player sees it: frost creeps in from the edges of the screen while they
     * stand in powder snow or have the Freezing effect, and covers it when they are frozen through, which is
     * when it starts to cost health. Java keeps it as the player's own `ticks_frozen`, found by name: it climbs
     * one a tick to 140 and thaws two a tick. Game data from before powder snow has no such entry: never frozen.
     *
     * @param {object} bot - the mineflayer bot
     * @returns {{read: () => number}} `read`: 0 (not freezing) to 1 (frozen through)
     */
    frostOf(bot) {
        const at = entryOf(bot.registry, 'player', 'ticks_frozen');
        return {
            read() {
                const ticks = at >= 0 ? bot.entity?.metadata?.[at] : 0;
                return typeof ticks === 'number' ? Math.max(0, Math.min(1, ticks / FROZEN_TICKS)) : 0;
            },
        };
    },

    /**
     * Calls `felt({ direction })` each time the bot is hit by something that came from a side, with
     * `direction` the way the hit came from as a flat unit vector {x, z}. A player sees it: the screen tilts
     * toward the hit. Java sends it to the player hurt alone, as the angle of the hit from where the player
     * faces (`hurt_animation`, degrees). The game's angle 0 is east (+x) and 90 south (+z); the player's
     * own facing is turned to the game's degrees from mineflayer's (radians, 0 north, turning the other
     * way) to add to it. Who hit the bot is not told: the game sends that too (`damage_event`), and a
     * player isn't shown it.
     *
     * The server measures the angle from the facing the bot last sent it, which is not the facing mineflayer
     * shows: mineflayer turns the bot at once but sends the turn a little at a time, over several ticks. So
     * the facing added back is the last one the two agreed on: the one the bot last sent, read off the
     * packets it writes (in the game's degrees already), or the one the server last set, by a teleport or
     * a turn of its own, which mineflayer takes as sent.
     * @returns {() => void} stops listening
     */
    onHurt(bot, felt) {
        const client = bot._client;
        let sent = null; // the game's yaw the server has for the bot, in degrees
        const shown = () => 180 - (bot.entity?.yaw ?? 0) * 180 / Math.PI;
        const write = client?.write;
        if (typeof write === 'function') {
            client.write = function (name, params, ...rest) {
                if ((name === 'look' || name === 'position_look') && typeof params?.yaw === 'number') sent = params.yaw;
                return write.call(this, name, params, ...rest);
            };
        }
        // mineflayer handles these first, and turns the bot to what the server says.
        const setByServer = () => { sent = shown(); };
        const listener = packet => {
            if (packet.entityId !== bot.entity?.id || typeof packet.yaw !== 'number') return;
            const angle = (packet.yaw + (sent ?? shown())) * Math.PI / 180;
            felt({ direction: { x: Math.cos(angle), z: Math.sin(angle) } });
        };
        client?.on?.('hurt_animation', listener);
        client?.on?.('position', setByServer);
        client?.on?.('player_rotation', setByServer);
        return () => {
            client?.off?.('hurt_animation', listener);
            client?.off?.('position', setByServer);
            client?.off?.('player_rotation', setByServer);
            if (typeof write === 'function') client.write = write;
        };
    },

    /**
     * Is this mob a villager, and what can anyone see of it: whether it is a child, its job (from the
     * clothes it wears) and how far it has come in that job (the badge on its belt, 1 for a novice to 5
     * for a master). Java keeps the job and level together in one entry of the villager's metadata, the
     * job as its place in the game's list. That entry was 18 up to 1.21 and is 19 from 26.1, which added
     * one before it, so it is found by its shape, never by its place: from 26.1 entry 18 is a number that
     * counts down while a villager shakes its head.
     *
     * A server sends only the entries that differ from what a new mob starts with, and a villager starts
     * with no job, as a novice. So a villager the server sent no such entry for is that: unemployed, level 1.
     *
     * @param {object} entity - a mob the bot can see
     * @param {object} [registry] - the bot's game data, to find its `baby` entry by name
     * @returns {{baby: boolean, profession: string|null, level: number|null}|null} null when it is not a
     *     villager; a job this list lacks, or a level that isn't a whole number, is null
     */
    villagerOf(entity, registry) {
        if (entity?.name !== 'villager') return null;
        const data = Object.values(entity.metadata ?? {})
            .find(value => value && typeof value === 'object' && value.villagerProfession !== undefined);
        if (!data) return { baby: isBaby(entity, registry), profession: PROFESSIONS[0], level: 1 };
        return { baby: isBaby(entity, registry), profession: PROFESSIONS[data.villagerProfession] ?? null, level: Number.isInteger(data.level) ? data.level : null };
    },

    /**
     * A block's name as Java Edition calls it. Mindcraft's skills and reflexes check what is in front of the
     * bot against lists of Java's names (what may be built over, what is water or lava), and ask this so
     * those lists hold on another game too. On Java a name is its own.
     *
     * @param {object} registry - the bot's game data
     * @param {string} name - a block's name in the game in play, or the name of the item that places it
     * @returns {string}
     */
    javaNameOf(registry, name) {
        return name;
    },

    /**
     * The block of this game that a name stands for, given the game's own name for it or Java's, or null when it has
     * none such. What a model or a building plan writes down is in Java's names as often as in the game's.
     * @param {object} registry
     * @param {string} name
     * @returns {string|null}
     */
    blockNamed(registry, name) {
        return registry.blocksByName[name] ? name : null;
    },

    /**
     * What this game turns otherwise than Java when it is placed (turned_blocks.js): nothing.
     * @returns {{sixWayByPlace?: boolean, trapdoorsByLook?: boolean, gatesFaceBack?: boolean}}
     */
    turning() {
        return TURNING;
    },

    /**
     * Whether the server moves the player itself, from the keys the client says are held. Java's takes the client's
     * word for where the player is, so a bot that sets its own speed to nothing has stopped.
     * @returns {boolean}
     */
    serverMovesPlayer() {
        return false;
    },

    /**
     * How far a survival player reaches, from the eye: to the nearest part of a block it clicks or digs, and
     * to the nearest part of a mob's hitbox it hits or uses. Java keeps these as two attributes of the
     * player (`block_interaction_range` and `entity_interaction_range`, from 1.20.5), 4.5 and 3 unless a
     * server changes them. Creative mode reaches farther; fair play plays survival.
     *
     * @returns {{blocks: number, entities: number}}
     */
    survivalReach() {
        return SURVIVAL_REACH;
    },

    /**
     * The light at a cell, as the server sent it: `block` from lamps, torches, lava and the like, and
     * `sky` from the sky, both 0 to 15. The sky's is the daylight value; how much night takes off it is
     * the caller's to work out from the time. Java's server sends both with every chunk, and what changes after
     * that only for the chunks at the edge of the player's view: nearer by, the game's client works it out
     * itself. So near the bot this is the light as it was when the chunk came, whatever was lit, roofed over or
     * dug open since. Null for a cell in no loaded chunk.
     * @returns {{block: number, sky: number}|null}
     */
    lightAt(bot, pos) {
        const column = bot.world?.getColumnAt?.(pos);
        if (!column) return null;
        const block = bot.world.getBlockLight?.(pos), sky = skyLightAt(bot.world, column, pos);
        return Number.isInteger(block) && Number.isInteger(sky) ? { block, sky } : null;
    },

    /**
     * Whether a block is still water: a source, as a lake or a pool is made of, and not water running off
     * one or falling down a wall. Java names both `water`; `level` is 0 for a source, 1 to 7 as it runs
     * thinner, and 8 or more while it falls.
     * @param {object|null} block - a block, as the bot knows it
     * @returns {boolean|null} null for anything but water, or water whose state can't be read
     */
    stillWater(block) {
        if (block?.name !== 'water') return null;
        let level;
        try { level = Number(block.getProperties?.()?.level); } catch { level = NaN; }
        return Number.isFinite(level) ? level === 0 : null;
    },

    /**
     * Whether a block is water falling: a stream down a wall or off a ledge, `level` 8 or more on Java. A
     * waterfall carries a swimmer down with it, to wherever it lands.
     * @param {object|null} block - a block, as the bot knows it
     * @returns {boolean|null} null for anything but water, or water whose state can't be read
     */
    fallingWater(block) {
        if (block?.name !== 'water') return null;
        let level;
        try { level = Number(block.getProperties?.()?.level); } catch { level = NaN; }
        return Number.isFinite(level) ? level >= 8 : null;
    },

    /**
     * Whether a block falls when nothing holds it up, as sand does: dig under it and it drops into the hole.
     * On Java: sand and red sand, gravel, their suspicious kinds, concrete powder, anvils and the dragon egg.
     * @param {object|null} block - a block, as the bot knows it
     * @returns {boolean|null} null when there is no block
     */
    fallsUnheld(block) {
        if (!block?.name) return null;
        return JAVA_FALLING.test(block.name);
    },

    /**
     * Whether a block hurts a player, and how: 'touch' when walking into it does (a sweet berry bush once it
     * has grown past a sprout, a wither rose), 'stand' when standing on it does (a magma block, a lit
     * campfire of either kind), false when it does neither. Fire, lava and cactus are left out: the pathfinder
     * already keeps out of the first two, and cactus is a solid block no route walks into.
     *
     * @param {object} block - a prismarine block
     * @returns {'touch'|'stand'|false|null} null when there is no block
     */
    hurtsAt(block) {
        if (!block?.name) return null;
        let props = {};
        try { props = block.getProperties?.() ?? {}; } catch { /* a shape without properties: none known */ }
        if (block.name === 'sweet_berry_bush') return Number(props.age ?? 0) > 0 ? 'touch' : false;
        if (block.name === 'wither_rose') return 'touch';
        if (block.name === 'magma_block') return 'stand';
        if (block.name === 'campfire' || block.name === 'soul_campfire') return javaEdition.isOut(block) ? false : 'stand';
        return false;
    },

    /**
     * Whether a block that can burn or shine is out: a campfire or a candle put out, a redstone lamp with no
     * power. False for one that burns, and for a block that is never out.
     *
     * @param {object} block - a prismarine block
     * @returns {boolean|null} null when there is no block
     */
    isOut(block) {
        if (!block?.name) return null;
        let props = {};
        try { props = block.getProperties?.() ?? {}; } catch { /* a shape without properties: none known */ }
        return props.lit === false || props.lit === 'false';
    },

    /**
     * Whether a spike (an icicle, pointed dripstone, a sulfur spike) hangs from a ceiling, point down, rather
     * than stands on the ground. Java says it in the block's `vertical_direction`.
     *
     * @param {object} block - a prismarine block
     * @returns {boolean} false for a standing spike, for any other block and for none
     */
    hangs(block) {
        if (!block?.name) return false;
        try { return block.getProperties?.()?.vertical_direction === 'down'; } catch { return false; }
    },

    /**
     * Whether a hanging icicle's piece holds to the roof whatever the light, or null where the game goes by what is
     * over the piece: on Java the one with no icicle over it holds, and every other breaks off when it is lit. (Its
     * `attached` state says how it was placed, and the server doesn't read it for this.)
     *
     * @param {object} block - a hanging icicle's block
     * @returns {boolean|null}
     */
    holdsToRoof() {
        return null;
    },

    /**
     * What a melee hit with an item does: its damage at full strength, and how long a swing takes to
     * recharge to full strength. On Java every swing (and every change of the item in hand) empties the
     * attack meter, which refills over 20 ticks divided by the item's attack speed; a swing before it is full
     * does a fraction of the damage, as little as a fifth. So a sword (speed 1.6) is ready every 0.625 s and
     * an iron axe (0.9) every 1.1 s. Hoes, spears and anything else not listed hit as a bare hand here,
     * which is near enough for the fight, which never picks them.
     *
     * @param {string|null|undefined} itemName - what is in the hand; nothing means a bare hand
     * @returns {{damage: number, rechargeMs: number}}
     */
    meleeOf(itemName) {
        const { damage, speed } = JAVA_MELEE.get(itemName) ?? JAVA_HAND;
        return { damage, rechargeMs: Math.round(1000 / speed) };
    },

    /**
     * Whom a melee hit with an item reaches besides its target. Java: a sword's blow at full strength, struck
     * with both feet on the ground and not at a sprint, also hurts and pushes every living thing whose body
     * comes within `side` of the target's body across and `up` above and below, and that stands less than
     * `within` from the attacker, feet to feet. Only the target, the attacker and the attacker's own team are
     * left out: a pet or a player is not. From the air, a blow reaches its target alone.
     *
     * @param {string|null|undefined} itemName - what is in the hand
     * @returns {{side: number, up: number, within: number}|null} null when a hit reaches nobody else
     */
    sweepOf(itemName) {
        return /_sword$/.test(itemName ?? '') ? JAVA_SWEEP : null;
    },

    /**
     * How long a mob waits with its crossbow loaded (isDrawing) before it shoots, in ms, at least and at most. Null for
     * a mob that shoots with something else.
     * @param {string} kind - the mob's name
     * @returns {{from: number, to: number}|null}
     */
    loadedWaitMs(kind) {
        return CROSSBOW_SHOOTERS.has(kind) ? LOADED_WAIT : null;
    },

    /**
     * How often a kind of archer shoots, when that is the only way to know a shot is coming. Never on Java:
     * the bow drawn is there to see (isDrawing), so the shield waits for it rather than for a beat.
     * @returns {null}
     */
    shotBeatMs(kind, difficulty) {
        return null;
    },

    /**
     * Raises the shield in the off-hand, or lowers it. A Java player holds the use button with a shield in
     * the off-hand (the main hand's item, a sword, has no use of its own), and lets go to lower it. While it
     * is up the game slows a player to a fifth of a walk and lets it neither sprint nor swing; the shield
     * blocks only from a quarter of a second after it goes up. Whoever raises it keeps to that (mineflayer's
     * physics doesn't slow the bot by itself).
     *
     * @param {object} bot
     * @param {boolean} up
     */
    raiseShield(bot, up) {
        if (up) bot.activateItem(true);
        else bot.deactivateItem();
    },

    /**
     * Takes the bot out of the world before its process ends, and answers once the server has had time to hear of
     * it. A Java server needs no telling: the connection closes with the process, and the server sees it at once.
     *
     * @param {object} bot
     * @returns {Promise<void>}
     */
    async leave(bot) {},

    /**
     * Marks the item in use as no longer in use, once a draw was put down without a shot (the hotbar turned to
     * another slot and back, which the game takes as a stop). mineflayer's `usingHeldItem` is a plain flag here.
     *
     * @param {object} bot
     */
    endItemUse(bot) {
        bot.usingHeldItem = false;
    },

    /**
     * Which furnace blocks the bot can smelt in: those whose window it can put into and take out of. On
     * Java all three open the same furnace window (input, fuel, output), so all three.
     *
     * @returns {('furnace'|'blast_furnace'|'smoker')[]}
     */
    usableFurnaceKinds() {
        return ['furnace', 'blast_furnace', 'smoker'];
    },

    /**
     * Whether a block is a furnace (or a blast furnace or a smoker), and whether it is lit. A lit furnace
     * glows and smokes, so a player who can see it knows it is burning. Java keeps one block for each and
     * says it is burning with its `lit` property.
     *
     * @param {object|null} block - a block, as the bot knows it
     * @returns {{kind: 'furnace'|'blast_furnace'|'smoker', lit: boolean}|null} null for anything else
     */
    furnaceOf(block) {
        if (!block || !FURNACE_KINDS.has(block.name)) return null;
        let lit;
        try { lit = block.getProperties?.()?.lit; } catch { lit = undefined; }
        return { kind: block.name, lit: lit === true || lit === 'true' };
    },

    /**
     * What a cauldron holds, and whether it is full: a bucket takes only a full one. Java has a block for
     * each liquid, and a `level` for water and powder snow; a lava cauldron is always full.
     * @param {object|null} block - a block, as the bot knows it
     * @returns {{liquid: 'water'|'lava'|'powder_snow'|null, full: boolean}|null} null for anything but a
     *   cauldron; `liquid` null for an empty one
     */
    cauldronOf(block) {
        if (!block || !CAULDRONS.has(block.name)) return null;
        const liquid = CAULDRONS.get(block.name);
        if (liquid === null) return { liquid: null, full: false };
        if (liquid === 'lava') return { liquid, full: true };
        let level;
        try { level = Number(block.getProperties?.()?.level); } catch { level = NaN; }
        return { liquid, full: level === 3 };
    },

    /**
     * How full a composter is. Java calls it `level`: 0 empty, 1 to 7 filling, 8 ready, when a click on it
     * gives bone meal. A composter at 7 turns 8 a second later by itself.
     * @param {object|null} block - a block, as the bot knows it
     * @returns {{level: number, ready: boolean}|null} null for anything but a composter, or one whose level
     *   can't be read
     */
    composterOf(block) {
        if (block?.name !== 'composter') return null;
        return composterLevel(block, 'level');
    },

    /**
     * What can be eaten, and how filling each is: the game's food table, by item name (`foodPoints`,
     * `saturation`). Java's game data carries it, with a few things that are none (foods.js).
     * @param {object} registry - the bot's game data
     * @returns {Object<string, {foodPoints: number, saturation: number}>}
     */
    foodsOf(registry) {
        return foodTable(registry?.foodsByName);
    },

    /**
     * What a bot with a full stomach can eat or drink all the same, by item name. The game lets a player have a few
     * more, which mineflayer refuses there.
     * @returns {string[]}
     */
    hadWhenFull() {
        return ['potion', 'milk_bucket', 'golden_apple', 'enchanted_golden_apple'];
    },

    /**
     * The name of every item somebody can have in their bag. Java's game data lists those, and the air of an empty slot.
     * @param {object} registry - the bot's game data
     * @returns {string[]}
     */
    itemNames(registry) {
        return Object.keys(registry?.itemsByName ?? {}).filter(name => name !== 'air');
    },

    /**
     * The crafting recipes that take an item, each as `{ makes, count, needs, others }`: what it makes and how many,
     * how many of the item go in, and what else does (`[{ name, count }]`). Java's game data has every recipe, a
     * recipe for each kind of plank.
     */
    recipesTaking(bot, itemName) {
        const { items = {}, itemsByName = {}, recipes = {} } = bot?.registry ?? {};
        const id = itemsByName[itemName]?.id;
        if (id === undefined) return [];
        const taking = [];
        for (const recipe of Object.values(recipes).flat()) {
            const ids = (recipe.ingredients ?? recipe.inShape?.flat() ?? []).filter(each => each !== null);
            if (!ids.includes(id)) continue;
            const counts = new Map();
            for (const each of ids) counts.set(each, (counts.get(each) ?? 0) + 1);
            taking.push({ makes: items[recipe.result.id]?.name, count: recipe.result.count ?? 1, needs: counts.get(id),
                others: [...counts].filter(([each]) => each !== id).map(([each, count]) => ({ name: items[each]?.name, count })) });
        }
        return taking.filter(recipe => recipe.makes);
    },

    /**
     * Moves the stack in one slot of an open window onto another slot, the way a player does it with the
     * mouse: pick it up, click the other slot, and put back whatever came off. Onto an empty slot it is
     * put down; onto the same kind of item it is poured in, and what doesn't fit goes back; onto
     * anything else the two swap. Slots are numbered the way the window numbers them.
     *
     * (mineflayer has a helper for this, but it looks for the cursor on the bot's own inventory, which is
     * not where the cursor is while a chest is open, so a swap would leave a stack hanging in the air.)
     */
    async moveStack(bot, window, from, to) {
        await bot.clickWindow(from, 0, 0);
        await bot.clickWindow(to, 0, 0);
        if (window.selectedItem) await bot.clickWindow(from, 0, 0);
    },
});
