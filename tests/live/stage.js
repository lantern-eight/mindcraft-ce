// SPDX-License-Identifier: CC0-1.0
// The stage a live scene script runs on, for either edition of the game: a throwaway server with a fresh flat
// world, its console, and the few things the two editions do differently when a scene is built from that
// console. A script written on it is one set of scenes, run on Java Edition or on Bedrock Edition:
//   node tests/live/<script>.js [--edition=java|bedrock]
// MC_TEST_EDITION names the edition when the flag is left out (tests/live/fleet.js sets it), Java if neither
// does. tests/live/bedrock_fixture.js says how a Bedrock script's server is found.
//
// Both editions make the same flat world: grass on two blocks of dirt on bedrock, the grass's top at one height
// everywhere. A scene is written in the world's own coordinates on that ground, and built with console lines
// both editions read the same way (`fill`, `setblock`, `tp`, `give`, `clear`); what they read differently goes
// through the stage (`block` for a block with states, `keepLoaded`, `clearEntities`, `summonStill`, `giveEffect`,
// `freezeDay`, `dropDiamond` and the rest).
import assert from 'node:assert/strict';
import { once } from 'node:events';
import Vec3 from 'vec3';
import { delay, waitFor } from './vanilla_fixture.js';
import { watchCommands } from '../helpers/command_watch.js';
import { consoleQuestions } from '../helpers/console_questions.js';

export { delay, waitFor };

const option = name => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);

/** The edition this run is for: `--edition=`, else MC_TEST_EDITION, else Java. */
export const EDITION = (option('edition') ?? process.env.MC_TEST_EDITION ?? 'java').toLowerCase();
if (!['java', 'bedrock'].includes(EDITION)) throw new Error(`--edition= takes java or bedrock, not "${EDITION}"`);

/**
 * Starts the script's server and says how to join it.
 * @param {object} [options]
 * @param {number} [options.port] - the port a Java server listens on; a Bedrock one picks its own
 * @returns {Promise<object>} the stage: `edition`; `nether`, what the console calls that dimension; `settings`, to lay over the repo's own before a bot is made;
 *   `cmd(line)`, which types a line into the server's console and gives the server a moment; `join(bot)`;
 *   `dropIn(bot, x, y, z)`;
 *   `block(name, states)`;
 *   `keepLoaded`, `letGo`, `keepLoadedIn`, `netherRoom`, `clearEntities`, `clearEffects`, `giveEffect`, `freezeDay`, `daysPass`, `noSpawning`, `noRandomTicks`,
 *   `summonStill`, `summonArcher`, `summonAiming`, `keepAiming`, `summonFrostbite`, `summonGhast`, `wear`, `giveWorn`, `blast`, `dropDiamond`, `growOak`, `fillsFit`, `sentNoCommand`, `said`, `stop`,
 *   `summonVillager`, `summonGrown`, `summonOwned`, `door`, `bed`, `sign`, `doubleChest`, `summon`, `summonTogether`, `litCreeper`,
 *   `hitBy`, `hurt`, `healing`, `onBlast`, `onShieldBlock`;
 *   `putInSlot`, `contents` and `writeSign`, for what a container holds and what a sign says;
 *   `blockIs`, whether a block is of a kind as the server says (Java only so far)
 */
/** The height a player's feet are at on the flat world's grass, on either edition. */
export const GROUND_Y = -60;

export async function openStage({ port = 55950 } = {}) {
    return EDITION === 'bedrock' ? bedrockStage() : javaStage(port);
}

/**
 * Teleports a bot to a spot, facing east, and returns as soon as it is there, without the usual wait for the
 * world round it to settle: for a scene that starts the bot where it is already losing health or air, as a
 * player is from the moment gravel falls on them.
 */
async function dropIn(cmd, bot, x, y, z) {
    const there = () => Math.hypot(bot.entity.position.x - x, bot.entity.position.y - y, bot.entity.position.z - z) < 1;
    const landed = new Promise(resolve => {
        const done = () => { bot.off('move', check); bot.off('forcedMove', check); clearTimeout(timer); resolve(); };
        const check = () => { if (there()) done(); };
        const timer = setTimeout(done, 3000);
        bot.on('move', check); bot.on('forcedMove', check);
    });
    await cmd(`tp ${bot.username} ${x} ${y} ${z} -90 0`, 0);
    await landed;
    await delay(200); // the chunk round the bot, as the server sends it after a teleport
}

/**
 * Builds a room of stone in the Nether, 7 by 7 and 5 high, with its floor under the spot given, and keeps it loaded: a
 * player sent to the Nether as it lies may land in rock or in lava.
 */
async function netherRoom(stage, x, y, z) {
    const { nether, cmd } = stage;
    await stage.keepLoadedIn(nether, x, y, z);
    await cmd(`execute in ${nether} run fill ${x - 6} ${y - 4} ${z - 6} ${x + 6} ${y + 6} ${z + 6} stone`);
    await cmd(`execute in ${nether} run fill ${x - 3} ${y} ${z - 3} ${x + 3} ${y + 4} ${z + 3} air`);
    await delay(500);
}
const LAND_MS = 6000; // what the server takes to make the land of a place in another dimension

// A block with its states, as each edition's console reads it. Java writes `name[state=value,...]`. Bedrock names
// some states its own way and counts some differently, so it has an entry here for each block the scenes set
// with states; one that is missing throws, to be added.
const javaBlock = (name, states = {}) => {
    const list = Object.entries(states).map(([state, value]) => `${state}=${value}`).join(',');
    return list ? `${name}[${list}]` : name;
};
const BEDROCK_FACING = { north: 2, south: 3, west: 4, east: 5 };
const BEDROCK_BLOCKS = {
    ladder: ({ facing }) => `ladder ["facing_direction"=${BEDROCK_FACING[facing]}]`,
    // The sides a vine hangs on are one number there: south 1, west 2, north 4, east 8, added up.
    vine: ({ south, west, north, east }) => `vine ["vine_direction_bits"=${(south ? 1 : 0) + (west ? 2 : 0) + (north ? 4 : 0) + (east ? 8 : 0)}]`,
    oak_leaves: ({ persistent }) => `oak_leaves ["persistent_bit"=${persistent}]`,
    sweet_berry_bush: ({ age }) => `sweet_berry_bush ["growth"=${age}]`,
    campfire: ({ lit }) => `campfire ["extinguished"=${!lit}]`,
    snow: ({ layers }) => `snow_layer ["height"=${layers - 1}]`,
    // A spike hangs or stands by a bit there, and its thickness goes by the dripstone's name.
    ...Object.fromEntries(['pointed_dripstone', 'sulfur_spike'].map(name => [name,
        ({ vertical_direction, thickness = 'tip' }) => `${name} ["hanging"=${vertical_direction === 'down'},"dripstone_thickness"="${thickness}"]`])),
    // Which piece holds to the roof is a bit too, which only a piece placed by hand gets by itself.
    icicle: ({ vertical_direction, thickness = 'tip', attached = false }) => `icicle ["hanging"=${vertical_direction === 'down'},"dripstone_thickness"="${thickness}","attached_bit"=${attached}]`,
    // An ice crystal grows out from the face it is on.
    ice_crystal: ({ facing }) => `ice_crystal ["minecraft:block_face"="${facing}"]`,
    farmland: ({ moisture }) => `farmland ["moisturized_amount"=${moisture}]`,
    // A crop's age is its growth there, counted 0 to 7 for every crop: beetroot's four ages are spread over it.
    wheat: ({ age }) => `wheat ["growth"=${age}]`,
    carrots: ({ age }) => `carrots ["growth"=${age}]`,
    beetroots: ({ age }) => `beetroot ["growth"=${[0, 2, 4, 7][age]}]`,
    // One stem block there, grown or bearing: a stem that bears a fruit is a full-grown one turned to it.
    melon_stem: ({ age }) => `melon_stem ["growth"=${age}]`,
    attached_melon_stem: ({ facing }) => `melon_stem ["growth"=7,"facing_direction"=${BEDROCK_FACING[facing]}]`,
    attached_pumpkin_stem: ({ facing }) => `pumpkin_stem ["growth"=7,"facing_direction"=${BEDROCK_FACING[facing]}]`,
    // A chest there has no state for single or double: two side by side, facing the same way, pair by themselves.
    chest: ({ facing }) => `chest ["minecraft:cardinal_direction"="${facing}"]`,
    // An oak door is the plain wooden door there, and which half it is a bit.
    oak_door: ({ half, facing }) => `wooden_door ["minecraft:cardinal_direction"="${facing}","upper_block_bit"=${half === 'upper'}]`,
    // An oak fence gate is the plain fence gate there.
    // An oak trapdoor is the plain wooden trapdoor there, its way a number as a stair's is, and its top half upside down.
    oak_trapdoor: ({ facing, half = 'bottom', open = false }) => `trapdoor ["direction"=${{ east: 0, west: 1, south: 2, north: 3 }[facing]},"open_bit"=${open},"upside_down_bit"=${half === 'top'}]`,
    oak_fence_gate: ({ facing, open = false }) => `fence_gate ["minecraft:cardinal_direction"="${facing}","in_wall_bit"=false,"open_bit"=${open}]`,
    trapped_chest: ({ facing }) => `trapped_chest ["minecraft:cardinal_direction"="${facing}"]`,
    barrel: ({ facing }) => `barrel ["facing_direction"=${{ down: 0, up: 1, ...BEDROCK_FACING }[facing]}]`,
    furnace: ({ facing }) => `furnace ["minecraft:cardinal_direction"="${facing}"]`,
    blast_furnace: ({ facing }) => `blast_furnace ["minecraft:cardinal_direction"="${facing}"]`,
    smoker: ({ facing }) => `smoker ["minecraft:cardinal_direction"="${facing}"]`,
    oak_shelf: ({ facing, powered = false }) => `oak_shelf ["minecraft:cardinal_direction"="${facing}","powered_bit"=${powered}]`,
};
// The blocks a Bedrock console knows by another name, for the ones the scenes set without states: Java's block of
// snow is Bedrock's `snow`, and its lava cauldron is Bedrock's one cauldron with lava in it.
const BEDROCK_NAMES = {
    snow_block: 'snow', cobweb: 'web', magma_block: 'magma', beetroots: 'beetroot', melon: 'melon_block', dirt_path: 'grass_path', sugar_cane: 'reeds',
    lava_cauldron: 'cauldron ["cauldron_liquid"="lava","fill_level"=6]',
};
const bedrockBlock = (name, states) => {
    if (!states || !Object.keys(states).length) return BEDROCK_NAMES[name] ?? name;
    if (!BEDROCK_BLOCKS[name]) throw new Error(`stage.js has no Bedrock way to write ${name} with states yet`);
    return BEDROCK_BLOCKS[name](states);
};

// What a Java console prints for a list of items (`data get block ... Items`), one piece of text per item.
const printedItems = text => {
    const out = [];
    let depth = 0, start = -1;
    for (let i = 0; i < text.length; i++) {
        if (text[i] === '{' && depth++ === 0) start = i;
        else if (text[i] === '}' && --depth === 0) out.push(text.slice(start, i + 1));
    }
    return out;
};
// The `components: {...}` part of one printed item, up to its own closing brace. Where it stands among the
// item's other fields depends on the game version, so it is cut out by counting braces.
const printedComponents = entry => {
    const at = entry.indexOf('components: {');
    if (at < 0) return null;
    const start = entry.indexOf('{', at);
    for (let i = start, depth = 0; i < entry.length; i++) {
        if (entry[i] === '{') depth++;
        else if (entry[i] === '}' && --depth === 0) return entry.slice(start, i + 1);
    }
    return null;
};

// A bot's facing as a console's `tp` takes it, in degrees.
const facingOf = bot => `${(180 - bot.entity.yaw * 180 / Math.PI).toFixed(1)} ${(-bot.entity.pitch * 180 / Math.PI).toFixed(1)}`;
// How far a Bedrock player's hand reaches, from the eyes to the middle of a block, with a little to spare.
const HAND_REACH = 4;
// A value of a Bedrock block entity: it comes tagged ({type, value}), and a plain copy of it has bare ones.
const untagged = field => (field && typeof field === 'object' && 'type' in field && 'value' in field ? field.value : field);

async function javaStage(port) {
    const { vanillaFixture } = await import('./vanilla_fixture.js');
    const { GAME_VERSION } = await import('../helpers/game_version.js');
    const server = await vanillaFixture(port);
    const cmd = server.command;
    const ask = consoleQuestions({ log: () => server.log, send: cmd, waitFor });
    const commands = new Map(); // each bot that joined: the commands it has sent (command_watch.js)
    const chats = new Map(); // and the chat lines it has sent
    return {
        edition: 'java',
        nether: 'minecraft:the_nether',
        end: 'minecraft:the_end',
        settings: { host: '127.0.0.1', port, minecraft_version: GAME_VERSION, minecraft_edition: 'java', auth: 'offline' },
        cmd,
        /** A block with states, written for this edition's console: `block('ladder', { facing: 'west' })`. */
        block: javaBlock,
        dropIn: (bot, x, y, z) => dropIn(cmd, bot, x, y, z),
        /** Waits for a bot made with these settings to be in the world, and watches the commands it sends. */
        async join(bot) {
            await Promise.race([once(bot, 'spawn'), delay(30000).then(() => { throw new Error('No spawn within 30 s'); })]);
            commands.set(bot, watchCommands(bot));
            // A chat line has had a packet of its own since 1.19; before, it shared one with commands.
            const lines = [], write = bot._client.write.bind(bot._client);
            chats.set(bot, lines);
            bot._client.write = (name, params, ...rest) => {
                if (name === 'chat_message' || name === 'chat') lines.push(String(params?.message));
                return write(name, params, ...rest);
            };
        },
        /**
         * Has the server keep a box of the world loaded with no player near, so the console can build there
         * while the bot is somewhere it can't watch from. One box at a time: the next call lets the last go.
         */
        async keepLoaded(x0, z0, x1, z1) {
            await cmd('forceload remove all');
            await cmd(`forceload add ${x0} ${z0} ${x1} ${z1}`);
            await delay(2000);
        },
        async letGo() { await cmd('forceload remove all'); },
        /** Keeps the land round a place in another dimension (`nether`, `end`) loaded for as long as the stage stands. */
        async keepLoadedIn(dimension, x, y, z) {
            await cmd(`execute in ${dimension} run forceload add ${x - 16} ${z - 16} ${x + 16} ${z + 16}`);
            await delay(LAND_MS);
        },
        netherRoom(x, y, z) { return netherRoom(this, x, y, z); },
        /** Removes everything that isn't a player: dropped items, mobs. */
        async clearEntities() { await cmd('kill @e[type=!player]'); },
        async clearEffects(name) { await cmd(`effect clear ${name}`); },
        /** Holds the world at noon. */
        async freezeDay() { await cmd('gamerule advance_time false'); await cmd('time set noon'); },
        /** Whether the clock goes on by itself. */
        async daysPass(on) { await cmd(`gamerule advance_time ${on}`); },
        /** Stops the world making mobs of its own. */
        async noSpawning() { await cmd('gamerule spawn_mobs false'); },
        /** Stops plants growing and everything else the world does to a block now and then. */
        async noRandomTicks() { await cmd('gamerule random_tick_speed 0'); },
        /**
         * Summons a mob that stays where it is put. With `wits` it still looks about and can turn on a player;
         * without, it does nothing at all.
         */
        async summonStill(kind, x, y, z, { wits = false } = {}) {
            const how = wits ? '{PersistenceRequired:1b,attributes:[{id:"minecraft:movement_speed",base:0.0}]}' : '{NoAI:1b,PersistenceRequired:1b}';
            await cmd(`summon ${kind} ${x} ${y} ${z} ${how}`);
        },
        /**
         * Summons a villager that stays where it is put: a child, or a grown one with a job (`unemployed` for
         * none) and a level (1 for a novice to 5 for a master). Answers with what the server will have made of
         * it: `{ child: true }`, or `{ jobs, level }`, the jobs it may have and its level.
         */
        async summonVillager(x, y, z, { job, level = 1, child = false } = {}) {
            const profession = job === 'unemployed' ? 'none' : job;
            const what = child ? 'Age:-24000' : `VillagerData:{profession:"minecraft:${profession}",level:${level},type:"minecraft:plains"}`;
            await cmd(`summon villager ${x} ${y} ${z} {NoAI:1b,${what}}`);
            return child ? { child: true } : { jobs: [job], level };
        },
        /** Summons a mob that is sure to be grown: a plain `summon` makes a child now and then. */
        async summonGrown(kind, x, y, z) { await cmd(`summon ${kind} ${x} ${y} ${z} {Age:0,IsBaby:0b}`); },
        /**
         * Summons a mob that stays where it is put and shows whose it is, one mark at a time: `name` (a name
         * tag), `tamed`, `young`, or `leashedTo` (the cell of a fence it is tied to). With no mark it is a grown
         * one like any other. With `wits` it still looks about and can turn on a player, as in summonStill. Answers
         * false when this edition's console can't make that mark.
         */
        async summonOwned(kind, x, y, z, { name, tamed = false, young = false, leashedTo, wits = false } = {}) {
            // With `wits`, as in summonStill: it looks about and can turn on a player, but takes no step.
            const still = wits ? 'attributes:[{id:"minecraft:movement_speed",base:0.0}]' : 'NoAI:1b';
            const marks = [still, 'PersistenceRequired:1b', young ? 'Age:-24000' : 'Age:0'];
            if (name) marks.push(`CustomName:"${name}"`);
            if (tamed) marks.push(JAVA_HORSE_KIN.has(kind) ? 'Tame:1b' : 'Owner:[I;1,2,3,4]');
            if (leashedTo) marks.push(`leash:[I;${leashedTo.join(',')}]`);
            await cmd(`summon ${kind} ${x} ${y} ${z} {${marks.join(',')}}`);
            return true;
        },
        /** Summons a ghast that shoots at a player it sees, and stays where it is put. */
        async summonGhast(x, y, z) {
            await cmd(`summon ghast ${x} ${y} ${z} {PersistenceRequired:1b,attributes:[{id:"minecraft:flying_speed",base:0.0},{id:"minecraft:movement_speed",base:0.0}]}`);
        },
        /** Sets a wooden door in a cell and the one over it, shut, across the way east and west. */
        async door(x, y, z) {
            await cmd(`setblock ${x} ${y} ${z} oak_door[half=lower,facing=east]`);
            await cmd(`setblock ${x} ${y + 1} ${z} oak_door[half=upper,facing=east]`);
        },
        /** Sets a bed down: one half in the cell given, the other in the next cell south. */
        async bed(x, y, z) {
            await cmd(`setblock ${x} ${y} ${z} red_bed[part=foot,facing=south]`);
            await cmd(`setblock ${x} ${y} ${z + 1} red_bed[part=head,facing=south]`);
        },
        /** Stands a wooden sign in a cell, with nothing written on it. */
        async sign(x, y, z) { await cmd(`setblock ${x} ${y} ${z} oak_sign`); },
        /** Sets a double chest in a cell and the next one east, its front to the north. */
        async doubleChest(x, y, z) {
            await cmd(`setblock ${x} ${y} ${z} chest[facing=north,type=left]`);
            await cmd(`setblock ${x + 1} ${y} ${z} chest[facing=north,type=right]`);
        },
        /** Gives a player an effect, without its particles. */
        async giveEffect(name, effect, seconds, level = 0) { await cmd(`effect give ${name} ${effect} ${seconds} ${level} true`); },
        /** Gives a player one tool already worn by `damage` uses. */
        async giveWorn(name, item, damage) { await cmd(`give ${name} ${item}[damage=${damage}] 1`); },
        /** Puts a stack in one slot of a container block (a chest, a barrel, a furnace, a shelf); `damage` is a tool's wear. */
        async putInSlot(x, y, z, slot, item, count = 1, { damage = 0 } = {}) {
            await cmd(`item replace block ${x} ${y} ${z} container.${slot} with ${item}${damage ? `[damage=${damage}]` : ''} ${count}`);
        },
        /**
         * What a container block really holds, slot by slot, as the server says and not as the bot believes:
         * `{ name, count, key }` or null for each of its slots. Two stacks with one `key` are the same thing; a
         * worn tool has another than a new one. A Java console reads any block the server has loaded and tells
         * no number of slots, so `slots` says how many the block has; each half of a double chest is a block
         * of its own. Throws with the code NO_CONTAINER when the block there holds nothing by its kind, or the
         * server has not loaded it.
         */
        async contents(bot, x, y, z, { slots = 27 } = {}) {
            const [answer, items] = await ask(`data get block ${x} ${y} ${z} Items`,
                /has the following block data: (.*)|is not a block entity|Found no elements matching|is not loaded/);
            if (items === undefined) throw Object.assign(new Error(`no container at ${x}, ${y}, ${z}: the server says "${answer}"`), { code: 'NO_CONTAINER' });
            const held = new Array(slots).fill(null);
            for (const entry of printedItems(items)) {
                const name = entry.match(/id: "minecraft:([a-z0-9_]+)"/)[1];
                const extra = printedComponents(entry);
                held[Number(entry.match(/Slot: (\d+)b/)[1])] = { name, count: Number(entry.match(/count: (\d+)/)?.[1] ?? 1), key: extra ? `${name}#${extra}` : name };
            }
            return held;
        },
        /** Whether the block in a cell is of a kind, as the server says. A cell the server has not loaded is not. */
        async blockIs(x, y, z, name) {
            const [, result] = await ask(`execute if block ${x} ${y} ${z} ${name}`, /Test (passed|failed)|is not loaded/);
            return result === 'passed';
        },
        /** Stands a sign in a cell, facing south, with one line written on its front. */
        async writeSign(bot, x, y, z, text) {
            await cmd(`setblock ${x} ${y} ${z} oak_sign[rotation=0]{front_text:{messages:["${text}","","",""]}}`);
        },
        /**
         * Summons a skeleton with a bow, which shoots as any skeleton does and doesn't burn in the sun. With `still` it
         * takes no step.
         */
        async summonArcher(x, y, z, { noticesFrom = null, still = false } = {}) {
            const attributes = [...(noticesFrom ? [`{id:"minecraft:follow_range",base:${noticesFrom}d}`] : []), ...(still ? ['{id:"minecraft:movement_speed",base:0.0d}'] : [])];
            const notices = attributes.length ? `attributes:[${attributes.join(',')}],` : '';
            await cmd(`summon skeleton ${x} ${y} ${z} {PersistenceRequired:1b,${notices}equipment:{head:{id:"minecraft:leather_helmet",count:1},mainhand:{id:"minecraft:bow",count:1}}}`);
        },
        /**
         * Summons an archer that stands where it is put with its weapon up at whoever is the way it faces (`yaw`, the
         * game's: 90 is west), as the bot sees it: a pillager with its crossbow loaded, without its wits, so it never shoots.
         * Where a console has no such mob, a skeleton turned that way. Answers with its name.
         */
        async summonAiming(x, y, z, yaw) {
            await cmd(`summon pillager ${x} ${y} ${z} {NoAI:1b,PersistenceRequired:1b,Rotation:[${yaw}f,0f],equipment:{mainhand:{id:"minecraft:crossbow",count:1,components:{"minecraft:charged_projectiles":[{id:"minecraft:arrow",count:1}]}}}}`);
            return 'pillager';
        },
        /** Keeps the one of summonAiming turned the way it was put: without its wits it stays so by itself. */
        async keepAiming() {},
        /**
         * Summons a frostbite (Java Edition 26.4), in a leather helmet as the archer is: it burns in daylight as
         * a zombie does. With `iceBalls` it holds a stack of them and throws; without, it fights by hand, as a
         * plain summon does. With `still` it can't take a step, and does all else: one with a target walks off a
         * ledge to get to it. Answers false where the game has no frostbite.
         */
        async summonFrostbite(x, y, z, { iceBalls = false, still = false } = {}) {
            const hand = iceBalls ? ',mainhand:{id:"minecraft:ice_ball",count:16}' : '';
            await cmd(`summon frostbite ${x} ${y} ${z} {PersistenceRequired:1b,${still ? 'attributes:[{id:"minecraft:movement_speed",base:0}],' : ''}equipment:{head:{id:"minecraft:leather_helmet",count:1}${hand}}}`);
            return true;
        },
        /** Puts a piece of armor on a player (`slot`: head, chest, legs or feet), in place of what was there. */
        async wear(name, slot, item) { await cmd(`item replace entity ${name} armor.${slot} with ${item}`); },
        /** Sets off a creeper's blast at a spot, a second on. It breaks no blocks. */
        async blast(x, y, z) { await cmd(`summon creeper ${x} ${y} ${z} {Fuse:1s,ignited:1b,ExplosionRadius:0b,NoAI:1b}`); },
        /**
         * Summons a mob with its wits about it, one that stays in the world: a zombie grown (a summon makes a
         * baby now and then, which runs as fast as a player sprints), a creeper whose blast reaches nothing.
         */
        async summon(kind, x, y, z) { await cmd(`summon ${kind} ${x} ${y} ${z} {PersistenceRequired:1b${JAVA_SUMMONED[kind] ?? ''}}`); },
        /** Summons a slime or a magma cube of the smallest size, one that stays in the world. */
        async summonSmall(kind, x, y, z) { await cmd(`summon ${kind} ${x} ${y} ${z} {Size:0,PersistenceRequired:1b}`); },
        /**
         * Summons mobs of a kind at `spots` ([x, y, z] each) that all turn on a player in the same moment. Left
         * to themselves each picks its target on a clock of its own; a mob a player hurt turns on that player at
         * once, so each takes a hit from the player's hand, which also knocks it back a little.
         */
        async summonTogether(kind, spots, name) {
            for (const [x, y, z] of spots) await cmd(`summon ${kind} ${x} ${y} ${z} {PersistenceRequired:1b${JAVA_SUMMONED[kind] ?? ''}}`);
            await cmd(`damage @e[type=${kind}] 1 minecraft:player_attack by ${name}`);
        },
        /**
         * Summons a creeper already lit, standing where it is put, which goes off when its fuse has burned.
         * `long` gives it a fuse of 10 s where the game's is 1.5 s, `silent` takes its hiss away, and `harmless`
         * (unless turned off) takes its blast's reach away: it still goes off, and hurts nothing. Returns which
         * of the three the creeper it made has.
         */
        async litCreeper(x, y, z, { long = false, silent = false, harmless = true } = {}) {
            await cmd(`summon creeper ${x} ${y} ${z} {Fuse:${long ? 200 : 30}s,ignited:1b,NoAI:1b${harmless ? ',ExplosionRadius:0b' : ''}${silent ? ',Silent:1b' : ''}}`);
            return { long, silent, harmless };
        },
        /** Has the one mob of a kind hit a player, from where it stands, however far off that is. */
        async hitBy(name, kind) { await cmd(`damage ${name} 1 minecraft:mob_attack by @e[type=${kind},limit=1]`); },
        /** Takes health from a player, with nothing to feel it from. */
        async hurt(name, amount) { await cmd(`damage ${name} ${amount} minecraft:generic`); },
        /** Turns the healing of a fed player off, or back on. */
        async healing(on) { await cmd(`gamerule natural_health_regeneration ${on}`); },
        /** Calls `seen(at)` for every blast the server tells the bot of, with its middle. */
        onBlast(bot, seen) { bot._client.on('explosion', packet => seen(packet.center ?? { x: packet.x, y: packet.y, z: packet.z })); },
        /**
         * Calls `heard()` each time the bot's shield stops a hit: the shield's block sound where the bot stands
         * (an entity status, 29, before 1.21.5).
         */
        async onShieldBlock(bot, heard) {
            const { editionOf } = await import('../../src/agent/edition/index.js');
            editionOf(bot.registry).onSound(bot, (sound, at) => {
                if (/shield\.block/.test(sound ?? '') && at && bot.entity && bot.entity.position.distanceTo(at) < 2) heard();
            });
            bot._client.on('entity_status', packet => { if (packet.entityId === bot.entity?.id && packet.entityStatus === 29) heard(); });
        },
        /** Throws if the server refused a `fill` for being too big. */
        fillsFit() { assert.doesNotMatch(server.log, /Too many blocks/, 'no fill was too big for the server'); },
        /** Drops one diamond in a cell, lying still where it lands, the way a mined block's drop appears. */
        async dropDiamond(x, y, z) {
            await cmd(`summon item ${x + 0.5} ${y} ${z + 0.5} {Item:{id:"minecraft:diamond",count:1}}`);
            await delay(1200);
        },
        /** Grows a small oak with its trunk's foot in a cell, as the world grows them: the ground under it must be grass or dirt. */
        async growOak(x, y, z) { await cmd(`place feature minecraft:oak ${x} ${y} ${z}`); },
        /** Throws if the bot ran a command of its own: a fair player has none. */
        sentNoCommand(bot) {
            assert.ok(commands.has(bot), 'the bot joined through the stage, so its commands were watched');
            assert.deepEqual(commands.get(bot), [], 'the bot sent no command');
        },
        /** The chat lines a bot has sent the server since it joined, each as it left the client. The list grows. */
        said: bot => chats.get(bot),
        stop: () => server.stop(),
    };
}

async function bedrockStage() {
    const { bedrockTestServer, bedrockTestSettings, freshStart, freshBot } = await import('./bedrock_fixture.js');
    const server = await bedrockTestServer();
    if (!server.hasConsole) throw new Error('The scenes are built from the server console: set BEDROCK_TEST_CONSOLE');
    const cmd = (line, settleMs) => server.command(line, settleMs);
    // What each bot sent the server, by packet name: a command of its own would be among them.
    const sent = new Map();
    const chats = new Map(); // and its chat lines
    // The hands each bot joined with, from before a script wraps them (fair play, world memory): the stage's
    // own, for what a Bedrock console can't do. What they do is the stage's doing, not the bot's.
    const hands = new Map();
    /**
     * Has a bot do something to a block by hand. Out of reach, the bot is put on top of the block for it, or at
     * `from`, and back where it stood, facing as it did.
     */
    const byHand = async (bot, x, y, z, from, work) => {
        const eyes = bot.entity.position.offset(0, bot.entity.eyeHeight ?? 1.62, 0);
        const far = eyes.distanceTo(new Vec3(x + 0.5, y + 0.5, z + 0.5)) > HAND_REACH;
        const back = `${bot.entity.position.x.toFixed(2)} ${bot.entity.position.y.toFixed(2)} ${bot.entity.position.z.toFixed(2)} ${facingOf(bot)}`;
        const [sx, sy, sz] = from ?? [x, y + 1, z];
        if (far) await cmd(`tp ${bot.username} ${sx + 0.5} ${sy} ${sz + 0.5}`, 700);
        try { return await work(hands.get(bot)); }
        finally { if (far) await cmd(`tp ${bot.username} ${back}`, 700); }
    };
    let area = false;
    const letGo = async () => { if (area) { area = false; await cmd(`tickingarea remove ${AREA}`); } };
    // Mob griefing is turned off once, by the first thing that needs the scene to outlast a blast: a bot
    // joining puts the world's rules back as the game makes them.
    let griefing = true;
    const noGriefing = async () => { if (griefing) { griefing = false; await cmd('gamerule mobgriefing false'); } };
    return {
        edition: 'bedrock',
        nether: 'nether',
        end: 'the_end',
        settings: bedrockTestSettings(server),
        cmd,
        block: bedrockBlock,
        dropIn: (bot, x, y, z) => dropIn(cmd, bot, x, y, z),
        async join(bot) {
            const names = new Set(), lines = [];
            sent.set(bot, names);
            chats.set(bot, lines);
            // Both ways the connection sends: at once (`write`), and with the next batch (`queue`), which is how a
            // line of chat that starts with a slash goes out.
            for (const method of ['write', 'queue']) {
                const send = bot._client?.[method]?.bind(bot._client);
                if (!send) continue;
                bot._client[method] = (name, params, ...rest) => {
                    names.add(name);
                    if (name === 'text') lines.push(String(params?.message));
                    return send(name, params, ...rest);
                };
            }
            await Promise.race([once(bot, 'spawn'), delay(30000).then(() => { throw new Error('No spawn within 30 s'); })]);
            // A player's own render distance, as short as a Bedrock server gives: a Java test server sends a
            // chunk less each way, so a scene finds the edge of what the bot has been sent about as far off on
            // both editions.
            bot.setSettings({ viewDistance: VIEW_CHUNKS });
            await delay(2500);
            // The first bot in puts the world back as every script expects it. One that joins later, into a
            // scene already built, is only made fresh itself.
            if (hands.size === 0) { await freshStart(server, [bot]); griefing = true; }
            else await freshBot(server, bot);
            hands.set(bot, { openContainer: bot.openContainer, openBlock: bot.openBlock, activateBlock: bot.activateBlock, updateSign: bot.updateSign });
            await cmd('gamerule domobspawning false');
        },
        async keepLoaded(x0, z0, x1, z1) {
            await letGo();
            await cmd(`tickingarea add ${x0} 0 ${z0} ${x1} 0 ${z1} ${AREA}`);
            area = true;
            await delay(3000);
        },
        letGo,
        async keepLoadedIn(dimension, x, y, z) {
            await cmd(`execute in ${dimension} run tickingarea add circle ${x} ${y} ${z} 2 in_${dimension}_${x}_${z}`.replaceAll('_-', '_m'));
            await delay(LAND_MS);
        },
        netherRoom(x, y, z) { return netherRoom(this, x, y, z); },
        async clearEntities() { await cmd('kill @e[type=!player]'); },
        async clearEffects(name) { await cmd(`effect ${name} clear`); },
        async freezeDay() { await cmd('gamerule dodaylightcycle false'); await cmd('time set noon'); },
        async daysPass(on) { await cmd(`gamerule dodaylightcycle ${on}`); },
        async noSpawning() { await cmd('gamerule domobspawning false'); },
        async noRandomTicks() { await cmd('gamerule randomtickspeed 0'); },
        // A Bedrock console can't take a mob's wits or its speed. It can slow every mob of the kind until none
        // can take a step, which leaves them looking about, with or without `wits`.
        async summonStill(kind, x, y, z) {
            const mob = BEDROCK_MOBS[kind] ?? kind;
            await cmd(`summon ${mob} ${x} ${y} ${z}`);
            await cmd(`effect @e[type=${mob}] slowness 30000 255 true`);
        },
        // A Bedrock console can't name a villager's job or its level, nor take its wits. It has an event that
        // makes a child, one that makes a grown villager with no job, and five that make one with a job, each
        // picking among a few jobs (BEDROCK_VILLAGERS); every one starts as a novice, and walks about unless
        // the scene pens it in.
        async summonVillager(x, y, z, { job, child = false } = {}) {
            const [event, jobs] = child ? ['minecraft:entity_born'] : Object.entries(BEDROCK_VILLAGERS).find(([, family]) => family.includes(job)) ?? [];
            if (!event) throw new Error(`stage.js has no Bedrock event that makes a villager a ${job}`);
            await cmd(`summon villager ${x} ${y} ${z} 0 0 ${event}`);
            return child ? { child: true } : { jobs, level: 1 };
        },
        // Each kind of mob has an event of its own that makes a grown one (BEDROCK_GROWN).
        async summonGrown(kind, x, y, z) {
            if (!BEDROCK_GROWN[kind]) throw new Error(`stage.js has no Bedrock event that makes a grown ${kind} yet`);
            await cmd(`summon ${kind} ${x} ${y} ${z} 0 0 ${BEDROCK_GROWN[kind]}`);
        },
        // A Bedrock console names a mob as it summons it, and has an event for a tamed one and for a young one.
        // It can't tie a mob to a fence. The mob is slowed until it can't take a step, as in `summonStill`, and
        // keeps its wits either way.
        async summonOwned(kind, x, y, z, { name, tamed = false, young = false, leashedTo } = {}) {
            if (leashedTo) return false;
            if (name) await cmd(`summon ${kind} ${name} ${x} ${y} ${z}`);
            else {
                const event = tamed ? 'minecraft:on_tame' : young ? 'minecraft:entity_born' : BEDROCK_GROWN[kind];
                if (!event) throw new Error(`stage.js has no Bedrock event that makes a grown ${kind} yet`);
                await cmd(`summon ${kind} ${x} ${y} ${z} 0 0 ${event}`);
            }
            await cmd(`effect @e[type=${kind}] slowness 30000 255 true`);
            return true;
        },
        async summonGhast(x, y, z) {
            await cmd(`summon ghast ${x} ${y} ${z}`);
            await cmd('effect @e[type=ghast] slowness 30000 255 true');
        },
        // A Bedrock server sets both halves of a door, and of a bed, from the one block named.
        async door(x, y, z) { await cmd(`setblock ${x} ${y} ${z} wooden_door`); },
        async bed(x, y, z) { await cmd(`setblock ${x} ${y} ${z} bed`); },
        async sign(x, y, z) { await cmd(`setblock ${x} ${y} ${z} standing_sign`); },
        // Two chests set side by side, facing the same way, are paired by the server.
        async doubleChest(x, y, z) {
            await cmd(`setblock ${x} ${y} ${z} chest`);
            await cmd(`setblock ${x + 1} ${y} ${z} chest`);
        },
        async giveEffect(name, effect, seconds, level = 0) { await cmd(`effect ${name} ${effect} ${seconds} ${level} true`); },
        // Bedrock's event for a frostbite that throws gives it its ice balls. It burns by day, as a skeleton does.
        async summonFrostbite(x, y, z, { iceBalls = false, still = false } = {}) {
            await cmd(`summon frostbite ${x} ${y} ${z} 0 0 minecraft:${iceBalls ? 'as_ranged_adult' : 'as_adult'}`);
            await cmd('effect @e[type=frostbite] fire_resistance 30000 0 true');
            if (still) await cmd('effect @e[type=frostbite] slowness 30000 255 true');
            return true;
        },
        async wear(name, slot, item) { await cmd(`replaceitem entity ${name} slot.armor.${slot} 0 ${item}`); },
        // A tool's data value is how worn it is.
        async giveWorn(name, item, damage) { await cmd(`give ${name} ${item} 1 ${damage}`); },
        async putInSlot(x, y, z, slot, item, count = 1, { damage = 0 } = {}) {
            await cmd(`replaceitem block ${x} ${y} ${z} slot.container ${slot} ${item} ${count} ${damage}`, 150);
        },
        // A Bedrock console takes a line and gives nothing back, so there is no asking it what a block is: a
        // scene that needs to know has a bot of its own look.
        async blockIs() { throw new Error('stage.js cannot ask a Bedrock console what a block is yet'); },
        // A Bedrock console can't read a container. It is opened by hand instead, with the hands the bot joined
        // with: what a container shows as it opens is what the server says is in it. The opening goes round
        // whatever a script has wrapped the bot's own with, so the bot learns nothing from it. A double chest
        // opens whole from either half. A shelf opens no window: what stands on it is in the block entity
        // every player is sent.
        async contents(bot, x, y, z, { slots = 27, from } = {}) {
            const block = () => bot.blockAt(new Vec3(x, y, z));
            if (block()?.name?.endsWith('_shelf')) {
                let items = untagged(untagged(block().entity)?.Items) ?? [];
                if (!Array.isArray(items)) items = untagged(items) ?? [];
                const held = new Array(slots).fill(null);
                items.forEach((entry, index) => {
                    const item = untagged(entry) ?? {};
                    const name = String(untagged(item.Name) ?? '').replace(/^minecraft:/, ''), count = Number(untagged(item.Count) ?? 0);
                    if (name && count > 0) held[Number(untagged(item.Slot) ?? index)] = { name, count, key: name };
                });
                return held;
            }
            return byHand(bot, x, y, z, from, async own => {
                if (bot.currentWindow) bot.closeWindow(bot.currentWindow);
                const wrapped = bot.openBlock;
                bot.openBlock = own.openBlock;
                let window;
                try {
                    // Once more, a moment later, if it doesn't open: a slow server now and then misses a click
                    // made just after a teleport.
                    window = await own.openContainer.call(bot, block()).catch(async () => { await delay(1000); return own.openContainer.call(bot, block()); });
                } finally { bot.openBlock = wrapped; }
                await delay(300);
                const size = Number.isInteger(window.inventoryStart) ? window.inventoryStart : slots;
                const held = Array.from({ length: size }, (_, i) => {
                    const item = window.slots[i];
                    if (!item?.name || !(item.count > 0)) return null;
                    const extra = JSON.stringify([item.metadata || 0, item.nbt ?? null], (key, value) => (typeof value === 'bigint' ? String(value) : value));
                    return { name: item.name, count: item.count, key: extra === '[0,null]' ? item.name : `${item.name}#${extra}` };
                });
                bot.closeWindow(window);
                await delay(400);
                return held;
            });
        },
        // A sign's text is a player's to write, and a Bedrock console can't: the bot writes it by hand. The
        // server takes a sign's text only from a player it opened the sign for, so the sign is clicked first.
        async writeSign(bot, x, y, z, text, { from = [x, y - 1, z + 2] } = {}) {
            await cmd(`setblock ${x} ${y} ${z} standing_sign ["ground_sign_direction"=0]`, 800);
            await byHand(bot, x, y, z, from, async own => {
                const sign = bot.blockAt(new Vec3(x, y, z));
                const opened = once(bot, 'signOpen');
                await own.activateBlock.call(bot, sign);
                await Promise.race([opened, delay(5000).then(() => { throw new Error('The server never opened the sign'); })]);
                own.updateSign.call(bot, sign, text);
                await delay(800);
            });
        },
        async summonArcher(x, y, z, { still = false } = {}) {
            await cmd(`summon skeleton ${x} ${y} ${z}`);
            await cmd('effect @e[type=skeleton] fire_resistance 30000 0 true');
            if (still) await cmd('effect @e[type=skeleton] slowness 30000 255 true');
        },
        // A Bedrock skeleton turned toward someone is all a player sees of its aim (isAiming).
        async summonAiming(x, y, z, yaw) {
            await cmd(`summon skeleton ${x} ${y} ${z} ${yaw} 0`);
            await cmd('effect @e[type=skeleton] fire_resistance 30000 0 true');
            await cmd('effect @e[type=skeleton] slowness 30000 255 true');
            return 'skeleton';
        },
        // One that has no target, as behind leaves it can't see through, looks about.
        async keepAiming(x, y, z, yaw) { await cmd(`tp @e[type=skeleton] ${x} ${y} ${z} ${yaw} 0`, 0); },
        // A creeper's own blast, at its full strength: it hurts what is within a few blocks.
        async blast(x, y, z) {
            await cmd('gamerule mobgriefing false');
            await cmd(`summon creeper ${x} ${y} ${z} 0 0 minecraft:start_exploding_forced`);
        },
        // A Bedrock console can't weaken a creeper's blast. With mob griefing off it breaks no blocks, and
        // hurts as any creeper's does.
        async summon(kind, x, y, z) {
            await noGriefing();
            await cmd(`summon ${kind} ${x} ${y} ${z}${BEDROCK_SUMMONED[kind] ?? ''}`);
        },
        // A Bedrock slime or magma cube is given its size by the event the game's own small ones spawn with.
        async summonSmall(kind, x, y, z) {
            await cmd(`summon ${kind} ${x} ${y} ${z} 0 0 minecraft:spawn_small`);
        },
        // A Bedrock console can't have a mob hurt by a player's hand. Mobs leave a player in creative mode
        // alone: summoned while the player is in creative, they all turn on it together once it is back in
        // survival.
        async summonTogether(kind, spots, name) {
            await cmd(`gamemode creative ${name}`);
            for (const [x, y, z] of spots) await cmd(`summon ${kind} ${x} ${y} ${z}${BEDROCK_SUMMONED[kind] ?? ''}`);
            await delay(1000);
            await cmd(`gamemode survival ${name}`, 0);
        },
        // A Bedrock console can give a creeper no fuse of its own length, no silence and no weaker blast, nor
        // take its wits. Lit by the event the game's own creepers start exploding with, it burns for the
        // game's 1.5 s, hisses, and blasts at full strength, whatever is asked; slowed until it can't take a
        // step, it goes off where it was put. Mob griefing is off, so the scene stays standing.
        async litCreeper(x, y, z) {
            await noGriefing();
            await cmd(`summon creeper ${x} ${y} ${z} 0 0 minecraft:start_exploding_forced`, 0);
            await cmd('effect @e[type=creeper] slowness 30000 255 true', 0);
            return { long: false, silent: false, harmless: false };
        },
        async hitBy(name, kind) { await cmd(`damage ${name} 1 entity_attack entity @e[type=${kind},c=1]`); },
        async hurt(name, amount) { await cmd(`damage ${name} ${amount}`); },
        async healing(on) { await cmd(`gamerule naturalregeneration ${on}`); },
        // A Bedrock server sends a blast as its sound, played where it went off. A lightning bolt strikes with
        // the same sound, sent as the bolt's own, and is no blast.
        onBlast(bot, seen) {
            bot._client.on('level_sound_event', packet => {
                if (packet?.sound_id === 'explode' && packet.entity_type !== 'minecraft:lightning_bolt') seen(packet.position);
            });
        },
        async onShieldBlock(bot, heard) {
            bot._client.on('level_sound_event', packet => {
                if (packet?.sound_id === 'item.shield.block' && bot.entity && bot.entity.position.distanceTo(packet.position) < 2) heard();
            });
        },
        // A Bedrock console doesn't say what it refused; the scenes' fills are sized for both editions' limit.
        fillsFit() {},
        // A Bedrock console can't summon an item. It can drop what mining a block gives, which comes out with a
        // hop: so the diamond is what an ore put in the ground under the cell gives, and the cell is penned in
        // with barriers until it has landed.
        async dropDiamond(x, y, z) {
            const ore = `${x} ${GROUND_Y - 3} ${z}`;
            await cmd(`fill ${x - 1} ${y} ${z - 1} ${x + 1} ${y + 1} ${z + 1} barrier keep`);
            await cmd(`fill ${x} ${y} ${z} ${x} ${y + 1} ${z} air`);
            await cmd(`setblock ${ore} diamond_ore`);
            await cmd(`loot spawn ${x + 0.5} ${y} ${z + 0.5} mine ${ore} netherite_pickaxe`);
            await delay(1500);
            await cmd(`setblock ${ore} dirt`);
            await cmd(`fill ${x - 1} ${y} ${z - 1} ${x + 1} ${y + 1} ${z + 1} air replace barrier`);
            await delay(500);
        },
        async growOak(x, y, z) { await cmd(`place feature minecraft:oak_tree_feature ${x} ${y} ${z}`); },
        sentNoCommand(bot) {
            assert.ok(sent.get(bot)?.has('player_auth_input'), 'what the bot sends was watched: its own movement is among it');
            assert.ok(!sent.get(bot).has('command_request'), 'the bot sent the server no command');
        },
        said: bot => chats.get(bot),
        async stop() {
            try { await letGo(); } catch { /* the server may be gone already */ }
            await server.stop();
        },
    };
}

// The events of Bedrock's villager that make a grown one, each with the jobs it picks among, one as likely
// as another (the game's own entities/villager_v2.json).
const BEDROCK_VILLAGERS = {
    'minecraft:become_unskilled': ['unemployed'],
    'minecraft:spawn_cleric': ['cleric'],
    'minecraft:spawn_librarian': ['librarian', 'cartographer'],
    'minecraft:spawn_butcher': ['butcher', 'leatherworker'],
    'minecraft:spawn_armorer': ['armorer', 'weaponsmith', 'toolsmith'],
    'minecraft:spawn_farmer': ['farmer', 'fisherman', 'shepherd', 'fletcher', 'mason'],
};
// The event that makes a grown mob, for each kind the scenes summon that way.
const BEDROCK_GROWN = { sheep: 'spawn_adult', zombie: 'minecraft:as_adult', cow: 'minecraft:ageable_grow_up' };
// The mobs a Java console tames with `Tame`, where the others take an owner.
const JAVA_HORSE_KIN = new Set(['horse', 'donkey', 'mule', 'llama', 'trader_llama', 'camel', 'skeleton_horse', 'zombie_horse']);
// What `summon` adds for a kind of mob, as each edition's console writes it: a zombie grown, and on Java a
// creeper whose blast reaches nothing.
const JAVA_SUMMONED = { zombie: ',IsBaby:0b', creeper: ',ExplosionRadius:0b' };
const BEDROCK_SUMMONED = { zombie: ' 0 0 minecraft:as_adult' };
// The mobs Bedrock calls by another name than Java, which is the name the scenes use.
const BEDROCK_MOBS = { evoker: 'evocation_illager' };
// The name of the one box a Bedrock server is asked to keep loaded.
const AREA = 'stage';
// The render distance a Bedrock bot asks for, in chunks.
const VIEW_CHUNKS = 5;
