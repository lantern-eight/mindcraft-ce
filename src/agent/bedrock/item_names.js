// SPDX-License-Identifier: CC0-1.0
// The names in Bedrock's item data that no item in a bag or a chest ever has.
//
// Bedrock's list of items also holds names for its own use. `wool` and `planks` stand for a whole family in old worlds and
// commands, where the wool in a bag is `white_wool`. `water`, `carrots` or `wall_sign` is how a block is called where it
// stands, and its item is another. The data marks neither: `wool` looks there just as `bed` does, and beds are called that.
// So they are listed here.
// tests/edition/item_names.test.js holds the list against the data of each version.

/** One name for a family, from before each of its items had its own. */
const FAMILIES = ['banner_pattern', 'boat', 'carpet', 'chemistry_table', 'chest_boat', 'colored_torch_bp', 'colored_torch_rg', 'concrete', 'concrete_powder',
    'coral', 'coral_block', 'coral_fan', 'coral_fan_dead', 'double_plant', 'double_stone_block_slab', 'double_stone_block_slab2', 'double_stone_block_slab3',
    'double_stone_block_slab4', 'dye', 'fence', 'hard_stained_glass', 'hard_stained_glass_pane', 'leaves', 'leaves2', 'light_block', 'log', 'log2', 'monster_egg',
    'planks', 'red_flower', 'sapling', 'shulker_box', 'skull', 'spawn_egg', 'stained_glass', 'stained_glass_pane', 'stained_hardened_clay', 'stone_block_slab',
    'stone_block_slab2', 'stone_block_slab3', 'stone_block_slab4', 'stonebrick', 'tallgrass', 'wood', 'wooden_slab', 'wool'];

/** A block where it stands, whose item has another name or which has none. */
const BLOCKS = ['air', 'bamboo_sapling', 'bubble_column', 'carrots', 'cave_vines', 'cave_vines_body_with_berries', 'cave_vines_head_with_berries',
    'client_request_placeholder_block', 'cocoa', 'daylight_detector_inverted', 'end_gateway', 'end_portal', 'fire', 'flowing_lava', 'flowing_water', 'frosted_ice',
    'glowingobsidian', 'info_update', 'info_update2', 'invisible_bedrock', 'lava', 'lit_blast_furnace', 'lit_deepslate_redstone_ore', 'lit_furnace', 'lit_redstone_lamp',
    'lit_redstone_ore', 'lit_smoker', 'melon_stem', 'moving_block', 'netherreactor', 'piston_arm_collision', 'pitcher_crop', 'portal', 'potatoes', 'powder_snow',
    'powered_comparator', 'powered_repeater', 'pumpkin_stem', 'redstone_wire', 'reserved6', 'soul_fire', 'standing_banner', 'standing_sign', 'sticky_piston_arm_collision',
    'stonecutter', 'sweet_berry_bush', 'torchflower_crop', 'trip_wire', 'unknown', 'unlit_redstone_torch', 'unpowered_comparator', 'unpowered_repeater', 'wall_banner',
    'wall_sign', 'water'];
const BLOCKS_BY_KIND = /^item\.|^deprecated_|_(?:wall_sign|standing_sign|wall_fan|candle_cake)$|^candle_cake$|_double_slab$|double_cut_copper_slab$/;

export const NOBODY_HOLDS = new Set([...FAMILIES, ...BLOCKS]);

/** Whether a name of Bedrock's item data is one an item in a bag can have. */
export const isHeldName = name => !NOBODY_HOLDS.has(name) && !BLOCKS_BY_KIND.test(name);
