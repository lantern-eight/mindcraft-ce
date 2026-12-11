// SPDX-License-Identifier: CC0-1.0
// What Mindcraft-CE's map routing asks of the bot's memory, answered from world memory.
//
// A routed trip (library/route_travel.js) reads `agent.memory` for three things: the named places near its way,
// to hand the trip back on coming to one the bot hasn't been to lately; whether a bridge it walked across is
// already a place, to keep it as one if not; and a line on how each trip that stopped short ended. Mindcraft-CE
// puts nothing at `agent.memory`, so all three were left unanswered there. Here they are world memory's places
// and trail, so under fair play they hold only what the bot saw, walked, or was told.
//
// "Lately" is when the bot last walked inside the place, by the trail it laid there. A place it has seen but
// never walked into has no visit, and is one it hasn't been to lately; a place a player told it of and it has
// never seen is one it has only heard of.

// A bridge's spot this close to a known place is that place's: it is not named after the bridge.
const OWN_PLACE_MARGIN = 4;
// The trail lays a crumb every 4 blocks or so, so a walk through a place may leave none inside a small one: a
// crumb this close to its box, across the ground and up or down, counts as a visit.
const VISIT_MARGIN = { across: 4, up: 3 };

/** The box round a place that a crumb has to be in to count as a visit to it. */
function visitBox(place) {
    const { across, up } = VISIT_MARGIN;
    return {
        min: { x: place.min.x - across, y: place.min.y - up, z: place.min.z - across },
        max: { x: place.max.x + across, y: place.max.y + up, z: place.max.z + across },
    };
}

/** How far a point is from a place's box across the ground. */
function groundGap(place, x, z) {
    const gap = (v, lo, hi) => (v < lo ? lo - v : v > hi ? v - hi : 0);
    return Math.hypot(gap(x, place.min.x, place.max.x), gap(z, place.min.z, place.max.z));
}

/**
 * The memory a routed trip asks, over the open world memory.
 * @param {() => object|null} getMemory - the open memory (memory/store.js), or null while no world is open
 * @param {object} [options]
 * @param {(text: string) => void} [options.log] - where the trip lines go
 */
export function routeMemory(getMemory, { log = text => console.log(`[route] ${text}`) } = {}) {
    return {
        /** Whether there is a memory to ask: none before the first spawn. */
        get enabled() {
            return Boolean(getMemory());
        },

        /**
         * The named places within `radius` blocks of a point across the ground, nearest first.
         * @returns {{name: string, x: number, z: number, visited: boolean, lastVisitTs: number|null}[]}
         */
        placesNear(x, z, radius) {
            const memory = getMemory();
            if (!memory) return [];
            return memory.places.near({ x, y: 0, z }, { limit: Infinity })
                .filter(place => place.name && place.min && groundGap(place, x, z) <= radius)
                .map(place => ({ place, gap: groundGap(place, x, z) }))
                .sort((a, b) => a.gap - b.gap)
                .map(({ place }) => {
                    const heard = place.kind === 'told';
                    const box = heard || place.min.y === null ? null : visitBox(place);
                    return {
                        name: place.name,
                        x: (place.min.x + place.max.x) / 2,
                        z: (place.min.z + place.max.z) / 2,
                        visited: !heard,
                        lastVisitTs: box ? memory.trail.lastVisitIn(box.min, box.max) : null,
                    };
                });
        },

        /** The place of this name, or null. */
        lookup(name) {
            return getMemory()?.places.byName(name) ?? null;
        },

        /**
         * Keeps a spot as a named place, as !rememberHere does. Not where a place is already: a bridge into
         * someone's base is part of the base, and doesn't rename it.
         */
        rememberHere(name, x, y, z) {
            const memory = getMemory();
            if (!memory) return;
            const spot = { x, y, z };
            if (memory.places.at(spot, { margin: OWN_PLACE_MARGIN })) return;
            memory.places.remember(name, spot, { crumb: memory.trail.current });
        },

        /** A line on how a trip ended. */
        logExperience(text) {
            log(text);
        },
    };
}
