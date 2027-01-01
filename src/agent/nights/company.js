// SPDX-License-Identifier: CC0-1.0
// Who is in bed tonight and who is not, by what a player has of it: the list of who is in the world, who is seen in a bed,
// and how many of how many lie in one, which the game says as people lie down.

/** What is known of the others' sleep, for one night after another. `names()` lists the others in the world. */
export function createCompany({ names }) {
    const inBed = new Set();
    let missing = null; // how many are up, when the game has said so
    return {
        /** The game's own count. */
        counted({ asleep, of }) { missing = of - asleep; },
        seen(name, asleep) { if (asleep) inBed.add(name); else inBed.delete(name); },
        forget() { inBed.clear(); missing = null; },
        /** Who is not in bed, in words: by name where that is certain. */
        whoIsUp() {
            const others = names().filter(name => !inBed.has(name)), list = others.join(', ');
            if (!others.length) return 'Somebody is not.';
            if (others.length === 1 || missing === others.length) return `Not in bed: ${list}.`;
            return missing > 0 && missing < others.length ? `Not in bed: ${missing} of ${list}.` : `Not in bed, as far as you know: ${list}.`;
        },
    };
}
