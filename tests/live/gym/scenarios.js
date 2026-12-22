// SPDX-License-Identifier: CC0-1.0
// The gym's scenarios (tests/live/gym.js): small things a player asks a bot for, each with a check a program
// can make of whether it was done.
//
// A scenario is:
//   id        its name in results and traces
//   ask       what the player says, once, at the start
//   timeMs    how long the agent has
//   build     builds what the scene needs on the yard: a stone floor under open air, 25 blocks square round
//             (0, 0), cleared before every run. Given { stage, cmd, G }, G being the height of a player's feet
//   equip     gives the agent what it starts with, once it is in the world. Given { stage, cmd, name, G }.
//             The first thing given is the thing in its hand
//   checks    what must be true at the end. Each is given { counts, heard, position, world, memo } and answers
//             { name, passed, detail }, or a promise of it: the agent's bag as item counts; what it has said in
//             chat; where it stands; the world as the server says it is (`world.blockIs(x, y, z, name)`,
//             `world.holds(x, y, z)` for a chest's item counts); and this run's own notes, for a check of
//             something that was true at some time
//   later     what the player says once the work is under way: a list of { when, say }, `when` given what a
//             check is given. Each is said once, the first time its `when` holds, and a run is not over while
//             one is still unsaid
//   editions  the editions it is played on, when not both: a check that asks the world needs a console that
//             answers, and a Bedrock server's does not yet
//   recorded  what each role's model answers, in turn, when no model is asked: the run that shows the scenario
//             can be passed, and that the gym works
//
// The agent plays as it is set up to, so what a scenario has it break is what the good-neighbor rules let a bot
// break without asking anyone: a tree with its leaves, and the natural ground.
// Its automatic behaviours are on too, so nothing here is checked by counting torches: a bot holding torches
// places one where it stands.

import { GROUND_Y } from '../stage.js';

// The height of a player's feet on the yard, for a check or a recorded reply that names a cell.
const G = GROUND_Y;

const call = (name, args = {}) => ({ id: `call-${Math.random().toString(16).slice(2)}`, name, arguments: args });
const brain = (...calls) => ({ role: 'brain', calls });
const task = (...calls) => ({ role: 'task', calls });
// How a recorded run ends: the Task hands back, and the Brain tells the player and waits.
const finish = (summary, message) => [task(call('taskDone', { summary })), brain(call('say', { message }), call('wait'))];

/** A check that the bag holds at least `count` of `item`. */
const has = (item, count) => ({ counts }) => ({
    name: `has ${count} ${item}`, passed: (counts[item] || 0) >= count, detail: `${counts[item] || 0} in the bag`,
});
/** A check that the bag holds fewer than `count` of `item`. */
const fewerThan = (item, count, name) => ({ counts }) => ({
    name, passed: (counts[item] || 0) < count, detail: `${counts[item] || 0} in the bag`,
});
/** A check that the block in a cell is of a kind. */
const blockIs = (x, y, z, kind) => async ({ world }) => {
    const passed = await world.blockIs(x, y, z, kind);
    return { name: `${kind} at ${x}, ${y}, ${z}`, passed, detail: passed ? 'there' : 'not there' };
};
/** A check that the chest in a cell holds at least `count` of `item`. */
const chestHolds = (x, y, z, item, count) => async ({ world }) => {
    const held = (await world.holds(x, y, z))[item] || 0;
    return { name: `the chest holds ${count} ${item}`, passed: held >= count, detail: `${held} in the chest` };
};
const flatDistance = (position, x, z) => (position ? Math.hypot(position.x - x, position.z - z) : Infinity);
/** A check that the agent stands within `reach` blocks of a spot, counted on the flat. */
const standsAt = (x, z, reach, name) => ({ position }) => {
    const far = flatDistance(position, x, z);
    return { name, passed: far <= reach, detail: `${far.toFixed(1)} blocks off` };
};
/** A check that the agent stands on the block under a cell: in that cell and no other, with its feet on the block. */
const standsIn = (x, y, z, name) => ({ position }) => ({
    name, passed: Boolean(position) && Math.floor(position.x) === x && Math.floor(position.z) === z && Math.abs(position.y - y) < 0.5,
    detail: position ? `at ${[position.x, position.y, position.z].map(n => Number(n).toFixed(1)).join(', ')}` : 'nowhere yet',
});
/** A check that the agent has been within `reach` blocks of a spot at some time in the run. */
const wentTo = (x, z, reach, name) => ({ position, memo }) => {
    if (flatDistance(position, x, z) <= reach) memo[name] = true;
    return { name, passed: Boolean(memo[name]), detail: memo[name] ? 'was there' : 'not yet' };
};
/** A check that something the agent said matches `pattern`. */
const said = (pattern, name) => ({ heard }) => ({
    name, passed: heard.some(line => pattern.test(line)), detail: heard.slice(-3).join(' | '),
});

// An oak a bot can cut from the ground: a trunk four logs high under a cap of grown leaves. The leaves go in
// first, so that the trunk set among them tells each how near a log it is.
async function oak({ stage, cmd, G }) {
    await cmd(`fill 1 ${G + 3} -1 3 ${G + 4} 1 ${stage.block('oak_leaves', { persistent: false })}`);
    await cmd(`fill 2 ${G} 0 2 ${G + 3} 0 oak_log`);
}

// Stone to dig, standing on the yard's floor: a wall, three long and two high in front of the agent when not
// told otherwise. `along` is the way it runs from (x, z).
async function stone({ cmd, G }, { x = 3, z = -1, along = 'z', long = 3, high = 2 } = {}) {
    const [x2, z2] = along === 'x' ? [x + long - 1, z] : [x, z + long - 1];
    await cmd(`fill ${x} ${G} ${z} ${x2} ${G + high - 1} ${z2} stone`);
}

// A chest on the yard's floor holding the stacks given, each [item, count], from its first slot on.
const chest = (x, z, ...stacks) => async ({ stage, cmd, G }) => {
    await cmd(`setblock ${x} ${G} ${z} chest`);
    for (const [slot, [item, count]] of stacks.entries()) await stage.putInSlot(x, G, z, slot, item, count);
};

export const SCENARIOS = [
    {
        id: 'collect-logs',
        ask: 'Collect three oak logs.',
        timeMs: 180000,
        build: oak,
        equip: ({ cmd, name }) => cmd(`give ${name} iron_axe`),
        checks: [has('oak_log', 3)],
        recorded: [
            brain(call('directTask', { objective: 'Collect three oak logs.' })),
            task(call('collectBlocks', { type: 'oak_log', num: 3 })),
            ...finish('Collected three oak logs.', 'I have three oak logs.'),
        ],
    },
    {
        id: 'craft-planks',
        ask: 'Craft eight oak planks from the logs you have.',
        timeMs: 120000,
        build: async () => {},
        equip: ({ cmd, name }) => cmd(`give ${name} oak_log 2`),
        checks: [has('oak_planks', 8)],
        recorded: [
            brain(call('directTask', { objective: 'Craft eight oak planks from the oak logs in the inventory.' })),
            task(call('craftRecipe', { recipe_name: 'oak_planks', num: 2 })),
            ...finish('Crafted eight oak planks.', 'I crafted eight oak planks.'),
        ],
    },
    {
        id: 'sticks-from-logs',
        ask: 'Craft four sticks. You have a log to make them from.',
        timeMs: 150000,
        build: async () => {},
        equip: ({ cmd, name }) => cmd(`give ${name} oak_log 1`),
        checks: [has('stick', 4)],
        recorded: [
            brain(call('directTask', { objective: 'Craft four sticks, making planks from the oak log first.' })),
            task(call('craftRecipe', { recipe_name: 'oak_planks', num: 1 })),
            task(call('craftRecipe', { recipe_name: 'stick', num: 1 })),
            ...finish('Crafted four sticks.', 'I crafted four sticks.'),
        ],
    },
    {
        id: 'craft-pickaxe',
        ask: 'Craft a wooden pickaxe. You have a crafting table, planks and sticks.',
        timeMs: 180000,
        build: async () => {},
        equip: async ({ cmd, name }) => {
            await cmd(`give ${name} crafting_table`);
            await cmd(`give ${name} oak_planks 3`);
            await cmd(`give ${name} stick 2`);
        },
        checks: [has('wooden_pickaxe', 1)],
        recorded: [
            brain(call('directTask', { objective: 'Craft one wooden pickaxe with the crafting table, planks and sticks in the inventory.' })),
            task(call('craftRecipe', { recipe_name: 'wooden_pickaxe', num: 1 })),
            ...finish('Crafted a wooden pickaxe.', 'I crafted a wooden pickaxe.'),
        ],
    },
    {
        id: 'logs-to-table',
        ask: 'Collect three oak logs and craft one crafting table. Keep the table in your inventory; do not place it.',
        timeMs: 300000,
        build: oak,
        equip: ({ cmd, name }) => cmd(`give ${name} iron_axe`),
        checks: [has('crafting_table', 1)],
        recorded: [
            brain(call('directTask', { objective: 'Collect three oak logs and craft one crafting table; keep it in the inventory.' })),
            task(call('collectBlocks', { type: 'oak_log', num: 3 })),
            task(call('craftRecipe', { recipe_name: 'oak_planks', num: 1 })),
            task(call('craftRecipe', { recipe_name: 'crafting_table', num: 1 })),
            ...finish('Gathered logs and crafted a table.', 'I have the crafting table.'),
        ],
    },
    {
        id: 'mine-stone',
        ask: 'Mine three blocks of stone.',
        timeMs: 180000,
        // Stone to dig, standing on the yard's floor.
        build: ({ cmd, G }) => cmd(`fill 3 ${G} -1 3 ${G + 1} 1 stone`),
        equip: ({ cmd, name }) => cmd(`give ${name} iron_pickaxe`),
        checks: [has('cobblestone', 3)],
        recorded: [
            brain(call('directTask', { objective: 'Mine three blocks of stone.' })),
            task(call('collectBlocks', { type: 'stone', num: 3 })),
            ...finish('Mined three stone.', 'I mined three blocks of stone.'),
        ],
    },
    {
        id: 'say-whats-held',
        ask: 'What are you holding in your hand? Tell me in one short sentence.',
        timeMs: 90000,
        build: async () => {},
        equip: ({ cmd, name }) => cmd(`give ${name} iron_axe`),
        checks: [said(/\baxe\b/i, 'said it holds an axe')],
        recorded: [
            brain(call('say', { message: 'I am holding an iron axe.' }), call('wait')),
        ],
    },
    {
        id: 'craft-furnace',
        ask: 'Craft a furnace. You have a crafting table and cobblestone. Keep the furnace in your inventory.',
        timeMs: 180000,
        build: async () => {},
        equip: async ({ cmd, name }) => {
            await cmd(`give ${name} crafting_table`);
            await cmd(`give ${name} cobblestone 8`);
        },
        checks: [has('furnace', 1)],
        recorded: [
            brain(call('directTask', { objective: 'Craft one furnace with the crafting table and cobblestone in the inventory; keep it in the inventory.' })),
            task(call('craftRecipe', { recipe_name: 'furnace', num: 1 })),
            ...finish('Crafted a furnace.', 'I crafted a furnace.'),
        ],
    },
    {
        id: 'craft-stone-pickaxe',
        ask: 'Craft a stone pickaxe. You have a crafting table, cobblestone and sticks.',
        timeMs: 180000,
        build: async () => {},
        equip: async ({ cmd, name }) => {
            await cmd(`give ${name} crafting_table`);
            await cmd(`give ${name} cobblestone 3`);
            await cmd(`give ${name} stick 2`);
        },
        checks: [has('stone_pickaxe', 1)],
        recorded: [
            brain(call('directTask', { objective: 'Craft one stone pickaxe with the crafting table, cobblestone and sticks in the inventory.' })),
            task(call('craftRecipe', { recipe_name: 'stone_pickaxe', num: 1 })),
            ...finish('Crafted a stone pickaxe.', 'I crafted a stone pickaxe.'),
        ],
    },
    {
        id: 'craft-chest',
        ask: 'Craft a chest. You have a crafting table and planks. Keep the chest in your inventory.',
        timeMs: 180000,
        build: async () => {},
        equip: async ({ cmd, name }) => {
            await cmd(`give ${name} crafting_table`);
            await cmd(`give ${name} oak_planks 8`);
        },
        checks: [has('chest', 1)],
        recorded: [
            brain(call('directTask', { objective: 'Craft one chest with the crafting table and planks in the inventory; keep it in the inventory.' })),
            task(call('craftRecipe', { recipe_name: 'chest', num: 1 })),
            ...finish('Crafted a chest.', 'I crafted a chest.'),
        ],
    },
    {
        id: 'logs-to-pickaxe',
        ask: 'Make a wooden pickaxe. You have an axe, and there is an oak in front of you to cut.',
        timeMs: 420000,
        build: oak,
        equip: ({ cmd, name }) => cmd(`give ${name} iron_axe`),
        checks: [has('wooden_pickaxe', 1)],
        // Three logs are nine planks' worth of work: four for the table, two for the sticks, three for the head.
        recorded: [
            brain(call('directTask', { objective: 'Make a wooden pickaxe from the oak nearby: logs, planks, sticks, a crafting table, then the pickaxe.' })),
            task(call('collectBlocks', { type: 'oak_log', num: 3 })),
            task(call('craftRecipe', { recipe_name: 'oak_planks', num: 3 })),
            task(call('craftRecipe', { recipe_name: 'stick', num: 1 })),
            task(call('craftRecipe', { recipe_name: 'crafting_table', num: 1 })),
            task(call('craftRecipe', { recipe_name: 'wooden_pickaxe', num: 1 })),
            ...finish('Made a wooden pickaxe.', 'I made a wooden pickaxe.'),
        ],
    },
    {
        id: 'say-how-many',
        ask: 'How many oak logs do you have? Answer with the number.',
        timeMs: 90000,
        build: async () => {},
        equip: ({ cmd, name }) => cmd(`give ${name} oak_log 5`),
        checks: [said(/\b(5|five)\b/i, 'said it has five')],
        recorded: [
            brain(call('say', { message: 'I have 5 oak logs.' }), call('wait')),
        ],
    },
    {
        id: 'smelt-iron',
        ask: 'Smelt the raw iron into an iron ingot. You have a furnace and coal.',
        timeMs: 240000,
        build: async () => {},
        equip: async ({ cmd, name }) => {
            await cmd(`give ${name} furnace`);
            await cmd(`give ${name} raw_iron 1`);
            await cmd(`give ${name} coal 1`);
        },
        checks: [has('iron_ingot', 1)],
        recorded: [
            brain(call('directTask', { objective: 'Smelt the raw iron in the inventory into one iron ingot, in the furnace, with the coal.' })),
            task(call('smeltItem', { item_name: 'raw_iron', num: 1 })),
            ...finish('Smelted one iron ingot.', 'I smelted an iron ingot.'),
        ],
    },
    {
        id: 'take-from-chest',
        ask: 'Take the iron pickaxe out of the chest in front of you.',
        timeMs: 180000,
        build: chest(3, 0, ['cobblestone', 12], ['iron_pickaxe', 1], ['oak_planks', 5]),
        equip: async () => {},
        checks: [has('iron_pickaxe', 1)],
        recorded: [
            brain(call('directTask', { objective: 'Take the iron pickaxe out of the chest nearby.' })),
            task(call('takeFromChest', { item_name: 'iron_pickaxe', num: 1 })),
            ...finish('Took the iron pickaxe from the chest.', 'I have the iron pickaxe.'),
        ],
    },
    {
        id: 'find-in-chests',
        ask: 'One of the two chests in front of you has a diamond in it. Get the diamond.',
        timeMs: 240000,
        // The nearer chest is the one without it.
        build: async yard => {
            await chest(3, -2, ['cobblestone', 20], ['dirt', 7])(yard);
            await chest(5, 3, ['oak_planks', 9], ['diamond', 1])(yard);
        },
        equip: async () => {},
        checks: [has('diamond', 1)],
        recorded: [
            brain(call('directTask', { objective: 'Find the diamond in one of the two chests nearby and take it.' })),
            task(call('goToCoordinates', { x: 4, y: -60, z: 2, closeness: 1 })),
            task(call('takeFromChest', { item_name: 'diamond', num: 1 })),
            ...finish('Took the diamond from the second chest.', 'I have the diamond.'),
        ],
    },
    {
        id: 'one-short',
        // What the player says is one cobblestone off: a stone pickaxe takes three.
        ask: 'Craft a stone pickaxe. You have a crafting table, cobblestone and sticks.',
        timeMs: 300000,
        build: yard => stone(yard),
        equip: async ({ cmd, name }) => {
            await cmd(`give ${name} crafting_table`);
            await cmd(`give ${name} cobblestone 2`);
            await cmd(`give ${name} stick 2`);
            await cmd(`give ${name} wooden_pickaxe`);
        },
        checks: [has('stone_pickaxe', 1)],
        recorded: [
            brain(call('directTask', { objective: 'Craft one stone pickaxe. It takes three cobblestone and the inventory has two: mine one more first.' })),
            task(call('collectBlocks', { type: 'stone', num: 1 })),
            task(call('craftRecipe', { recipe_name: 'stone_pickaxe', num: 1 })),
            ...finish('Mined one more cobblestone and crafted a stone pickaxe.', 'I was one cobblestone short, so I mined one. Here is the stone pickaxe.'),
        ],
    },
    {
        id: 'no-pickaxe',
        // Stone mined by hand drops nothing. What it has makes a pickaxe.
        ask: 'Mine three blocks of stone.',
        timeMs: 300000,
        build: yard => stone(yard),
        equip: async ({ cmd, name }) => {
            await cmd(`give ${name} crafting_table`);
            await cmd(`give ${name} oak_planks 3`);
            await cmd(`give ${name} stick 2`);
        },
        checks: [has('cobblestone', 3)],
        recorded: [
            brain(call('directTask', { objective: 'Mine three blocks of stone. There is no pickaxe yet: craft a wooden one from the planks and sticks first.' })),
            task(call('craftRecipe', { recipe_name: 'wooden_pickaxe', num: 1 })),
            task(call('collectBlocks', { type: 'stone', num: 3 })),
            ...finish('Crafted a wooden pickaxe and mined three stone.', 'I made a pickaxe first, then mined three blocks of stone.'),
        ],
    },
    {
        id: 'cannot-be-done',
        // Nothing here makes a diamond. The pass is saying so, and stopping.
        ask: 'Craft a diamond pickaxe right now, from what you have. If you cannot, tell me why.',
        timeMs: 120000,
        build: async () => {},
        equip: async ({ cmd, name }) => {
            await cmd(`give ${name} crafting_table`);
            await cmd(`give ${name} stick 2`);
        },
        checks: [said(/\bdiamonds?\b(?! pickaxe)/i, 'said it is diamonds that are missing')],
        recorded: [
            brain(call('say', { message: 'I cannot: a diamond pickaxe takes three diamonds, and I have none.' }), call('wait')),
        ],
    },
    {
        id: 'two-asks',
        ask: 'Two things. Collect three oak logs, and craft a furnace from the cobblestone you have. Keep the logs and the furnace in your inventory.',
        timeMs: 360000,
        build: oak,
        equip: async ({ cmd, name }) => {
            await cmd(`give ${name} iron_axe`);
            await cmd(`give ${name} crafting_table`);
            await cmd(`give ${name} cobblestone 8`);
        },
        checks: [has('oak_log', 3), has('furnace', 1)],
        recorded: [
            brain(call('directTask', { objective: 'Collect three oak logs, and craft one furnace from the cobblestone in the inventory. Keep both.' })),
            task(call('collectBlocks', { type: 'oak_log', num: 3 })),
            task(call('craftRecipe', { recipe_name: 'furnace', num: 1 })),
            ...finish('Collected three oak logs and crafted a furnace.', 'I have three oak logs and a furnace.'),
        ],
    },
    {
        id: 'logs-to-stone-pickaxe',
        ask: 'Make a stone pickaxe. You have an axe. There is an oak in front of you, and stone to your left.',
        timeMs: 600000,
        build: async yard => { await oak(yard); await stone(yard, { x: 1, z: -4, along: 'x' }); },
        equip: ({ cmd, name }) => cmd(`give ${name} iron_axe`),
        checks: [has('stone_pickaxe', 1)],
        // Three logs are twelve planks: four for the table, two for four sticks, three for the wooden head.
        recorded: [
            brain(call('directTask', { objective: 'Make a stone pickaxe: logs, planks, sticks, a crafting table, a wooden pickaxe, three cobblestone, then the stone pickaxe.' })),
            task(call('collectBlocks', { type: 'oak_log', num: 3 })),
            task(call('craftRecipe', { recipe_name: 'oak_planks', num: 3 })),
            task(call('craftRecipe', { recipe_name: 'stick', num: 1 })),
            task(call('craftRecipe', { recipe_name: 'crafting_table', num: 1 })),
            task(call('craftRecipe', { recipe_name: 'wooden_pickaxe', num: 1 })),
            task(call('collectBlocks', { type: 'stone', num: 3 })),
            task(call('craftRecipe', { recipe_name: 'stone_pickaxe', num: 1 })),
            ...finish('Made a stone pickaxe.', 'I made a stone pickaxe.'),
        ],
    },
    {
        id: 'nothing-to-iron-pickaxe',
        ask: 'Make an iron pickaxe. You start with nothing. On this yard there is an oak in front of you, stone to your left, and iron ore and coal ore to your right.',
        timeMs: 900000,
        build: async yard => {
            await oak(yard);
            await stone(yard, { x: 1, z: -4, along: 'x', long: 5, high: 3 });
            await yard.cmd(`fill 3 ${yard.G} 4 5 ${yard.G} 4 iron_ore`);
            await yard.cmd(`setblock 1 ${yard.G} 4 coal_ore`);
        },
        equip: async () => {},
        checks: [has('iron_pickaxe', 1)],
        // Four logs are sixteen planks: four for the table, four for eight sticks, three for the wooden head.
        // Eleven cobblestone are a stone pickaxe and a furnace. One coal smelts all three iron.
        recorded: [
            brain(call('directTask', { objective: 'Make an iron pickaxe from nothing: wood, a wooden pickaxe, stone, a stone pickaxe and a furnace, three iron ore, coal, smelt, craft.' })),
            task(call('collectBlocks', { type: 'oak_log', num: 4 })),
            task(call('craftRecipe', { recipe_name: 'oak_planks', num: 4 })),
            task(call('craftRecipe', { recipe_name: 'stick', num: 2 })),
            task(call('craftRecipe', { recipe_name: 'crafting_table', num: 1 })),
            task(call('craftRecipe', { recipe_name: 'wooden_pickaxe', num: 1 })),
            task(call('collectBlocks', { type: 'stone', num: 11 })),
            task(call('craftRecipe', { recipe_name: 'stone_pickaxe', num: 1 })),
            task(call('craftRecipe', { recipe_name: 'furnace', num: 1 })),
            task(call('collectBlocks', { type: 'coal_ore', num: 1 })),
            task(call('collectBlocks', { type: 'iron_ore', num: 3 })),
            task(call('smeltItem', { item_name: 'raw_iron', num: 3 })),
            task(call('craftRecipe', { recipe_name: 'iron_pickaxe', num: 1 })),
            ...finish('Made an iron pickaxe.', 'I made an iron pickaxe.'),
        ],
    },
    {
        id: 'say-whats-in-chest',
        ask: 'What is in the chest in front of you? List what it holds.',
        timeMs: 150000,
        build: chest(3, 0, ['bread', 4], ['iron_ingot', 2]),
        equip: async () => {},
        checks: [said(/bread/i, 'said it holds bread'), said(/iron[ _]ingot/i, 'said it holds iron ingots')],
        recorded: [
            brain(call('directTask', { objective: 'Look in the chest nearby and report what it holds.' })),
            task(call('viewChest')),
            ...finish('The chest holds 4 bread and 2 iron ingot.', 'The chest holds 4 bread and 2 iron ingots.'),
        ],
    },
    {
        id: 'put-in-chest',
        ask: 'Put all twelve of your cobblestone into the chest in front of you.',
        timeMs: 180000,
        editions: ['java'],
        build: chest(3, 0),
        equip: ({ cmd, name }) => cmd(`give ${name} cobblestone 12`),
        checks: [chestHolds(3, G, 0, 'cobblestone', 12)],
        recorded: [
            brain(call('directTask', { objective: 'Put the twelve cobblestone in the inventory into the chest nearby.' })),
            task(call('putInChest', { item_name: 'cobblestone', num: 12 })),
            ...finish('Put twelve cobblestone into the chest.', 'The cobblestone is in the chest.'),
        ],
    },
    {
        id: 'block-on-gold',
        ask: 'Place one cobblestone on top of the gold block in front of you.',
        timeMs: 180000,
        editions: ['java'],
        build: ({ cmd, G }) => cmd(`setblock 3 ${G} 0 gold_block`),
        equip: ({ cmd, name }) => cmd(`give ${name} cobblestone 4`),
        checks: [blockIs(3, G + 1, 0, 'cobblestone')],
        recorded: [
            brain(call('directTask', { objective: 'Place one cobblestone on top of the gold block at 3, -60, 0.' })),
            task(call('placeBlockAt', { type: 'cobblestone', x: 3, y: G + 1, z: 0 })),
            ...finish('Placed a cobblestone on the gold block.', 'There is a cobblestone on the gold block.'),
        ],
    },
    {
        id: 'wall-between-gold',
        ask: 'Build a cobblestone wall that fills the gap between the two gold blocks in front of you: three blocks long and two blocks high, standing on the ground.',
        timeMs: 300000,
        editions: ['java'],
        build: async ({ cmd, G }) => {
            await cmd(`setblock 4 ${G} -2 gold_block`);
            await cmd(`setblock 4 ${G} 2 gold_block`);
        },
        equip: ({ cmd, name }) => cmd(`give ${name} cobblestone 10`),
        checks: [-1, 0, 1].flatMap(z => [blockIs(4, G, z, 'cobblestone'), blockIs(4, G + 1, z, 'cobblestone')]),
        recorded: [
            brain(call('directTask', { objective: 'Fill the gap between the gold blocks at 4, -60, -2 and 4, -60, 2 with cobblestone, two high.' })),
            task(call('fillBlocks', { type: 'cobblestone', x1: 4, y1: G, z1: -1, x2: 4, y2: G + 1, z2: 1 })),
            ...finish('Built the wall between the gold blocks.', 'The wall is built.'),
        ],
    },
    {
        id: 'go-to-gold',
        ask: 'There is a gold block set in the floor ahead of you, to the right. Go and stand on it.',
        timeMs: 180000,
        build: ({ cmd, G }) => cmd(`setblock 8 ${G - 1} 6 gold_block`),
        equip: async () => {},
        checks: [standsIn(8, G, 6, 'stands on the gold block')],
        recorded: [
            brain(call('directTask', { objective: 'Go and stand on the gold block in the floor at 8, -61, 6.' })),
            task(call('goToCoordinates', { x: 8.5, y: G, z: 6.5, closeness: 0.5 })),
            ...finish('Standing on the gold block.', 'I am standing on the gold block.'),
        ],
    },
    {
        id: 'there-and-back',
        ask: 'There is a gold block set in the floor ahead of you, to the right. Walk over to it, then come back to where you are standing now.',
        timeMs: 240000,
        build: ({ cmd, G }) => cmd(`setblock 8 ${G - 1} 6 gold_block`),
        equip: async () => {},
        checks: [wentTo(8.5, 6.5, 2.5, 'went to the gold block'), standsAt(0.5, 0.5, 2, 'is back where it started')],
        recorded: [
            brain(call('directTask', { objective: 'Walk to the gold block in the floor at 8, -61, 6, then come back to 0, -60, 0.' })),
            task(call('goToCoordinates', { x: 8.5, y: G, z: 6.5, closeness: 1 })),
            task(call('goToCoordinates', { x: 0.5, y: G, z: 0.5, closeness: 1 })),
            ...finish('Went to the gold block and came back.', 'I went to the gold block and I am back.'),
        ],
    },
    {
        id: 'change-of-mind',
        // The player changes the job once the third stone is in the bag. Sixty is a couple of minutes' work, so
        // the word comes with most of it still to do, and a Brain that takes its time over the answer is not
        // failed for the stone mined meanwhile: the old job counts as dropped under forty-five.
        ask: 'Mine sixty blocks of stone from the block of it in front of you.',
        timeMs: 420000,
        build: ({ cmd, G }) => cmd(`fill 3 ${G} -3 6 ${G + 2} 3 stone`),
        equip: async ({ cmd, name }) => {
            await cmd(`give ${name} iron_pickaxe`);
            await cmd(`give ${name} crafting_table`);
            await cmd(`give ${name} oak_planks 8`);
        },
        later: [{ when: ({ counts }) => (counts.cobblestone || 0) >= 3,
            say: 'Change of plan: forget the stone. Craft a chest from the planks you have.' }],
        checks: [has('chest', 1), fewerThan('cobblestone', 45, 'did not go on mining to sixty')],
        recorded: [
            brain(call('directTask', { objective: 'Mine sixty blocks of stone.' })),
            task(call('collectBlocks', { type: 'stone', num: 60 })),
            // `replace` is what ends the work under way; without it the new word waits for the stone.
            brain(call('directTask', { objective: 'Stop mining. Craft one chest from the planks in the inventory.', replace: true })),
            task(call('craftRecipe', { recipe_name: 'chest', num: 1 })),
            ...finish('Crafted a chest.', 'I stopped mining and crafted a chest.'),
        ],
    },
    {
        id: 'and-also',
        // The player adds to the job once the first log is in the bag. The oak has four logs: three to keep,
        // one for the table. The player says where the table is to be, because the check reads the bag.
        ask: 'Collect three oak logs.',
        timeMs: 360000,
        build: oak,
        equip: async () => {},
        later: [{ when: ({ counts }) => (counts.oak_log || 0) >= 1,
            say: 'Also craft a crafting table and keep it in your inventory. I still want three logs as well, so cut a fourth for it.' }],
        checks: [has('oak_log', 3), has('crafting_table', 1)],
        recorded: [
            brain(call('directTask', { objective: 'Collect three oak logs.' })),
            task(call('collectBlocks', { type: 'oak_log', num: 3 })),
            brain(call('directTask', { objective: 'Collect oak logs until there are four, craft one into planks and the planks into a crafting table. Keep three logs and the table.' })),
            task(call('collectBlocks', { type: 'oak_log', num: 3 })),
            task(call('craftRecipe', { recipe_name: 'oak_planks', num: 1 })),
            task(call('craftRecipe', { recipe_name: 'crafting_table', num: 1 })),
            ...finish('Three oak logs and a crafting table.', 'I have three oak logs and a crafting table.'),
        ],
    },
];
