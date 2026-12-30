// SPDX-License-Identifier: CC0-1.0
// Building from one spot is progress, so that the `unstuck` mode leaves it alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import { climbedOn } from '../../src/agent/build_plans/climb.js';
import { loadGameData } from '../helpers/game_data.js';
import { tempDir } from '../helpers/temp_dir.js';
import { wholeModuleAgent } from '../helpers/whole_module_agent.js';

await loadGameData();
process.chdir(tempDir('build-progress-'));

test('each block placed while it builds is progress', () => {
    const agent = wholeModuleAgent({ config: {} }), { bot } = agent, told = [];
    agent.actions = { ...agent.actions, reportProgress: message => told.push(message) };
    const placed = () => bot.emit('blockPlaced', null, { name: 'oak_planks', position: new Vec3(1, 64, 1) });
    placed();
    assert.deepEqual(told, [], 'not building');
    const climbed = climbedOn(bot, [{ x: 0, y: 64, z: 0, name: 'oak_planks', states: {} }], { seenAt: () => null, isDone: () => false });
    placed();
    climbed.stop();
    placed();
    assert.deepEqual(told, ['Placed oak_planks']);
    agent.kernel.dispose();
});
