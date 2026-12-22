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
//   checks    what must be true at the end. Each is given { counts, heard }: the agent's bag as item counts, and
//             what it has said in chat, and answers { name, passed, detail }
//   recorded  what each role's model answers, in turn, when no model is asked: the run that shows the scenario
//             can be passed, and that the gym works
//
// The agent plays as it is set up to, so what a scenario has it break is what the good-neighbor rules let a bot
// break without asking anyone: a tree with its leaves, and the natural ground.
// Its automatic behaviours are on too, so nothing here is checked by counting torches: a bot holding torches
// places one where it stands.

const call = (name, args = {}) => ({ id: `call-${Math.random().toString(16).slice(2)}`, name, arguments: args });
const brain = (...calls) => ({ role: 'brain', calls });
const task = (...calls) => ({ role: 'task', calls });
// How a recorded run ends: the Task hands back, and the Brain tells the player and waits.
const finish = (summary, message) => [task(call('taskDone', { summary })), brain(call('say', { message }), call('wait'))];

/** A check that the bag holds at least `count` of `item`. */
const has = (item, count) => ({ counts }) => ({
    name: `has ${count} ${item}`, passed: (counts[item] || 0) >= count, detail: `${counts[item] || 0} in the bag`,
});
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
];
