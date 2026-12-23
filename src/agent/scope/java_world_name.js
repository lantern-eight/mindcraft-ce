// SPDX-License-Identifier: CC0-1.0
// Names the world a Java bot joined, from what the server says as it joins. Memory, the chest book and the rest
// are kept per world (see scope.js) and go by this name, `bot.worldIdentity`.
//
// Up to 26.3 the login packet carries a hash of the world's seed, which is the name. Java Edition 26.4 sends no
// seed in any packet. What it does send, as every version does, is the world's spawn point, where a compass
// points: a new world picks its own by its seed, and it stays put unless somebody moves it. So there the name
// is made of the spawn point and the server's host. The port is left out, as a world opened to LAN gets a new
// one every session. A spawn at 0, 0 says little: every flat world has it, and many others, wherever that spot will
// do. Two such worlds must not share a memory, so for those the port is in, as with a server that hides its seed.
import { createHash } from 'node:crypto';

/** A name for a world whose server shares no seed, or null when the server gave no spawn point. */
export function nameFromSpawn({ host, port, spawn }) {
    const at = spawn?.globalPos?.location;
    if (!at) return null;
    const parts = [host, at.x === 0 && at.z === 0 ? port : '', spawn.globalPos.dimensionName, at.x, at.y, at.z];
    return createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 16);
}

/**
 * Sets `bot.worldIdentity` as the bot joins. A spawn point moved while the bot plays leaves the name as it is,
 * or the bot would forget the world it stands in.
 */
export function nameJavaWorld(bot, { host, port }) {
    let unnamed = false; // joined a world that shares no seed, and its spawn point has not come yet
    // mineflayer and the protocol library fill Node's ten listeners an event on 26.4, so room is made for this
    // one: an eleventh without it prints a leak warning at every start
    bot._client.setMaxListeners(bot._client.getMaxListeners() + 1);
    bot._client.on('login', packet => {
        const seed = packet.worldState?.hashedSeed ?? packet.hashedSeed;
        if (seed != null) bot.worldIdentity = String(seed);
        else unnamed = true;
    });
    bot._client.on('spawn_position', spawn => {
        if (!unnamed) return;
        const name = nameFromSpawn({ host, port, spawn });
        if (!name) return;
        bot.worldIdentity = name;
        unnamed = false;
    });
}
