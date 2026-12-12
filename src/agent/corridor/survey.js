// SPDX-License-Identifier: CC0-1.0
// The survey: what world memory holds of the ground round the bot, written into the tile map.
//
// World memory keeps every block the bot has seen, by name (memory/cells.js). For the tiles round where the bot
// stands, this reads those cells and works out, for each column, the highest ground it has seen there, and
// whether water or lava lies over it, and whether the ground on top is a way someone laid (a path, a bridge).
// That is the ground as the bot saw it, from wherever it saw it: the top
// of a hill it looked up at is the highest block of it that was in view, not the hill's real top.
//
// It reads memory only, never the game, so a survey holds nothing the bot didn't see. A tile is a column of
// memory's 16-block cubes, so a survey reads whole cubes, the few round the bot's own height.
import { tileOf, TILE, UNSEEN, WATER, LAVA } from './tiles.js';
import { groundKinds, isPaved, GROUND, WET } from '../perception/ground.js';

const REACH = 2;      // tiles round the bot's own that are surveyed: its sight reaches a tile and a half
const BELOW = 40;     // how far under the bot's feet, and over them, the cubes read reach
const OVER = 56;

/**
 * @param {object} options
 * @param {() => object|null} options.getMemory - world memory, open for this world, or null
 * @param {(name: string) => boolean} options.isSolid - whether a block of this name is a full block to stand on
 * @returns {(bot: object, map: object) => void} surveys the tiles round the bot into the map
 */
export function memorySurvey({ getMemory, isSolid }) {
    const kindOf = groundKinds(isSolid);

    /** One tile's survey from the cells memory holds, or null when the bot remembers no ground in it. */
    function surveyTile(memory, tx, tz, feet) {
        const heights = new Int16Array(TILE * TILE).fill(UNSEEN), liquids = new Int16Array(TILE * TILE).fill(UNSEEN);
        const wet = new Uint8Array(TILE * TILE), paved = new Uint8Array(TILE * TILE);
        let any = false;
        const x0 = tx * TILE, z0 = tz * TILE;
        for (let cy = Math.floor((feet - BELOW) / 16); cy <= Math.floor((feet + OVER) / 16); cy++) {
            if (!memory.hasCells(tx, cy, tz)) continue;
            memory.eachCell(tx, cy, tz, (x, y, z, name) => {
                const kind = kindOf(name);
                if (!kind) return;
                const column = (z - z0) * TILE + (x - x0);
                if (kind === GROUND) {
                    if (y + 1 > heights[column]) { heights[column] = y + 1; paved[column] = isPaved(name) ? 1 : 0; any = true; }
                }
                else if (y > liquids[column]) { liquids[column] = y; wet[column] = kind === WET ? WATER : LAVA; any = true; }
            });
        }
        if (!any) return null;
        // Water or lava over the highest ground seen is what the column is: its surface is where a walk goes.
        for (let column = 0; column < heights.length; column++) {
            if (liquids[column] >= heights[column]) { heights[column] = liquids[column]; paved[column] = 0; }
            else wet[column] = 0;
        }
        return { heights, wet, paved };
    }

    return (bot, map) => {
        const memory = getMemory();
        if (!memory?.eachCell) return;
        const position = bot.entity.position, here = tileOf(position.x, position.z);
        for (let tx = here.tx - REACH; tx <= here.tx + REACH; tx++) {
            for (let tz = here.tz - REACH; tz <= here.tz + REACH; tz++) {
                const survey = surveyTile(memory, tx, tz, position.y);
                if (survey) map.survey(tx, tz, survey);
            }
        }
    };
}
