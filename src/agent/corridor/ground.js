// SPDX-License-Identifier: CC0-1.0
// What kind of ground a block is, for a map of the land at the scale of a long walk: ground to stand on,
// water, lava, or nothing a walk has to reckon with (air, a tree, a flower, a fence).
export const GROUND = 1, WET = 2, MOLTEN = 3;

// What grows or stands on the ground and is no ground itself: a walk goes under, round or through it.
const NOT_GROUND = /(leaves|_log|_wood|_stem|_hyphae|bamboo|cactus|vine|mushroom_block|bee_nest|beehive|pumpkin|melon|web|fence|_wall|_gate|_door|sign|banner|bed|torch|lantern)$|^(leaves\d?|log\d?|bamboo_.*|sugar_cane|reeds|scaffolding|ladder|snow|snow_layer|top_snow)$/;
const WATERS = /^(water|flowing_water|bubble_column|kelp|kelp_plant|seagrass|tall_seagrass)$/;
const LAVAS = /^(lava|flowing_lava)$/;

/**
 * Makes the test for one game's blocks.
 * @param {(name: string) => boolean} isSolid - whether a block of this name is a full block to stand on
 * @returns {(name: string) => number} GROUND, WET, MOLTEN, or 0; each name is judged once
 */
export function groundKinds(isSolid) {
    const kinds = new Map();
    return name => {
        let kind = kinds.get(name);
        if (kind === undefined) {
            kind = WATERS.test(name) ? WET : LAVAS.test(name) ? MOLTEN : name !== 'air' && isSolid(name) && !NOT_GROUND.test(name) ? GROUND : 0;
            kinds.set(name, kind);
        }
        return kind;
    };
}
