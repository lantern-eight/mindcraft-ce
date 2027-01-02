// SPDX-License-Identifier: CC0-1.0
// Where the bot fell: edges it came off, that its routes keep away from afterwards.
//
// A player who fell off a cliff takes another way the next time, or steps well back from that edge. So each fall that
// hurt is remembered by the edge it began at, not by where it ended, and a route pays to come near that edge: it goes round
// when going round costs less, and along it when there is no other way. Each is a danger zone (danger_zones.js) that is
// never forgotten, kept in a file for each world and dimension.
import { readJsonFile, writeJsonFile } from '../scope/files.js';
import { createDangerZones } from './danger_zones.js';

const FAR = 7;           // blocks: a fall this deep costs a player a good part of its health
const SINKING = -0.2;    // blocks a tick: no body goes down a ladder, a vine or water faster than this
const TELEPORT = 5;      // blocks in a tick: no fall is that fast
const AT_EDGE = 4;       // blocks between the last ground it stood on and where the fall began: a jump's length
const MAX_PLACES = 64;
const KINDS = { fall: { radius: 4, height: 4, lifeMs: Infinity, price: 40 } };
const isFree = bot => ['creative', 'spectator'].includes(bot.game?.gameMode);

/**
 * @returns {{zones: object, tick: (bot: object) => void, died: (bot: object) => void, open: (file: string) => void}} `zones`
 *     prices the places for routes (addPlaceCosts); `tick` is for every physics tick; `open` turns to the file of another world
 */
export function createFallPlaces() {
    const zones = createDangerZones({ kinds: KINDS, max: MAX_PLACES });
    let file = null;
    let stood = null;    // the last ground it stood on
    let began = null;    // where it last was without falling
    let was = null;      // where it was a tick ago

    const forget = () => { stood = began = was = null; };

    function note() {
        const edge = stood && stood.distanceTo(began) <= AT_EDGE ? stood : began;
        zones.note('fall', edge);
        if (!file) return;
        try { writeJsonFile(file, () => ({ falls: zones.list().map(({ x, y, z }) => ({ x, y, z })) })); } catch (error) { console.warn('[threat reflexes] Where the bot fell could not be saved:', error.message); }
    }
    /** The fall it is in has ended here, in the water or on the ground. */
    function ended(at, { harmless = false } = {}) {
        if (began && !harmless && began.y - at.y >= FAR) note();
        began = at;
    }

    return {
        zones,
        tick(bot) {
            const { position, velocity, onGround, isInWater } = bot.entity ?? {};
            if (!position || isFree(bot)) return forget();
            const at = position.clone();
            if (was && was.distanceTo(at) > TELEPORT) forget();
            was = at;
            if (onGround || isInWater) ended(at, { harmless: isInWater });
            else if (!(velocity?.y < SINKING)) began = at;
            if (onGround) stood = at;
        },
        /** The server says it is dead, maybe before its body here has come down. */
        died(bot) {
            if (bot.entity?.position && began) ended(bot.entity.position.clone());
            forget();
        },
        open(path) {
            file = path;
            forget();
            zones.clear();
            const saved = readJsonFile(path, { check: data => (Array.isArray(data?.falls) ? null : 'no list of falls in it') });
            for (const place of saved?.falls ?? []) zones.note('fall', place);
        },
    };
}
