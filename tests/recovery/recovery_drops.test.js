// SPDX-License-Identifier: CC0-1.0
// How far a bot that is shut in up high may drop: by its health, and as the pathfinder plans it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import pf from 'mineflayer-pathfinder';
import { allowFall, fallsFor } from '../../src/agent/recovery/drops.js';
import { pathfinderBot } from '../helpers/pathfinder_bot.js';

test('a fall costs little first, then as much as leaves a few hearts, and a bot badly hurt takes none', () => {
    assert.deepEqual(fallsFor({ health: 20 }), { drop: 6, dropFar: 15 });
    assert.deepEqual(fallsFor({ health: 12.5 }), { drop: 6, dropFar: 8 });
    assert.deepEqual(fallsFor({ health: 9 }), { drop: 5 });
    assert.deepEqual(fallsFor({ health: 7.5 }), {});
    assert.deepEqual(fallsFor({}), {});
});

test('left on a log four blocks up, a bot has a way down only once its walk may fall that far', () => {
    for (const fall of [4, 6, 9]) {
        const top = 64 + fall;
        const bot = pathfinderBot({ blocks: (x, y, z) => (y < 64 ? 'stone' : x === 0 && z === 0 && y === top - 1 ? 'oak_log' : 'air'), position: new Vec3(0.5, top, 0.5) });
        const movements = new pf.Movements(bot);
        Object.assign(movements, { canDig: false, scafoldingBlocks: [] });
        const walker = { pathfinder: { movements } };
        const plan = () => {
            let result;
            for ({ result } of bot.pathfinder.getPathFromTo(movements, bot.entity.position, new pf.goals.GoalNear(6, 64, 0, 1), { timeout: 5000, tickTimeout: 1000 })) if (result.status !== 'partial') break;
            return result.status;
        };
        assert.equal(plan(), 'noPath', `${fall} up`);
        const tooLittle = allowFall(walker, fall - 1);
        assert.equal(plan(), 'noPath', `${fall} up, allowed one less`);
        tooLittle();
        const putBack = allowFall(walker, fall);
        assert.equal(plan(), 'success', `${fall} up, allowed ${fall}`);
        putBack();
        assert.equal(plan(), 'noPath', 'as before again');
        bot.end();
    }
});
