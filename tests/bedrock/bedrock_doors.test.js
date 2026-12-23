// SPDX-License-Identifier: CC0-1.0
// Mindcraft's useDoor finds a door by the names getHandOpenedDoors() reads from the game data, and reads
// whether the door is open from the block's properties. Bedrock Edition calls the oak door `wooden_door` and
// keeps a door's open state as `open_bit`, which is asked for too (core hook B5), here and in the helper that
// opens a door beside a bot standing stuck.
import test from 'node:test';
import assert from 'node:assert/strict';
import registryFactory from 'prismarine-registry';
import blockFactory from 'prismarine-block';
import { Vec3 } from 'vec3';
import { getHandOpenedDoors, initBot } from '../../src/utils/mcdata.js';
import { setSettings } from '../../src/agent/settings.js';
import rootSettings from '../../settings.js';
import { useDoor, startDoorInterval } from '../../src/agent/library/skills.js';
import { BEDROCK_VERSION } from '../helpers/game_version.js';

// A bot pointed at a closed port never connects; telling it that it logged in loads the edition's game data.
function loadBedrockData() {
    setSettings({ ...rootSettings, host: '127.0.0.1', port: 1, auth: 'offline', minecraft_edition: 'bedrock', minecraft_version: BEDROCK_VERSION });
    const bot = initBot('GameData');
    bot.on('error', () => {});
    bot.emit('login');
    bot.end();
}

test('every Bedrock door a hand opens is one useDoor looks for', () => {
    loadBedrockData();
    const registry = registryFactory(`bedrock_${BEDROCK_VERSION}`);
    const doors = Object.keys(registry.blocksByName).filter(name => name.endsWith('_door') && name !== 'iron_door');
    assert.ok(doors.includes('wooden_door'), 'the oak door, under its Bedrock name');
    assert.deepEqual(getHandOpenedDoors().sort(), doors.sort());
});

// A bot standing at a door: it records each click, and is already where the walk would take it.
function botAtDoor(properties) {
    const clicks = [];
    const door = { name: 'wooden_door', position: new Vec3(3, 0, 0), _properties: properties };
    const bot = {
        output: '',
        pathfinder: { setGoal() {}, isMoving: () => false },
        blockAt: () => door,
        lookAt: async () => {},
        activateBlock: async block => { clicks.push(block.name); },
        setControlState() {},
    };
    return { bot, clicks };
}

test('a Bedrock door that is already open is not shut before the bot walks through', async () => {
    const { bot, clicks } = botAtDoor({ open_bit: 1, upper_block_bit: 0, door_hinge_bit: 0 });
    assert.equal(await useDoor(bot, new Vec3(3, 0, 0)), true);
    assert.equal(clicks.length, 1, 'only the click that closes it behind the bot');
});

test('a closed door is opened, walked through and closed again, on either edition', async () => {
    const bedrock = botAtDoor({ open_bit: 0, upper_block_bit: 0, door_hinge_bit: 0 });
    await useDoor(bedrock.bot, new Vec3(3, 0, 0));
    assert.equal(bedrock.clicks.length, 2);
    const java = botAtDoor({ open: false, half: 'lower', hinge: 'left', facing: 'east', powered: false });
    await useDoor(java.bot, new Vec3(3, 0, 0));
    assert.equal(java.clicks.length, 2);
    const javaOpen = botAtDoor({ open: true, half: 'lower', hinge: 'left', facing: 'east', powered: false });
    await useDoor(javaOpen.bot, new Vec3(3, 0, 0));
    assert.equal(javaOpen.clicks.length, 1, 'Java\'s own open door, as before');
});

// The helper that opens a door beside a bot standing stuck reads the open state the same way. It runs on a
// timer, so this steps it with a clock of its own while the bot stands in a Bedrock door's cell.
function clickedWhileStuck(openBit) {
    const registry = registryFactory(`bedrock_${BEDROCK_VERSION}`);
    const Block = blockFactory(registry);
    const door = registry.blocksByName.wooden_door;
    let stateId = door.minStateId;
    while (Boolean(Block.fromStateId(stateId, 0).getProperties().open_bit) !== openBit) stateId++;
    const here = new Vec3(0, 64, 0);
    const clicks = [];
    const bot = {
        output: '', interrupt_code: false,
        entity: { position: here.clone() },
        blockAt: p => Object.assign(Block.fromStateId(p.equals(here) ? stateId : registry.blocksByName.air.defaultState, 0), { position: p.clone() }),
        activateBlock: async block => { clicks.push(block.name); },
    };
    const realSetInterval = global.setInterval, realClearInterval = global.clearInterval, realNow = Date.now;
    let tick = null, now = 1000;
    global.setInterval = callback => { tick = callback; return 1; };
    global.clearInterval = () => {};
    Date.now = () => now;
    try {
        startDoorInterval(bot);
        now += 1300;
        tick();
    } finally {
        global.setInterval = realSetInterval;
        global.clearInterval = realClearInterval;
        Date.now = realNow;
    }
    return clicks;
}

test('a bot standing stuck leaves an open Bedrock door open, and opens a shut one', () => {
    assert.deepEqual(clickedWhileStuck(true), []);
    assert.deepEqual(clickedWhileStuck(false), ['wooden_door']);
});
