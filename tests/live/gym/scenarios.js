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
];
