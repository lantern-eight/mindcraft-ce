// SPDX-License-Identifier: CC0-1.0
// The tools a job is offered by name with `short_tool_list` on. The rest are found with findTools (short_list.js).
//
// How they were chosen: what models really called was counted over about 950 recorded runs (training-traces.md), nearly
// all of them scenarios and a few long ones of free play. A tool is here when it was called in ten different scenarios
// or more, or often in free play. The exceptions:
// - Here though they were called little, because the moment they are for can't wait for a search: eating, fighting,
//   sleeping, coming to a player, following and giving things, getting up to the surface, stopping, and ending a goal.
// - Left out though they were called often: `searchSkills`, which describes functions only generated code can use,
//   and `help`, which prints every tool there is.
// - Of tools that do nearly the same, one: `goToCoordinates` for `goToXYZ` and `goToXZ`, `exploreFor` for `explore`,
//   `smeltItem` for the furnace tools, `viewChest` for `viewChestAt`.
export const CORE_TOOLS = new Set([
    // Knowing: itself, what is round it, what it remembers, what it can make.
    'stats', 'inventory', 'nearbyBlocks', 'blockAt', 'scanBlocks', 'entities', 'lookAround', 'recall', 'chests',
    'craftable', 'getCraftingPlan', 'searchWiki',
    // Going.
    'goToCoordinates', 'goToPlayer', 'followPlayer', 'goToSurface', 'searchForBlock', 'exploreFor', 'goToBed', 'stay',
    // Working.
    'collectBlocks', 'breakBlockAt', 'placeHere', 'placeBlockAt', 'craftRecipe', 'smeltItem', 'equip', 'consume',
    'viewChest', 'takeFromChest', 'putInChest', 'givePlayer', 'attack',
    // Its own work.
    'stop', 'endGoal',
    // There only when a setting of their own adds them (docs/native-vision.md, docs/block-state-tools.md), so whoever
    // has them wants them used.
    'observePosition', 'observeFrom', 'observePlayer', 'inspectBlock', 'inspectBlocks', 'inspectBuilding', 'walkToCoordinates',
]);
