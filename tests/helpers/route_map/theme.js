// SPDX-License-Identifier: CC0-1.0
// The colours of the route maps, in one place. The maps are dark, like a night view, so that the land can be
// drawn muted and the trips over it stand out.
//
// The trip colours are three hues that stay apart for colour-blind readers even when every pair of them is
// side by side (as on a map, where any track can cross any other); a fourth would not, so a map with more
// than three sets of trips is drawn as one panel per set instead. Events (stalls, falls, deaths...) are told
// apart by their shape first and their colour second, and each is named in the key.

export const SURFACE = '#191919';
export const PANEL = '#222222';
export const GRID = '#383838';
export const TEXT = '#efefef';
export const TEXT_DIM = '#9c9c9c';

/** The trip colours, in the order sets of trips take them. */
export const SERIES = ['#e76624', '#9887ef', '#00a888'];
export const MAX_SERIES = SERIES.length;

/** Event colours: the status colours, never used for a set of trips. */
export const STATUS = { warning: '#fbb315', serious: '#f18a59', critical: '#dc3c3d', good: '#0aac23' };

/** One hue from dark to light, for how much time was spent (near nothing fades into the dark land). */
export const SEQUENTIAL = ['#0e3d7e', '#0f4a96', '#1757ac', '#1b64be', '#2370cd', '#257de0', '#338ced', '#519ced', '#6aabf1', '#84b9f3', '#9dc8f7', '#b6d5f8', '#cce3fd'];

/** Blue for less, red for more, grey for no change (drawn as nothing over the land). */
export const DIVERGING = { less: ['#cce3fd', '#84b9f3', '#338ced', '#1b64be', '#0e3d7e'], more: ['#fcd5d5', '#f59c9c', '#eb6263', '#dc3c3d', '#a51f20'] };

/** A hex colour as [r, g, b]. */
export function rgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
}

/** A value from 0 to 1 along a list of colours, as [r, g, b]. */
export function along(colours, value) {
    const v = Math.max(0, Math.min(1, value)) * (colours.length - 1);
    const i = Math.min(colours.length - 2, Math.floor(v)), f = v - i;
    const a = rgb(colours[i]), b = rgb(colours[i + 1]);
    return a.map((c, k) => Math.round(c + (b[k] - c) * f));
}

// Block colours for the replay's snapshots of the blocks round the bot: roughly each block's own colour, so a
// reader knows stone from dirt from water at a glance. Plants and other blocks the bot walks through are left
// out of the pictures (`null`): what matters is what it was up against.
const BLOCKS = [
    [/^(short_grass|tall_grass|grass|fern|large_fern|dead_bush|.*_flower|dandelion|poppy|.*tulip|azure_bluet|oxeye_daisy|cornflower|allium|blue_orchid|lily_of_the_valley|.*_sapling|seagrass|tall_seagrass|kelp|kelp_plant|vine|.*_vines(_plant)?|sugar_cane|sweet_berry_bush|snow|torch|.*_carpet|bush|firefly_bush|leaf_litter|.*_petals|short_dry_grass|tall_dry_grass)$/, null],
    [/water|bubble_column/, '#3f76e4'], [/lava|magma/, '#d4600f'], [/leaves/, '#3e7a2e'],
    [/grass_block|moss/, '#5d9b3a'], [/podzol|mycelium/, '#6b5a3a'],
    [/dirt|farmland|mud|path|rooted/, '#8b5a2b'], [/deepslate|tuff|basalt|blackstone/, '#4f4f57'],
    [/sand/, '#dbcf8e'], [/stone|andesite|diorite|granite|cobble|ore|calcite/, '#828282'], [/gravel/, '#8a8580'],
    [/snow|powder/, '#eef3f7'], [/ice/, '#9ab8e8'], [/log|wood|stem|hyphae/, '#6b4f2a'], [/planks|bookshelf|crafting/, '#a8874e'],
    [/clay/, '#9fa4b0'], [/terracotta/, '#a0643f'], [/glass/, '#cfe8f0'], [/bedrock/, '#333333'],
];

/** A block's colour in a snapshot, or null for one left out (plants, snow layers, torches...). */
export function blockColour(name) {
    for (const [pattern, colour] of BLOCKS) if (pattern.test(name)) return colour;
    return '#a0a0a0';
}
