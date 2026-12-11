// SPDX-License-Identifier: CC0-1.0
// Loads the game data skills.js reads block and item names from (src/utils/mcdata.js), for a test that walks a
// stand-in bot through goToGoal. mcdata.js loads its data when a bot logs in: a bot pointed at a closed port
// never connects, and telling it that it logged in loads the data all the same. It plays Java Edition's test
// version, whatever the branch's defaults are, so the names are Java's.
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { GAME_VERSION } from './game_version.js';

export async function loadGameData() {
    setSettings({ ...rootSettings, host: '127.0.0.1', port: 1, minecraft_version: GAME_VERSION, minecraft_edition: 'java', auth: 'offline' });
    const mc = await import('../../src/utils/mcdata.js');
    const bot = mc.initBot('GameData');
    bot.on('error', () => {});
    bot.emit('login');
    bot.end();
    return mc;
}
