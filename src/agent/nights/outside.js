// SPDX-License-Identifier: CC0-1.0
// What waits outside a shelter, as a player inside one knows it: what they saw before the walls went up or through a hole
// in them, and what they hear. Nobody opens the door on a zombie they can hear groaning.
//
// Pure: no bot, no game. Whoever listens tells it what was seen and heard.

export const SEEN_MS = 20_000;  // a hostile seen counts for this long. By then it has come nearer, or gone
export const HEARD_MS = 25_000; // and one heard: a mob groans every eight seconds or so, and on Bedrock Edition up to 24 apart
const NEAR_BANDS = new Set(['very close', 'close']); // up to 10 blocks (perception's describeDirection)
const LEVEL = 5;                // blocks up or down: farther than that, it is in a cave below or on a hill

/** @param {{now?: () => number, hostile: (name: string) => boolean}} options - `hostile` tells by a mob's name */
export function createOutside({ now = Date.now, hostile }) {
    let known = []; // { name, how, at }
    const note = (name, how) => { known = [...known.filter(one => one.name !== name || one.how !== how), { name, how, at: now() }]; };
    return {
        /** Hostiles in view about the shelter: `{ name, up }`, `up` how far above the bot. */
        saw(mobs) { for (const mob of mobs) if (Math.abs(mob.up ?? 0) <= LEVEL) note(mob.name, 'seen'); },
        /** A sound, as fair play hears it: what made it, and a rough distance. Right over the bot, it stands on the roof. */
        heard({ subject, distance, text = '' }) {
            const name = String(subject).replace(/ \(.*$/, ''), onTheRoof = text === 'above, very close';
            if (NEAR_BANDS.has(distance) && (onTheRoof || !/\b(below|above)\b/.test(text)) && hostile(name)) note(name, 'heard');
        },
        /** The hostile known to be about, the last one noticed, or null. */
        near() {
            known = known.filter(one => now() - one.at < (one.how === 'seen' ? SEEN_MS : HEARD_MS));
            return known.at(-1) ?? null;
        },
        forget() { known = []; },
    };
}
