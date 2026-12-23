// A survival placeBlockAt with a bucket empties it on the block below the target. The tool must then
// check the world like any other placement, not report the emptied bucket as a failed placement.
import test from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import registryFactory from 'prismarine-registry';
import settings from '../src/agent/settings.js';
import { loadGameData as loadJavaData } from './helpers/game_data.js';
import { GAME_VERSION as VERSION } from './helpers/game_version.js';

// skills.js reads block names from Java's game data, whatever settings.js says; the tool is offered with building_tools.
async function loadGameData() {
    await loadJavaData();
    settings.building_tools = true;
}

// A survival bot three blocks from (1, 64, 2), which is air over stone, holding `item`. Emptying the bucket
// fills the target with `fills`; `blocked` puts a block in the bot's line of sight.
function bucketWorld(item, fills, { blocked = false } = {}) {
    const target = new Vec3(1, 64, 2);
    let current = { name: 'air', getProperties: () => ({}) };
    const bucket = { name: item, count: 1 };
    const used = [];
    const bot = {
        username: 'Andy', output: '', interrupt_code: false, version: VERSION, registry: registryFactory(VERSION),
        entity: { position: new Vec3(1.5, 64, 5.5), height: 1.62 },
        modes: { isOn: () => false, pause: () => {}, unpause: () => {} },
        game: { gameMode: 'survival' },
        inventory: { findInventoryItem: name => (name === item ? bucket : null), slots: [bucket] },
        blockAt: pos => {
            if (pos.equals(target)) return { ...current, position: target };
            if (pos.y < 64) return { name: 'stone', position: pos, getProperties: () => ({}) };
            return { name: 'air', position: pos, getProperties: () => ({}) };
        },
        blockAtCursor: () => (blocked ? { name: 'glass', position: new Vec3(1, 64, 4) } : null),
        pathfinder: {
            getPathFromTo: function* () { yield { result: { status: 'success', path: [] } }; },
            setMovements() {}, setGoal() {}, stop() {},
            goto: async () => { bot.entity.position = new Vec3(1.5, 64, 3.5); },
        },
        lookAt: async () => {},
        equip: async held => { used.push(held.name); },
        activateItem: async () => { current = { name: fills, getProperties: () => ({ level: 0 }) }; },
    };
    return { agent: { bot, actions: { runAction: async (_label, fn) => await fn() } }, used };
}

for (const [item, fills] of [['water_bucket', 'water'], ['lava_bucket', 'lava']]) {
    test(`a survival ${item} placement is verified by the ${fills} it leaves`, async () => {
        await loadGameData();
        const { executeTool } = await import('../src/agent/commands/tool_registry.js');
        const { agent, used } = bucketWorld(item, fills);
        const result = await executeTool(agent, 'placeBlockAt', { type: item, x: 1, y: 64, z: 2 });
        assert.equal(result.status, 'ok', `${result.text} ${agent.bot.output}`);
        assert.match(result.text, new RegExp(`"name":"${fills}"`));
        assert.deepEqual(used, [item]);
    });
}

test('a bucket the bot could not empty is still a failed placement', async () => {
    await loadGameData();
    const { executeTool } = await import('../src/agent/commands/tool_registry.js');
    const { agent, used } = bucketWorld('water_bucket', 'water', { blocked: true });
    const result = await executeTool(agent, 'placeBlockAt', { type: 'water_bucket', x: 1, y: 64, z: 2 });
    assert.equal(result.status, 'failed');
    assert.equal(result.code, 'placement_failed');
    assert.match(result.text, /in the way/);
    assert.deepEqual(used, []);
});
