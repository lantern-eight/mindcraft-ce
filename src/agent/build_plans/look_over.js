// SPDX-License-Identifier: CC0-1.0
// A walk round the building before the bot calls it finished.
//
// The bot counts a block as standing once it has seen it. What it saw an hour ago may have been blown up since, so
// before it says "finished" it goes to two corners, looks at what it only remembers, and so sees a hole in any outside
// wall. What is hidden from both, inside a closed room, stays as it is remembered.
import Vec3 from 'vec3';
import pf from 'mineflayer-pathfinder';
import * as skills from '../library/skills.js';
import { assertActionOwner } from '../action_context.js';

const LOOKS = 12;           // from one corner
const FROM = 3;             // blocks out from the corner
const TAKEN_IN = 0.94;      // cosine of the angle round a look (20 degrees) in which anything in view has been seen

const middle = ({ x, y, z }) => new Vec3(x + 0.5, y + 0.5, z + 0.5);
const eyes = bot => bot.entity.position.offset(0, bot.entity.eyeHeight ?? 1.62, 0);

/**
 * Looks at the spots of a plan that the bot hasn't seen since `since`.
 * @param {object} bot
 * @param {object[]} cells
 * @param {number} since - ms, as Date.now() gives it
 * @param {(bot: object, cell: object) => object|null} seenAt
 */
export async function lookOver(bot, cells, since, seenAt) {
    const stale = some => some.filter(cell => { const block = seenAt(bot, cell); return block?.rememberedAt !== undefined && block.rememberedAt < since; });
    let left = stale(cells);
    if (!left.length) return;
    const ends = axis => [Math.min(...cells.map(cell => cell[axis])), Math.max(...cells.map(cell => cell[axis]))];
    const [x1, x2] = ends('x'), [z1, z2] = ends('z'), [y] = ends('y'), here = bot.entity.position;
    const corners = [[x1 - FROM, z1 - FROM], [x2 + FROM, z2 + FROM]].sort((a, b) => Math.hypot(a[0] - here.x, a[1] - here.z) - Math.hypot(b[0] - here.x, b[1] - here.z));
    const said = bot.output ?? '';
    for (const [x, z] of corners) {
        if (!left.length || bot.interrupt_code) break;
        try {
            await skills.goToGoal(bot, new pf.goals.GoalNear(x, y, z, 2));
        } catch (error) {
            assertActionOwner(bot);
            if (bot.interrupt_code) throw error; // no way to the corner: it looks from where it got to
        }
        let unlooked = left;
        for (let look = 0; look < LOOKS && unlooked.length && !bot.interrupt_code; look++) {
            const eye = eyes(bot), aim = middle(unlooked[0]);
            await bot.lookAt(aim);
            assertActionOwner(bot);
            const way = aim.minus(eye).normalize();
            const takenIn = new Set(unlooked.filter((cell, i) => i === 0 || middle(cell).minus(eye).normalize().dot(way) > TAKEN_IN));
            const hidden = new Set(stale([...takenIn]));
            left = left.filter(cell => !takenIn.has(cell) || hidden.has(cell));
            unlooked = unlooked.filter(cell => !takenIn.has(cell));
        }
    }
    bot.output = said;
}
