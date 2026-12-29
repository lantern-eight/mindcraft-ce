// SPDX-License-Identifier: CC0-1.0
// A block at head height right beside the bot is in view on whichever side of the bot it is, so collecting it takes no
// step: a tunnel is dug standing where the last block left the bot, west and north as well as east and south.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import pf from 'mineflayer-pathfinder';
import { pathfinderBot } from './helpers/pathfinder_bot.js';

const ways = { east: [1, 0], south: [0, 1], west: [-1, 0], north: [0, -1] };
// The end of a tunnel two high that came from the other way: stone all round but the four cells behind the bot.
const tunnel = (dx, dz) => (x, y, z) => {
    const behind = x * dx + z * dz, aside = x * dz - z * dx;
    return (y === 70 || y === 71) && aside === 0 && behind <= 0 && behind > -5 ? 'air' : y < 80 ? 'stone' : 'air';
};

for (const [way, [dx, dz]] of Object.entries(ways)) {
    test(`the block at head height at the end of a tunnel dug ${way} is dug from where the bot stands`, t => {
        const bot = pathfinderBot({ blocks: tunnel(dx, dz), position: new Vec3(0.5, 70, 0.5) });
        t.after(() => bot.end());
        const goal = new pf.goals.GoalLookAtBlock(new Vec3(dx, 71, dz), bot.world, { reach: 4 });
        assert.equal(goal.isEnd(new Vec3(0, 70, 0)), true, 'the block is in view');
        const { status, path } = bot.pathfinder.getPathTo(new pf.Movements(bot), goal, 1000);
        assert.equal(status, 'success');
        assert.deepEqual(path.map(node => `${node.x},${node.y},${node.z}`), [], 'no step');
    });
}

test('a block out of reach of the eyes, or behind another, is still not in view', t => {
    const bot = pathfinderBot({ blocks: tunnel(1, 0), position: new Vec3(0.5, 70, 0.5) });
    t.after(() => bot.end());
    const seen = (x, y, z) => new pf.goals.GoalLookAtBlock(new Vec3(x, y, z), bot.world, { reach: 4 }).isEnd(new Vec3(0, 70, 0));
    assert.equal(seen(2, 71, 0), false, 'behind the end of the tunnel');
    assert.equal(seen(-5, 71, 0), false, 'the far end, five blocks off');
});
